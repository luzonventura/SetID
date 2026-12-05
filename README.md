<p align="center">
  <img src="backend/src/waveapp/app/assets/wave-256.png" width="96" alt="Wave" />
</p>

<h1 align="center">Wave</h1>

<p align="center">Pega un set de DJ y descubre qué suena en cada momento.</p>

<p align="center">
  <a href="https://github.com/luzonventura/Wave/actions/workflows/ci.yml"><img src="https://github.com/luzonventura/Wave/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licencia-MIT-blue.svg" alt="Licencia: MIT" /></a>
  <img src="https://img.shields.io/badge/python-3.12-blue.svg" alt="Python 3.12" />
  <img src="https://img.shields.io/badge/plataforma-Windows%20%7C%20macOS-0078D6.svg" alt="Windows y macOS" />
</p>

---

Wave saca el tracklist de un set de DJ. Pegas un enlace de YouTube o SoundCloud, o eliges un
archivo de audio, y devuelve cada track con su marca de tiempo.

- **App de escritorio** (React en WebView2, con un tocadiscos 3D que dibuja el set sobre el
  disco) y **CLI**.
- **Reconocimiento** con Shazam, ACRCloud o AudD; lo que no se identifica queda como `ID – ID`.
- **Tracklist de la comunidad**: lo que dicen la descripción y los comentarios, como sugerencia.
- **Carátulas y preescuchas de 30 s** de cada track.
- **Escucha el set dentro de la app**, sincronizado con el tracklist.
- **Exporta** a TXT, CSV, JSON y M3U, con enlaces a Beatport, Spotify y YouTube.

> [!WARNING]
> Herramienta de uso personal. Descargar contenido de YouTube puede contravenir sus términos de
> servicio; la opción recomendada es usar tu propio archivo. El audio nunca se guarda: se borra al
> terminar cada análisis.

## Requisitos

