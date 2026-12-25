import { test, expect } from '../support/fixtures.ts';
import { API } from '../support/env.ts';
import { RawClient } from '../support/raw-client.ts';
import { newUser, signInitData } from '../support/telegram.ts';
import { answer, range, WORDS } from '../support/words.ts';
import { WORDS as SERVER_WORDS } from '../../server/src/words.js';

const createRoom = async (request: any, user = newUser('Анна'), set: unknown = range(8), init = signInitData(user)) =>
  request.post(`${API}/room`, { data: JSON.stringify({ init, set }) });
const roomFor = async (request: any, user = newUser('Анна')) => (await (await createRoom(request, user)).json()).code as string;

test('третьему игроку говорят, что мест нет', async ({ pair, newPlayer }) => {
  const { code } = await pair();
  const third = await newPlayer('Вера', { startParam: `r_${code}` });
  await expect(third.page.getByRole('heading', { name: 'Здесь уже двое' })).toBeVisible();
});

test('чужая занятая комната не стирает собственную начатую игру', async ({ pair, newPlayer }) => {
  const { code } = await pair();
  const vera = await newPlayer('Вера'), own = await vera.createRoom();
  await vera.launch(`r_${code}`);
  await expect(vera.page.getByRole('heading', { name: 'Здесь уже двое' })).toBeVisible();
  expect(await vera.roomCode()).toBe(own);
});

test('ссылка на удалённую комнату объясняет, что игра закончилась', async ({ newPlayer }) => {
  const p = await newPlayer('Анна', { startParam: 'r_abcdefghjkmn' });
  await expect(p.page.getByRole('heading', { name: 'Игра закончилась' })).toBeVisible();
  await p.page.getByRole('button', { name: 'Новая игра' }).click();
  await expect(p.page.getByRole('button', { name: 'Вернуться в онлайн-игру' })).toHaveCount(0);
});

test('испорченный код в ссылке открывает обычное меню', async ({ newPlayer }) => {
  const p = await newPlayer('Анна', { startParam: 'r_КОД!' });
  await expect(p.page.locator('#m1')).toBeVisible();
});

for (const [name, opts] of [['поддельная подпись', { token: 'other-token' }], ['подпись старше двух суток', { ageSeconds: 172_900 }]] as const) {
  test(`${name}: нельзя ни создать комнату, ни войти`, async ({ request }) => {
    const user = newUser('Анна');
    expect((await createRoom(request, user, range(8), signInitData(user, opts))).status()).toBe(401);
    const c = await RawClient.connect(await roomFor(request));
    c.send({ t: 'join', init: signInitData(user, opts) });
    await expect.poll(() => c.last).toEqual({ t: 'err', code: 'auth' });
    await expect.poll(() => c.closed).toBe(true);
  });
}

test('подмена имени и id при чужой подписи не проходит', async ({ request }) => {
  const init = signInitData(newUser('Анна')).replace(/%22id%22%3A\d+/, '%22id%22%3A1');
  expect((await createRoom(request, undefined, range(8), init)).status()).toBe(401);
});

for (const [name, set] of Object.entries({ 'не тот размер': range(7), 'повторы': Array(8).fill(1), 'не числа': [...range(7), 'x'], 'нет набора': null }))
  test(`сервер не создаёт комнату: ${name}`, async ({ request }) => {
    expect((await createRoom(request, undefined, set)).status()).toBe(400);
  });

test('ход не в свою очередь и мусор в сокете ничего не меняют', async ({ request }) => {
  const a = newUser('Анна'), b = newUser('Борис'), code = await roomFor(request, a);
  const anna = await RawClient.join(code, a), boris = await RawClient.join(code, b);
  await expect.poll(() => boris.state?.s.phase).toBe('play');
  const before = structuredClone(boris.state.s);
  for (const m of [{ t: 'guess', k: 0, txt: answer(1) }, { t: 'pass' }, { t: 'hint', k: 0 }, { t: 'again', set: range(8) }, 'не json', 'null', '[]', { t: 'guess', k: 99, txt: answer(1) }]) boris.send(m);
  boris.send({ t: 'look', k: 5 });
  await expect.poll(() => boris.messages.length).toBeGreaterThan(5);
  expect(boris.state.s).toEqual(before);
  anna.close(); boris.close();
});

test('два одновременных ответа засчитываются как один ход', async ({ request }) => {
  const a = newUser('Анна'), b = newUser('Борис'), code = await roomFor(request, a);
  const anna = await RawClient.join(code, a), boris = await RawClient.join(code, b);
  await expect.poll(() => anna.state?.s.phase).toBe('play');
  anna.send({ t: 'guess', k: 0, txt: answer(1) }); anna.send({ t: 'guess', k: 1, txt: answer(2) });
  await expect.poll(() => boris.state.s.turn).toBe(1);
  await expect.poll(() => anna.messages.length).toBeGreaterThan(3);
  expect(boris.state.s.who.filter((x: number) => x >= 0)).toHaveLength(1);
  anna.close(); boris.close();
});

test('двое одновременно открыли приглашение: войдёт один', async ({ request }) => {
  const code = await roomFor(request);
  const guests = await Promise.all(['Борис', 'Вера'].map(n => RawClient.join(code, newUser(n))));
  await expect.poll(() => guests.filter(g => g.state).length).toBe(1);
  await expect.poll(() => guests.filter(g => g.last?.code === 'full').length).toBe(1);
  guests.forEach(g => g.close());
});

test('сервер сам проверяет ответ и не верит полю ok', async ({ request }) => {
  const a = newUser('Анна'), b = newUser('Борис'), code = await roomFor(request, a);
  const anna = await RawClient.join(code, a), boris = await RawClient.join(code, b);
  await expect.poll(() => anna.state?.s.phase).toBe('play');
  anna.send({ t: 'guess', k: 0, ok: true, txt: 'мимо' });
  await expect.poll(() => boris.state.s.turn).toBe(1);
  expect(boris.state.s).toMatchObject({ lives: 3, log: { ev: 'bad', txt: 'мимо' } });
  boris.send({ t: 'guess', k: 0, ok: false, txt: ` ${answer(1).toUpperCase()} ` });
  await expect.poll(() => anna.state.s.turn).toBe(0);
  expect(anna.state.s.who[0]).toBe(1);
  expect(anna.state.s.lives).toBe(3);
  anna.close(); boris.close();
});

test('списки слов в игре и на сервере совпадают', () => {
  expect(SERVER_WORDS).toEqual(WORDS.map(w => w.a.replaceAll('ё', 'е')));
});

test('сервер не создаёт комнату с картинкой, которой нет', async ({ request }) => {
  expect((await createRoom(request, undefined, [...range(7), WORDS.length + 1])).status()).toBe(400);
});
