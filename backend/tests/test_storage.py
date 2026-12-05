"""Tests de base de datos, presupuesto diario, ajustes, exportaciones y logs."""

from __future__ import annotations

import json
import logging
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import text

from setid.db.budget import DailyBudget
from setid.db.engine import alembic_config, open_database
from setid.exports import ExportMeta, to_csv, to_m3u, to_text
from setid.logging_setup import JsonFormatter, redact
from setid.models import EntrySource, TracklistEntry
from setid.settings_store import MemorySecrets, SettingsStore


def test_database_uses_wal_and_migrations_are_idempotent(tmp_path: Path) -> None:
    path = tmp_path / "setid.db"
    engine = open_database(path)
    engine.dispose()
    engine = open_database(path)  # segunda vez: no debe fallar
    with engine.connect() as conn:
        assert conn.execute(text("PRAGMA journal_mode")).scalar() == "wal"
        assert conn.execute(text("PRAGMA foreign_keys")).scalar() == 1
        version = conn.execute(text("SELECT version_num FROM alembic_version")).scalar()
        assert version == ScriptDirectory.from_config(alembic_config(engine)).get_current_head()
    engine.dispose()


def test_daily_budget(tmp_path: Path) -> None:
    engine = open_database(tmp_path / "setid.db")
    day = ["2026-10-18"]
    budget = DailyBudget(
        engine, provider="audd", limit=3, cost_per_query=0.01, today=lambda: day[0]
    )
    assert budget.remaining() == 3
    assert [budget.try_consume() for _ in range(4)] == [True, True, True, False]
    assert budget.remaining() == 0
    budget.refund()
    assert budget.remaining() == 1

    other = DailyBudget(engine, provider="acrcloud", limit=3, today=lambda: day[0])
    assert other.remaining() == 3  # cada proveedor lleva su cuenta

    day[0] = "2026-10-19"
    assert budget.remaining() == 3  # día nuevo, presupuesto nuevo

    unlimited = DailyBudget(engine, provider="shazam", limit=None)
    assert unlimited.remaining() is None
    assert unlimited.try_consume()
    assert unlimited.used() == 1
    engine.dispose()


