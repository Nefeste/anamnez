// Один микшер на корневой экран. Настройки и жизненный цикл приходят независимо.
// Время здесь — реальное время воспроизведения, не ускоряемые часы смены.
import type { MusicScene } from './scene';

export type DeviceSound = 'cuff' | 'monitor' | 'xray' | 'tubes';
type Notice = 'ready' | 'urgent' | 'alarm';
export type SoundName = 'tap' | 'page' | 'stamp' | 'arrived' | Notice | DeviceSound;
type Bed = MusicScene | 'ambient';
export type Track = Bed | SoundName | 'phone';
export type Levels = { music: number; sound: number; ambience: boolean };

export interface Clip {
  volume: number;
  play(): void;
  pause(): void;
  release(): void;
}

type Cancel = () => void;
interface Port {
  open(name: Track, loop: boolean): Clip;
  now(): number;
  random(): number;
  later(callback: () => void, ms: number): Cancel;
}

const gain: Record<Track, number> = {
  menu: 0.43, shift: 0.28, briefing: 0.35, ambient: 0.235, phone: 0.19,
  arrived: 0.63, tap: 0.55, page: 0.67, stamp: 0.54, cuff: 0.52, tubes: 0.78,
  xray: 0.7, monitor: 0.34, ready: 0.59, urgent: 0.4, alarm: 0.48,
};
const notice = {
  ready: { rank: 1, ms: 670, under: 0.68 },
  urgent: { rank: 2, ms: 1100, under: 0.42 },
  alarm: { rank: 3, ms: 2560, under: 0.32 },
};
const beds: Bed[] = ['menu', 'shift', 'briefing', 'ambient'];
const isBed = (k: Track): k is Bed => beds.some(b => b === k);
const isNotice = (k: SoundName): k is Notice => k === 'ready' || k === 'urgent' || k === 'alarm';
const ramp = (t: number) => Math.max(0, Math.min(1, t));
const smooth = (x: number) => x * x * (3 - 2 * x);

export function createMixer(port: Port) {
  const loaded = new Map<Track, Clip>();
  const loops = new Map<Bed, { clip: Clip; from: number; level: number; to: number; start: number }>();
  const last = new Map<SoundName, number>();
  let active = false;
  let scene: MusicScene = 'menu';
  let hall = false;
  let levels: Levels | undefined;
  let frame: Cancel | undefined;
  let ring: Cancel | undefined;
  let event: { rank: number; start: number; end: number; under: number } | undefined;

  // Ошибка локального проигрывателя не должна прерывать ход или блокировать сохранение.
  function safe(action: () => void) {
    try { action(); } catch { /* визуальное подтверждение остаётся */ }
  }

  function player(name: Track) {
    let p = loaded.get(name);
    if (!p) {
      p = port.open(name, isBed(name));
      loaded.set(name, p);
    }
    return p;
  }

  function audibleHall() {
    return active && hall && !!levels?.ambience && levels.sound > 0;
  }

  // Привязка к экрану исключает звонок поверх кабинета, после отключения или сворачивания.
  function phone(first: boolean) {
    if (ring || !audibleHall()) return;
    const [min, max] = first ? [45000, 120000] : [120000, 300000];
    ring = port.later(() => {
      ring = undefined;
      if (!audibleHall()) return;
      if (!event) safe(() => {
        const p = player('phone');
        p.volume = gain.phone * levels!.sound;
        p.play();
      });
      phone(false);
    }, min + (max - min) * port.random());
  }

  function draw() {
    frame?.();
    frame = undefined;
    const now = port.now();
    let duck = 1;
    // Плавно уступаем место сигналу и возвращаемся к громкости текущей, а не прошлой сцены.
    if (event && now >= event.end + 380) event = undefined;
    if (event) {
      const envelope = Math.min(ramp((now - event.start) / 80), 1 - ramp((now - event.end) / 380));
      duck = 1 - (1 - event.under) * envelope;
    }
    let animating = false;
    for (const [key, f] of loops) {
      const t = smooth(ramp((now - f.start) / 1000));
      f.level = t === 1 ? f.to : f.from + (f.to - f.from) * t;
      if (f.level !== f.to) animating = true;
      safe(() => { f.clip.volume = f.level * duck; });
      if (f.level === 0 && f.to === 0) {
        safe(() => f.clip.pause());
        loops.delete(key);
      }
    }
    if (animating || event) frame = port.later(draw, 40);
  }

  function refresh(transition: boolean) {
    const s = levels;
    const volume = active && s ? s.sound : 0;
    if (!audibleHall()) {
      ring?.();
      ring = undefined;
    } else phone(true);
    if (!volume) {
      event = undefined;
      last.clear();
    }
    for (const [k, p] of loaded) {
      if (isBed(k)) continue;
      safe(() => {
        if (!volume || (k === 'phone' && !audibleHall())) p.pause();
        else p.volume = gain[k] * volume;
      });
    }
    for (const k of beds) {
      const to = k === 'ambient' ? (audibleHall() ? gain[k] * volume : 0)
        : (active && k === scene && s ? gain[k] * s.music : 0);
      const current = loops.get(k);
      if (!current && !to) continue;
      if (transition && current?.to === to) continue;
      safe(() => {
        const p = current?.clip ?? player(k);
        const from = transition ? current?.level ?? 0 : to;
        if (!current) {
          p.volume = event ? 0 : from;
          p.play();
        }
        loops.set(k, { clip: p, from, level: from, to, start: port.now() });
      });
    }
    draw();
  }

  function cue(name: SoundName) {
    const level = levels?.sound;
    if (!active || !level) return;
    const now = port.now();
    const priority = isNotice(name) ? notice[name] : undefined;
    if (event && event.end > now && event.rank >= (priority?.rank ?? 0)) return;
    const at = last.get(name);
    if (at !== undefined && now >= at && now - at < (name === 'arrived' ? 6000 : 120)) return;
    safe(() => {
      const p = player(name);
      if (priority) {
        for (const [k, other] of loaded) {
          if (!isBed(k) && k !== name) safe(() => other.pause());
        }
      }
      p.volume = gain[name] * level;
      p.play();
      last.set(name, now);
      if (priority) {
        event = { rank: priority.rank, start: now, end: now + priority.ms, under: priority.under };
        draw();
      }
    });
  }

  return {
    cue,
    levels(next: Levels) { levels = next; refresh(false); },
    active(on: boolean) {
      if (active === on) return;
      active = on;
      refresh(false);
    },
    hall(on: boolean) {
      if (hall === on) return;
      hall = on;
      refresh(true);
    },
    scene(next: MusicScene) {
      if (scene === next) return;
      scene = next;
      refresh(true);
    },
    dispose() {
      active = false;
      levels = undefined;
      frame?.();
      ring?.();
      frame = ring = event = undefined;
      last.clear();
      loops.clear();
      for (const p of loaded.values()) {
        safe(() => p.pause());
        safe(() => p.release());
      }
      loaded.clear();
    },
  };
}
