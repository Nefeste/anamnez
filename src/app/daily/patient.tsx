// «Случай дня» · приём: общая карта пациента (src/ui/case) над приёмом одного пациента.
import { DayRoute } from '@/ui/case/DayRoute';
import { useDaily, useDailySerial } from '@/state/daily';
import { PatientCard } from '@/ui/case/PatientCard';
import { dailyActions } from '@/ui/case/daily';

export default function DailyPatient() {
  return <DayRoute page="patient"><Content /></DayRoute>;
}

function Content() {
  return <PatientCard key={useDailySerial()} view={useDaily()} actions={dailyActions} />;
}
