"""Проверка готовых музыкальных файлов. Зависимости из assets/audio/LICENSES.md."""
import hashlib
import json
from pathlib import Path

import numpy as np
import pyloudnorm
import soundfile as sf

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parents[1] / 'assets/audio'


def mono_change(stereo):
    # Сравниваем мощность моно (L + R) / 2 со средней мощностью двух каналов.
    ref = np.mean(stereo ** 2, dtype=np.float64)
    mono = np.mean(stereo.mean(axis=1) ** 2, dtype=np.float64)
    if ref == 0:
        return None
    return round(float(10 * np.log10(mono / ref)), 3)


def profile(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(path.name)
    pcm, rate = sf.read(path, dtype='float32', always_2d=True)
    if pcm.shape[1] != 2 or len(pcm) < rate or not np.isfinite(pcm).all():
        raise ValueError('Некорректные отсчёты ' + path.name)
    # Учитываем все односекундные окна, включая последнее неполное.
    deltas = [mono_change(pcm[i:i + rate]) for i in range(0, len(pcm), rate)]
    worst = min((delta, i) for i, delta in enumerate(deltas) if delta is not None)
    window = pcm[worst[1] * rate:(worst[1] + 1) * rate]
    return {
        'sha256': expected, 'bytes': len(data), 'sampleRate': rate,
        'duration': len(pcm) / rate, 'channels': int(pcm.shape[1]),
        'lufs': round(float(pyloudnorm.Meter(rate).integrated_loudness(pcm)), 3),
        'samplePeakDbfs': round(float(20 * np.log10(np.abs(pcm).max())), 3),
        'clippedSamples': int(np.count_nonzero(np.abs(pcm) >= 1)),
        'loopBoundaryStep': round(float(np.abs(pcm[0] - pcm[-1]).max()), 7),
        'monoChangeDb': mono_change(pcm),
        'minOneSecondMonoChangeDb': worst[0],
        'minOneSecondAt': worst[1],
        'stereoRmsDbfsAtMin': round(float(10 * np.log10(np.mean(window ** 2))), 3),
    }


if __name__ == '__main__':
    inputs = json.loads((HERE / 'outputs.json').read_text())
    music = {k: profile(ASSETS / k, v) for k, v in inputs.items() if k.endswith('.mp3')}
    print(json.dumps(music, indent=2, allow_nan=False))
