import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { GAME } from './env.ts';
import { newUser, signInitData, telegramScript, type User } from './telegram.ts';
import { answer } from './words.ts';

export type RoomState = {
  me: number; names: string[]; online: boolean[];
  s: { set: number[]; who: number[]; h: number[]; lives: number; max: number; hints: number; phase: string; turn: number; look: number };
};

/** Один телефон с открытой игрой */
export class Player {
  readonly errors: string[] = [];
  private constructor(readonly page: Page, readonly context: BrowserContext, readonly user: User) {}

  static async open(browser: Browser, name: string, opts: { startParam?: string; user?: User; initData?: string } = {}) {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, ignoreHTTPSErrors: true });
    const player = new Player(await context.newPage(), context, opts.user ?? newUser(name));
    player.page.on('pageerror', e => player.errors.push(String(e)));
    await context.route('https://fonts.g*/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
    // запоминаем последнее состояние комнаты и сокеты, чтобы рвать связь
    await context.addInitScript(() => {
      const w = window as any, Native = window.WebSocket;
      w.__sockets = []; w.__sent = [];
      w.WebSocket = class extends Native {
        constructor(url: string) {
          super(url); w.__sockets.push(this);
          this.addEventListener('message', e => { if (e.data[0] === '{') { const m = JSON.parse(e.data); if (m.t === 'state') w.__state = m; } });
        }
        send(d: string) { if (d[0] === '{') w.__sent.push(JSON.parse(d)); super.send(d); }
      };
    });
    await player.launch(opts.startParam, opts.initData);
    return player;
  }

  /** Открыть мини-апп заново, при желании по ссылке с параметром */
  async launch(startParam?: string, initData = signInitData(this.user, { startParam })) {
    await this.context.unroute('**/telegram-web-app.js');
    await this.context.route('**/telegram-web-app.js', r => r.fulfill({ contentType: 'text/javascript', body: telegramScript(initData, startParam) }));
    await this.page.goto(GAME);
  }

  async createRoom(size: 8 | 12 | 16 = 8) {
    await this.page.locator('#m2').click();
    await this.page.locator('#nsz').selectOption(String(size));
    await this.page.getByRole('button', { name: 'Играть онлайн с другом' }).click();
    await expect(this.page.getByRole('heading', { name: 'Позови друга' })).toBeVisible();
    return this.roomCode();
  }
  roomCode = () => this.page.evaluate(() => JSON.parse(localStorage.getItem('skleika-room') || '""') as string);
  state = () => this.page.evaluate(() => (window as any).__state as RoomState);
  sent = (type: string) => this.page.evaluate(t => (window as any).__sent.filter((m: any) => m.t === t).length as number, type);

  get turnBar() { return this.page.locator('#nbar'); }
  get log() { return this.page.locator('.log'); }
  get hearts() { return this.page.locator('.lives'); }
  tile = (k: number) => this.page.locator(`button.tile[data-k="${k}"]`);
  expectMyTurn = () => expect(this.turnBar).toContainText('Твой ход');
  expectFriendsTurn = () => expect(this.turnBar).toContainText('Ход:');

  async guess(k: number, text?: string) {
    await this.expectMyTurn();
    const word = text ?? answer((await this.state()).s.set[k]);
    await this.tile(k).click();
    await this.page.locator('#in').fill(word);
    await this.page.locator('#go').click();
    await this.page.locator('#nx').click();
  }

  /** Обрыв связи: сокет закрывается не по воле игрока */
  dropConnection = () => this.page.evaluate(() => (window as any).__sockets.at(-1).close());
  /** Свернуть или развернуть мини-апп */
  async setHidden(hidden: boolean) {
    await this.page.evaluate(h => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  }
  close = () => this.context.close();
}
