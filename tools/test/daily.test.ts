// «Случай дня» (spec 2026-09-campaign, часть 14): те же дата и база — тот же пациент, другая дата
// или база — другой; последние 30 дней, сегодня первым; засчитывается первая попытка, повтор
// ничего не меняет и говорит, чем засчитана первая; «семь случаев дня» — любые семь. С 0.6.3 — начатый
// приём не теряется: «Назад», другой день, перезапуск — и снова с того же места.
import { beforeEach, describe, expect, test } from 'bun:test';
import { db } from '../../src/content';
import {
  DAILY_SCHEMA_VERSION, DAILY_SLOT, dayForVisit, ensureDailyLoaded, dailyDays, dailyMenuHint, dailyPlay, dailyRows, dailySaved, dailySeed, dailyStarted, dailyView, dailyVisit, dayOf,
  forgetDaily, loadDaily, openDaily, sanitizeDaily, seasonOfDay, setDailyStore, subscribeDailyStarted,
} from '../../src/state/daily';
import { achievementsBy, DAILY_KEEP, dailyKey, forgetProfile, loadProfile, PROFILE_SLOT, profile, profileSaved, recordDaily, sanitizeProfile, setProfileStore } from '../../src/state/profile';
import { playedDays } from '../../src/state/profileView';
import { memoryStore, saveSlot } from '../../src/state/saves';

let store = memoryStore();
beforeEach(() => {
  store = memoryStore();
  setProfileStore(store);
  setDailyStore(store);
  forgetProfile();
  forgetDaily();
});

/** Сыграть открытый день: один вопрос, первая гипотеза «Похоже на», домой. */
function play(dx?: string) {
  dailyVisit.act('exam.ask_complaints');
  dailyVisit.chooseDiagnosis(dx ?? dailyView().hints[0].id);
  dailyVisit.finish();
}

describe('случай дня: пациент', () => {
  test('те же дата и база — тот же пациент; другая дата или база — другой', () => {
    expect(dailySeed('2026-09-28', 14)).toBe(dailySeed('2026-09-28', 14));
    expect(dailySeed('2026-09-28', 14)).not.toBe(dailySeed('2026-09-27', 14));
    expect(dailySeed('2026-09-28', 14)).not.toBe(dailySeed('2026-09-28', 13));
    openDaily('2026-09-28');
    const first = dailyView();
    openDaily('2026-09-27');
    const other = dailyView();
    openDaily('2026-09-28');
    const again = dailyView();
    expect([again.title, again.complaints]).toEqual([first.title, first.complaints]);
    expect([other.title, other.complaints]).not.toEqual([first.title, first.complaints]);
  });

  test('последние 30 дней — сегодня первым, через границу месяца; время года — по месяцу', () => {
    const days = dailyDays(new Date(2026, 2, 1));
    expect(days.length).toBe(30);
    expect(days.slice(0, 3)).toEqual(['2026-03-01', '2026-02-28', '2026-02-27']);
    expect(dayOf(new Date(2026, 8, 5))).toBe('2026-09-05');
    expect([seasonOfDay('2026-01-10'), seasonOfDay('2026-04-10'), seasonOfDay('2026-07-10'), seasonOfDay('2026-10-10')]).toEqual(['winter', 'spring', 'summer', 'autumn']);
  });
});