def test_settings_store_roundtrip_and_env_priority(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    secrets = MemorySecrets()
    store = SettingsStore(tmp_path, secrets)
    assert store.load().step_s == 30
    store.update({"step_s": 45, "min_confidence": 0.6})
    assert json.loads(store.path.read_text())["step_s"] == 45

    fresh = SettingsStore(tmp_path, secrets).load()
    assert (fresh.step_s, fresh.min_confidence) == (45, 0.6)

    store.set_secret("acrcloud_access_key", "from-keyring")
    monkeypatch.setenv("SETID_ACRCLOUD_ACCESS_KEY", "from-env")
    key = store.load().acrcloud_access_key
    assert key is not None and key.get_secret_value() == "from-env"
    monkeypatch.delenv("SETID_ACRCLOUD_ACCESS_KEY")
    key = store.load().acrcloud_access_key
    assert key is not None and key.get_secret_value() == "from-keyring"

    store.reset(["step_s"])
    assert store.load().step_s == 30


def test_keys_saved_by_setid_move_to_wave(tmp_path: Path) -> None:
    secrets = MemorySecrets()
    secrets.set_password("SetID", "audd_api_token", "tok-viejo")
    key = SettingsStore(tmp_path, secrets).load().audd_api_token
    assert key is not None and key.get_secret_value() == "tok-viejo"
    assert secrets.get_password("Wave", "audd_api_token") == "tok-viejo"
    assert secrets.get_password("SetID", "audd_api_token") is None


def test_secrets_never_written_to_settings_file(tmp_path: Path) -> None:
    store = SettingsStore(tmp_path, MemorySecrets())
    store.set_secret("audd_api_token", "tok-secreto")
    store.update({"step_s": 40})
    assert "tok-secreto" not in store.path.read_text()


def test_corrupt_settings_file_falls_back_to_defaults(tmp_path: Path) -> None:
    (tmp_path / "settings.json").write_text("{no es json")
    assert SettingsStore(tmp_path, MemorySecrets()).load().step_s == 30


def entry(
    position: int, artist: str, title: str, start: float, unknown: bool = False
) -> TracklistEntry:
    return TracklistEntry(
        position=position,
        start_s=start,
        end_s=start + 60,
        artist=artist,
        title=title,
        confidence=None if unknown else 0.9,
        source=EntrySource.UNKNOWN if unknown else EntrySource.FINGERPRINT,
    )


META = ExportMeta(title="Set", uploader=None, duration_s=4000, source=None, provider="fake")


def test_csv_neutralizes_formula_injection() -> None:
    rows = to_csv([entry(1, '=HYPERLINK("http://evil")', "+cmd|' /C calc'!A0", 0)])
    line = rows.splitlines()[1]
    assert "'=HYPERLINK" in line
    assert "'+cmd" in line


def test_text_export_aligns_hours() -> None:
    lines = to_text(META, [entry(1, "A", "T", 0), entry(2, "B", "U", 3700)]).splitlines()
    assert lines[2:] == ["0:00:00 A – T", "1:01:40 B – U"]


def test_m3u_strips_newlines_from_metadata() -> None:
    content = to_m3u(META, [entry(1, "A\n#EXTINF:evil", "T", 0)])
    assert "\n#EXTINF:evil" not in content


def test_redact_hides_secrets() -> None:
    assert redact("POST api_token=abc123&x=1") == "POST api_token=***&x=1"
    assert redact('{"access_key": "KEY"}') == '{"access_key": "***"}'
    assert redact("sin secretos") == "sin secretos"


def test_json_log_format() -> None:
    record = logging.makeLogRecord(
        {"name": "setid", "levelname": "INFO", "msg": "hola token=xyz", "job_id": 3}
    )
    payload = json.loads(JsonFormatter().format(record))
    assert payload["msg"] == "hola token=***"
    assert payload["job_id"] == 3
    assert payload["level"] == "info"


def test_artwork_store_caches_and_retries_old_misses(tmp_path: Path) -> None:
    from datetime import timedelta

    from sqlmodel import Session

    from setid.artwork import NO_MEDIA, TrackMedia
    from setid.db.tables import Artwork, utcnow
    from setid.jobs.repository import MISS_TTL, ArtworkStore

    full = TrackMedia(
        "https://is1-ssl.mzstatic.com/x/600x600bb.jpg",
        "https://audio-ssl.itunes.apple.com/x/mzaf_1.plus.aac.p.m4a",
    )
    partial = TrackMedia(full.cover_url, None)
    engine = open_database(tmp_path / "setid.db")
    store = ArtworkStore(engine)
    assert store.get("a|t") is None
    store.put("a|t", full)
    store.put("b|t", NO_MEDIA)
    store.put("c|t", partial)
    assert (store.get("a|t"), store.get("b|t"), store.get("c|t")) == (full, NO_MEDIA, partial)

    with Session(engine) as session:
        for key in ("a|t", "b|t", "c|t"):
            row = session.get(Artwork, key)
            assert row is not None
            row.fetched_at = utcnow() - MISS_TTL - timedelta(days=1)
            session.add(row)
        session.commit()
    # Pasado el plazo, lo que quedó incompleto se vuelve a buscar; lo completo no.
    assert (store.get("a|t"), store.get("b|t"), store.get("c|t")) == (full, None, None)
    engine.dispose()


def test_migrations_upgrade_an_existing_database(tmp_path: Path) -> None:
    """La 0005 vacía la caché de carátulas y renombra su columna sin perder los tracklists."""
    from alembic import command
    from sqlmodel import Session, select

    from setid.db.engine import make_engine
    from setid.db.tables import Artwork, SeenTrack, TrackEntry

    path = tmp_path / "old.db"
    old = make_engine(path)
    command.upgrade(alembic_config(old), "0004")
    old.dispose()
    with closing(sqlite3.connect(path)) as raw, raw:
        raw.execute(
            "INSERT INTO job (id, source_type, source, provider, status, progress, queries_used,"
            " retries, estimated_cost, force, created_at)"
            " VALUES (1, 'upload', 'x.wav', 'fake', 'done', 100, 0, 0, 0, 0, '2026-01-01')"
        )
        raw.execute(
            "INSERT INTO track_entry (job_id, position, start_s, end_s, artist, title, detections,"
            " source, cover_url) VALUES (1, 1, 0, 30, 'A', 'T', 2, 'fingerprint', 'c.jpg')"
        )
        raw.execute("INSERT INTO artwork (key, url, fetched_at) VALUES ('a|t', 'c.jpg', '2026')")

    engine = open_database(path)  # aplica las migraciones pendientes
    with Session(engine) as session:
        entry = session.exec(select(TrackEntry)).one()
        assert (entry.cover_url, entry.preview_url) == ("c.jpg", None)
        assert session.exec(select(Artwork)).all() == []
        assert session.exec(select(SeenTrack)).all() == []
    engine.dispose()


def test_artwork_queue_serves_the_latest_request_first() -> None:
    from setid.jobs.manager import ArtworkQueue

    queue = ArtworkQueue()
    for job in (1, 2, 3):  # el historial carga tres sets
        assert queue.push(job)
    assert queue.pop() == 3
    assert not queue.has_newer()
    assert queue.push(1)  # el usuario abre el set 1: pasa delante
    assert queue.has_newer()
    queue.requeue(3)  # el 3 se interrumpe y sigue después
    assert [queue.pop(), queue.pop(), queue.pop(), queue.pop()] == [1, 3, 2, None]
    assert not queue.push(2)  # cada set una vez por sesión


def test_waveform_reduces_three_bands_to_columns() -> None:
    from array import array

    from setid.audio.waveform import reduce_envelope

    # 100 tramos: graves fuertes al principio, agudos al final, medios constantes.
    samples = array("h")
    for i in range(1000):
        low = 1000 if i < 500 else 10
        high = 10 if i < 500 else 1000
        samples.extend((low, 500, high))
    wave = reduce_envelope(samples, buckets=10)
    low, mid, high = wave.bands[:10], wave.bands[10:20], wave.bands[20:]
    assert len(wave.bands) == 30
    assert low[0] > 200 and low[9] < 40
    assert high[0] < 40 and high[9] > 180
    assert len(set(mid)) == 1  # constante
    assert reduce_envelope(array("h"), buckets=4).bands == bytes(12)
