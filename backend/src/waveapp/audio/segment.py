"""Segmentación perezosa del audio normalizado.

El audio de trabajo es PCM sin cabecera (mono, 16 bits, 44,1 kHz): a diferencia del WAV, no
tiene el tope de 4 GB, que un set de más de ~13 h superaría. Se lee saltando a cada posición,
así que en memoria solo hay un segmento (12 s son ~1 MB) independientemente de la duración.
Cada segmento se envuelve en un WAV pequeño para mandarlo al proveedor.
"""

from __future__ import annotations

import io
import math
import wave
from collections.abc import Generator
from dataclasses import dataclass
from pathlib import Path

from waveapp.audio.ffmpeg import CHANNELS, SAMPLE_RATE, SAMPLE_WIDTH

# El último segmento puede ser más corto; por debajo de esto no merece una consulta.
MIN_SEGMENT_S = 4.0

_FRAME_BYTES = SAMPLE_WIDTH * CHANNELS


@dataclass(frozen=True)
class Segment:
    index: int
    start_s: float
    duration_s: float
    wav: bytes


def segment_starts(total_s: float, window_s: float, step_s: float) -> list[float]:
    """Inicios de cada ventana. Útil para saber cuántas consultas costará un set."""
    if window_s <= 0 or step_s <= 0:
        raise ValueError("window_s y step_s deben ser positivos")
    starts: list[float] = []
    count = max(0, math.ceil(total_s / step_s))
    for i in range(count):
        start = i * step_s
        if min(window_s, total_s - start) >= min(MIN_SEGMENT_S, window_s):
            starts.append(start)
    return starts


def _to_wav(frames: bytes) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(CHANNELS)
        out.setsampwidth(SAMPLE_WIDTH)
        out.setframerate(SAMPLE_RATE)
        out.writeframes(frames)
    return buffer.getvalue()


def pcm_duration(path: Path) -> float:
    """Duración en segundos del audio normalizado (PCM sin cabecera)."""
    return path.stat().st_size // _FRAME_BYTES / SAMPLE_RATE


def iter_segments(path: Path, *, window_s: float, step_s: float) -> Generator[Segment]:
    total_frames = path.stat().st_size // _FRAME_BYTES
    window_frames = round(window_s * SAMPLE_RATE)
    with path.open("rb") as pcm:
        starts = segment_starts(total_frames / SAMPLE_RATE, window_s, step_s)
        for index, start_s in enumerate(starts):
            start_frame = round(start_s * SAMPLE_RATE)
            pcm.seek(start_frame * _FRAME_BYTES)
            frames = pcm.read(min(window_frames, total_frames - start_frame) * _FRAME_BYTES)
            duration = len(frames) / _FRAME_BYTES / SAMPLE_RATE
            yield Segment(index, start_s, duration, _to_wav(frames))
