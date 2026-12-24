import { expect, test } from 'bun:test';
import { db } from '../../src/content';
import { T } from '../../src/i18n';
import { createVisit } from '../../src/state/visit';
import { byTopic, historyReply, replyOf } from '../../src/ui/case/reply';

test('в истории уточнения добавляются после ответа, обе стороны расхождения остаются рядом', () => {
  const v = createVisit(3705885060, { season: 'winter', draw: 'exam' });
  for (const q of ['onset', 'abdomen', 'complaints', 'chest_pain']) v.act('exam.ask_' + q);
  const g = v.view().groups[0];
  const { said, additional, groups } = historyReply(g.lines);
  expect(said).toEqual(replyOf(g.lines, false).said);
  expect(said[0].text).toContain('Ответы расходятся');
  expect(said[1].text).toContain('при нагрузке нет');
  expect(additional).toHaveLength(6);
  expect(groups).toHaveLength(0);
  const all = [...said, ...additional];
  expect(all.filter(l => l.f === 'sym.chest_pain_exertion').length).toBe(1);
  expect(additional.every(l => !l.shown && !said.includes(l))).toBe(true);
  expect(new Set(all)).toEqual(new Set(g.lines));
});

test('каждое уточнение остаётся ровно в одной теме. Неполная реплика не даёт выдуманных ответов', () => {
  expect(historyReply([])).toEqual({ said: [], additional: [], groups: [] });
  const unknown = { f: 'hx.new_detail', shown: false, text: 'Строка', exam: 'exam.ask_general' };
  expect(byTopic([unknown])).toEqual([{ name: 'other', rows: [unknown] }]);
  for (const exam of Object.keys(T.spikes.talk.questions)) {
    const lines = db.exams[exam].checks.map(({ f }, i) => ({ f, shown: i % 7 === 0, text: f, exam }));
    for (const given of [lines, lines.filter(l => !l.shown), lines.filter(l => l.shown)]) {
      const { said, additional, groups } = historyReply(given);
      expect([...said, ...additional]).toHaveLength(given.length);
      expect(new Set([...said, ...additional])).toEqual(new Set(given));
      expect(additional.every(l => !l.shown)).toBe(true);
      if (additional.length <= 6) {
        expect(groups).toHaveLength(0);
      } else {
        expect(groups.every(g => T.spikes.talk.topics[g.name] && g.rows.length)).toBe(true);
        const visible = groups.flatMap(g => g.rows);
        expect(visible.length).toBe(additional.length);
        expect(new Set(visible)).toEqual(new Set(additional));
      }
    }
  }
});

test('длинный ответ о весе оставляет жажду в начале. Пункты про сон открываются отдельно', () => {
  const v = createVisit(3705885060, { season: 'winter', draw: 'exam' });
  v.act('exam.ask_general');
  const g = v.view().groups[0];
  const { said, additional, groups } = historyReply(g.lines);
  expect(said.slice(0, 3).map(l => l.f)).toEqual(['sym.thirst', 'sym.weight_loss', 'sym.weight_gain']);
  expect(additional.length).toBe(23);
  expect(groups.find(g => g.name === 'sleep')?.rows.some(l => l.f === 'sym.insomnia')).toBe(true);
  expect(T.spikes.talk.moreNo(additional.length)).not.toContain('23');
});
