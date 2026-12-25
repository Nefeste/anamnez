// Игроки существуют до размонтирования корня. При повторе короткого звука
// перематываем только уже использованный проигрыватель, музыку продолжаем с паузы.
import { createAudioPlayer } from 'expo-audio';
import type { Clip } from './mix';

export function openClip(source: number, loop: boolean): Clip {
  const player = createAudioPlayer(source);
  player.loop = loop;
  let started = false;
  return {
    get volume() { return player.volume; },
    set volume(v) { player.volume = v; },
    play() {
      if (!loop && started) void player.seekTo(0).catch(() => undefined);
      player.play();
      started = true;
    },
    pause() { player.pause(); },
    release() { player.release(); },
  };
}

export function onAudioGesture(start: () => void): () => void {
  start();
  return () => {};
}
