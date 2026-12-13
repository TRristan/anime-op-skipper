/* Utilidades compartidas: content script, service worker y popup. */
var AOS = (typeof AOS !== 'undefined') ? AOS : {};

(function (ns) {
  ns.DEFAULT_SETTINGS = {
    enabled: true,          // interruptor general
    skipOp: true,           // saltar openings
    skipEd: false,          // saltar endings
    skipRecap: false,       // saltar resúmenes
    autoClickButtons: true, // pulsar botones "Saltar intro" de la propia web
    useAniSkip: true,       // usar la base de datos de AniSkip
    learn: false,           // recordar el salto manual para animes sin datos
    manualSkipSeconds: 85,  // cuánto avanza el atajo Alt+S
    notify: true,           // mostrar aviso al saltar
    marathon: false,        // al llegar al ending, pasar al siguiente episodio
    marathonCountdown: 5,   // segundos de cuenta atrás antes de cambiar de episodio
    fillerWarn: true,       // avisar de relleno
    skipFiller: false,      // saltar los episodios de relleno
    fillerWarnPercent: 10,  // a partir de qué % de relleno se avisa aunque el episodio sea canon
    anilistSync: true       // con la cuenta conectada, marcar en AniList los episodios vistos
  };

  ns.getSettings = async function () {
    const { settings } = await chrome.storage.sync.get('settings');
    return Object.assign({}, ns.DEFAULT_SETTINGS, settings || {});
  };

  ns.normalize = function (s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFKD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  };

  ns.formatTime = function (sec) {
    sec = Math.max(0, Math.round(sec));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  };

  // ---------- Detección de "serie + episodio" a partir de títulos / URLs ----------

  const NB = '(?<![\\p{L}\\d])'; // "no precedido de letra o dígito"
  const EP_PATTERNS = [
    new RegExp('S\\d{1,2}\\s*E(\\d{1,4})(?!\\d)', 'iu'),
    new RegExp(NB + '(?:episode|episodio|épisode|episódio|epis[oó]dio|folge|eps?|cap[ií]tulo|cap)\\.?\\s*(?:n[º°o]\\.?\\s*)?#?\\s*(\\d{1,4})(?![\\d])', 'iu'),
    new RegExp('(?:^|\\s)#(\\d{1,4})(?!\\d)', 'u'),
    new RegExp('\\s[-–—:|]\\s*(\\d{1,4})(?=\\s*(?:[-–—|(\\[]|$|sub|dub|vostfr|online|espa|english|legendado|latino|hd))', 'iu'),
    new RegExp('\\s(\\d{1,4})\\s*$', 'u')
  ];

  const SITE_NAMES = /^(crunchyroll|netflix|hidive|funimation|prime video|amazon|disney\+?|animeflv|jkanime|tioanime|monoschinos\d*|animeav1|animefenix|animelatinohd|latanime|9anime|aniwave|zoro(\.to)?|hianime|aniwatch|gogoanime|anitaku|animepahe|animixplay|kickassanime|allanime|allmanga|miruro|youtube|bilibili|animesaturn|animeunity|voiranime|anime-sama|betteranime|goyabu|animefire|animesonline|.*\.(com|net|org|to|tv|io|me|cc|ws|lol|bz|si|pe|in))$/i;

  const NOISE = /\b(watch|ver|mira|assistir|regarder|guarda|online|gratis|free|full ?hd|hd|1080p|720p|sub(bed|titulado)?|dub(bed|lado)?|english|espa[nñ]ol|latino|castellano|vostfr|vf|legendado|ita|streaming|stream|en linea|en l[ií]nea|completo)\b/giu;

  function cleanSeries(part, preferLast) {
    let segs = part
      .split(/\s[|•·»>]\s|\s[-–—]\s|\s[|]\s?|^[-–—|]\s|\s[-–—|]$/u)
      .map(x => x.trim())
      .filter(Boolean)
      .filter(x => !SITE_NAMES.test(x));
    if (!segs.length) return '';
    let s = preferLast ? segs.join(' ') : segs[0];
    s = s.replace(/[\[(][^\])]*[\])]/g, ' ')
      .replace(NOISE, ' ')
      .replace(/^[\s\-–—:|,.]+|[\s\-–—:|,.]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    return s.length >= 2 ? s : '';
  }

  /** "Frieren Episodio 5 - Crunchyroll" -> { series: "Frieren", episode: 5 } */
  ns.parseAnimeTitle = function (raw) {
    if (!raw) return null;
    const s = String(raw).replace(/\s+/g, ' ').trim();
    for (const re of EP_PATTERNS) {
      const m = re.exec(s);
      if (!m) continue;
      const episode = parseInt(m[1], 10);
      if (!(episode > 0 && episode < 3000)) continue;
      let series = cleanSeries(s.slice(0, m.index), true);
      if (!series) series = cleanSeries(s.slice(m.index + m[0].length), false);
      if (series) return { series, episode };
    }
    return null;
  };

  /** Patrones típicos de URL: /ver/frieren-5, /frieren/5/, /frieren-episode-5 */
  ns.parseAnimeUrl = function (url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    const path = decodeURIComponent(u.pathname).replace(/\/+$/, '');
    const slugToName = s => s.replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
    let m = /\/([^/]+?)-(?:episode|episodio|episodios|ep|capitulo|cap)-(\d{1,4})(?:-[^/]*)?$/i.exec(path);
    if (m) return { series: slugToName(m[1]), episode: +m[2] };
    m = /\/(?:ver|watch|anime|episode|episodio|v)\/([^/]+?)-(\d{1,4})$/i.exec(path);
    if (m) return { series: slugToName(m[1]), episode: +m[2] };
    m = /\/([a-z][^/]{2,}?)\/(\d{1,4})$/i.exec(path);
    if (m && !/^(page|pagina|season|temporada|\d+)$/i.test(m[1])) return { series: slugToName(m[1]), episode: +m[2] };
    return null;
  };

  /** Cambia el número de episodio dentro de la URL (/ver/frieren-5 -> /ver/frieren-6). null si no aparece. */
  ns.replaceEpisodeInUrl = function (url, fromEp, toEp) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    if (!(fromEp > 0 && toEp > 0)) return null;
    const re = new RegExp('(^|\\D)' + fromEp + '(?!\\d)', 'g');
    const path = u.pathname;
    let last = -1, m;
    while ((m = re.exec(path))) last = m.index + m[1].length;
    if (last >= 0) {
      u.pathname = path.slice(0, last) + toEp + path.slice(last + String(fromEp).length);
      return u.toString();
    }
    for (const [k, val] of u.searchParams) {
      if (/^(ep|episode|episodio|e|cap|capitulo|chapter)$/i.test(k) && val === String(fromEp)) {
        u.searchParams.set(k, String(toEp));
        return u.toString();
      }
    }
    return null;
  };

  // ---------- AnimeFillerList ----------

  ns.decodeEntities = function (s) {
    return String(s)
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
      .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  };

  /** Variantes de un nombre: "Bleach: TYBW (Bleach: Sennen Kessen-hen)" -> completo, antes del paréntesis, dentro. */
  ns.nameVariants = function (name) {
    const out = new Set([ns.normalize(name)]);
    const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(name);
    if (m) { out.add(ns.normalize(m[1])); out.add(ns.normalize(m[2])); }
    out.delete('');
    return [...out];
  };

  /** Índice de /shows -> [{ slug, name }] */
  ns.parseFillerIndex = function (html) {
    const out = [];
    const re = /<a href="\/shows\/([^"#?]+)">([^<]+)<\/a>/g;
    let m;
    while ((m = re.exec(html))) out.push({ slug: m[1], name: ns.decodeEntities(m[2]).trim() });
    return out;
  };

  /** Página de una serie -> { title, types } donde types[ep] = 'c' canon manga, 'a' canon anime, 'm' mixto, 'f' relleno. */
  ns.parseFillerPage = function (html) {
    const h1 = /<h1[^>]*>([^<]*)<\/h1>/.exec(html);
    const title = h1 ? ns.decodeEntities(h1[1]).replace(/\s*filler list\s*$/i, '').trim() : '';
    const CODE = { 'manga_canon': 'c', 'anime_canon': 'a', 'mixed_canon/filler': 'm', 'filler': 'f' };
    const chars = [];
    const re = /<tr class="([a-z_\/]+)[^"]*" id="eps-(\d+)"/g;
    let m, max = 0;
    while ((m = re.exec(html))) {
      const ep = +m[2];
      if (!CODE[m[1]] || ep < 1 || ep > 5000) continue;
      chars[ep] = CODE[m[1]];
      if (ep > max) max = ep;
    }
    let types = '';
    for (let i = 0; i <= max; i++) types += chars[i] || '-';
    return { title, types };
  };

  /** Resumen de relleno para un episodio concreto. */
  ns.fillerSummary = function (types, episode) {
    let total = 0, filler = 0, mixed = 0;
    for (const ch of types) {
      if (ch === '-') continue;
      total++;
      if (ch === 'f') filler++;
      else if (ch === 'm') mixed++;
    }
    let nextCanon = null;
    if (episode) {
      for (let e = episode + 1; e < types.length; e++) {
        if (types[e] !== '-' && types[e] !== 'f') { nextCanon = e; break; }
      }
    }
    return {
      total, filler, mixed,
      percent: total ? Math.round(filler * 100 / total) : 0,
      epType: (episode && types[episode] && types[episode] !== '-') ? types[episode] : null,
      nextCanon
    };
  };
})(AOS);

if (typeof module !== 'undefined') module.exports = AOS;
