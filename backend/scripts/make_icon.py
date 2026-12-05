"""Genera el logo de Wave: ``setid.ico`` (Windows), ``setid.icns`` (Mac), ``favicon.svg`` y un
PNG grande.

Sin dependencias: rasteriza la geometría con supermuestreo y escribe PNG/ICO a mano, así
el icono se puede regenerar en cualquier máquina.

    uv run python scripts/make_icon.py

El logo: un anillo (disco / barrido de reconocimiento) con un hueco arriba a la derecha y tres
barras de ecualizador en el centro (lo que suena), en azul hielo sobre azul noche. Es de la
misma familia que Crate: mismo anillo y misma rejilla, con su propio símbolo y color.
"""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ICO_PATH = ROOT / "backend" / "src" / "setid" / "app" / "assets" / "setid.ico"
ICNS_PATH = ICO_PATH.with_suffix(".icns")
SVG_PATH = ROOT / "frontend" / "public" / "favicon.svg"
PNG_PATH = ROOT / "backend" / "src" / "setid" / "app" / "assets" / "setid-256.png"

SIZES = (16, 20, 24, 32, 40, 48, 64, 128, 256)

# Tipos de imagen PNG de un .icns y su tamaño en px (los @2x comparten tamaño con otros).
ICNS_TYPES = (
    (b"icp4", 16),
    (b"icp5", 32),
    (b"ic11", 32),  # 16@2x
    (b"ic12", 64),  # 32@2x
    (b"ic07", 128),
    (b"ic13", 256),  # 128@2x
    (b"ic08", 256),
    (b"ic14", 512),  # 256@2x
    (b"ic09", 512),
    (b"ic10", 1024),  # 512@2x
)
# En el Mac el icono no ocupa todo el lienzo: la plantilla de Apple deja un margen de 100 px
# en 1024 alrededor del cuadrado redondeado.
MAC_INSET = 100 / 1024

# Geometría en un lienzo de 256×256 (coordenadas con y hacia abajo).
CANVAS = 256.0
CORNER = 56.0
CENTER = 128.0
RING_R = 72.0
GAP_FROM, GAP_TO = -80.0, -10.0  # grados; el hueco queda arriba a la derecha
# Las barras del ecualizador: (x, y de arriba, y de abajo), con los extremos redondeados.
BARS = ((101.0, 117.0, 139.0), (128.0, 99.0, 157.0), (155.0, 111.0, 145.0))
BAR_STROKE = 20.0
# Fondo en degradado de arriba abajo (azul noche) y la marca en azul hielo.
BG_TOP = (0x0E, 0x2F, 0x4D)
BG_BOTTOM = (0x07, 0x16, 0x24)
INK = (0x7D, 0xD3, 0xFC)


def stroke_for(size: int) -> float:
    # En tamaños pequeños el trazo es más grueso para que siga leyéndose.
    return 26.0 if size >= 48 else 26.0 + (48 - size) * 0.55


def bar_stroke_for(size: int) -> float:
    # Las barras engordan menos: si no, en 16 px se juntan en un bloque.
    return BAR_STROKE if size >= 48 else BAR_STROKE + (48 - size) * 0.25


def gap_for(size: int) -> tuple[float, float]:
    # ...y el hueco más ancho, para que los extremos redondeados no lo cierren.
    extra = 0.0 if size >= 48 else (48 - size) * 0.9
    return GAP_FROM - extra / 2, GAP_TO + extra / 2


def in_rounded_square(x: float, y: float) -> bool:
    if not (0 <= x <= CANVAS and 0 <= y <= CANVAS):
        return False
    cx = min(max(x, CORNER), CANVAS - CORNER)
    cy = min(max(y, CORNER), CANVAS - CORNER)
    return (x - cx) ** 2 + (y - cy) ** 2 <= CORNER**2


def _cap(angle: float) -> tuple[float, float]:
    rad = math.radians(angle)
    return CENTER + RING_R * math.cos(rad), CENTER + RING_R * math.sin(rad)


def in_bars(x: float, y: float, stroke: float) -> bool:
    half = stroke / 2
    for bx, top, bottom in BARS:
        nearest = min(max(y, top), bottom)
        if math.hypot(x - bx, y - nearest) <= half:
            return True
    return False


def in_mark(
    x: float, y: float, stroke: float, gap: tuple[float, float], bar_stroke: float = BAR_STROKE
) -> bool:
    if in_bars(x, y, bar_stroke):
        return True
    dx, dy = x - CENTER, y - CENTER
    dist = math.hypot(dx, dy)
    half = stroke / 2
    if abs(dist - RING_R) <= half:
        angle = math.degrees(math.atan2(dy, dx))
        if not (gap[0] < angle < gap[1]):
            return True
    # Extremos redondeados del arco.
    return any(math.hypot(x - cx, y - cy) <= half for cx, cy in map(_cap, gap))


