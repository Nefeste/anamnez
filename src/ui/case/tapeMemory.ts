// Скопировать можно только проверенное изображение текущей ленты.
// Держим один PNG в памяти. В профиль и файлы игры он не попадает.
import type { EcgFindings } from '@/render/ecg/model';

export function tapeKey(seed: number, findings: EcgFindings, width: number, density: number) {
  return JSON.stringify([seed, findings, width, density]);
}

export function tapeMemory() {
  let last: { key: string; uri: string } | undefined;
  return {
    read(key: string) {
      return last?.key === key ? last.uri : undefined;
    },
    save(key: string, png: string) {
      if (png) last = { key, uri: 'data:image/png;base64,' + png };
    },
    forget(key: string) {
      if (last?.key === key) last = undefined;
    },
  };
}
