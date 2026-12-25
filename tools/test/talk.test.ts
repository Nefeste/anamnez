// «Спросить» беседой (spec 2026-10-patient-card, 0.6.0): у каждого расспроса базы — вопрос врача живой речью, лишних
// нет. Порядок ответов по теме проверяется отдельно в question-topics.test.ts.
import { describe, expect, test } from 'bun:test';
import { db } from '../../src/content';
import { T } from '../../src/i18n';
import { examsByAction, type Line, lifeHistory, withoutRepeats } from '../../src/state/caseView';
import { comparisonReply, joinSaid, NO_SAID, replyOf } from '../../src/ui/case/reply';

const asks = Object.values(db.exams).filter(e => e.kind === 'ask').map(e => e.id).sort();
const line = (text: string, shown: boolean): Line => ({ f: `hx.${text}`, shown, exam: 'exam.ask_onset', text });

describe('беседа', () => {
  test('у плотного ответа сначала видны все находки, после раскрытия ни один ответ не теряется', () => {
    const yes = [line('а', true), line('б', true), line('в', true)];
    const no = [line('г', false), line('д', false), line('е', false), line('ж', false)];
    expect(replyOf([...no, ...yes], false)).toEqual({ said: yes, more: 4 });
    expect(replyOf([...no, ...yes], true)).toEqual({ said: [...yes, ...no], more: 0 });
    expect(replyOf([...yes, ...no.slice(1)], false).more).toBe(0);
  });

  test('короткий ответ о боли в груди сохраняет давность приступов и боль в покое вместе с доводом из сравнения', () => {
    const exam = 'exam.ask_chest_pain';
    const lines: Line[] = db.exams[exam].checks.flatMap(({ f }) => {
      const text = db.findings[f]?.texts.absent?.[0]?.ru;
      return text ? [{ f, exam, text, shown: false }] : [];
    });
    const keys = ['sym.chest_pain_pressing', 'hx.angina_progressive'];
    for (const selected of [[], ['sym.sweating']]) {
      const { said, more, extra } = comparisonReply(lines, selected[0]);
      expect(said).toEqual(replyOf(lines, false).said);
      const answer = extra ? [...said, extra] : said;
      expect(answer.map(l => l.f)).toEqual(expect.arrayContaining([...keys, ...selected]));
      expect(said.length).toBe(NO_SAID);
      expect(more).toBe(lines.length - said.length);
    }
    expect(replyOf(lines, true).said).toEqual(lines);
  });

  test('у каждого расспроса базы — вопрос врача, лишних нет', () => {
    expect(Object.keys(T.spikes.talk.questions).sort()).toEqual(asks);
    for (const [id, q] of Object.entries(T.spikes.talk.questions)) {
      // вопрос — не название расспроса: «Есть аллергия?», а не «Аллергии»
      expect({ id, same: q === db.exams[id].name.ru }).toEqual({ id, same: false });
      expect({ id, q: /^[А-ЯЁ]/.test(q) && !/[.!]$/.test(q) }).toEqual({ id, q: true });
    }
  });

  test('без названных в вопросе признаков сначала идут находки, затем до трёх «нет», раскрытая реплика полная', () => {
    const lines = [line('нет1', false), line('есть1', true), line('нет2', false), line('нет3', false), line('нет4', false), line('есть2', true), line('нет5', false)];
    const short = replyOf(lines, false);
    expect(short.said.map(l => l.text)).toEqual(['есть1', 'есть2', 'нет1', 'нет2', 'нет3']);
    expect(short.more).toBe(2);
    expect(NO_SAID).toBe(3);
    const all = replyOf(lines, true);
    expect(all.said.map(l => l.text)).toEqual(['есть1', 'есть2', 'нет1', 'нет2', 'нет3', 'нет4', 'нет5']);
    expect(all.more).toBe(0);
    expect(replyOf([], false)).toEqual({ said: [], more: 0 });
  });

  test('фразы реплики — одной речью: точка между ними, своя не удваивается', () => {
    expect(joinSaid(['Кашля нет', 'Температура 38', 'Горло болит'])).toEqual(['Кашля нет.', 'Температура 38.', 'Горло болит']);
    expect(joinSaid(['Началось внезапно.', 'Неделю назад'])).toEqual(['Началось внезапно.', 'Неделю назад']);
  });

  // часть 103 (spec 2026-10-publish-ready): в ответе нет «Сон обычный. … Сон обычный, дни не путает»
  test('ответ без повторов: «нет», сказанное другим «нет», — один раз; найденное не трогается', () => {
    const lines = [
      line('Зрачки обычной ширины', false), line('Зрачки обычной ширины, на свет реагируют живо', false), line('Голова не болит', false),
      line('Голова не болит.', false), line('Голова не кружится', false), line('Зрачки обычной ширины', true),
    ];
    expect(withoutRepeats(lines).map(l => [l.text, l.shown])).toEqual([
      ['Зрачки обычной ширины, на свет реагируют живо', false], ['Голова не болит', false], ['Голова не кружится', false],
      ['Зрачки обычной ширины', true],
    ]);
  });

  // часть 103: у признаков одного расспроса «нет» разные
  test('в базе у признаков одного расспроса — разные «нет»', () => {
    for (const id of asks) {
      const said = db.exams[id].checks.flatMap(c => (db.findings[c.f]?.texts.absent ?? []).map(t => t.ru.toLowerCase()));
      expect({ id, dupes: said.filter((x, i) => said.indexOf(x) !== i) }).toEqual({ id, dupes: [] });
    }
  });

  test('вопросы о жизни — после вопросов о жалобах, как в списке расспроса', () => {
    const ask = examsByAction({ sex: 'f', age: 40, complaints: ['sym.fever'] }).ask;
    const firstLife = ask.findIndex(lifeHistory);
    expect(firstLife).toBeGreaterThan(0);
    expect(ask.slice(firstLife).every(lifeHistory)).toBe(true);
    expect(lifeHistory('exam.ask_allergies')).toBe(true);
    expect(lifeHistory('exam.ask_onset')).toBe(false);
  });
});
