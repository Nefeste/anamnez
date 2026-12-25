// Число кадров до готовности холста зависит от устройства. Есть только срок
// для показа ошибки. Разрешение ответа даёт успешная проверка рисунка.
interface Schedule {
  frame: (f: () => void) => () => void;
  after: (ms: number, f: () => void) => () => void;
}

const schedule: Schedule = {
  frame(f) {
    const id = requestAnimationFrame(f);
    return () => cancelAnimationFrame(id);
  },
  after(ms, f) {
    const id = setTimeout(f, ms);
    return () => clearTimeout(id);
  },
};

export function waitForPicture(read: () => Promise<boolean>, done: (ready: boolean) => void, plan = schedule) {
  let cancelled = false;
  let retry = 30;
  let stop: (() => void) | undefined;
  const cancel = () => {
    cancelled = true;
    stop?.();
    clearDeadline();
  };
  const finish = (ready: boolean) => {
    if (cancelled) return;
    cancel();
    done(ready);
  };
  const clearDeadline = plan.after(20000, () => finish(false));
  const sample = async () => {
    if (cancelled) return;
    let painted = false;
    try {
      painted = await read();
    } catch {
      // До подключения поверхности Skia отклоняет запрос.
    }
    if (cancelled) return;
    if (painted) stop = plan.frame(() => finish(true));
    else {
      stop = plan.after(retry, () => { stop = plan.frame(sample); });
      retry = Math.min(500, retry * 2);
    }
  };
  stop = plan.frame(sample);
  return cancel;
}