describe('случай дня: первая попытка', () => {
  test('засчитывается первая; повтор — тот же пациент, запись прежняя, на итоге — чем засчитана первая', async () => {
    await loadProfile();
    openDaily('2026-09-28');
    play();
    const rec = profile().daily['2026-09-28'];
    expect(rec).toMatchObject({ base: db.contentVersion, verdict: dailyView().decision!.verdict, grade: dailyView().decision!.overall });
    expect(dailyView().firstTry).toBeUndefined();
    expect(profile().stats.cases).toBe(0);
    expect(profile().archive).toEqual([]);
    expect(profile().achievements.daily).toBe(1);
    expect(playedDays(profile())).toBe(1);
    const today = dailyRows(profile().daily, new Date(2026, 8, 28))[0];
    expect([today.title, today.played, today.hint.startsWith('Сыгран: ')]).toEqual(['Сегодня', true, true]);
    openDaily('2026-09-28');
    expect(dailyView().decision).toBeUndefined();
    play('cond.appendicitis');
    expect(profile().daily['2026-09-28']).toEqual(rec);
    expect(dailyView().firstTry).toBe(`Засчитана первая попытка: ${rec.grade}, ${{ correct: 'верно', partly: 'почти', wrong: 'неверно' }[rec.verdict]}.`);
    await profileSaved();
    forgetProfile();
    await loadProfile();
    expect(profile().daily['2026-09-28']).toEqual(rec);
    expect(profile().stats.cases).toBe(0);
    expect(profile().archive).toEqual([]);
    expect(profile().achievements.daily).toBe(1);
  });

  test('«семь случаев дня» — любые семь, не подряд; строка — на итоге седьмого', async () => {
    await loadProfile();
    const days = ['2026-09-28', '2026-09-26', '2026-09-20', '2026-09-15', '2026-09-11', '2026-09-05', '2026-09-01'];
    for (const d of days.slice(0, 6)) {
      openDaily(d);
      play();
      // часть 103: не принёс достижений — поля нет, на итоге нет пустой рамки
      expect(dailyView().achievements).not.toEqual([]);
    }
    expect(dailyView().achievements).toBeUndefined();
    expect(profile().achievements.got['ach.daily_7']).toBeUndefined();
    openDaily(days[6]);
    play();
    expect(achievementsBy(dailyKey(days[6]))).toEqual(['ach.daily_7']);
    expect(dailyView().achievements).toEqual(['Семь случаев дня']);
    expect(profile().achievements.daily).toBe(7);
  });

  test('сыгранный с другой базой — в списке с её номером; хранятся последние дни; испорченное — пустым', async () => {
    await saveSlot(store, PROFILE_SLOT, { stats: {}, seen: {}, archive: [], daily: {
      '2026-09-27': { verdict: 'correct', grade: 'A', base: 3, at: 'x' },
      '2026-09-26': { verdict: 'почти', grade: 'A', base: 3, at: 'x' },
      'вчера': { verdict: 'correct', grade: 'A', base: 3, at: 'x' },
    } }, 1, 'x');
    await loadProfile();
    expect(Object.keys(profile().daily)).toEqual(['2026-09-27']);
    expect(playedDays(profile())).toBe(1);
    expect(dailyRows(profile().daily, new Date(2026, 8, 28))[1].hint).toBe('Сыгран: A · верно · база 3');
    for (let i = 0; i < DAILY_KEEP + 5; i++) recordDaily(dayOf(new Date(2026, 5, 1 + i)), { verdict: 'wrong', grade: 'D', base: 14 });
    expect(Object.keys(profile().daily).length).toBe(DAILY_KEEP);
    expect(playedDays(profile())).toBeGreaterThan(DAILY_KEEP);
    expect(sanitizeProfile({ daily: 'мусор' }).daily).toEqual({});
  });
});

