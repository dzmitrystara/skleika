// Раздаёт игру и притворяется Telegram Bot API: записывает, что бот хотел отправить
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , port, api] = process.argv;
const root = fileURLToPath(new URL('../../', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png' };
const calls = [];

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const bot = /^\/tg\/bot[^/]+\/(\w+)$/.exec(pathname);
  if (bot) {
    let body = '';
    for await (const part of req) body += part;
    calls.push({ method: bot[1], body: JSON.parse(body || '{}') });
    return res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true,"result":true}');
  }
  if (pathname === '/tg-calls') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(calls));
  if (pathname === '/config.js') return res.writeHead(200, { 'content-type': types['.js'] })
    .end(`window.SKLEIKA_BOT_LINK='https://t.me/test_bot/play';window.SKLEIKA_API='${api}';`);
  const file = normalize(pathname === '/' ? '/index.html' : pathname);
  if (/^\/(server|e2e|\.)/.test(file)) return res.writeHead(404).end();
  try { res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(await readFile(join(root, file))); }
  catch { res.writeHead(404).end(); }
}).listen(Number(port), '127.0.0.1');
