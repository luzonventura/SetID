from __future__ import annotations

import io
import math
import sys
import wave
from array import array
from pathlib import Path


def tone_frames(frequency: float, seconds: float, amplitude: float, rate: int = 44_100) -> bytes:
    n = int(seconds * rate)
    samples = array(
        "h",
        (int(amplitude * 32767 * math.sin(2 * math.pi * frequency * i / rate)) for i in range(n)),
    )
    return samples.tobytes()


def wav_bytes(frames: bytes, rate: int = 44_100) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(rate)
        out.writeframes(frames)
    return buffer.getvalue()


def counter_pcm(path: Path, seconds: int) -> Path:
    """Audio normalizado (PCM sin cabecera) en el que cada muestra vale su segundo, para
    comprobar posiciones."""
    samples = array("h", (s for s in range(seconds) for _ in range(44_100)))
    if sys.byteorder == "big":
        samples.byteswap()
    path.write_bytes(samples.tobytes())
    return path