describe('случай дня: начатый приём (0.6.3)', () => {
  /** Что видно на приёме: часы, сделанное, пришедшие результаты, черновик решения. */
  const where = () => {
    const v = dailyView();
    return { clock: v.clock, done: v.done, groups: v.groups.map(g => [g.exam, g.lines.map(l => l.text)]), draft: v.draft };
  };

  test('«Назад» и другой день — и снова в тот же день: тот же пациент с того же места; в списке — «начат»', async () => {
    await loadProfile();
    openDaily('2026-09-28');
    const fresh = where();
    dailyPlay.act('exam.ask_complaints');
    dailyPlay.act('exam.lung_auscultation');
    dailyPlay.toggleHypothesis(dailyView().hints[0].id);
    const there = where();
    expect(there.done).toEqual(['exam.ask_complaints', 'exam.lung_auscultation']);
    expect(dailyRows(profile().daily, new Date(2026, 8, 28))[0].hint).toBe('начат — продолжить с того же места');
    openDaily('2026-09-27');
    expect(where().done).toEqual([]);
    openDaily('2026-09-28');
    expect(where()).toEqual(there);
    expect(where()).not.toEqual(fresh);
  });

  test('подпись в главном меню (0.6.5): что это, сегодня начат, сегодня сыгран — с оценкой', async () => {
    await loadProfile();
    const today = new Date(2026, 8, 28);
    expect(dailyMenuHint(profile().daily, today)).toBe('один пациент в день, одинаковый у всех');
    openDaily('2026-09-28');
    dailyPlay.act('exam.ask_complaints');
    expect(dailyMenuHint(profile().daily, today)).toBe('сегодня начат — продолжить с того же места');
    // начат вчерашний — сегодняшний не начат
    expect(dailyMenuHint(profile().daily, new Date(2026, 8, 29))).toBe('один пациент в день, одинаковый у всех');
    dailyPlay.chooseDiagnosis(dailyView().hints[0].id);
    dailyPlay.finish();
    expect(dailyMenuHint(profile().daily, today)).toMatch(/^сегодня сыгран: [A-D]$/);
  });

  test('список дней узнаёт о начатом по своему сигналу — когда шаг уже записан', async () => {
    await loadProfile();
    openDaily('2026-09-28');
    const seen: string[][] = [];
    const off = subscribeDailyStarted(() => seen.push(Object.keys(dailyStarted())));
    dailyPlay.act('exam.ask_complaints');
    off();
    // сигнал приёма приходит раньше записи шага: по нему список видел бы ещё пустые начатые
    expect(seen).toEqual([['2026-09-28']]);
  });

  test('закончен — уходит из начатых: повтор заново, в списке — «Сыгран»', async () => {
    await loadProfile();
    openDaily('2026-09-28');
    dailyPlay.act('exam.ask_complaints');
    dailyPlay.chooseDiagnosis(dailyView().hints[0].id);
    dailyPlay.finish();
    expect(dailyView().decision).toBeDefined();
    expect(dailyStarted()['2026-09-28']).toBeUndefined();
    openDaily('2026-09-28');
    expect([dailyView().decision, where().done]).toEqual([undefined, []]);
    expect(dailyRows(profile().daily, new Date(2026, 8, 28))[0].hint.startsWith('Сыгран: ')).toBe(true);
  });

  test('после перезапуска игры — с того же места; начатый на другой базе — заново; испорченное — отбрасывается', async () => {
    await loadProfile();
    openDaily('2026-09-28');
    dailyPlay.act('exam.ask_complaints');
    dailyPlay.act('exam.cbc');
    dailyPlay.waitForResults();
    const there = where();
    await dailySaved();
    forgetDaily();
    openDaily('2026-09-28');
    expect(where().done).toEqual([]);
    await loadDaily(new Date(2026, 8, 28));
    openDaily('2026-09-28');
    expect(where()).toEqual(there);
    // база сменилась (обновили игру) — приём начинается заново, запись о начатом уходит
    await saveSlot(store, DAILY_SLOT, { '2026-09-28': { base: db.contentVersion - 1, steps: [{ act: 'exam.ask_complaints' }] } }, DAILY_SCHEMA_VERSION, 'x');
    forgetDaily();
    await loadDaily(new Date(2026, 8, 28));
    openDaily('2026-09-28');
    expect(where().done).toEqual([]);
    expect(dailyStarted()['2026-09-28']).toBeUndefined();
    // старше 30 дней не хранится; испорченные дни и шаги — без них
    expect(sanitizeDaily({
      '2026-09-28': { base: 3, steps: [{ act: 'exam.cbc' }, { wait: true }, { setting: 'home' }] },
      '2026-09-27': { base: 3, steps: [{ act: 1 }] },
      'вчера': { base: 3, steps: [] },
      '2026-09-26': { base: 'три', steps: [] },
    })).toEqual({ '2026-09-28': { base: 3, steps: [{ act: 'exam.cbc' }, { wait: true }, { setting: 'home' }] } });
    expect(sanitizeDaily('мусор')).toEqual({});
    await saveSlot(store, DAILY_SLOT, { '2026-07-01': { base: db.contentVersion, steps: [] } }, DAILY_SCHEMA_VERSION, 'x');
    forgetDaily();
    await loadDaily(new Date(2026, 8, 28));
    expect(dailyStarted()).toEqual({});
  });
});

