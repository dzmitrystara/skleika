import { test, expect } from '../support/fixtures.ts';
import { answer } from '../support/words.ts';

test('приглашение ведёт друга в ту же комнату, набор у обоих одинаковый', async ({ pair }) => {
  const { anna, boris } = await pair();
  const [a, b] = [await anna.state(), await boris.state()];
  expect(a.s.set).toEqual(b.s.set);
  expect(a.names).toEqual(['Анна', 'Борис']);
  await expect(anna.log).toContainText('Борис в игре!');
});

test('кнопка приглашения открывает отправку ссылки с кодом комнаты', async ({ newPlayer }) => {
  const anna = await newPlayer('Анна'), code = await anna.createRoom();
  await anna.page.getByRole('button', { name: 'Отправить приглашение' }).click();
  const [url] = await anna.page.evaluate(() => (window as any).__shared as string[]);
  expect(new URL(url).searchParams.get('url')).toBe(`https://t.me/test_bot/play?startapp=r_${code}`);
});

test('верный ответ открывает картинку обоим и передаёт ход', async ({ pair }) => {
  const { anna, boris } = await pair();
  const word = answer((await anna.state()).s.set[2]);
  await anna.guess(2);
  await expect(boris.log).toContainText(`Анна угадывает: ${word}!`);
  await boris.expectMyTurn(); await anna.expectFriendsTurn();
  await expect(boris.page.locator('.tile.solved')).toHaveCount(1);
  await expect(anna.page.locator('.tile.solved')).toHaveCount(1);
});

test('ошибка отнимает общее сердечко, друг видит неверный ответ', async ({ pair }) => {
  const { anna, boris } = await pair();
  await anna.guess(0, 'котопёс');
  await expect(boris.log).toContainText('Анна ошибается на картинке 1: «котопес»');
  await expect(boris.hearts).toHaveAttribute('aria-label', 'Осталось ошибок: 3');
  await expect(anna.hearts).toHaveAttribute('aria-label', 'Осталось ошибок: 3');
});

test('подсказка общая: видна обоим и не передаёт ход', async ({ pair }) => {
  const { anna, boris } = await pair();
  await anna.tile(1).click();
  await anna.page.locator('#hb').click();
  await expect(anna.page.locator('#hint')).toContainText('Первое слово');
  await boris.tile(1).click();
  await expect(boris.page.locator('#hint')).toContainText('Первое слово');
  await anna.expectMyTurn();
  expect((await boris.state()).s.hints).toBe(2);
});

test('двойное нажатие на подсказку тратит только одну', async ({ pair }) => {
  const { anna } = await pair();
  await anna.tile(1).click();
  await anna.page.locator('#hb').evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  await expect(anna.page.locator('#hb')).toContainText('Подсказка (2)');
  await expect.poll(() => anna.sent('hint')).toBe(1);
  expect((await anna.state()).s.h[1]).toBe(1);
});

test('пас передаёт ход, двойной пас не возвращает его обратно', async ({ pair }) => {
  const { anna, boris } = await pair();
  await anna.page.locator('#ps').evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  await boris.expectMyTurn(); await anna.expectFriendsTurn();
  await expect(boris.log).toContainText('Анна пасует.');
});

test('двое закрывают весь набор и начинают новый, первым ходит другой', async ({ pair }) => {
  const { anna, boris } = await pair();
  for (let k = 0; k < 8; k++) await (k % 2 ? boris : anna).guess(k);
  for (const p of [anna, boris]) await expect(p.page.getByRole('heading', { name: 'Набор закрыт!' })).toBeVisible();
  const before = (await anna.state()).s.set;
  // оба жмут одновременно: набор должен смениться один раз
  await Promise.all([anna, boris].map(p => p.page.locator('#ag').click({ timeout: 3000 }).catch(() => {})));
  await boris.expectMyTurn(); await anna.expectFriendsTurn();
  const [a, b] = [await anna.state(), await boris.state()];
  expect(a.s.set).toEqual(b.s.set);
  expect(a.s.set).not.toEqual(before);
  expect(a.s.lives).toBe(4);
});

test('после четвёртой ошибки оба видят проигрыш и неугаданные слова', async ({ pair }) => {
  const { anna, boris } = await pair();
  for (let i = 0; i < 4; i++) await (i % 2 ? boris : anna).guess(0, 'мимо');
  const { s } = await anna.state();
  for (const p of [anna, boris]) {
    await expect(p.page.getByRole('heading', { name: 'Сердечки кончились' })).toBeVisible();
    await expect(p.page.locator('.end')).toContainText(answer(s.set[7]));
  }
});

test('ответ, набранный в чужой ход, не стирается и отправляется в свой', async ({ pair }) => {
  const { anna, boris } = await pair();
  await boris.tile(3).click();
  await boris.page.locator('#in').fill(answer((await boris.state()).s.set[3]));
  await anna.guess(0);
  await boris.expectMyTurn();
  await boris.page.locator('#go').click();
  await expect(boris.page.locator('#pb')).toContainText('Верно!');
  await anna.expectMyTurn();
});

test('«Назад» в Telegram: с картинки к набору, с набора в меню', async ({ pair }) => {
  const { anna } = await pair();
  const back = () => anna.page.evaluate(() => (window as any).__back());
  await anna.tile(1).click();
  await back();
  await expect(anna.page.locator('.grid')).toBeVisible();
  await anna.expectMyTurn();
  await anna.tile(0).click();
  await anna.page.locator('#in').fill('мимо');
  await anna.page.locator('#go').click();
  await expect(anna.page.locator('#pb')).toContainText('Мимо');
  await back();
  await anna.expectFriendsTurn();
  await back();
  await expect(anna.page.locator('#m2')).toContainText('Есть начатая онлайн-игра');
});