- Windows 10/11 con WebView2 (viene con Windows 11)
- Python 3.12 y [uv](https://docs.astral.sh/uv/)
- Node.js 22 o superior (solo para compilar la interfaz)
- `ffmpeg` y `ffprobe` en el PATH

En el Mac no hace falta nada de esto: ver [Instalar en el Mac](#instalar-en-el-mac).

## Instalación

```powershell
git clone https://github.com/luzonventura/Wave.git
cd Wave\frontend
npm ci
npm run build
cd ..\backend
uv sync --all-extras
```

## Uso

### App de escritorio

```powershell
cd backend
uv run wave-app
```

Pega un enlace o arrastra un archivo de audio a la ventana. El proveedor, las claves de API y el
presupuesto de consultas están en **Ajustes**.

### Ejecutable

```powershell
cd backend
uv run python scripts/build_app.py --shortcuts
```

Genera `backend\dist\Wave\` con `Wave.exe` (la app) y `wave-cli.exe` (la CLI), y crea accesos
directos en Inicio y en el Escritorio. Sin `--shortcuts` solo construye. La
[CI](https://github.com/luzonventura/Wave/actions/workflows/ci.yml) publica este mismo
ejecutable como artefacto (`Wave-windows`) en cada push.

### Instalar en el Mac

Para Macs con Apple Silicon (M1 o posterior) y macOS 12 o superior. ffmpeg ya va dentro.

1. Descarga `Wave-<versión>-mac-arm64.dmg` de la
   [última release](https://github.com/luzonventura/Wave/releases/latest).
2. Ábrelo y arrastra **Wave** a **Aplicaciones**.
3. La primera vez macOS no la abrirá, porque la app no está firmada con una cuenta de Apple. Ve a
   **Ajustes del Sistema → Privacidad y seguridad** y pulsa **Abrir igualmente** junto al aviso
   sobre Wave. Desde entonces se abre normal.

Si prefieres la Terminal, esto quita el bloqueo de una vez:

```bash
xattr -dr com.apple.quarantine /Applications/Wave.app
```

El `.dmg` lo genera el flujo [`mac.yml`](.github/workflows/mac.yml) al subir una etiqueta `v*`.

### CLI

```powershell
cd backend

# Un set sintético, para probar sin gastar consultas
uv run wave --make-demo demo.wav
uv run wave --provider fake demo.wav

# Un archivo propio o un enlace
uv run wave --provider shazam "C:\ruta\a\mi-set.mp3"
uv run wave --provider shazam "https://www.youtube.com/watch?v=..."

# Un fragmento por minuto, como mucho 100 consultas, y el resultado en JSON
uv run wave --step 60 --max-queries 100 --json <url|archivo>
```

La CLI lee la configuración de `backend\.env` (ver [`.env.example`](backend/.env.example)).

## Cómo funciona

Cada set recorre el análisis de arriba abajo: del enlace o el archivo al tracklist, con la comunidad y las carátulas como extras.

```mermaid
---
config:
  markdownAutoWrap: false
  flowchart:
    htmlLabels: true
    curve: basis
    wrappingWidth: 400
---
flowchart TB
    IN[/"<b>Un set</b><br/>enlace de YouTube o SoundCloud,<br/>o archivo de audio"/]
    UI["<b>App de escritorio</b><br/>React en WebView2"]
    CLI["<b>CLI</b><br/>wave"]
    JOBS["<b>Cola de trabajos</b><br/>un análisis cada vez"]
    DB[("<b>SQLite</b><br/>historial, caché<br/>y presupuesto")]

    subgraph PIPE["Análisis"]
        VAL["<b>1 · Validar</b><br/>lista blanca de URLs"]
        DL["<b>2 · Descargar</b><br/>yt-dlp, a una carpeta temporal"]
        NORM["<b>3 · Normalizar</b><br/>ffmpeg y forma de onda"]
        SEG["<b>4 · Segmentar</b><br/>12 s cada 30 s"]
        REC["<b>5 · Reconocer</b><br/>con límite de ritmo"]
        AGG["<b>6 · Agregar</b><br/>tracklist con tiempos"]
        VAL --> DL --> NORM --> SEG --> REC --> AGG
    end

    subgraph WEB["Internet"]
        SRC(["<b>YouTube · SoundCloud</b>"])
        PROV(["<b>Shazam · ACRCloud · AudD</b>"])
        ITUNES(["<b>iTunes</b>"])
    end

    COM["<b>Comunidad</b><br/>descripción y comentarios"]
    ART["<b>Carátulas y preescuchas</b>"]
    OUT[/"<b>Tracklist</b><br/>TXT · CSV · JSON · M3U"/]

    IN --> UI & CLI
    UI -- "puente pywebview" --> JOBS
    JOBS <-.-> DB
    JOBS --> VAL
    CLI --> VAL
    DL <--> SRC
    VAL -. "con enlaces" .-> COM
    COM <--> SRC
    REC <-- "huella de cada fragmento" --> PROV
    AGG --> ART
    ART <-. "si faltan" .-> ITUNES
    AGG --> OUT

    classDef user fill:#fce7f3,stroke:#db2777,color:#1f2328,stroke-width:1.5px
    classDef ui fill:#dbeafe,stroke:#2563eb,color:#1f2328,stroke-width:1.5px
    classDef core fill:#ede9fe,stroke:#7c3aed,color:#1f2328,stroke-width:1.5px
    classDef side fill:#fef3c7,stroke:#d97706,color:#1f2328,stroke-width:1.5px
    classDef store fill:#dcfce7,stroke:#16a34a,color:#1f2328,stroke-width:1.5px
    classDef ext fill:#f3f4f6,stroke:#6b7280,color:#1f2328,stroke-width:1.5px

    class IN,OUT user
    class UI,CLI,JOBS ui
    class VAL,DL,NORM,SEG,REC,AGG core
    class COM,ART side
    class DB store
    class SRC,PROV,ITUNES ext

    style PIPE fill:none,stroke:#7c3aed,stroke-width:1.5px,stroke-dasharray:6 4
    style WEB fill:none,stroke:#6b7280,stroke-width:1.5px,stroke-dasharray:3 3
```

<sub>Rosa: lo que entra y lo que sale · Azul: cómo lo usas · Violeta: el análisis · Amarillo: extras · Verde: lo que se guarda en tu equipo · Gris: servicios de internet.</sub>

### Reconocimiento

Wave corta el set en fragmentos (uno cada 30 s por defecto), los identifica con el proveedor
elegido y une los resultados, tolerando huecos, falsos positivos y transiciones. Un set de una
hora son unas 120 consultas, y hay un presupuesto diario para no pasarse.

| Proveedor | Coste | Notas |
| --------- | ----- | ----- |
| `shazam` | Gratis | API no oficial (`shazamio`): puede dejar de funcionar. |
| `acrcloud` | Prueba gratuita | Clave y secreto en Ajustes. |
| `audd` | Unas pocas consultas gratis | Token en Ajustes. |
| `fake` | Gratis | Solo para pruebas: reconoce el set de demo. |

### Tracklist de la comunidad

Con enlaces, Wave lee también la descripción y los comentarios más votados: tracklists
publicados, menciones sueltas con su minuto y las respuestas a «track id?». En SoundCloud, cada
comentario se coloca en el punto de la onda donde se dejó. Todo aparece en la pestaña
**Comunidad**, marcado como **sin verificar** y sin mezclarse con lo que identifica la huella.

### Carátulas y preescuchas

Cada track trae su carátula y una preescucha de 30 s, que suena al pulsar la carátula. Si el
proveedor no las da, Wave las busca en el catálogo público de iTunes. Cada track se puede
marcar como **visto**, en todos los sets a la vez, y ocultar lo visto del tracklist.

### Escuchar el set

Al terminar el análisis, **Escuchar el set** reproduce el set dentro de la app: los enlaces con
su reproductor oficial y los archivos desde tu disco, sin descargar ni copiar nada. La forma de
onda sirve de barra, el track que suena se marca en el tracklist y al pulsar la hora de cualquier
track el set salta a ese momento.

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
```

Para trabajar en la interfaz sin el motor, `npm run dev` en `frontend` abre la app en el
navegador con un backend simulado. Para verla dentro de la app real, arranca la app con
`$env:WAVE_DEV_URL = "http://localhost:5173"`.

### Estructura

| Carpeta | Contenido |
| ------- | --------- |
| `backend/src/waveapp/` | El motor: descarga, segmentación, reconocimiento y agregación |
| `backend/src/waveapp/app/` | La ventana (pywebview) y el puente con la interfaz |
| `backend/scripts/` | Construir el ejecutable y regenerar el logo |
| `backend/packaging/` | Configuración de PyInstaller |
| `frontend/src/` | La interfaz (React, TypeScript, Tailwind) y el tocadiscos 3D |

### Datos

Todo lo de la app vive en `%LOCALAPPDATA%\Wave\` (en el Mac, `~/Library/Application Support/Wave/`):
historial, tracklists, cachés, presupuesto, ajustes y registros. Las claves de API van al
Administrador de credenciales (o al Llavero) y el audio temporal se borra al terminar.

## Seguridad

El modelo de amenazas y cómo comunicar un problema están en [SECURITY.md](SECURITY.md).

## Licencia

[MIT](LICENSE)
