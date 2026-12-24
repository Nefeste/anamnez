// В браузере у play() есть отклоняемый Promise. Пауза во время загрузки и
// запрет автовоспроизведения не должны превращаться в ошибку экрана.
import { Asset } from 'expo-asset';
import type { Clip } from './mix';

export function openClip(source: number, loop: boolean): Clip {
  const audio = new Audio(Asset.fromModule(source).uri);
  audio.loop = loop;
  let retry = false;
  let ticket = 0;
  const start = () => {
    const n = ++ticket;
    retry = false;
    void audio.play().catch(error => {
      if (n === ticket && loop && error?.name === 'NotAllowedError') retry = true;
    });
  };
  const again = () => { if (retry) start(); };
  if (loop) {
    document.addEventListener('click', again, true);
    document.addEventListener('keydown', again, true);
  }
  return {
    get volume() { return audio.volume; },
    set volume(v) { audio.volume = v; },
    play() {
      if (!loop) audio.currentTime = 0;
      start();
    },
    pause() {
      ticket++;
      retry = false;
      audio.pause();
    },
    release() {
      document.removeEventListener('click', again, true);
      document.removeEventListener('keydown', again, true);
      audio.removeAttribute('src');
      audio.load();
    },
  };
}

export function onAudioGesture(start: () => void): () => void {
  const events = ['pointerup', 'keydown', 'click', 'touchend'];
  const off = () => {
    for (const k of events) document.removeEventListener(k, unlock, true);
  };
  function unlock(event: Event) {
    if (!event.isTrusted) return;
    off();
    start();
  }
  for (const k of events) document.addEventListener(k, unlock, true);
  return off;
}
