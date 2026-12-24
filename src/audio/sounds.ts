// Общий набор ресурсов для Android и браузера. Источники — assets/audio/LICENSES.md.
import * as Haptics from 'expo-haptics';
import { AppState, Platform } from 'react-native';
import { loadSettings, settings } from '@/state/settings';
import { onAudioGesture, openClip } from './clip';
import { createMixer, type Track } from './mix';
import type { MusicScene } from './scene';

export type { DeviceSound, SoundName } from './mix';
export type { MusicScene } from './scene';

const sources: Record<Track, number> = {
  tap: require('../../assets/audio/tap.wav'),
  page: require('../../assets/audio/page.wav'),
  stamp: require('../../assets/audio/stamp.wav'),
  ready: require('../../assets/audio/ready.wav'),
  urgent: require('../../assets/audio/urgent.wav'),
  arrived: require('../../assets/audio/arrived.wav'),
  alarm: require('../../assets/audio/alarm.wav'),
  ambient: require('../../assets/audio/ambient.wav'),
  phone: require('../../assets/audio/phone.wav'),
  cuff: require('../../assets/audio/cuff.wav'),
  monitor: require('../../assets/audio/monitor.wav'),
  xray: require('../../assets/audio/xray.wav'),
  tubes: require('../../assets/audio/tubes.wav'),
  menu: require('../../assets/audio/music-menu.mp3'),
  shift: require('../../assets/audio/music-shift.mp3'),
  briefing: require('../../assets/audio/music-briefing.mp3'),
};

const mixer = createMixer({
  open: (name, loop) => openClip(sources[name], loop),
  now: () => performance.now(),
  random: Math.random,
  later(fn, ms) {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
});

export const play = mixer.cue;
export const setAmbient = mixer.hall;
let scene: MusicScene = 'menu';
export const musicScene = () => scene;
export function setMusicScene(next: MusicScene) {
  scene = next;
  mixer.scene(next);
}

export function applyAudioSettings() {
  mixer.levels(settings());
}

/** Ждём и первый жест в браузере, и чтение настроек. Выключенная музыка не должна звучать при запуске. */
export function connectAudio() {
  let mounted = true;
  let unlocked = false;
  const off = onAudioGesture(() => {
    unlocked = true;
    mixer.active(AppState.currentState === 'active');
  });
  const subscription = AppState.addEventListener('change', state => {
    mixer.active(unlocked && state === 'active');
  });
  void loadSettings().then(() => { if (mounted) applyAudioSettings(); });
  return () => {
    mounted = false;
    subscription.remove();
    off();
    mixer.dispose();
  };
}

/** Вибрация на срочное, тревогу и готовый результат; в вебе её нет, в настройках её можно выключить. */
export function buzz(kind: 'alarm' | 'urgent' | 'ready' | 'tap') {
  if (Platform.OS === 'web' || AppState.currentState !== 'active' || !settings().vibration) return;
  if (kind === 'alarm') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
  else if (kind === 'urgent') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
  else if (kind === 'ready') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  else Haptics.selectionAsync().catch(() => undefined);
}
