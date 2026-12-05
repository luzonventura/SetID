"""Servidor local de la app (interfaz y audio) y elección del reproductor del set."""

from __future__ import annotations

import http.client
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from waveapp.app.media import LocalServer, player_source
from waveapp.db.tables import Job
from waveapp.models import SourceType


@pytest.fixture
def server() -> Iterator[LocalServer]:
    app = LocalServer()
    yield app
    app.close()


@pytest.fixture
def song(tmp_path: Path) -> Path:
    path = tmp_path / "Mi Set.mp3"
    path.write_bytes(bytes(range(256)) * 40)  # 10 240 bytes
    return path


@pytest.fixture
def dist(tmp_path: Path) -> Path:
    root = tmp_path / "dist"
    (root / "assets").mkdir(parents=True)
    (root / "index.html").write_text("<!doctype html><title>Wave</title>", encoding="utf-8")
    (root / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "secreto.txt").write_text("no", encoding="utf-8")
    return root


def request(
    url: str, *, method: str = "GET", headers: dict[str, str] | None = None
) -> tuple[int, dict[str, str], bytes]:
    parts = urlsplit(url)
    # Siempre por 127.0.0.1 (es donde escucha); la cabecera Host lleva lo que diga la URL.
    conn = http.client.HTTPConnection("127.0.0.1", parts.port, timeout=5)
    try:
        sent = {"Host": parts.netloc, **(headers or {})}
        conn.request(method, parts.path, headers=sent)
        response = conn.getresponse()
        return response.status, dict(response.getheaders()), response.read()
    finally:
        conn.close()


def test_serves_the_interface_from_localhost(server: LocalServer, dist: Path) -> None:
    url = server.serve_frontend(dist)
    # Desde «localhost» y no desde la IP: YouTube rechaza los reproductores en páginas IP.
    assert url.startswith("http://localhost:")
    status, headers, body = request(url)
    assert (status, body) == (200, (dist / "index.html").read_bytes())
    assert headers["Content-Type"].startswith("text/html")
    status, headers, _ = request(f"{url}assets/app.js")
    assert status == 200 and headers["Content-Type"].startswith("text/javascript")
    # También responde si se le llama por la IP (la ventana podría resolverlo así).
    ip = url.replace("localhost", "127.0.0.1")
    assert request(ip)[0] == 200


@pytest.mark.parametrize(
    "path",
    ["../secreto.txt", "assets/../../secreto.txt", "%2e%2e/secreto.txt", "no-existe.js", "assets"],
)
def test_interface_never_leaves_its_folder(server: LocalServer, dist: Path, path: str) -> None:
    url = server.serve_frontend(dist)
    status, _, _ = request(f"{url}{path}")
    assert status == 404


def test_serves_a_registered_file_with_ranges(server: LocalServer, song: Path) -> None:
    url = server.register(song)
    assert url.startswith("http://localhost:")
    assert url.endswith(".mp3")
    assert "Mi Set" not in url  # la ruta del disco no aparece en el enlace
    assert server.register(song) == url  # mismo archivo, mismo enlace

    status, headers, body = request(url)
    assert status == 200
    assert body == song.read_bytes()
    assert headers["Content-Type"] == "audio/mpeg"
    assert headers["Accept-Ranges"] == "bytes"

    # Saltar a otro punto del set: el reproductor pide un trozo.
    status, headers, body = request(url, headers={"Range": "bytes=100-199"})
    assert status == 206
    assert headers["Content-Range"] == f"bytes 100-199/{song.stat().st_size}"
    assert body == song.read_bytes()[100:200]

    status, _, body = request(url, headers={"Range": "bytes=-10"})
    assert (status, body) == (206, song.read_bytes()[-10:])
    status, _, body = request(url, headers={"Range": "bytes=10000-"})
    assert (status, body) == (206, song.read_bytes()[10000:])

    status, headers, body = request(url, method="HEAD")
    assert (status, body) == (200, b"")
    assert headers["Content-Length"] == str(song.stat().st_size)


@pytest.mark.parametrize("header", ["bytes=99999-", "bytes=50-10", "items=0-1", "bytes=-"])
def test_rejects_unsatisfiable_ranges(server: LocalServer, song: Path, header: str) -> None:
    status, _, _ = request(server.register(song), headers={"Range": header})
    assert status == 416


def test_only_serves_registered_tokens(server: LocalServer, song: Path, tmp_path: Path) -> None:
    url = server.register(song)
    base = url.rsplit("/", 1)[0]
    other = tmp_path / "secreto.txt"
    other.write_text("no", encoding="utf-8")
    origin = base.rsplit("/", 1)[0]
    for path in (
        f"{base}/AAAAAAAAAAAAAAAAAAAAAAAA.mp3",  # token inventado
        f"{base}/../secreto.txt",
        f"{origin}/{other}",
        f"{origin}/",  # sin interfaz servida, la raíz no sirve nada
    ):
        status, _, _ = request(path)
        assert status == 404, path


def test_rejects_foreign_hosts_and_methods(server: LocalServer, song: Path) -> None:
    url = server.register(song)
    # DNS rebinding: una web que apunte su dominio a 127.0.0.1 manda otro Host.
    status, _, _ = request(url, headers={"Host": "evil.example:80"})
    assert status == 403
    status, _, _ = request(url, method="POST")
    assert status == 501


def test_file_that_disappears_is_not_found(server: LocalServer, song: Path) -> None:
    url = server.register(song)
    song.unlink()
    status, _, _ = request(url)
    assert status == 404


def _job(**fields: object) -> Job:
    base: dict[str, object] = {"provider": "shazam"}
    base.update(fields)
    return Job.model_validate(base)


def test_player_for_youtube_and_soundcloud(server: LocalServer) -> None:
    yt = player_source(
        _job(
            source_type=SourceType.YOUTUBE,
            source="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            canonical_id="yt:dQw4w9WgXcQ",
        ),
        server,
    )
    assert (yt.kind, yt.video_id) == ("youtube", "dQw4w9WgXcQ")
    sc = player_source(
        _job(source_type=SourceType.SOUNDCLOUD, source="https://soundcloud.com/dj/live-set"),
        server,
    )
    assert (sc.kind, sc.url) == ("soundcloud", "https://soundcloud.com/dj/live-set")
    assert server.port is None  # los enlaces no necesitan el servidor

    bad = player_source(
        _job(source_type=SourceType.YOUTUBE, source="x", canonical_id="yt:<script>"), server
    )
    assert bad.kind == "none"


def test_player_for_uploaded_files(server: LocalServer, song: Path, tmp_path: Path) -> None:
    ok = player_source(_job(source_type=SourceType.UPLOAD, source=str(song)), server)
    assert ok.kind == "file" and ok.url is not None and ok.url.endswith(".mp3")

    gone = player_source(
        _job(source_type=SourceType.UPLOAD, source=str(tmp_path / "no.mp3")), server
    )
    assert gone.kind == "none" and "ya no está" in (gone.reason or "")

    wma = tmp_path / "set.wma"
    wma.write_bytes(b"x")
    unsupported = player_source(_job(source_type=SourceType.UPLOAD, source=str(wma)), server)
    assert unsupported.kind == "none" and ".wma" in (unsupported.reason or "")
