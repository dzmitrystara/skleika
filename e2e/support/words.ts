import { readFileSync } from 'node:fs';

type Word = { a: string; w: [string, string]; o: string };
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
export const WORDS: Word[] = JSON.parse(/^const W=(\[.*\]);$/m.exec(html)![1]);
/** Ответ по номеру картинки (нумерация с единицы, как в игре) */
export const answer = (num: number) => WORDS[num - 1].a;
export const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
