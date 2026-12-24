import { type ComponentProps, type ReactNode, createContext, useContext, useState } from 'react';
import { Button } from '@/ui/components';
import { stepTaps } from './stepTaps';

// Один набор кнопок сменяет другой под пальцем, иногда уже в следующей задаче.
// Только кнопки переходов используют общую память касаний. Прокрутка, масштаб и отмена свободны.
const Touch = createContext<ReturnType<typeof stepTaps>>(() => true);

export function RoundControls({ children }: { children: ReactNode }) {
  const [accept] = useState(stepTaps);
  return <Touch.Provider value={accept}>{children}</Touch.Provider>;
}

export function RoundButton({ onPress, ...props }: ComponentProps<typeof Button>) {
  const accept = useContext(Touch);
  return <Button {...props} onPress={e => {
    const p = e?.nativeEvent;
    if (!p || accept({ x: p.pageX, y: p.pageY, at: p.timestamp ?? e.timeStamp })) onPress(e);
  }} />;
}
