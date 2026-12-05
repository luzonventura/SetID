"""Montaje de la app: ajustes, base de datos, gestor de trabajos y API del puente."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import Engine

from waveapp.app.bridge import Api
from waveapp.app.media import LocalServer
from waveapp.artwork import ArtworkFinder
from waveapp.db.engine import open_database
from waveapp.jobs.manager import ArtworkFactory, JobManager, ProviderFactory
from waveapp.logging_setup import setup_logging
from waveapp.providers.registry import build_provider
from waveapp.settings_store import SecretBackend, SettingsStore
from waveapp.sources.url import RedirectResolver

log = logging.getLogger(__name__)


@dataclass
class AppContext:
    store: SettingsStore
    engine: Engine
    manager: JobManager
    api: Api
    log_path: Path | None
    # Sirve la interfaz (en http://localhost) y el audio de los archivos propios.
    server: LocalServer

    def close(self) -> None:
        self.manager.stop()
        self.server.close()
        self.engine.dispose()


def create_app(
    data_dir: Path | None = None,
    *,
    secrets: SecretBackend | None = None,
    provider_factory: ProviderFactory = build_provider,
    resolver: RedirectResolver | None = None,
    artwork_factory: ArtworkFactory = ArtworkFinder,
    log_to_file: bool = True,
) -> AppContext:
    store = SettingsStore(data_dir, secrets)
    log_path = setup_logging(store.data_dir / "logs") if log_to_file else None
    engine = open_database(store.data_dir / "wave.db")
    manager = JobManager(
        engine,
        store,
        provider_factory=provider_factory,
        resolver=resolver,
        artwork_factory=artwork_factory,
    )
    manager.start()
    server = LocalServer()
    log.info("app iniciada")
    return AppContext(store, engine, manager, Api(manager, store, server=server), log_path, server)
