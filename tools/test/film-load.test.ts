import { expect, test } from 'bun:test';
import { waitForPicture } from '../../src/ui/case/filmLoad';

// Время и порядок обратных вызовов задаёт тест. Реальные рисунки проверяет --film-entry.
function scheduler() {
  let now = 0;
  const tasks = new Map<() => void, number>();
  const after = (ms: number, f: () => void) => {
    tasks.set(f, now + ms);
    return () => { tasks.delete(f); };
  };
  const next = async () => {
    const [fn, time] = [...tasks].sort((a, b) => a[1] - b[1])[0];
    now = time;
    tasks.delete(fn);
    await fn();
  };
  return { after, frame: (f: () => void) => after(16, f), next, tasks };
}

test('долгая подготовка второго снимка не считается провалом по числу кадров', async () => {
  const p = scheduler();
  const log: boolean[] = [];
  let polls = 0;
  waitForPicture(async () => {
    polls++;
    if (polls <= 14) throw Error('нет поверхности');
    return polls > 16;
  }, ready => log.push(ready), p);
  while (polls < 17) {
    await p.next();
    expect(log).toEqual([]);
  }
  await p.next();
  expect(log).toEqual([true]);
  expect(p.tasks.size).toBe(0);
});

test('если открыли другое задание, поздний снимок не открывает ответ', async () => {
  for (const beforePaint of [true, false]) {
    const p = scheduler();
    const log: boolean[] = [];
    let resolve!: (ok: boolean) => void;
    const cancel = waitForPicture(() => new Promise<boolean>(finish => { resolve = finish; }), ok => log.push(ok), p);
    const pending = p.next();
    if (beforePaint) cancel();
    resolve(true);
    await pending;
    if (!beforePaint) cancel();
    expect(log).toEqual([]);
    expect(p.tasks.size).toBe(0);
  }
});

test('зависший холст, повтор и позднее завершение первой попытки дают только один доступ к ответу', async () => {
  const p = scheduler();
  const log: boolean[] = [];
  let resolve!: (ok: boolean) => void;
  waitForPicture(() => new Promise<boolean>(finish => { resolve = finish; }), ok => log.push(ok), p);
  const pending = p.next();
  await p.next();
  expect(log).toEqual([false]);
  waitForPicture(async () => true, ok => log.push(ok), p);
  resolve(true);
  await pending;
  await p.next();
  expect(log).toEqual([false]);
  await p.next();
  expect(log).toEqual([false, true]);
  expect(p.tasks.size).toBe(0);
});
