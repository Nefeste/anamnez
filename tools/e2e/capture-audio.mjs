// Изолированная запись только звука страницы для игрового прохода. В приложение не входит.
// Микрофон, системные источники и разрешения на захват не нужны.
import { writeFileSync } from 'node:fs';

export async function listen(page) {
  await page.addInitScript(() => {
    const ctx = new AudioContext({ sampleRate: 24000 });
    const bus = ctx.createGain();
    const media = [];
    const log = [];
    let frames = 0;
    const ring = new Float32Array(ctx.sampleRate * 32);

    // Пишем готовую моносумму из графа браузера. Снятые отсчёты во второй раз в динамик не идут.
    const code = `class Sink extends AudioWorkletProcessor {
      constructor() { super(); this.buffer = new Float32Array(2048); this.offset = 0; }
      process(ins) {
        const input = ins[0];
        const n = input[0]?.length || 128;
        for (let i = 0; i < n; i++) {
          let y = 0;
          for (const channel of input) y += channel[i];
          this.buffer[this.offset++] = input.length ? y / input.length : 0;
          if (this.offset === this.buffer.length) {
            this.port.postMessage(this.buffer);
            this.offset = 0;
          }
        }
        return true;
      }
    }
    registerProcessor('game-capture', Sink);`;
    const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
    const stream = ctx.audioWorklet.addModule(url).then(() => {
      URL.revokeObjectURL(url);
      const sink = new AudioWorkletNode(ctx, 'game-capture', { numberOfOutputs: 1, outputChannelCount: [1] });
      sink.port.onmessage = e => {
        const start = frames % ring.length;
        const n = Math.min(ring.length - start, e.data.length);
        ring.set(e.data.subarray(0, n), start);
        if (n < e.data.length) ring.set(e.data.subarray(n));
        frames += e.data.length;
      };
      bus.connect(sink).connect(ctx.destination);
      return true;
    });
    for (const event of ['pointerup', 'touchend', 'keydown', 'click']) {
      document.addEventListener(event, () => {
        if (ctx.state === 'suspended') void ctx.resume();
      }, true);
    }
    const Original = window.Audio;
    window.Audio = class extends Original {
      constructor(...args) {
        super(...args);
        const element = this;
        media.push(element);
        ctx.createMediaElementSource(element).connect(bus);
        for (const k of ['playing', 'ended', 'pause', 'error']) {
          element.addEventListener(k, () => log.push({
            ms: Math.round(performance.now()), frame: frames,
            file: element.src.split('/').pop(), event: k, gain: element.volume,
          }));
        }
      }
    };
    window.gameCapture = {
      stream,
      state: () => ({
        frames, rate: ctx.sampleRate, context: ctx.state, log,
        media: media.map(e => ({
          file: e.src.split('/').pop(), duration: e.duration, time: e.currentTime,
          gain: e.volume, paused: e.paused, loop: e.loop, ready: e.readyState,
        })),
      }),
      // Сохраняем также измеренную тишину. При переполнении берём только записанный хвост.
      cut: (from, to) => {
        const a = Math.max(0, from, frames - ring.length);
        const b = Math.min(frames, to ?? frames);
        const samples = new Int16Array(Math.max(b - a, 0));
        let peak = 0, sum = 0;
        for (let i = a; i < b; i++) {
          const v = ring[i % ring.length];
          peak = Math.max(peak, Math.abs(v));
          sum += v * v;
          samples[i - a] = Math.round(32767 * Math.max(-1, Math.min(v, 1)));
        }
        const buf = new Uint8Array(samples.buffer);
        let binary = '';
        for (let i = 0; i < buf.length; i += 16384) binary += String.fromCharCode(...buf.subarray(i, i + 16384));
        return { data: btoa(binary), start: a, end: b, peak, rate: ctx.sampleRate, rms: Math.sqrt(sum / (samples.length || 1)) };
      },
    };
  });
}

export const status = page => page.evaluate(() => window.gameCapture.state());
export async function record(page, path, from, to) {
  const { data, ...stats } = await page.evaluate(([a, b]) => window.gameCapture.cut(a, b), [from, to]);
  const payload = Buffer.from(data, 'base64');
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(36 + payload.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(stats.rate, 24);
  header.writeUInt32LE(stats.rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(payload.length, 40);
  if (path && payload.length) writeFileSync(path, Buffer.concat([header, payload]));
  return stats;
}
