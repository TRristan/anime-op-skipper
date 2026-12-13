<p align="center">
  <img src="logo/final/chispa-icon.svg" alt="Anime OP Skipper" width="112" height="112">
</p>

<h1 align="center">Anime OP Skipper</h1>

<p align="center">
  <b>Extensión de Chrome que salta solos los openings de anime</b><br>
  y además tiene modo maratón, avisa del relleno y marca tu progreso en AniList.
</p>

<p align="center">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-ff5c8a">
  <img alt="Versión" src="https://img.shields.io/badge/versi%C3%B3n-1.3.0-8b5cf6">
  <img alt="Licencia MIT" src="https://img.shields.io/badge/licencia-MIT-555">
</p>

<p align="center">
  <a href="https://github.com/TRristan/anime-op-skipper/releases/latest/download/anime-op-skipper.zip">
    <img alt="Descargar la extensión (ZIP)" src="https://img.shields.io/badge/Descargar%20la%20extensi%C3%B3n-ZIP-ff5c8a?style=for-the-badge&logo=googlechrome&logoColor=white">
  </a>
  <br><sub>Luego sigue los pasos de <a href="#-cómo-agregar-la-extensión-a-chrome">cómo agregarla a Chrome</a> (2 minutos, sin git).</sub>
</p>

---

## ✨ Qué hace

