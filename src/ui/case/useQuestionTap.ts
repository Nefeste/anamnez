// Вопрос из списка закрывает лист. В той же точке уже может оказаться
// «Подождать» или другая команда карты. Проверяем только первый следующий
// контакт. Иная точка, прокрутка и ввод без координат не ждут таймера.
import { useEffect, useRef } from 'react';
import { type GestureResponderEvent, Platform, type View } from 'react-native';
import { stepTaps } from '../rounds/stepTaps';

function point(e: GestureResponderEvent) {
  const p = e.nativeEvent;
  return { x: p.pageX, y: p.pageY, at: Platform.OS === 'web' ? e.timeStamp : p.timestamp };
}

export function useQuestionTap() {
  const rootRef = useRef<View>(null);
  const next = useRef<ReturnType<typeof stepTaps> | undefined>(undefined);

  const picked = (e: GestureResponderEvent) => {
    const accept = stepTaps();
    accept(point(e));
    next.current = accept;
  };

  // В браузере Pressable запускает действие по click. Слушаем только эту
  // карту, не всю страницу. Нажатие с клавиатуры оставляем доступным.
  useEffect(() => {
    const node = rootRef.current;
    if (Platform.OS !== 'web' || !(node instanceof HTMLElement)) return;
    const el: HTMLElement = node;
    const check = (e: MouseEvent) => {
      const accept = next.current;
      if (!accept) return;
      next.current = undefined;
      if (!e.detail || accept({ x: e.pageX, y: e.pageY, at: e.timeStamp })) return;
      e.preventDefault();
      e.stopPropagation();
    };
    el.addEventListener('click', check, true);
    return () => el.removeEventListener('click', check, true);
  }, []);

  const capture = (e: GestureResponderEvent) => {
    const accept = next.current;
    if (!accept) return false;
    next.current = undefined;
    return !accept(point(e));
  };
  return { rootRef, picked, capture: Platform.OS === 'web' ? undefined : capture };
}
