// «Случай дня» · решение: диагноз, затем лечение и место (общий экран src/ui/case).
import { DayRoute } from '@/ui/case/DayRoute';
import { useDaily } from '@/state/daily';
import { DecisionScreen } from '@/ui/case/DecisionScreen';
import { dailyActions } from '@/ui/case/daily';

export default function DailyDecision() {
  return <DayRoute page="decision"><Content /></DayRoute>;
}

function Content() {
  return <DecisionScreen view={useDaily()} actions={dailyActions} />;
}
