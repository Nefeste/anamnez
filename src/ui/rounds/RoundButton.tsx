import { type ComponentProps, type ReactNode, createContext, useContext, useState } from 'react';
import { Button, Key } from '@/ui/components';
import { stepTaps } from './stepTaps';

// Один набор кнопок сменяет другой под пальцем, иногда уже в следующей задаче.
// Только кнопки переходов используют общую память касаний. Прокрутка, масштаб и отмена свободны.
const Touch = createContext<ReturnType<typeof stepTaps>>(() => true);

export function RoundControls({ children }: { children: ReactNode }) {
  const [accept] = useState(stepTaps);
  return <Touch.Provider value={accept}>{children}</Touch.Provider>;
}

function useRoundPress(onPress: ComponentProps<typeof Button>['onPress']) {
  const accept = useContext(Touch);
  const handle: typeof onPress = e => {
    const p = e?.nativeEvent;
    if (!p || accept({ x: p.pageX, y: p.pageY, at: p.timestamp ?? e.timeStamp })) onPress(e);
  };
  return handle;
}

export function RoundButton({ onPress, ...props }: ComponentProps<typeof Button>) {
  return <Button {...props} onPress={useRoundPress(onPress)} />;
}

export function RoundKey({ onPress, ...props }: ComponentProps<typeof Key> & Pick<ComponentProps<typeof Button>, 'onPress'>) {
  return <Key {...props} onPress={useRoundPress(onPress)} />;
}
