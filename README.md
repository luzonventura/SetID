# Wave

[![CI](https://github.com/luzonventura/SetID/actions/workflows/ci.yml/badge.svg)](https://github.com/luzonventura/SetID/actions/workflows/ci.yml)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
![Python 3.12](https://img.shields.io/badge/python-3.12-blue.svg)
![Windows y macOS](https://img.shields.io/badge/plataforma-Windows%20%7C%20macOS-0078D6.svg)

Extractor de tracklists de sets de DJ para Windows y Mac. Pegas un enlace de YouTube o SoundCloud, o
eliges un archivo de audio, y Wave devuelve el tracklist con marcas de tiempo.

Antes se llamaba **SetID**. Al abrir Wave por primera vez, el historial, los ajustes y las claves
de SetID pasan solos a Wave. Es de la misma familia que **Crate**: Crate guarda tus tracks y Wave
te dice qué suena en un set.

- **App de escritorio** (React en WebView2, con un tocadiscos 3D que dibuja el set sobre el
  disco) y **CLI**.
- Reconocimiento con **Shazam**, **ACRCloud** o **AudD**, con límites de ritmo y presupuesto
  diario de consultas.
- Agregación tolerante a huecos, falsos positivos y transiciones; los tramos sin identificar
  aparecen como `ID – ID`.
- **Tracklist de la comunidad**: lee la descripción y los comentarios del vídeo o del track
  de SoundCloud (con el punto de la onda en el que se dejó cada uno) como sugerencias sin
  verificar.
- **Carátulas y preescuchas de 30 s** de cada track: las que dan Shazam y AudD y, si falta
  alguna, las del catálogo público de iTunes. Se escuchan pulsando la carátula.
- **Marca de visto** por track, que vale en todos los sets, y filtro para ocultar los vistos.
- **Escucha el set dentro de la app**, sincronizado con el tracklist: desde lo que suena vas a
  su track, y desde cualquier track saltas a ese momento del set.
- Exportación a TXT, CSV, JSON y M3U, con enlaces de búsqueda en Beatport, Spotify y YouTube.
- El audio nunca se guarda: se borra al terminar cada trabajo.

> [!WARNING]
> Herramienta de uso personal. Descargar contenido de YouTube puede contravenir sus términos de
> servicio; la opción recomendada es usar tu propio archivo. El audio nunca se almacena ni se
> redistribuye.

## Requisitos

- Windows 10/11 con WebView2 (viene con Windows 11)
- Python 3.12 y [uv](https://docs.astral.sh/uv/)
- Node.js 22 o superior (solo para compilar la interfaz)
- `ffmpeg` y `ffprobe` en el PATH

## Instalación

```powershell
git clone https://github.com/luzonventura/SetID.git
cd SetID\frontend
npm ci
npm run build
cd ..\backend
uv sync --all-extras
```

## Uso

### App de escritorio

```powershell
cd backend
uv run setid-app
```

Pega un enlace o arrastra un archivo de audio a la ventana. El proveedor, las claves de API, el
presupuesto y el resto de ajustes están en la pestaña **Ajustes**.

### Ejecutable

```powershell
cd backend
uv run python scripts/build_app.py --shortcuts
```

Genera `backend\dist\Wave\` con `Wave.exe` (la app) y `wave-cli.exe` (la CLI, que la app
también usa para ejecutar yt-dlp), y crea accesos directos en Inicio y en el Escritorio. Sin
`--shortcuts` solo construye. La [CI](https://github.com/luzonventura/SetID/actions/workflows/ci.yml)
publica este mismo ejecutable como artefacto (`Wave-windows`) en cada push. Si queda una build
o un acceso directo de cuando se llamaba SetID, el script los retira.

### Instalar en el Mac

Para Macs con Apple Silicon (M1 o posterior) y macOS 12 o superior. No hace falta instalar nada
más: ffmpeg va dentro de la app.

1. Descarga `Wave-<versión>-mac-arm64.dmg` de la
   [última release](https://github.com/luzonventura/SetID/releases/latest) (o del artefacto
   `Wave-mac` del flujo [Mac](https://github.com/luzonventura/SetID/actions/workflows/mac.yml)).
2. Ábrelo y arrastra **Wave** a la carpeta **Aplicaciones**. Si tenías SetID instalado, bórralo
   de Aplicaciones: Wave recoge su historial al abrirse.
3. Abre Wave desde Aplicaciones. La primera vez macOS dirá que no puede comprobar el
   desarrollador y no la abrirá: es normal, la app no está firmada con una cuenta de Apple (cuesta
   99 $ al año).
4. Ve a **Ajustes del Sistema → Privacidad y seguridad**, baja hasta el aviso sobre Wave y pulsa
   **Abrir igualmente**. Confirma con tu contraseña. A partir de ahí se abre normal. (Desde macOS
   15 Sequoia el truco de clic derecho → Abrir ya no basta.)

Si prefieres la Terminal, esto quita el bloqueo de una vez:

```bash
xattr -dr com.apple.quarantine /Applications/Wave.app
```

Las claves de API se guardan en el Llavero y los datos en `~/Library/Application Support/Wave/`.

El `.dmg` lo genera el flujo [`mac.yml`](.github/workflows/mac.yml) en un Mac de GitHub, a mano o al
subir una etiqueta `v*` (entonces se adjunta a la release). En un Mac propio:
`SETID_FFMPEG_DIR=<carpeta con ffmpeg y ffprobe> uv run --with pillow python scripts/build_app.py --dmg`
(necesita `brew install create-dmg`).

### CLI

```powershell
cd backend

# Set sintético para probar sin gastar consultas
uv run setid --make-demo demo.wav
uv run setid --provider fake demo.wav

# Un archivo propio o un enlace
uv run setid --provider shazam "C:\ruta\a\mi-set.mp3"
uv run setid --provider shazam "https://www.youtube.com/watch?v=..."

# Opciones útiles
uv run setid --step 60 --max-queries 100 --json <url|archivo>
uv run setid --no-community <url>
```

La CLI lee la configuración de `backend\.env` (ver [`.env.example`](backend/.env.example)).

## Proveedores

| Proveedor  | Coste                       | Notas                                                           |
| ---------- | --------------------------- | --------------------------------------------------------------- |
| `fake`     | Gratis                      | Determinista. Solo reconoce los tonos del set de demo.          |
| `shazam`   | Gratis                      | **API no oficial** (`shazamio`). Puede dejar de funcionar.      |
| `acrcloud` | Prueba gratuita             | Clave y secreto en Ajustes o en `SETID_ACRCLOUD_*`.             |
| `audd`     | Unas pocas consultas gratis | Token en Ajustes o en `SETID_AUDD_API_TOKEN`. Sin confianza.    |

Un set de una hora con el paso por defecto (30 s) son unas 120 consultas.

## Tracklist de la comunidad

Con enlaces, mientras analiza el audio Wave lee también la descripción y los comentarios más
votados (con sus respuestas) mediante yt-dlp. No hace scraping de otras webs. Reconoce:

- Tracklists publicados (`12:30 Artista - Título`, `[1:02:10] …`, listas numeradas).
- Menciones sueltas (`45:10 Artista - Título 🔥`).
- Preguntas como `23:15 track id?` o «alguien sabe el tema del 1:02:00»: las **respuestas** se
  colocan en ese minuto.
- «unreleased», «forthcoming», «dubplate», «ID», «sin publicar»…, que se marcan como
  unreleased.
- En **SoundCloud**, cada comentario va pegado a un punto de la onda y casi nunca lleva la
  hora escrita: ese punto hace de marca de tiempo. Un «ID?» queda en su sitio, y el
  `@usuario: Artista - Título` que alguien deja en el mismo punto es su respuesta. Se leen
  todos los comentarios (en el orden de la onda), se reconocen los del propio artista y se
  descartan las reacciones («wow - insane») y los enlaces de autopromoción.

Todo aparece en la pestaña **Comunidad** y como sugerencia en los tramos `ID – ID`, siempre
marcado como **sin verificar** y sin mezclarse con lo que identifica la huella. Se desactiva en
Ajustes o con `--no-community`.

## Carátulas y preescuchas

Shazam y AudD devuelven la carátula y la preescucha de 30 s junto con el track. Para las que
falten, al terminar el análisis Wave busca artista y título en la API pública de búsqueda de
iTunes (sin clave ni cuenta), a un ritmo bajo y guardando el resultado en la base de datos para
no repetir consultas. Solo se aceptan imágenes de la CDN de Apple (`*.mzstatic.com`) y audio de
`*.itunes.apple.com`, siempre por https. La búsqueda en iTunes se desactiva en Ajustes.

La preescucha suena al pulsar la carátula del track; solo suena una a la vez y se para al salir
de la pantalla del set. Los tracks que no están en el catálogo de Apple (unreleased, IDs…) no
tienen preescucha.

## Tracks vistos

Cada track identificado tiene una marca de **visto**. Es por track, no por set: si un tema
suena en varios sets, aparece marcado en todos. En el tracklist se puede **ocultar lo visto**
para quedarse solo con lo que falta por escuchar.

## Escuchar el set

Con el análisis terminado aparece, justo antes del tracklist, la sección desplegable
**Escuchar el set**. Plegada es una línea con el play, lo que suena y el tiempo; abierta muestra
el reproductor, los controles y la **forma de onda** del set (graves, medios y agudos, como en
un reproductor de DJ), que sirve de barra para moverse: pulsar en ella hace sonar el set desde
ese punto.

- **Enlaces de YouTube y SoundCloud:** su reproductor oficial, incrustado en la app. No se
  descarga ni se guarda nada.
- **Archivos propios:** se reproduce el archivo desde donde está en tu disco (MP3, M4A, WAV,
  FLAC, OGG). Si lo has movido o borrado desde el análisis, la app lo avisa.

La forma de onda se calcula durante el análisis (solo se guardan unos KB, nunca el audio). Para
los sets analizados antes de que existiera, **Dibujar la onda** descarga el audio un momento
(sin gastar consultas), la dibuja y lo borra; en los archivos propios se dibuja sola.

Mientras suena, la fila del track se marca en el tracklist, el cabezal avanza por la vista
general y la aguja del plato sigue la posición real. **Ir al track** lleva de lo que suena a su
fila. Al revés, pulsar la hora de un track, su bloque en la vista general, su banda en el disco
o su carátula en el mosaico hace sonar el set desde ahí. Pulsar en cualquier punto de la vista
general salta a ese momento. Al bajar por el tracklist aparece un mini reproductor abajo. La
barra espaciadora pone y quita la pausa, y solo suena una cosa a la vez: una preescucha pausa
el set y viceversa.

## Arquitectura

```mermaid
flowchart LR
    UI["Interfaz React<br/>(WebView2)"] -- "window.pywebview.api" --> API["Api (puente)"]
    API --> JM["JobManager<br/>1 worker, cola persistente"]
    JM -- eventos --> UI
    JM --> P["Pipeline<br/>validar → descargar → normalizar<br/>→ segmentar → reconocer → agregar"]
    P --> YT["yt-dlp / ffmpeg<br/>(sin shell)"]
    P --> PR["Proveedor<br/>Shazam · ACRCloud · AudD · Fake"]
    JM --> DB[("SQLite (WAL)<br/>historial, caché,<br/>presupuesto diario")]
    API --> ST["settings.json +<br/>Administrador de credenciales"]
```

Los datos de la app viven en `%LOCALAPPDATA%\Wave\` (en el Mac,
`~/Library/Application Support/Wave/`). Si existe la carpeta de SetID y aún no la de Wave, se
renombra al abrir la app; si no se puede (SetID sigue abierto), se sigue usando la de SetID. Los
archivos internos (`setid.db`, el paquete `setid` y las variables `SETID_*`) conservan el nombre:

| Ruta             | Contenido                                                 |
| ---------------- | --------------------------------------------------------- |
| `setid.db`       | Historial, tracklists, cachés y presupuesto diario        |
| `settings.json`  | Ajustes (las claves van al Administrador de credenciales) |
| `logs\setid.log` | Registro en JSON, rotativo y sin secretos                 |
| `tmp\`           | Audio temporal; se borra al terminar cada trabajo         |

```text
SetID/
├── backend/
│   ├── packaging/        Spec de PyInstaller y puntos de entrada del ejecutable
│   ├── scripts/          Build del ejecutable y generación del icono
│   ├── src/setid/
│   │   ├── app/          Ventana de pywebview y puente con la interfaz
│   │   ├── audio/        ffmpeg, segmentación y set de demo
│   │   ├── db/           SQLite, migraciones de Alembic y presupuesto
│   │   ├── jobs/         Cola de trabajos y vistas para la interfaz
│   │   ├── providers/    Shazam, ACRCloud, AudD y proveedor falso
│   │   └── sources/      Validación de URLs y yt-dlp
│   └── tests/
└── frontend/
    └── src/
        ├── api/          Puente tipado y backend simulado para el navegador
        ├── components/   Piezas de la interfaz
        ├── lib/          Formato de tiempos, carátulas y enrutado
        ├── screens/      Inicio, trabajo y ajustes
        ├── state/        Estado de los trabajos (reducer + contexto)
        ├── three/        Tocadiscos 3D (React Three Fiber) y sus texturas
        └── test/
```

## Desarrollo

Comprobaciones (las mismas que ejecuta la [CI](.github/workflows/ci.yml)):

```powershell
cd backend
uv run ruff check .
uv run ruff format --check .
uv run mypy
uv run pytest

cd ..\frontend
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Para formatear: `uv run ruff format .` en `backend` y `npm run format` en `frontend`.

Interfaz con recarga en caliente:

```powershell
cd frontend
npm run dev    # en el navegador usa un backend simulado
```

O dentro de la app real, con el servidor de Vite en marcha:

```powershell
cd backend
$env:SETID_DEV_URL = "http://localhost:5173"
uv run setid-app
```

El logo se regenera con `uv run python scripts/make_icon.py` (iconos `.ico` y `.icns` y
`favicon.svg`).

## Seguridad

El modelo de amenazas (STRIDE), las mitigaciones y los riesgos residuales están en
[SECURITY.md](SECURITY.md).

## Licencia

[MIT](LICENSE).
