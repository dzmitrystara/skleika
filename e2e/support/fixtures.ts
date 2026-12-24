import { test as base, expect } from '@playwright/test';
import { Player } from './player.ts';

type Fixtures = { newPlayer: (name: string, opts?: Parameters<typeof Player.open>[2]) => Promise<Player>; pair: (size?: 8 | 12 | 16) => Promise<{ anna: Player; boris: Player; code: string }> };

export const test = base.extend<Fixtures>({
  newPlayer: async ({ browser }, use) => {
    const all: Player[] = [];
    await use(async (name, opts) => { const p = await Player.open(browser, name, opts); all.push(p); return p; });
    for (const p of all) { expect(p.errors, `ошибки JavaScript у игрока ${p.user.name}`).toEqual([]); await p.close(); }
  },
  /** Двое в одной комнате, первой ходит Анна */
  pair: async ({ newPlayer }, use) => {
    await use(async (size = 8) => {
      const anna = await newPlayer('Анна'), code = await anna.createRoom(size);
      const boris = await newPlayer('Борис', { startParam: `r_${code}` });
      await anna.expectMyTurn(); await boris.expectFriendsTurn();
      return { anna, boris, code };
    });
  },
});
export { expect };
