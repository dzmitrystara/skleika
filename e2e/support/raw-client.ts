import { WebSocket } from 'ws';
import { API } from './env.ts';
import { signInitData, type User } from './telegram.ts';

/** Клиент без интерфейса: шлёт серверу то, чего честная игра не отправит */
export class RawClient {
  readonly messages: any[] = [];
  closed = false;
  private constructor(private ws: WebSocket) {
    ws.on('message', d => { const t = String(d); if (t[0] === '{') this.messages.push(JSON.parse(t)); });
    ws.on('close', () => { this.closed = true; });
  }
  static async connect(code: string) {
    const ws = new WebSocket(`${API.replace('https', 'wss')}/ws/${code}`, { rejectUnauthorized: false });
    const client = new RawClient(ws);
    await new Promise<void>((ok, fail) => { ws.once('open', () => ok()); ws.once('error', fail); });
    return client;
  }
  static async join(code: string, user: User) {
    const c = await RawClient.connect(code);
    c.send({ t: 'join', init: signInitData(user) });
    return c;
  }
  send = (m: unknown) => this.ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  get last() { return this.messages.at(-1); }
  get state() { return this.messages.filter(m => m.t === 'state').at(-1); }
  close = () => this.ws.close();
}
