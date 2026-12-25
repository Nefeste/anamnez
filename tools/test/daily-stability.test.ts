import { expect, test } from 'bun:test';
import { db } from '../../src/content';
import {
  DAILY_PICK, DAILY_SLOT, dailyCaseSeed, dailyPlay, dailySaved, dailyStarted, dailyView, forgetDaily,
  loadDaily, openDaily, setDailyStore,
} from '../../src/state/daily';
import { forgetProfile, loadProfile, profile, setProfileStore } from '../../src/state/profile';
import { memoryStore, saveSlot } from '../../src/state/saves';
import { createVisit } from '../../src/state/visit';

const date = '2026-12-24';
const today = new Date(2026, 11, 24);
const talk = ['ask_onset', 'ask_complaints', 'ask_general', 'ask_back'];
const lab = ['hba1c', 'glucose_lab', 'glucometer'];

async function clean() {
  const store = memoryStore();
  setProfileStore(store); setDailyStore(store); forgetProfile(); forgetDaily();
  await loadProfile();
  return store;
}
const rows = () => Object.fromEntries(dailyView().groups.map(g => [g.exam, [g.lines, g.conflict, g.paired]]));
function act(names: string[]) { for (const n of names) dailyPlay.act('exam.' + n); }
function finish() {
  while (dailyView().pending.length > 0) dailyPlay.waitForResults();
  dailyPlay.chooseDiagnosis('cond.diabetes2_new');
  dailyPlay.finish();
}

test('тот же день. Анализы до и после вопросов, другая очерёдность и перезапуск не меняют факты', async () => {
  await clean();
  openDaily(date);
  act([...talk, ...lab]); finish();
  const first = rows();
  const grade = profile().daily[date];
  const title = dailyView().title;
  openDaily(date);
  act(lab);
  act(talk);
  await dailySaved();
  forgetDaily();
  await loadDaily(today);
  openDaily(date);
  finish();
  expect(rows()).toEqual(first);
  expect(profile().daily[date]).toEqual(grade);
  expect(dailyView().title).toBe(title);
  openDaily(date);
  act([...lab, ...talk].reverse()); finish();
  expect(rows()).toEqual(first);
  expect(profile().daily[date]).toEqual(grade);
  expect(dailyView().firstTry).toBeDefined();
}, 60000);

test('незаконченный день 1.1.15 продолжает тот же приём с прежними наблюдениями до самого конца', async () => {
  const store = await clean();
  const prior = ['hba1c', 'ask_general', 'ask_onset', 'ask_complaints'];
  const expected = createVisit(dailyCaseSeed(date), { season: 'winter' });
  for (const n of prior) expected.act('exam.' + n);
  await saveSlot(store, DAILY_SLOT, {
    [date]: { base: db.contentVersion, pick: 1, steps: prior.map(n => ({ act: 'exam.' + n })) },
  }, 1, '2026-12-24T10:00:00Z');
  await loadDaily(today); openDaily(date);
  expect(dailyView().groups).toEqual(expected.view().groups);
  expect(dailyView().pending).toEqual(expected.view().pending);
  act(['ask_abdomen']); expected.act('exam.ask_abdomen');
  await dailySaved();
  expect(dailyStarted()[date].pick).toBe(1);
  forgetDaily(); await loadDaily(today); openDaily(date);
  expect(dailyView().groups).toEqual(expected.view().groups);
  expect(dailyView().clock).toBe(expected.view().clock);
  finish();
  expect(dailyView().legacyDay).toBe(true);
  const recorded = profile().daily[date];
  openDaily(date);
  act(['ask_general']);
  expect(dailyStarted()[date].pick).toBe(DAILY_PICK);
  expect(DAILY_PICK).toBe(2);
  expect(dailyView().legacyDay).toBeUndefined();
  expect(dailyView().previousVisit).toBeUndefined();
  finish();
  expect(profile().daily[date]).toEqual(recorded);
}, 60000);
