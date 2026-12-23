import { useState } from 'react';
import { FindInFilm } from '@/ui/rounds/FindInFilm';
import { Interview } from '@/ui/rounds/Interview';

export default function Briefing() {
  const [number, setNumber] = useState(0);
  const [image, setImage] = useState(false);
  if (image) return <FindInFilm number={number} next={() => { setNumber(n => n + 1); setImage(false); }} />;
  return <Interview number={number} next={() => setImage(true)} />;
}
