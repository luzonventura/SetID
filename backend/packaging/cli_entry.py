"""Punto de entrada de wave-cli.exe (consola). También ejecuta yt-dlp para la app."""

import sys

from waveapp.cli import main

if __name__ == "__main__":
    sys.exit(main())
