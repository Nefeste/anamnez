import { useState } from 'react';
import { Interview } from '@/ui/rounds/Interview';

export default function Briefing() {
  const [number, setNumber] = useState(0);
  return <Interview key={number} number={number} next={() => setNumber(n => n + 1)} />;
}
