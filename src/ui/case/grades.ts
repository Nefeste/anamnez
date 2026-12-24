// Объясняем буквы уже закрытого приёма. Уверенность и заметки получены от игры до округления шкалы.
import { T } from '@/i18n';
import type { Decision } from '@/state/caseView';
import { turningPoint } from './turn';

const t = T.spikes.patient;
type Mark = Decision['grades'][number];

export function breakdown(x: Decision): Mark[] {
  const marks = [...x.grades];
  if (x.targets) marks.push({ key: 'targets', label: t.grade.targets, grade: x.targets.grade, notes: x.targets.lines });
  marks.push({ key: 'overall', label: t.grade.overall, grade: x.overall, notes: [] });
  return marks;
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
      // На границе 49,9 % запись «50 %» ошибочно обещала бы B.
      const shown = Math.floor(x.confidence * 100);
      return [
        t.support(x.outOf10, shown), t.supportRule[mark.grade], why.defensibility,
        ...(pivot ? [t.stepImpact(pivot.label, pivot.before, pivot.after)] : []),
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
    case 'overall': return [why.overall, ...(x.verdict === 'wrong' ? [t.wrongCap] : []), t.lenientRule];
    default: return notes;
  }
}
