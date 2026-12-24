import { createHmac } from 'node:crypto';
import { BOT_TOKEN } from './env.ts';

export type User = { id: number; name: string };
type SignOptions = { startParam?: string; token?: string; ageSeconds?: number };

let next = Date.now() % 1e9 * 100;
/** Новый игрок на каждый тест, чтобы тесты не делили данные */
export const newUser = (name: string): User => ({ id: ++next, name });

/** initData с такой же подписью, какую ставит Telegram */
export function signInitData(user: User, { startParam, token = BOT_TOKEN, ageSeconds = 0 }: SignOptions = {}): string {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000) - ageSeconds),
    user: JSON.stringify({ id: user.id, first_name: user.name }),
    ...(startParam ? { start_param: startParam } : {}),
  };
  const check = Object.entries(fields).map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  return new URLSearchParams({ ...fields, hash: createHmac('sha256', key).update(check).digest('hex') }).toString();
}

/** Замена telegram-web-app.js. Облако Telegram хранится в localStorage и переживает перезагрузку */
export const telegramScript = (initData: string, startParam?: string) => `(() => {
  const cloud = () => JSON.parse(localStorage.getItem('__cloud') || '{}');
  window.__shared = [];
  window.Telegram = { WebApp: {
    initData: ${JSON.stringify(initData)}, initDataUnsafe: { start_param: ${JSON.stringify(startParam)} },
    colorScheme: 'light', isVersionAtLeast: () => true, ready() {}, expand() {}, setHeaderColor() {}, setBackgroundColor() {},
    onEvent() {}, openTelegramLink: url => window.__shared.push(url), requestWriteAccess: cb => cb(true),
    HapticFeedback: { notificationOccurred() {} },
    BackButton: { show() {}, hide() {}, onClick(cb) { window.__back = cb } },
    CloudStorage: {
      setItem(k, v) { localStorage.setItem('__cloud', JSON.stringify({ ...cloud(), [k]: v })) },
      getItems(keys, cb) { const c = cloud(); setTimeout(() => cb(null, Object.fromEntries(keys.map(k => [k, c[k] || '']))), 10) } } } };
})()`;
