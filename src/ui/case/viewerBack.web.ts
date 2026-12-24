// У веб-модального окна нет своей записи истории. Без неё «Назад» уводит
// со всего приёма. На закрытии снимаем только добавленную здесь запись.
import { useEffect, useRef } from 'react';

let sequence = 0;

export function useViewerBack(visible: boolean, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!visible) return;
    const { history } = window;
    const url = window.location.href;
    const marker = ++sequence;
    let left = false;
    let dismissing = false;
    const off = () => window.removeEventListener('popstate', pop, true);
    const pop = (e: PopStateEvent) => {
      left = true;
      off();
      // Пропускаем переходы по другим адресам к маршрутизатору.
      if (window.location.href !== url) return;
      e.stopImmediatePropagation();
      if (!dismissing) close.current();
    };
    history.pushState({ ...history.state, filmOverlay: marker }, '', url);
    window.addEventListener('popstate', pop, true);
    return () => {
      if (left || history.state?.filmOverlay !== marker || window.location.href !== url) {
        off();
        return;
      }
      dismissing = true;
      history.back();
      window.setTimeout(off, 500);
    };
  }, [visible]);
}