def background(y: float) -> tuple[float, ...]:
    t = min(1.0, max(0.0, y / CANVAS))
    return tuple(top + (bottom - top) * t for top, bottom in zip(BG_TOP, BG_BOTTOM, strict=True))


def hex_color(rgb: tuple[int, int, int]) -> str:
    return "#{:02x}{:02x}{:02x}".format(*rgb)


def render(size: int, samples: int = 4, inset: float = 0.0) -> bytes:
    """Devuelve las filas RGBA (sin filtro PNG) de un icono de ``size`` px.

    ``inset`` es el margen transparente alrededor del logo, en fracción del lado.
    """
    content = size * (1 - 2 * inset)
    offset = size * inset
    stroke = stroke_for(round(content))
    bar_stroke = bar_stroke_for(round(content))
    gap = gap_for(round(content))
    scale = CANVAS / content
    rows = bytearray()
    for py in range(size):
        rows.append(0)  # filtro PNG «None»
        for px in range(size):
            bg = mark = 0
            for sy in range(samples):
                for sx in range(samples):
                    x = (px + (sx + 0.5) / samples - offset) * scale
                    y = (py + (sy + 0.5) / samples - offset) * scale
                    if in_rounded_square(x, y):
                        bg += 1
                        if in_mark(x, y, stroke, gap, bar_stroke):
                            mark += 1
            total = samples * samples
            if bg == 0:
                rows += b"\x00\x00\x00\x00"
                continue
            t = mark / bg
            base = background((py + 0.5 - offset) * scale)
            rgb = [round(b + (i - b) * t) for b, i in zip(base, INK, strict=True)]
            rows += bytes([*rgb, round(255 * bg / total)])
    return bytes(rows)


def png(size: int, inset: float = 0.0) -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)  # 8 bits RGBA
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        # Los tamaños grandes con menos muestras: si no, generar 1024 px tarda minutos.
        + chunk(b"IDAT", zlib.compress(render(size, 4 if size <= 256 else 2, inset), 9))
        + chunk(b"IEND", b"")
    )


def ico(images: dict[int, bytes]) -> bytes:
    """ICO con imágenes PNG embebidas (válido desde Windows Vista)."""
    count = len(images)
    out = struct.pack("<HHH", 0, 1, count)
    offset = 6 + 16 * count
    data = b""
    for size, image in images.items():
        dim = 0 if size >= 256 else size
        out += struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(image), offset)
        offset += len(image)
        data += image
    return out + data


def icns(images: dict[int, bytes]) -> bytes:
    """ICNS con imágenes PNG embebidas (válido desde OS X 10.7)."""
    body = b""
    for kind, size in ICNS_TYPES:
        body += kind + struct.pack(">I", 8 + len(images[size])) + images[size]
    return b"icns" + struct.pack(">I", 8 + len(body)) + body


def svg() -> str:
    start = _cap(GAP_TO)
    end = _cap(GAP_FROM)
    bars = " ".join(f"M {x:g} {top:g} V {bottom:g}" for x, top, bottom in BARS)
    ink = hex_color(INK)
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">'
        '<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">'
        f'<stop offset="0" stop-color="{hex_color(BG_TOP)}"/>'
        f'<stop offset="1" stop-color="{hex_color(BG_BOTTOM)}"/>'
        "</linearGradient></defs>"
        f'<rect width="256" height="256" rx="{CORNER:g}" fill="url(#bg)"/>'
        f'<g fill="none" stroke="{ink}" stroke-linecap="round">'
        f'<path d="M {start[0]:.2f} {start[1]:.2f} A {RING_R:g} {RING_R:g} 0 1 1 '
        f'{end[0]:.2f} {end[1]:.2f}" stroke-width="26"/>'
        f'<path d="{bars}" stroke-width="{BAR_STROKE:g}"/>'
        "</g></svg>\n"
    )


def main() -> None:
    images = {size: png(size) for size in SIZES}
    ICO_PATH.parent.mkdir(parents=True, exist_ok=True)
    ICO_PATH.write_bytes(ico(images))
    PNG_PATH.write_bytes(images[256])
    SVG_PATH.write_text(svg(), encoding="utf-8")
    mac = {size: png(size, MAC_INSET) for size in {size for _, size in ICNS_TYPES}}
    ICNS_PATH.write_bytes(icns(mac))
    for path in (ICO_PATH, ICNS_PATH, PNG_PATH, SVG_PATH):
        print(f"{path.relative_to(ROOT)}  ({path.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
