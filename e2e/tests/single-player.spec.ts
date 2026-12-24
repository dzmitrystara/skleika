import { test, expect } from '../support/fixtures.ts';
import type { Player } from '../support/player.ts';
import { WORDS, answer } from '../support/words.ts';

const current = async (p: Player) => answer(Number(/№(\d+)/.exec(await p.page.locator('#rp').innerText())![1]));

test('«Склейка дня»: шесть верных ответов дают 18 очков и серию', async ({ newPlayer }) => {
  const p = await newPlayer('Анна');
  await p.page.locator('#m1').click();
  for (let i = 0; i < 6; i++) {
    await p.page.locator('#in').fill(await current(p));
    await p.page.locator('#in').press('Enter');
    await p.page.locator('#nx').click();
  }
  await expect(p.page.locator('#sh')).toContainText('18/18');
  await p.launch();
  await expect(p.page.locator('#m1')).toContainText('18 из 18');
  await expect(p.page.locator('.coll')).toContainText(`6 из ${WORDS.length}`);
});

test('свободная игра: подсказки снижают очки', async ({ newPlayer }) => {
  const p = await newPlayer('Анна');
  await p.page.locator('#m3').click();
  await p.page.locator('#hb').click();
  await p.page.locator('#in').fill((await current(p)).toUpperCase());
  await p.page.locator('#in').press('Enter');
  await expect(p.page.locator('#hs b')).toHaveText('2');
});

test('вдвоём на одном телефоне: набор запускается и передаёт ход', async ({ newPlayer }) => {
  const p = await newPlayer('Анна');
  await p.page.locator('#m2').click();
  await p.page.getByRole('button', { name: 'На одном телефоне' }).click();
  await p.page.locator('#sz').selectOption('8');
  await p.page.locator('#n2').press('Enter');
  await p.page.locator('button.tile').first().click();
  await p.page.locator('#in').fill('мимо');
  await p.page.locator('#in').press('Enter');
  await expect(p.page.locator('#go')).toBeVisible();
});

test('загадка от друга открывает нужную картинку', async ({ newPlayer }) => {
  const p = await newPlayer('Анна', { startParam: 'p42' });
  expect(await current(p)).toBe(WORDS[42].a);
});

test('у каждого слова есть картинка, а склейка собрана верно', async ({ newPlayer }) => {
  const p = await newPlayer('Анна');
  const art = await p.page.evaluate(() => Object.keys((window as any).ART));
  expect(new Set(WORDS.map(w => w.a)).size).toBe(WORDS.length);
  for (const { a, w: [x, y], o } of WORDS) {
    expect(art, a).toContain(a);
    expect(a).toBe(x + y.slice(o.length));
    expect(x.endsWith(o) && y.startsWith(o), a).toBe(true);
  }
});