test('адрес дня принимает только реальную дату из списка, в том числе на границе года', () => {
  const today = new Date(2027, 0, 1);
  expect(dayForVisit('2027-01-01', today)).toBe(true);
  expect(dayForVisit('2026-12-03', today)).toBe(true);
  for (const d of [undefined, ['2027-01-01'], '2026-12-02', '2026-12-33', '2027-01-02', '2026-12-31/']) {
    expect(dayForVisit(d, today)).toBe(false);
  }
});

test('повтор дня сохраняет признанную оценку и помечает незаконченный повтор даже после загрузки', async () => {
  const today = new Date(2026, 11, 24);
  const day = dayOf(today);
  await Promise.all([loadProfile(), ensureDailyLoaded()]);
  openDaily(day);
  play();
  const first = profile().daily[day];
  openDaily(day);
  for (const exam of ['ask_onset', 'ask_complaints', 'hba1c', 'glucose_lab']) dailyPlay.act('exam.' + exam);
  const a = dailyView();
  expect(a.pending.length).toBe(2);
  // Два вопроса (2 + 3 мин) и два забора (5 + 5 мин). Сроки считают от окончания каждого забора.
  expect(a.clock).toBe('08:15');
  expect(a.pending.map(x => x.at)).toEqual(['08:55', '09:40']);
  expect(a.waitMinutes).toBe(40);
  expect(a.money).toBe(650);
  expect(dailyRows(profile().daily, today)[0].hint).toContain('Продолжить повтор');
  expect(dailyMenuHint(profile().daily, today)).toContain(first.grade);
  await dailySaved();
  forgetDaily();
  await loadDaily(today);
  openDaily(day);
  const b = dailyView();
  expect([b.title, b.clock, b.pending, b.money]).toEqual([a.title, a.clock, a.pending, a.money]);
  expect(profile().daily[day]).toEqual(first);
  dailyPlay.waitForResults();
  expect(dailyView().pending.length).toBe(1);
  expect(dailyView().waitMinutes).toBe(45);
  dailyPlay.waitForResults();
  expect(dailyView().pending.length).toBe(0);
}, 45000);

test('сводка сравнивает только прошлое завершение того же дня, не подменяя первый зачёт', async () => {
  await loadProfile();
  const day = '2026-12-24';
  const complete = (steps: string[]) => {
    openDaily(day);
    for (const name of steps) dailyPlay.act('exam.' + name);
    dailyPlay.chooseDiagnosis('cond.diabetes2_new');
    dailyPlay.finish();
    dailyPlay.finish();
    return dailyView();
  };
  const a = complete(['ask_onset', 'ask_complaints']);
  const record = profile().daily[day];
  const b = complete(['ask_complaints']);
  expect(b.previousVisit?.minutes).toBe(a.minutesSpent);
  expect(b.previousVisit?.money).toBe(a.money);
  expect(b.previousVisit?.confidence).toBe(Math.floor(100 * a.decision!.confidence));
  openDaily('2026-12-23');
  dailyPlay.chooseDiagnosis(dailyView().hints[0].id);
  dailyPlay.finish();
  expect(dailyView().previousVisit).toBeUndefined();
  const c = complete(['ask_onset']);
  expect(c.previousVisit?.minutes).toBe(b.minutesSpent);
  expect(profile().daily[day]).toEqual(record);
  forgetDaily();
  const d = complete(['ask_onset']);
  expect(d.previousVisit).toBeUndefined();
  expect(profile().daily[day]).toEqual(record);
}, 60000);
