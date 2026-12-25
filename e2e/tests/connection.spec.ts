import { test, expect } from '../support/fixtures.ts';
import { GAME } from '../support/env.ts';
import type { User } from '../support/telegram.ts';

const botMessages = async (request: any, user: User) =>
  ((await (await request.get(`${GAME}/tg-calls`)).json()) as any[]).filter(c => c.method === 'sendMessage' && c.body.chat_id === user.id);

test('после обрыва связи игра сама возвращается и помнит ход', async ({ pair }) => {
  const { anna, boris } = await pair();
  await anna.guess(0);
  await boris.expectMyTurn();
  await boris.dropConnection();
  await expect(boris.turnBar).toContainText('Нет связи');
  await expect(boris.turnBar).toContainText('Подсказок');
  await boris.guess(1);
  await anna.expectMyTurn();
});

test('перезагрузка страницы возвращает в ту же игру через раздел «Вдвоём»', async ({ pair }) => {
  const { anna, boris, code } = await pair();
  await anna.guess(0);
  await anna.launch();
  await expect(anna.page.locator('#m2')).toContainText('Есть начатая онлайн-игра');
  await anna.page.locator('#m2').click();
  await anna.page.getByRole('button', { name: 'Вернуться в онлайн-игру' }).click();
  await anna.expectFriendsTurn();
  await expect(anna.page.locator('.tile.solved')).toHaveCount(1);
  expect(await anna.roomCode()).toBe(code);
  await boris.guess(1);
  await anna.expectMyTurn();
});

test('друг видит, что второй игрок свернул игру, и когда он вернулся', async ({ pair }) => {
  const { anna, boris } = await pair();
  await anna.guess(0);
  await expect(anna.turnBar).toContainText('Выбирает картинку');
  await boris.setHidden(true);
  await expect(anna.turnBar).toContainText('Сейчас не в игре');
  await boris.setHidden(false);
  await expect(anna.turnBar).toContainText('Выбирает картинку');
  await boris.expectMyTurn();
});

test('бот зовёт на ход того, кто закрыл игру до чужого хода', async ({ pair, request }) => {
  test.slow();
  const { anna, boris, code } = await pair();
  await boris.setHidden(true);
  await expect.poll(async () => (await anna.state()).online[1]).toBe(false);
  await anna.guess(0);
  await expect.poll(async () => (await botMessages(request, boris.user)).length, { timeout: 45_000 }).toBe(1);
  const [{ body }] = await botMessages(request, boris.user);
  expect(body.text).toContain('Анна ждёт в «Склейке»: твой ход!');
  expect(body.reply_markup.inline_keyboard[0][0].url).toContain(`startapp=r_${code}`);
});

test('бот молчит, если игрок вернулся раньше, чем через полминуты', async ({ pair, request }) => {
  test.slow();
  const { anna, boris } = await pair();
  await boris.setHidden(true);
  await expect.poll(async () => (await anna.state()).online[1]).toBe(false);
  await anna.guess(0);
  await boris.setHidden(false);
  await boris.expectMyTurn();
  await boris.page.waitForTimeout(33_000);
  expect(await botMessages(request, boris.user)).toEqual([]);
});

test('игру можно сворачивать и разворачивать сколько угодно раз', async ({ pair }) => {
  const { anna, boris } = await pair();
  for (let i = 0; i < 15; i++) {
    await boris.setHidden(true); await expect(anna.turnBar).toContainText('Твой ход');
    await expect.poll(async () => (await anna.state()).online[1]).toBe(false);
    await boris.setHidden(false);
    await expect.poll(async () => (await anna.state()).online[1], { message: `возврат №${i + 1}` }).toBe(true);
  }
  await anna.guess(0);
  await boris.expectMyTurn();
});

test('бот зовёт того, кто закрыл игру в свой ход, один раз за ход', async ({ pair, request }) => {
  test.setTimeout(150_000);
  const { anna, boris } = await pair();
  await anna.setHidden(true);
  await expect.poll(async () => (await botMessages(request, anna.user)).length, { timeout: 45_000 }).toBe(1);
  expect((await botMessages(request, anna.user))[0].body.text).toContain('Борис ждёт в «Склейке»: твой ход!');
  // вернулась, подумала и снова свернула: второй раз не беспокоим
  await anna.setHidden(false);
  await expect.poll(async () => (await boris.state()).online[0]).toBe(true);
  await anna.setHidden(true);
  await boris.page.waitForTimeout(33_000);
  expect(await botMessages(request, anna.user)).toHaveLength(1);
});
