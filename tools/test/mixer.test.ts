import { describe, expect, test } from 'bun:test';
import { createMixer, type Track } from '../../src/audio/mix';

const full = { sound: 1, music: 1, ambience: true };

function setup() {
  let now = 0;
  const tasks = new Map<() => void, number>();
  const clips = new Map<Track, ReturnType<typeof voice>>();
  let created = 0;
  const voice = () => ({
    volume: 0, started: 0, pauses: 0, running: false, released: false,
    play() { this.started++; this.running = true; },
    pause() { this.pauses++; this.running = false; },
    release() { this.released = true; },
  });
  const mixer = createMixer({
    open(name) {
      const clip = voice();
      created++;
      clips.set(name, clip);
      return clip;
    },
    now: () => now,
    random: () => 0,
    later(cb, delay) {
      tasks.set(cb, now + delay);
      return () => { tasks.delete(cb); };
    },
  });
  function advance(ms: number) {
    const end = now + ms;
    for (;;) {
      const [first] = [...tasks.entries()].sort((a, b) => a[1] - b[1]);
      if (!first || first[1] > end) break;
      const [cb, at] = first;
      now = at;
      tasks.delete(cb);
      cb();
    }
    now = end;
  }
  const running = () => [...clips.entries()].filter(([, c]) => c.running).map(([k]) => k).sort();
  return { mixer, clips, advance, running, tasks, count: () => created };
}

describe('звук в игре', () => {
  test('до загрузки настроек и разрешения воспроизведения тихо даже при смене экрана', () => {
    const { mixer: m, clips, running } = setup();
    m.scene('shift');
    m.hall(true);
    m.cue('ready');
    expect(clips.size).toBe(0);
    m.levels({ sound: 0, music: 0, ambience: true });
    m.active(true);
    expect(clips.size).toBe(0);
    m.levels(full);
    expect(running()).toEqual(['ambient', 'shift']);
    expect(clips.has('ready')).toBe(false);
    expect(clips.get('shift')!.volume).toBeLessThan(0.4);
  });

  test('три сцены за секунду и возврат посередине перехода продолжают с текущей громкости', () => {
    const { mixer: m, clips, running, advance, tasks } = setup();
    m.levels(full); m.active(true);
    const music = clips.get('menu')!;
    const original = music.volume;
    m.scene('shift'); advance(400);
    expect(music.volume).toBeLessThan(original);
    expect(music.volume).toBeGreaterThan(0);
    const mid = music.volume;
    m.scene('briefing');
    expect(music.volume).toBeCloseTo(mid, 3);
    advance(250); m.scene('menu'); advance(1100);
    expect(running()).toEqual(['menu']);
    expect(music.volume).toBe(original);
    expect(music.started).toBe(1);
    expect(tasks.size).toBe(0);
    m.scene('briefing'); advance(1100);
    expect(running()).toEqual(['briefing']);
  });

  test('прерывание гасит и прибор, и музыку, и телефон. При возврате только нужная сцена', () => {
    const { mixer: m, clips, running, advance, tasks } = setup();
    m.active(true); m.levels(full); m.hall(true);
    advance(45050); m.cue('cuff');
    expect(running()).toEqual(['ambient', 'cuff', 'menu', 'phone']);
    m.scene('shift'); advance(130); m.active(false);
    expect(running()).toEqual([]);
    expect(tasks.size).toBe(0);
    advance(400000); m.cue('alarm'); m.hall(false); m.scene('briefing');
    expect(running()).toEqual([]);
    m.active(true);
    expect(running()).toEqual(['briefing']);
    expect(clips.get('phone')?.started).toBe(1);
    expect(clips.get('cuff')?.started).toBe(1);
  });

  test('отдельные каналы и мгновенная тишина, включая уже начатый сигнал', () => {
    const { mixer: m, clips, running, advance, tasks } = setup();
    m.levels(full); m.active(true); m.hall(true); advance(46000);
    m.levels({ ...full, ambience: false });
    expect(running()).toEqual(['menu']);
    expect(tasks.size).toBe(0);
    m.cue('urgent');
    m.levels({ ...full, sound: 0 });
    expect(running()).toEqual(['menu']);
    m.levels({ ...full, music: 0 }); m.cue('tubes');
    expect(running()).toEqual(['ambient', 'tubes']);
    m.levels({ sound: 0, music: 0, ambience: false });
    advance(500000);
    expect(running()).toEqual([]);
    expect(clips.get('phone')!.started).toBe(1);
  });

  test('тревога разборчива поверх фона, прибор и уведомление не заглушают её, музыка возвращается', () => {
    const { mixer: m, clips, advance } = setup();
    m.levels(full); m.active(true); m.hall(true); advance(45050);
    const music = clips.get('menu')!;
    const original = music.volume;
    m.cue('xray'); m.cue('ready'); m.cue('alarm'); advance(130);
    expect(clips.get('ready')!.running).toBe(false);
    expect(clips.get('phone')!.running).toBe(false);
    expect(clips.get('xray')!.running).toBe(false);
    expect(music.volume).toBeLessThan(original * 0.6);
    m.cue('ready'); m.cue('urgent'); m.cue('alarm');
    expect(clips.get('ready')!.started).toBe(1);
    expect(clips.has('urgent')).toBe(false);
    expect(clips.get('alarm')!.started).toBe(1);
    advance(3300);
    expect(music.volume).toBeCloseTo(original);
    m.cue('ready');
    expect(clips.get('ready')!.started).toBe(2);
  });

  test('пауза в уведомлениях не подавляет следующий разный жест. Повторы не плодят проигрыватели', () => {
    const { mixer: m, advance, clips, count, tasks } = setup();
    m.levels(full); m.active(true);
    for (let i = 0; i < 20; i++) {
      m.cue('tap'); advance(30); m.cue('tap'); m.cue('stamp'); advance(250);
    }
    expect(clips.get('tap')!.started).toBe(20);
    expect(clips.get('stamp')!.started).toBe(20);
    expect(count()).toBe(3);
    m.hall(true); m.scene('shift'); m.cue('ready'); m.dispose();
    expect(tasks.size).toBe(0);
    for (const c of clips.values()) expect(c.released).toBe(true);
  });

  test('отказ устройства не мешает действию и не оставляет зависший таймер', () => {
    const m = createMixer({
      open() { throw new Error('unavailable'); },
      now: () => 0, random: () => 0,
      later() { return () => {}; },
    });
    m.levels(full); m.active(true); m.cue('ready'); m.scene('shift'); m.hall(true); m.dispose();
  });
});