| | Función | En pocas palabras |
|---|---|---|
| ⏭ | **Salta los openings** | Detecta qué anime y qué episodio estás viendo y salta el opening en el momento exacto, con los tiempos de [AniSkip](https://aniskip.com). Si quieres, también salta los endings y los resúmenes. |
| 🖱️ | **Pulsa "Saltar intro" por ti** | En webs que tienen ese botón (Crunchyroll, Netflix…), lo pulsa automáticamente. |
| ⌨️ | **Salto manual `Alt+S`** | Para animes sin datos: avanza 85 s (se puede cambiar). Puede recordar dónde saltaste para los siguientes episodios. |
| 🏃 | **Modo maratón** | Al empezar el ending pasa solo al siguiente episodio, con una cuenta atrás que puedes cancelar. |
| 🍥 | **Relleno** | Te avisa si el episodio es de relleno (datos de [AnimeFillerList](https://www.animefillerlist.com)) y, si quieres, lo salta y te lleva al siguiente episodio canon. |
| 🔗 | **Sincroniza con AniList** | Conecta tu cuenta y cada episodio que terminas se marca en tu lista. El panel te dice por qué episodio vas. |

Funciona en cualquier web con un reproductor de vídeo normal (`<video>`), aunque el reproductor esté dentro de un iframe.

## 📸 Cómo se ve

**Mientras ves el episodio:** salta el opening solo (aviso arriba) y, en modo maratón, al empezar el ending cuenta atrás para pasar al siguiente episodio.

<p align="center"><img src="docs/screenshots/reproductor.png" alt="Aviso de opening saltado y cuenta atrás del modo maratón sobre el reproductor" width="820"></p>

**El panel de la extensión** (al pulsar el icono):

<table align="center"><tr>
<td align="center"><img src="docs/screenshots/panel.png" alt="Panel: anime detectado, tiempos del opening y progreso en AniList" width="300"><br><sub>Anime detectado, tiempos del opening y tu progreso en AniList</sub></td>
<td align="center"><img src="docs/screenshots/panel-relleno.png" alt="Panel: aviso de episodio de relleno y siguiente episodio canon" width="300"><br><sub>Episodio de relleno detectado: te lleva al siguiente canon</sub></td>
</tr></table>

<sub>Capturas de la extensión real sobre una página de demostración (<code>docs/demo/</code>); el reproductor es una imagen de ejemplo.</sub>

---

## 📥 Cómo agregar la extensión a Chrome

La extensión todavía no está en la Chrome Web Store, así que se instala en "modo desarrollador". Es seguro y solo se hace una vez.

1. **[⬇ Descarga la extensión (anime-op-skipper.zip)](https://github.com/TRristan/anime-op-skipper/releases/latest/download/anime-op-skipper.zip)**. Al pulsar el enlace se descarga directamente; no hace falta cuenta de GitHub ni git.
2. **Descomprime el ZIP** (clic derecho → *Extraer todo…*) en una carpeta que no vayas a borrar, por ejemplo en *Documentos*. Saldrá una carpeta llamada **`anime-op-skipper`**.
3. Abre Chrome y escribe en la barra de direcciones: `chrome://extensions`
4. Activa **Modo de desarrollador** (interruptor arriba a la derecha).
5. Pulsa **Cargar descomprimida** y elige la carpeta **`anime-op-skipper`** (la que contiene el archivo `manifest.json`).
6. Pulsa el icono de la pieza de puzle 🧩 de la barra de Chrome y fija **Anime OP Skipper** para tener el icono a mano.

¡Listo! Abre un episodio de anime y la extensión empezará a funcionar.

> **Actualizar:** vuelve a descargar el [ZIP](https://github.com/TRristan/anime-op-skipper/releases/latest/download/anime-op-skipper.zip) (siempre es la última versión), sustituye los archivos de la carpeta `anime-op-skipper` por los nuevos y pulsa ↻ en la tarjeta de la extensión en `chrome://extensions`. Al usar la misma carpeta, se conservan tus ajustes y tu conexión con AniList.
> Funciona igual en Edge, Brave, Opera y otros navegadores basados en Chromium (`edge://extensions`, `brave://extensions`…).

---

## 🎬 Cómo se usa

Abre un episodio en tu web de anime. Al pulsar el icono verás el panel:

- **Viendo ahora**: el anime y el episodio detectados, los tiempos del opening y del ending, el % de relleno y (si conectas AniList) por qué episodio vas.
- **⏩ Saltar** (`Alt+S`) y **⏭ Siguiente ep.**
- Pestañas con los ajustes: **Saltos · Maratón · Relleno · AniList**.

### Si detecta mal el anime o el episodio
Despliega **Corregir** en el panel:
- **ID de MyAnimeList**: el número de la URL `myanimelist.net/anime/52991/...`. Se recuerda para toda la serie.
- **Episodio real**: útil si la web numera las temporadas seguidas (por ejemplo, el "ep. 30" de la web es el ep. 2 de la temporada 2). Se guarda como desfase para toda la serie.

### 🏃 Modo maratón
- Se activa en la pestaña **Maratón**. Cuando empieza el ending aparece *"Maratón: siguiente episodio en 5 s"*, con los botones **Cancelar** (o Esc) e **Ir ya**.
- Si no se conoce el ending, cambia de episodio cuando termina el vídeo.
- Para avanzar usa el botón "Siguiente episodio" de la web o, si no lo hay, cambia el número en la URL (`/ver/naruto-101` → `/ver/naruto-102`).
- Al cambiar de página, Chrome sale de la pantalla completa (es una limitación del navegador).

### 🍥 Relleno
- Se salta **el episodio entero**, no minutos sueltos. Los episodios *mixtos* (parte canon, parte relleno) solo se avisan.
- La clasificación es de AnimeFillerList, hecha por fans. Para las series largas (Naruto, One Piece, Bleach, Boruto…) suele ser fiable.

### 🔗 Conectar AniList (una sola vez)
1. Pestaña **AniList** del panel → pulsa **Copiar** junto a la *Redirect URL*.
2. Ve a [anilist.co/settings/developer](https://anilist.co/settings/developer) → **Create New Client**, ponle el nombre que quieras y pega esa URL en **Redirect URL**.
3. Copia el **Client ID** (un número) en el panel y pulsa **Conectar**. Acepta en la ventana de AniList.

Un episodio cuenta como visto al llegar al ending (o al 85 %) si has reproducido al menos el 30 %. **Nunca baja tu progreso.** Si el anime no estaba en tu lista, lo añade como *Viendo*; con el último episodio lo pasa a *Completado*.

> La Redirect URL depende del ID que Chrome da a la extensión, y ese ID cambia si la cargas desde otra carpeta. Si mueves la carpeta, actualiza la URL en AniList.

---

## 🔒 Privacidad

- No hay servidores propios ni analíticas. Todo se guarda en tu navegador.
- La extensión solo se conecta a: **AniSkip** (tiempos), **AniList** y **Jikan** (identificar el anime), **AnimeFillerList** (relleno) y, si la conectas, a **tu cuenta de AniList**. Lo único que envía es el nombre del anime y el número de episodio.
- El acceso a AniList se guarda solo en tu navegador y puedes quitarlo con **Desconectar** o desde los ajustes de AniList.
- Necesita acceso a todas las webs porque tiene que encontrar el reproductor de vídeo en cualquier web de anime. No lee ni envía nada más de esas páginas.

---

## ❓ Preguntas frecuentes

**No salta el opening.** Abre el panel. Si pone que AniSkip no tiene el opening de ese episodio, usa `Alt+S` (y activa *Recordar mi salto manual*). Si el anime o el episodio está mal detectado, corrígelo en **Corregir**.

**El atajo `Alt+S` no funciona.** Puede estar ocupado por otra extensión. Cámbialo en `chrome://extensions/shortcuts`.

**¿Funciona con YouTube o Twitch?** Ignora los vídeos de menos de 5 minutos y solo actúa cuando detecta un anime, así que en otras webs no hace nada.

---

## 🛠️ Para desarrolladores

```
anime-op-skipper/     ← la extensión (esta es la carpeta que se carga en Chrome)
  manifest.json       Manifest V3
  background.js       service worker: identifica el anime, tiempos de AniSkip, relleno, AniList
  content.js          en cada página/iframe: detección, saltos, maratón, avisos
  shared.js           ajustes por defecto y utilidades (títulos, URLs, relleno)
  popup.html/css/js   panel
  icons/              iconos PNG y SVG
logo/                 logo (SVG), conceptos y guía de uso (logo/GUIA-LOGO.md)
tests/                páginas de prueba en el navegador
docs/                 capturas del README (docs/screenshots) y páginas de demostración para hacerlas (docs/demo)
```

**Pruebas** (sin dependencias; solo PowerShell y Chrome):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tests/fetch-fixtures.ps1   # descarga las páginas de AnimeFillerList para las pruebas
powershell -NoProfile -ExecutionPolicy Bypass -File tests/server.ps1           # sirve el proyecto en http://localhost:8765
```

Abre estas páginas y ejecuta en la consola:

| Página | Comando | Qué prueba |
|---|---|---|
| `/tests/content.html` | `await __runTests()` | Salto de openings, botones, `Alt+S` |
| `/tests/features.html` | `await __runTests()` | Modo maratón, avisos de relleno |
| `/tests/features.html?skipFiller=1` | `await __runSkipFiller()` | Saltar relleno |
| `/tests/anilist.html` | `await __runTests()` | Conexión y sincronización con AniList (simulado) |
| `/tests/background.html` | `await call({type:'pageInfo', info:{series:'Naruto', episode:101}})` | Service worker con las APIs reales |

---

## 🙏 Créditos

- Tiempos de opening y ending: [AniSkip](https://aniskip.com) (comunidad).
- Datos de anime: [AniList](https://anilist.co) y [Jikan](https://jikan.moe) (MyAnimeList).
- Relleno: [AnimeFillerList](https://www.animefillerlist.com).

Este proyecto no está afiliado a ninguno de estos servicios ni a ninguna web de streaming.

## 📄 Licencia

[MIT](LICENSE)
