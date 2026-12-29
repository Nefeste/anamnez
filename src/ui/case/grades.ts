// Объясняем буквы уже закрытого приёма. Уверенность и заметки получены от игры до округления шкалы.
import { T } from '@/i18n';
import { db } from '@/content';
import { type Decision, displayedConfidence } from '@/state/caseView';
import { biggestSwings } from './changes';
import { turningPoint } from './turn';

const t = T.spikes.patient;
type Mark = Decision['grades'][number];

export function breakdown(x: Decision): Mark[] {
  const marks = [...x.grades];
  if (x.targets) marks.push({ key: 'targets', label: t.grade.targets, grade: x.targets.grade, notes: x.targets.lines });
  marks.push({ key: 'overall', label: t.grade.overall, grade: x.overall, notes: [] });
  return marks;
}

/** Воспроизводим понятные игроку слагаемые по буквам уже закрытого приёма.
 * Порог и результат в движке не меняем. Для старого архива без режима подсчёта
 * и для незавершённого разбора не выдаём приблизительную арифметику за точную. */
export function gradeSum(x: Decision) {
  if (x.fullScoring !== true) return;
  const points = { A: 3, B: 2, C: 1, D: 0 };
  const weighted = new Set(['accuracy', 'treatment', 'safety']);
  const terms = breakdown(x).filter(g => g.key !== 'overall').map(g => ({
    ...g, weight: weighted.has(g.key) ? 2 : 1, value: points[g.grade] * (weighted.has(g.key) ? 2 : 1),
  }));
  const total = terms.reduce((n, g) => n + g.weight, 0);
  const score = terms.reduce((n, g) => n + g.value, 0);
  const cap = x.verdict === 'wrong' || terms.some(g => g.key === 'safety' && g.grade === 'D');
  return { terms, score, max: 3 * total, need: Math.ceil(2.5 * total), cap };
}

/** Два последних изменения показанного процента. Если части журнала нет,
 * не соединяем известные числа стрелкой через пропуск. */
function confidencePath(x: Decision) {
  const path: string[] = [];
  for (const point of x.timeline) {
    const n = point.chosenPct;
    if (n === undefined || !Number.isInteger(n) || n < 0 || n > 100) return;
    const value = T.daily.percent({ confidence: n, underOne: point.chosenSmall });
    if (value !== path.at(-1)) path.push(value);
  }
  const last = T.daily.percent(displayedConfidence(x.confidence));
  if (path.length < 2 || path.at(-1) !== last) return;
  return T.daily.lastChanges(path.slice(-3));
}

/** В шапке те же числа, что в разборе оценки. У старых записей расчёт мог быть другим. */
export function firstScore(x: Decision) {
  const sum = gradeSum(x);
  const support = sum?.terms.find(t => t.key === 'defensibility');
  if (!sum || !support) return;
  const unsafe = sum.terms.some(t => t.key === 'safety' && t.grade === 'D');
  return {
    total: sum.cap ? T.daily.capped(sum.score, sum.max, unsafe) : T.daily.totalPoints(sum.score, sum.max, sum.need),
    support: T.daily.reasonPoints(support.value),
    trail: !sum.cap && x.diagnosis && x.verdict === 'correct' && x.overall < support.grade
      ? confidencePath(x) : undefined,
  };
}

export function gradeDetails(x: Decision, mark: Mark): string[] {
  const why = t.whyGrade;
  const notes = mark.notes;
  switch (mark.key) {
    case 'accuracy':
      return [why.accuracy, t.truth(x.truthName), x.verdict === 'wrong' ? t.tryAlternative : x.verdict === 'partly' ? t.partly : t.correct];
    case 'defensibility': {
      if (!x.diagnosis) return [t.noDiagnosis, ...notes];
      const pivot = turningPoint(x.timeline, true);
      const confirm = db.conditions[x.diagnosis]?.confirm;
      // На границе 49,9 % запись «50 %» ошибочно обещала бы B.
      const shown = Math.floor(x.confidence * 100);
      return [
        t.support(x.outOf10, shown, x.confidence > 0 && shown === 0), t.supportRule[mark.grade],
        ...biggestSwings(x.timeline, confirm === 'clinical' ? [] : confirm).map(step => t.changedBy(step.label, step.before, step.after, step.beforeSmall, step.afterSmall)),
        why.defensibility,
        ...(pivot && pivot.before && pivot.after ? [t.stepImpact(pivot.label, pivot.before, pivot.after)] : []),
        t.evidenceRule,
        ...(!x.referenceSolved ? [t.notCertain] : []),
        ...(mark.grade !== 'A' ? [x.verdict === 'wrong' ? t.tryAlternative : t.tryComparison] : []),
        ...notes,
      ];
    }
    case 'thrift': return [why.thrift, ...notes]; // запасной вариант для несовместимого архивного расчёта
    case 'treatment': return [
      why.treatment, ...notes, ...(x.plan.length ? x.plan.map(p => `${p.name} — ${p.role}`) : [t.noTreatment]),
      ...(x.courseNote ? [x.courseNote] : []),
    ];
    case 'setting': return [why.setting, x.settingName, ...notes];
    case 'safety': return [why.safety, ...notes];
    case 'targets': return [why.targets, ...notes];
    case 'overall': {
      const sum = gradeSum(x);
      return [
        ...(sum ? [t.scoreTotal(sum.score, sum.max, sum.cap, sum.need)] : []),
        why.overall,
        ...(x.verdict === 'wrong' && !x.lenient ? [t.wrongCap] : []),
        ...(x.lenient ? [t.lenientRule] : []),
        ...(sum ? [t.letterWeights, ...sum.terms.map(g => t.scorePart(g.label, g.grade, g.value, g.weight))] : []),
      ];
    }
    default: return notes;
  }
}
