"""Forma de onda del set, en tres bandas (graves, medios y agudos), como la vista general de
un reproductor de DJ.

ffmpeg separa las bandas con filtros, las rectifica y las suaviza (la envolvente), y las
escribe a baja frecuencia de muestreo en un archivo temporal. Aquí se reduce cada banda a
``BUCKETS`` columnas con su pico y se escala a 0-255. El resultado ocupa unos pocos KB: es
lo único que se guarda (nunca el audio).
"""

from __future__ import annotations

import logging
import sys
from array import array
from dataclasses import dataclass
from pathlib import Path

from waveapp import proc
from waveapp.audio.ffmpeg import ffmpeg_input, pcm_input_args

log = logging.getLogger(__name__)

BUCKETS = 2400
BANDS = 3  # graves, medios, agudos
_RATE = 400  # muestras por segundo de la envolvente
_FILTER = (
    "[0:a]aformat=channel_layouts=mono,asplit=3[a][b][c];"
    "[a]lowpass=f=200,lowpass=f=200[low];"
    "[b]highpass=f=200,lowpass=f=3000[mid];"
    "[c]highpass=f=3000,highpass=f=3000[high];"
    "[low][mid][high]amerge=inputs=3,"
    "aeval=abs(val(0))|abs(val(1))|abs(val(2)):c=same,"
    f"lowpass=f=40,aresample={_RATE}[out]"
)
# Los agudos tienen mucha menos energía que los graves: se escala cada banda por separado,
# con un poco menos de peso arriba para que el dibujo no se vea plano.
_BAND_WEIGHT = (1.0, 0.92, 0.85)


@dataclass(frozen=True)
class Waveform:
    buckets: int
    # BANDS × buckets valores 0-255, banda a banda (primero todos los graves, etc.).
    bands: bytes


def _scale(peaks: list[int], weight: float) -> bytes:
    ordered = sorted(peaks)
    reference = ordered[int(0.995 * (len(ordered) - 1))] if ordered else 0
    if reference <= 0:
        return bytes(len(peaks))
    # Raíz para que los pasajes suaves se vean (como hacen los reproductores de DJ).
    return bytes(min(255, round(255 * weight * (max(0, p) / reference) ** 0.7)) for p in peaks)


def reduce_envelope(samples: array[int], buckets: int = BUCKETS) -> Waveform:
    """Reduce la envolvente intercalada (graves, medios, agudos) a ``buckets`` columnas."""
    frames = len(samples) // BANDS
    if frames == 0:
        return Waveform(buckets, bytes(BANDS * buckets))
    out = bytearray()
    for band in range(BANDS):
        channel = samples[band : frames * BANDS : BANDS]
        peaks = []
        for i in range(buckets):
            start = frames * i // buckets
            end = max(start + 1, frames * (i + 1) // buckets)
            peaks.append(max(channel[start:end]))
        out += _scale(peaks, _BAND_WEIGHT[band])
    return Waveform(buckets, bytes(out))


def compute_waveform(
    src: Path, workdir: Path, *, timeout: float, buckets: int = BUCKETS, pcm: bool = False
) -> Waveform:
    """Calcula la forma de onda de ``src``: cualquier audio que lea ffmpeg o, con ``pcm``,
    el audio normalizado sin cabecera del análisis."""
    raw = workdir / "waveform.raw"
    args = [
        proc.bundled_program("ffmpeg"),
        "-nostdin",
        "-hide_banner",
        "-loglevel", "error",
        "-y",
        *(pcm_input_args() if pcm else []),
        "-i", ffmpeg_input(src),
        "-filter_complex", _FILTER,
        "-map", "[out]",
        "-c:a", "pcm_s16le",
        "-f", "s16le",
        ffmpeg_input(raw),
    ]  # fmt: skip
    proc.run(args, timeout=timeout, program="ffmpeg")
    samples = array("h")
    samples.frombytes(raw.read_bytes())
    if sys.byteorder == "big":
        samples.byteswap()
    raw.unlink(missing_ok=True)
    return reduce_envelope(samples, buckets)


def try_waveform(src: Path, workdir: Path, *, timeout: float, pcm: bool = False) -> Waveform | None:
    """Como :func:`compute_waveform`, pero un fallo no tumba el análisis: es un extra."""
    try:
        return compute_waveform(src, workdir, timeout=timeout, pcm=pcm)
    except proc.ProcessCancelled:
        raise
    except Exception as exc:  # noqa: BLE001
        log.warning("no se pudo calcular la forma de onda", extra={"error": type(exc).__name__})
        return None
