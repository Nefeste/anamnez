// «Случай дня» · итог и разбор (общий экран src/ui/case); внизу — к списку дней.
import { DayRoute } from '@/ui/case/DayRoute';
import { useDaily } from '@/state/daily';
import { OutcomeScreen } from '@/ui/case/OutcomeScreen';
import { useDailyBack } from '@/ui/case/daily';

export default function DailyOutcome() {
  return <DayRoute page="outcome"><Content /></DayRoute>;
}

function Content() {
  const back = useDailyBack();
  return <OutcomeScreen daily view={useDaily()} next={back} back={back} />;
}
