import { expect, test } from 'bun:test';
import { db } from '../../src/content';
import { T } from '../../src/i18n';
import { examsByAction, findingInfo } from '../../src/state/caseView';
import { createVisit } from '../../src/state/visit';
import { attemptOf } from '../../src/state/daily';
import { atEndOfPane } from '../../src/ui/position';
import { meaningOf, questionsFor } from '../../src/ui/case/guidance';
import { readyLinks } from '../../src/ui/case/ready';
import { splitReadings } from '../../src/ui/case/splitReadings';

const winter = () => createVisit(3705885060, { season: 'winter', draw: 'exam' });

test('в уведомлении видны те же сведения, что у показателя в карте. Отрицание относится к проверяемому признаку', () => {
  for (const [exam, field, shown] of [
    ['tsh', 'lab.tsh_high', false], ['ft4', 'lab.ft4_high', false],
    ['hba1c', 'lab.hba1c_high', true], ['glucose_lab', 'lab.glucose_high', false],
  ] as const) {
    const v = winter();
    v.act('exam.' + exam);
    expect(readyLinks(v.view())).toHaveLength(0);
    v.waitForResults();
    const snapshot = v.view();
    const result = readyLinks(snapshot)[0]!;
    const { main, more } = splitReadings(result.lines);
    expect(main.length).toBe(1);
    expect(main[0].f).toBe(field);
    expect(main[0].shown).toBe(shown);
    const meaning = meaningOf(main[0]);
    const term = findingInfo(field);
    expect(meaning.verdict).toContain(T.choices.measurement(term.title));
    expect(meaning.verdict.includes('не выявлен')).toBe(!shown);
    expect(meaning.notes).toEqual(term.text.map(T.choices.measurement));
    expect(meaning.notes[0]).toBe(T.choices.measurement(db.findings[field].texts.hint!.ru));
    expect(meaningOf({ ...main[0], shown: !shown }).notes).toEqual(meaning.notes);
    expect(more.length).toBe(exam === 'glucose_lab' ? 2 : 0);
    expect(v.view()).toBe(snapshot);
    expect(snapshot.decision).toBeUndefined();
  }
});

test('в отчёте из нескольких строк у каждой остаётся её собственная справка', () => {
  const v = winter();
  v.act('exam.cbc');
  v.waitForResults();
  const { main } = splitReadings(readyLinks(v.view())[0]!.lines);
  const terms = main.map(meaningOf);
  expect(terms.length).toBeGreaterThan(2);
  expect(terms[0].notes[0]).toContain('белые клетки крови');
  expect(terms[1].notes[0]).toContain('переносит кислород');
  expect(terms[1].notes).not.toContain(terms[0].notes[0]);
});

test('поиск не задаёт вопрос, не предлагает уже заданное и не тратит время до выбора', () => {
  const v = winter();
  for (const e of ['ask_onset', 'ask_abdomen', 'general_exam', 'tsh', 'ft4']) v.act('exam.' + e);
  const before = v.view();
  const ids = examsByAction(before.portrait).ask;
  const found = questionsFor(before, ids, '  ЖАЖ  ');
  expect(found.map(q => q.id)).toEqual(['exam.ask_general']);
  expect(found[0].min).toBe(2);
  expect(found[0].title).toBe(T.spikes.talk.questions['exam.ask_general']);
  expect(questionsFor(before, ['exam.ask_onset'], '')).toHaveLength(0);
  expect(questionsFor(before, ids, 'яяяяяяя')).toHaveLength(0);
  expect(questionsFor(before, [], '')).toHaveLength(0);
  const limited = { ...before, unavailable: { 'exam.ask_general': 'закрыто' }, minutes: { 'exam.ask_general': 5 } };
  expect(questionsFor(limited, ids, 'вес жаж')[0]).toMatchObject({ why: 'закрыто', min: 5 });
  expect(v.view()).toBe(before);
  expect(before.waitMinutes).toBe(115);
  v.act(found[0].id); v.act(found[0].id);
  const after = v.view();
  expect(after.minutesSpent - before.minutesSpent).toBe(2);
  expect(after.money).toBe(before.money);
  expect(after.waitMinutes).toBe(113);
  expect(after.pending).toEqual(before.pending);
  expect(questionsFor(after, ids, 'жаж')).toHaveLength(0);
});

test('итог приёма и лечение — разные буквы. Сводка не изменяет баллы и не должна запускать новую попытку', () => {
  const visit = winter();
  for (const k of ['ask_onset', 'ask_abdomen', 'tsh', 'ft4', 'ask_general']) visit.act('exam.' + k);
  visit.waitForResults(); visit.waitForResults();
  visit.chooseDiagnosis('cond.anemia_iron'); visit.toggleTreatment('tx.iron_oral'); visit.finish();
  const closed = visit.view();
  expect(attemptOf(closed)).toMatchObject({ overall: 'C', treatment: 'D', verdict: 'wrong' });
  expect(visit.view()).toBe(closed);
  const other = winter();
  for (const k of ['hba1c', 'ask_general', 'ask_urinary']) other.act('exam.' + k);
  other.waitForResults(); other.chooseDiagnosis('cond.diabetes2_new');
  other.toggleTreatment('tx.lifestyle'); other.toggleTreatment('tx.metformin'); other.finish();
  expect(attemptOf(other.view())).toMatchObject({ overall: 'A', treatment: 'A', confidence: 75, minutes: 95, money: 500 });
  expect(attemptOf(closed)?.overall).toBe('C');
}, 30000);

test('при возврате с бланка конец реплики остаётся виден, вручную выбранное место не меняется', () => {
  expect(atEndOfPane(88, 260, 348)).toBe(true);
  expect(atEndOfPane(87.5, 260, 348)).toBe(true);
  expect(atEndOfPane(0, 260, 211)).toBe(true);
  expect(atEndOfPane(31, 260, 348)).toBe(false);
  expect(atEndOfPane(0, 0, 0)).toBe(false);
});

test('у результата в короткой строке не отделяется единица измерения', () => {
  expect(T.choices.measurement('92 фл')).toBe('92\u00a0фл');
  expect(T.choices.measurement('4,7 ×10⁹/л')).toBe('4,7\u00a0×10⁹/\u2060л');
  expect(T.choices.measurement('11,4 пмоль/л')).toBe('11,4\u00a0пмоль/л');
});
