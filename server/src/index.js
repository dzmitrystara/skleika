import { DurableObject } from 'cloudflare:workers';
import { WORDS } from './words.js';
// Сервер «Склейки»: онлайн-комнаты, статистика, отметки картинок, бот и напоминания.
// В базе из данных игрока только числовой Telegram ID. Имя живёт лишь в комнате, пока её не удалит таймер.
const PICS = 2000, BATCH = 40, TZ = 'Europe/Vilnius';
const EVENTS = new Set(['daily_start', 'daily_done', 'free_start', 'coop_start', 'coop_win', 'share_daily', 'share_pic']);
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const dayStr = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ms));
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, first_day TEXT NOT NULL, last_day TEXT NOT NULL, source TEXT NOT NULL, remind INTEGER NOT NULL DEFAULT 0, reminded TEXT NOT NULL DEFAULT '', daily TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS visits(uid INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY(uid, day)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS counts(day TEXT NOT NULL, ev TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(day, ev)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS bad(num INTEGER NOT NULL, uid INTEGER NOT NULL, PRIMARY KEY(num, uid)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS quiet(uid INTEGER PRIMARY KEY)`,
  `CREATE TABLE IF NOT EXISTS pics(num INTEGER PRIMARY KEY, shown INTEGER NOT NULL, solved INTEGER NOT NULL, hints INTEGER NOT NULL)`,
];
let ready = null;
const init = env => ready ??= env.DB.batch(SCHEMA.map(s => env.DB.prepare(s))).catch(e => { ready = null; throw e; });

const hmac = async (key, data) => {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(data));
};
const same = (a, b) => {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};
// Подпись Telegram доказывает, что запрос пришёл от настоящего игрока
async function checkInit(raw, token) {
  if (typeof raw !== 'string' || !raw || raw.length > 4096) return null;
  const q = new URLSearchParams(raw), hash = q.get('hash') || '';
  q.delete('hash');
  const str = [...q].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const good = hex(await hmac(await hmac(enc.encode('WebAppData'), token), str));
  if (!same(good, hash) || Date.now() / 1000 - Number(q.get('auth_date')) > 172800) return null;
  try {
    const { id, first_name } = JSON.parse(q.get('user'));
    return Number.isSafeInteger(id) ? { id, name: String(first_name || '').trim().slice(0, 24) || 'Игрок', start: q.get('start_param') || '' } : null;
  } catch { return null; }
}
const sourceOf = s => /^p\d+$/.test(s) ? 'friend' : /^r_/.test(s) ? 'coop' : (/^s_([A-Za-z0-9_-]{1,32})$/.exec(s) || [])[1] || 'direct';
const hookSecret = async env => hex(await crypto.subtle.digest('SHA-256', enc.encode('hook:' + env.BOT_TOKEN)));

const tg = async (env, method, body) => {
  const r = await fetch(`${env.TG_API || 'https://api.telegram.org'}/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return r.json().catch(() => ({ ok: false, error_code: r.status }));
};
const playBtn = (env, src, text = 'Играть') => ({ inline_keyboard: [[{ text, url: `${env.BOT_LINK}?startapp=s_${src}` }]] });

async function onEvents(req, env) {
  const text = await req.text();
  if (text.length > 16384) return new Response(null, { status: 413 });
  let b; try { b = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }
  const u = await checkInit(b && b.init, env.BOT_TOKEN);
  if (!u) return new Response(null, { status: 401 });
  const D = env.DB, day = dayStr(), q = [
    D.prepare(`INSERT INTO users(id, first_day, last_day, source) VALUES(?1, ?2, ?2, ?3) ON CONFLICT(id) DO UPDATE SET last_day = ?2 WHERE last_day <> ?2`).bind(u.id, day, sourceOf(u.start)),
    D.prepare(`INSERT OR IGNORE INTO visits(uid, day) VALUES(?, ?)`).bind(u.id, day),
  ];
  for (const e of (Array.isArray(b.ev) ? b.ev : []).slice(0, 30)) {
    if (!e || typeof e !== 'object') continue;
    const num = Number.isInteger(e.n) && e.n >= 1 && e.n <= PICS ? e.n : 0;
    if (EVENTS.has(e.t)) {
      q.push(D.prepare(`INSERT INTO counts(day, ev, n) VALUES(?, ?, 1) ON CONFLICT(day, ev) DO UPDATE SET n = n + 1`).bind(day, e.t));
      if (e.t === 'daily_done') q.push(D.prepare(`UPDATE users SET daily = ? WHERE id = ?`).bind(day, u.id));
    } else if (e.t === 'pic' && num) {
      const ok = e.ok ? 1 : 0, h = e.h === 1 || e.h === 2 ? e.h : 0;
      q.push(D.prepare(`INSERT INTO pics(num, shown, solved, hints) VALUES(?1, 1, ?2, ?3) ON CONFLICT(num) DO UPDATE SET shown = shown + 1, solved = solved + ?2, hints = hints + ?3`).bind(num, ok, h));
    } else if (e.t === 'bad' && num) q.push(D.prepare(`INSERT OR IGNORE INTO bad(num, uid) VALUES(?, ?)`).bind(num, u.id));
    else if (e.t === 'remind') q.push(D.prepare(`UPDATE users SET remind = ? WHERE id = ?`).bind(e.on ? 1 : 0, u.id));
  }
  await D.batch(q);
  return new Response(null, { status: 204 });
}

async function statsText(env) {
  const t = dayStr(), D = env.DB, w = addDays(t, -6);
  const ret = n => D.prepare(`SELECT COUNT(*) a, COUNT(v.uid) b FROM users u LEFT JOIN visits v ON v.uid = u.id AND v.day = date(u.first_day, '+${n} day') WHERE u.first_day BETWEEN ?1 AND ?2`).bind(addDays(t, -n - 28), addDays(t, -n - 1));
  const r = (await D.batch([
    D.prepare(`SELECT COUNT(*) total, COALESCE(SUM(first_day = ?1), 0) new1, COALESCE(SUM(first_day >= ?2), 0) new7, COALESCE(SUM(last_day = ?1), 0) act1, COALESCE(SUM(last_day >= ?2), 0) act7, COALESCE(SUM(remind), 0) rem FROM users`).bind(t, w),
    ret(1), ret(7),
    D.prepare(`SELECT source, COUNT(*) n FROM users GROUP BY source ORDER BY n DESC LIMIT 8`),
    D.prepare(`SELECT ev, SUM(n) n FROM counts WHERE day >= ? GROUP BY ev`).bind(w),
  ])).map(x => x.results);
  const u = r[0][0], ev = Object.fromEntries(r[4].map(x => [x.ev, x.n])), c = k => ev[k] || 0;
  const pct = x => x.a ? `${Math.round(x.b / x.a * 100)}% (${x.b} из ${x.a})` : 'пока мало данных';
  const names = { direct: 'напрямую', friend: 'загадка от друга', coop: 'приглашение вдвоём', daily: 'результат дня', bot: 'бот', remind: 'напоминание' };
  return [`Склейка, ${t}`, '', `Игроков всего: ${u.total}`, `Новых: сегодня ${u.new1}, за 7 дней ${u.new7}`, `Играли: сегодня ${u.act1}, за 7 дней ${u.act7}`,
    `Вернулись на следующий день: ${pct(r[1][0])}`, `Вернулись через неделю: ${pct(r[2][0])}`, `Напоминания включили: ${u.rem}`, '',
    'За 7 дней:', `Склейка дня: начали ${c('daily_start')}, прошли ${c('daily_done')}`, `Свободная игра: ${c('free_start')}`, `Вдвоём на одном телефоне: начали ${c('coop_start')}, закрыли набор ${c('coop_win')}`, `Вдвоём онлайн: начали ${c('net_start')}, закрыли набор ${c('net_win')}`,
    `Нажали «Отправить»: результат ${c('share_daily')}, загадка ${c('share_pic')}`, '', 'Откуда пришли:', ...(r[3].length ? r[3].map(x => `${names[x.source] || x.source}: ${x.n}`) : ['пока никого'])].join('\n');
}
async function badText(env) {
  const [a, b] = (await env.DB.batch([
    env.DB.prepare(`SELECT num, COUNT(*) n FROM bad GROUP BY num ORDER BY n DESC, num LIMIT 20`),
    env.DB.prepare(`SELECT num, shown, solved FROM pics WHERE shown >= 5 ORDER BY 1.0 * solved / shown, shown DESC LIMIT 10`),
  ])).map(x => x.results);
  return ['Отметили как непонятные:', a.length ? a.map(x => `№${x.num} (${x.n})`).join(', ') : 'пока ничего', '',
    'Реже всего угадывают:', b.length ? b.map(x => `№${x.num}: ${x.solved} из ${x.shown}`).join('\n') : 'пока мало данных', '', 'После перерисовки сбрось: /fixed 36 72'].join('\n');
}

async function onHook(req, env) {
  if (!same(req.headers.get('x-telegram-bot-api-secret-token') || '', await hookSecret(env))) return new Response(null, { status: 401 });
  const m = (await req.json()).message;
  if (!m || !m.text || !m.from || m.chat.type !== 'private') return new Response('ok');
  const id = m.from.id, [first, ...args] = m.text.trim().split(/\s+/), cmd = first.split('@')[0].toLowerCase();
  const say = (text, extra) => tg(env, 'sendMessage', { chat_id: id, text, ...extra });
  const admin = String(env.ADMIN_ID || '').trim() === String(id), D = env.DB, day = dayStr();
  if (cmd === '/stop') {
    await D.batch([D.prepare(`UPDATE users SET remind = 0 WHERE id = ?`).bind(id), D.prepare(`INSERT OR IGNORE INTO quiet(uid) VALUES(?)`).bind(id)]);
    await say('Больше не пишу: ни о новом наборе, ни о твоём ходе в игре вдвоём. Включить снова: /remind');
  } else if (cmd === '/remind') {
    await D.prepare(`INSERT INTO users(id, first_day, last_day, source, remind) VALUES(?1, ?2, ?2, 'bot', 1) ON CONFLICT(id) DO UPDATE SET remind = 1`).bind(id, day).run();
    await D.prepare(`DELETE FROM quiet WHERE uid = ?`).bind(id).run();
    await say('Готово: раз в день напомню о новой «Склейке дня», если ты её ещё не прошёл. Выключить: /stop');
  } else if (cmd === '/forget') {
    await D.batch(['users WHERE id', 'visits WHERE uid', 'bad WHERE uid', 'quiet WHERE uid'].map(s => D.prepare(`DELETE FROM ${s} = ?`).bind(id)));
    await say('Твои данные на сервере удалены. Коллекция остаётся в твоём облаке Telegram.');
  } else if (cmd === '/privacy') await say('Сервер хранит твой числовой Telegram ID, дни, когда ты играл, откуда пришёл, отмеченные картинки и настройку напоминаний. Ник не сохраняется. Имя видно другу в игре вдвоём и удаляется вместе с игрой через двое суток без ходов. Удалить остальное: /forget');
  else if (cmd === '/id') await say(String(id));
  else if (admin && cmd === '/stats') await say(await statsText(env));
  else if (admin && cmd === '/bad') await say(await badText(env));
  else if (admin && cmd === '/fixed') {
    const n = [...new Set(args.join(' ').match(/\d+/g)?.map(Number) || [])].filter(x => x >= 1 && x <= PICS).slice(0, 20);
    if (n.length) await D.batch(n.flatMap(x => [D.prepare(`DELETE FROM bad WHERE num = ?`).bind(x), D.prepare(`DELETE FROM pics WHERE num = ?`).bind(x)]));
    await say(n.length ? `Сбросил: №${n.join(', №')}` : 'Напиши номера: /fixed 36 72');
  } else await say('Два слова, одно существо: самовар + варан = самоваран.\nУгадывай гибриды по картинкам. Каждый день новый набор, одинаковый у всех.\n\n/remind — напоминать о новой «Склейке дня»\n/privacy — какие данные хранятся', { reply_markup: playBtn(env, 'bot') });
  return new Response('ok');
}

async function setup(req, env) {
  const url = new URL(req.url).origin + '/hook';
  const a = await tg(env, 'setWebhook', { url, secret_token: await hookSecret(env), allowed_updates: ['message'] });
  await tg(env, 'setMyCommands', { commands: [{ command: 'start', description: 'Играть' }, { command: 'remind', description: 'Напоминать каждый день' }, { command: 'stop', description: 'Выключить напоминания' }, { command: 'privacy', description: 'Какие данные хранятся' }] });
  return new Response(a.ok ? 'Готово: бот подключён. Напиши ему /id' : `Telegram не принял токен (ошибка ${a.error_code}). Проверь секрет BOT_TOKEN.`, { status: a.ok ? 200 : 502, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

async function remind(env) {
  const t = dayStr();
  // не пишем тем, кто уже сыграл сегодня или не заходил две недели
  const { results } = await env.DB.prepare(`SELECT id FROM users WHERE remind = 1 AND reminded <> ?1 AND daily <> ?1 AND last_day >= ?2 LIMIT ${BATCH}`).bind(t, addDays(t, -14)).all();
  for (const { id } of results) {
    await env.DB.prepare(`UPDATE users SET reminded = ? WHERE id = ?`).bind(t, id).run();
    const r = await tg(env, 'sendMessage', { chat_id: id, text: 'Новая «Склейка дня» готова: шесть существ, одинаковых у всех.\nВыключить напоминания: /stop', reply_markup: playBtn(env, 'remind') });
    if (r.error_code === 403) await env.DB.prepare(`UPDATE users SET remind = 0 WHERE id = ?`).bind(id).run();
    if (r.error_code === 429) { await env.DB.prepare(`UPDATE users SET reminded = '' WHERE id = ?`).bind(id).run(); break; }
  }
}

// ---------- игра вдвоём онлайн ----------
const SIZES = { 8: [4, 3], 12: [5, 4], 16: [6, 5] };
const NOTIFY = 30e3, EXPIRE = 48 * 36e5;
const goodSet = a => Array.isArray(a) && SIZES[a.length] && new Set(a).size === a.length && a.every(n => Number.isInteger(n) && n >= 1 && n <= WORDS.length);
const deal = set => ({ set, who: set.map(() => -1), h: set.map(() => 0), lives: SIZES[set.length][0], max: SIZES[set.length][0], hints: SIZES[set.length][1] });

async function onRoom(req, env) {
  const text = await req.text();
  if (text.length > 16384) return new Response(null, { status: 413 });
  let b; try { b = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }
  const u = await checkInit(b && b.init, env.BOT_TOKEN);
  if (!u) return new Response(null, { status: 401 });
  if (!goodSet(b.set)) return new Response(null, { status: 400 });
  const code = [...crypto.getRandomValues(new Uint8Array(12))].map(x => 'abcdefghjkmnpqrstuvwxyz23456789ab'[x & 31]).join('');
  await env.ROOM.getByName(code).create(code, { id: u.id, name: u.name }, b.set);
  return Response.json({ code });
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => { this.s = await ctx.storage.get('s'); });
  }
  async create(code, player, set) {
    if (this.s) throw new Error('room exists');
    this.s = { code, players: [player], phase: 'wait', turn: 0, first: 0, look: -1, log: null, notifyAt: 0, ...deal(set) };
    await this.save();
  }
  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    if (this.ctx.getWebSockets().length > 12) server.close(4008, 'busy');
    return new Response(null, { status: 101, webSocket: client });
  }
  uids(skip) { return new Set(this.ctx.getWebSockets().filter(w => w !== skip && w.readyState === 1).map(w => w.deserializeAttachment()?.id).filter(Boolean)); }
  push(skip) {
    const on = this.uids(skip), { players, notifyAt, told, first, code, ...s } = this.s;
    for (const w of this.ctx.getWebSockets()) {
      const id = w !== skip && w.readyState === 1 && w.deserializeAttachment()?.id, me = players.findIndex(p => p.id === id);
      if (me >= 0) try { w.send(JSON.stringify({ t: 'state', me, names: players.map(p => p.name), online: players.map(p => on.has(p.id)), s })); } catch {}
    }
  }
  async save() {
    const now = Date.now();
    this.s.expireAt = now + EXPIRE;
    await this.ctx.storage.put('s', this.s);
    await this.ctx.storage.setAlarm(this.s.notifyAt || this.s.expireAt);
  }
  // если у того, чей ход, игра закрыта, через полминуты напишет бот
  pass(turn) {
    const s = this.s;
    s.turn = turn; s.look = -1; s.told = false;
    s.notifyAt = s.phase === 'play' && !this.uids().has(s.players[turn].id) ? Date.now() + NOTIFY : 0;
  }
  // закрыл игру уже в свой ход: тоже позовём через полминуты, но не чаще раза за ход
  async left(ws) {
    const s = this.s, id = ws.deserializeAttachment()?.id;
    if (!s) return;
    if (id && s.phase === 'play' && s.players[s.turn].id === id && !s.told && !s.notifyAt && !this.uids(ws).has(id)) {
      s.notifyAt = Date.now() + NOTIFY;
      await this.ctx.storage.put('s', s);
      await this.ctx.storage.setAlarm(Math.min(s.notifyAt, s.expireAt));
    }
    this.push(ws);
  }
  count(ev) {
    this.ctx.waitUntil(init(this.env).then(() => this.env.DB.prepare(`INSERT INTO counts(day, ev, n) VALUES(?, ?, 1) ON CONFLICT(day, ev) DO UPDATE SET n = n + 1`).bind(dayStr(), ev).run()).catch(e => console.error(e.message)));
  }
  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 8192) return ws.close(1009, 'size');
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const s = this.s, bye = c => { try { ws.send(JSON.stringify({ t: 'err', code: c })); } catch {} ws.close(4000, c); };
    if (!s) return bye('gone');
    const id = ws.deserializeAttachment()?.id;
    if (!id) {
      const u = m.t === 'join' && await checkInit(m.init, this.env.BOT_TOKEN);
      if (!u) return bye('auth');
      let i = s.players.findIndex(p => p.id === u.id);
      if (i < 0 && s.players.length > 1) return bye('full');
      ws.serializeAttachment({ id: u.id });
      if (i < 0) {
        s.players.push({ id: u.id, name: u.name });
        s.phase = 'play'; s.log = { ev: 'join', p: 1 };
        this.pass(0); this.count('net_start');
        await this.save();
      } else if (i === s.turn && s.notifyAt) { s.notifyAt = 0; await this.save(); }
      return this.push();
    }
    const me = s.players.findIndex(p => p.id === id), k = m.k, open = Number.isInteger(k) && k >= 0 && k < s.set.length && s.who[k] < 0;
    if (m.t === 'again' && (s.phase === 'won' || s.phase === 'lost') && goodSet(m.set)) {
      Object.assign(s, deal(m.set)); s.first ^= 1; s.phase = 'play'; s.log = { ev: 'again', p: me };
      this.pass(s.first); this.count('net_start');
    } else if (s.phase !== 'play' || me !== s.turn) return this.push();
    else if (m.t === 'look') { s.look = open ? k : -1; return this.push(); }
    else if (m.t === 'hint' && open && s.hints > 0 && s.h[k] < 2) { s.hints--; s.h[k]++; s.look = k; s.log = { ev: 'hint', p: me, k }; }
    else if (m.t === 'pass') { s.log = { ev: 'pass', p: me }; this.pass(me ^ 1); }
    else if (m.t === 'guess' && open) {
      // верность решает сервер: поле ok от игры не учитываем
      const txt = String(m.txt || '').toLowerCase().replace(/ё/g, 'е').replace(/[^а-я]/g, '');
      if (txt === WORDS[s.set[k] - 1]) {
        s.who[k] = me; s.log = { ev: 'ok', p: me, k };
        if (s.who.every(x => x >= 0)) { s.phase = 'won'; this.count('net_win'); }
      } else {
        s.lives--; s.log = { ev: 'bad', p: me, k, txt: txt.slice(0, 30) };
        if (s.lives <= 0) s.phase = 'lost';
      }
      this.pass(me ^ 1);
    } else return this.push();
    await this.save();
    this.push();
  }
  // без ответного close закрытые сокеты копятся и упираются в лимит комнаты
  async webSocketClose(ws) { try { ws.close(); } catch {} await this.left(ws); }
  async webSocketError(ws) { await this.left(ws); }
  async alarm() {
    const s = this.s;
    if (!s) return;
    if (Date.now() >= s.expireAt) {
      for (const w of this.ctx.getWebSockets()) w.close(4000, 'gone');
      this.s = undefined;
      return this.ctx.storage.deleteAll();
    }
    if (s.notifyAt && Date.now() >= s.notifyAt - 500) {
      const p = s.players[s.turn], o = s.players[s.turn ^ 1];
      const call = s.phase === 'play' && !this.uids().has(p.id);
      s.notifyAt = 0; s.told ||= call;
      await this.ctx.storage.put('s', s);
      if (call) {
        await init(this.env);
        if (!await this.env.DB.prepare(`SELECT 1 FROM quiet WHERE uid = ?`).bind(p.id).first())
          await tg(this.env, 'sendMessage', { chat_id: p.id, text: `${o.name} ждёт в «Склейке»: твой ход!\nНе писать о ходах: /stop`, reply_markup: { inline_keyboard: [[{ text: 'Сделать ход', url: `${this.env.BOT_LINK}?startapp=r_${s.code}` }]] } });
      }
    }
    await this.ctx.storage.setAlarm(s.notifyAt || s.expireAt);
  }
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url), k = `${req.method} ${pathname}`;
    const cors = { 'access-control-allow-origin': env.GAME_ORIGIN };
    try {
      if (k === 'GET /') return new Response(env.BOT_TOKEN ? 'Сервер «Склейки» работает.' : 'Сервер работает, но не задан секрет BOT_TOKEN.', { headers: { 'content-type': 'text/plain; charset=utf-8' } });
      if (!env.BOT_TOKEN) return new Response('BOT_TOKEN?', { status: 503, headers: cors });
      await init(env);
      if (k === 'POST /e') { const r = await onEvents(req, env); r.headers.set('access-control-allow-origin', env.GAME_ORIGIN); return r; }
      if (k === 'POST /room') { const r = await onRoom(req, env); r.headers.set('access-control-allow-origin', env.GAME_ORIGIN); return r; }
      const ws = /^GET \/ws\/([a-z0-9]{12})$/.exec(k);
      if (ws) return req.headers.get('upgrade') === 'websocket' ? env.ROOM.getByName(ws[1]).fetch(req) : new Response(null, { status: 426 });
      if (k === 'POST /hook') return await onHook(req, env);
      if (k === 'GET /setup') return await setup(req, env);
      return new Response('Not found', { status: 404 });
    } catch (e) { console.error(e.message); return new Response('error', { status: 500, headers: cors }); }
  },
  async scheduled(_, env) { if (env.BOT_TOKEN) { await init(env); await remind(env); } },
};
