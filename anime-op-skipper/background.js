/* Service worker: identifica el anime (AniList/Jikan -> MyAnimeList), tiempos de OP/ED (AniSkip) y relleno (AnimeFillerList). */
importScripts('shared.js');

const DAY = 24 * 3600 * 1000;
const MAL_TTL = 30 * DAY;
const SKIP_TTL = 3 * DAY;
const SKIP_MISS_TTL = 6 * 3600 * 1000;

const tabKey = id => 'tab_' + id;

async function getTabState(tabId) {
  const k = tabKey(tabId);
  return (await chrome.storage.session.get(k))[k] || null;
}
async function setTabState(tabId, st) {
  await chrome.storage.session.set({ [tabKey(tabId)]: st });
}
function broadcast(tabId, state) {
  // Sin frameId => llega a todos los frames de la pestaña (el vídeo suele estar en un iframe).
  chrome.tabs.sendMessage(tabId, { type: 'state', state }).catch(() => {});
}

// ---------------- APIs externas ----------------

async function searchMal(series) {
  const key = AOS.normalize(series);
  const { malCache = {} } = await chrome.storage.local.get('malCache');
  const c = malCache[key];
  if (c && Date.now() - c.t < MAL_TTL) return c.v;

  // AniList primero (rápido y estable); Jikan como respaldo.
  let candidates = null, lastErr = null;
  for (const search of [searchAniList, searchJikan]) {
    try { candidates = await search(series); break; } catch (e) { lastErr = e; }
  }
  if (!candidates) throw lastErr;

  let best = null, bestScore = -Infinity;
  candidates.forEach((a, i) => {
    const names = a.names.filter(Boolean).map(AOS.normalize);
    let score = -i;
    if (names.includes(key)) score += 100;
    else if (names.some(n => n.startsWith(key) || key.startsWith(n))) score += 20;
    if (a.type === 'TV') score += 5;
    if (/^(music|pv|cm)$/i.test(a.type || '')) score -= 50;
    if (score > bestScore) { bestScore = score; best = a; }
  });

  const v = best ? { malId: best.malId, title: best.title, names: best.names.filter(Boolean).slice(0, 12) } : null;
  malCache[key] = { t: Date.now(), v };
  await chrome.storage.local.set({ malCache });
  return v;
}

async function anilist(query, variables) {
  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ query, variables })
  });
  if (!res.ok) throw new Error('AniList respondió ' + res.status);
  return (await res.json()).data;
}

async function searchAniList(series) {
  const data = await anilist(
    'query($s:String){Page(perPage:10){media(search:$s,type:ANIME){idMal format title{romaji english native} synonyms}}}',
    { s: series });
  return data.Page.media.filter(m => m.idMal).map(m => ({
    malId: m.idMal,
    title: m.title.english || m.title.romaji,
    type: m.format,
    names: [m.title.romaji, m.title.english, m.title.native, ...(m.synonyms || [])]
  }));
}

async function searchJikan(series) {
  const res = await fetch('https://api.jikan.moe/v4/anime?limit=10&q=' + encodeURIComponent(series));
  if (!res.ok) throw new Error('Jikan respondió ' + res.status);
  const { data = [] } = await res.json();
  return data.map(a => ({
    malId: a.mal_id,
    title: a.title_english || a.title,
    type: a.type,
    names: [a.title, a.title_english, a.title_japanese, ...(a.title_synonyms || []), ...((a.titles || []).map(t => t.title))]
  }));
}

async function getMalInfo(malId) {
  try {
    const data = await anilist('query($id:Int){Media(idMal:$id,type:ANIME){title{romaji english native} synonyms}}', { id: malId });
    const m = data.Media;
    if (!m) return null;
    return {
      title: m.title.english || m.title.romaji,
      names: [m.title.romaji, m.title.english, m.title.native, ...(m.synonyms || [])].filter(Boolean).slice(0, 12)
    };
  } catch (e) { return null; }
}

// ---------------- Relleno (AnimeFillerList) ----------------

const AFL = 'https://www.animefillerlist.com';

async function getFillerIndex() {
  const { fillerIndex } = await chrome.storage.local.get('fillerIndex');
  if (fillerIndex && Date.now() - fillerIndex.t < 7 * DAY) return fillerIndex.v;
  const res = await fetch(AFL + '/shows');
  if (!res.ok) throw new Error('AnimeFillerList respondió ' + res.status);
  const v = AOS.parseFillerIndex(await res.text());
  await chrome.storage.local.set({ fillerIndex: { t: Date.now(), v } });
  return v;
}

/** Busca la serie en AnimeFillerList por cualquiera de sus nombres. Devuelve { show, slug, types } o null. */
async function findFiller(names) {
  const keys = new Set(names.filter(Boolean).flatMap(AOS.nameVariants));
  if (!keys.size) return null;
  const cacheKey = [...keys].sort().join('|');
  const { fillerCache = {} } = await chrome.storage.local.get('fillerCache');
  const c = fillerCache[cacheKey];
  if (c && Date.now() - c.t < (c.v ? 3 * DAY : DAY)) return c.v;

  const index = await getFillerIndex();
  let v = null;
  // Solo coincidencias exactas de nombre; luego se valida con el <h1> de la página
  // (la lista de AnimeFillerList tiene algunos enlaces cruzados).
  for (const show of index.filter(s => AOS.nameVariants(s.name).some(n => keys.has(n))).slice(0, 4)) {
    const res = await fetch(AFL + '/shows/' + show.slug);
    if (!res.ok) continue;
    const page = AOS.parseFillerPage(await res.text());
    if (page.types.length > 1 && AOS.nameVariants(page.title).some(n => keys.has(n))) {
      v = { show: page.title, slug: show.slug, types: page.types };
      break;
    }
  }

  fillerCache[cacheKey] = { t: Date.now(), v };
  const ks = Object.keys(fillerCache);
  if (ks.length > 100) ks.sort((a, b) => fillerCache[a].t - fillerCache[b].t).slice(0, ks.length - 100).forEach(k => delete fillerCache[k]);
  await chrome.storage.local.set({ fillerCache });
  return v;
}

async function fetchSkipTimes(malId, episode) {
  const key = malId + ':' + episode;
  const { skipCache = {} } = await chrome.storage.local.get('skipCache');
  const c = skipCache[key];
  if (c && Date.now() - c.t < (c.v.length ? SKIP_TTL : SKIP_MISS_TTL)) return c.v;

  const types = ['op', 'ed', 'mixed-op', 'mixed-ed', 'recap'].map(t => 'types[]=' + t).join('&');
  const res = await fetch(`https://api.aniskip.com/v2/skip-times/${malId}/${episode}?${types}&episodeLength=0`);
  let v = [];
  if (res.ok) {
    const j = await res.json();
    if (j.found && Array.isArray(j.results)) {
      v = j.results.map(r => ({
        type: r.skipType.replace('mixed-', ''),
        start: r.interval.startTime,
        end: r.interval.endTime,
        episodeLength: r.episodeLength || 0,
        source: 'aniskip'
      }));
    }
  } else if (res.status !== 404) {
    throw new Error('AniSkip respondió ' + res.status);
  }

  skipCache[key] = { t: Date.now(), v };
  // Evita que la caché crezca sin límite.
  const keys = Object.keys(skipCache);
  if (keys.length > 500) keys.sort((a, b) => skipCache[a].t - skipCache[b].t).slice(0, keys.length - 500).forEach(k => delete skipCache[k]);
  await chrome.storage.local.set({ skipCache });
  return v;
}

// ---------------- Resolución por pestaña ----------------

async function resolveTab(tabId) {
  const st = await getTabState(tabId);
  if (!st) return;
  const token = Date.now() + Math.random();
  const next = Object.assign({}, st, { token, intervals: [], error: null, mal: null, episode: null, filler: null });

  if (!st.info) {
    next.status = st.manualMal && st.manualEpisode ? 'loading' : 'no-detect';
  } else {
    next.status = 'loading';
  }
  await setTabState(tabId, next);
  broadcast(tabId, next);
  if (next.status !== 'loading') return;

  const settings = await AOS.getSettings();
  const { overrides = {}, episodeOffsets = {}, learned = {} } =
    await chrome.storage.local.get(['overrides', 'episodeOffsets', 'learned']);
  const key = st.info ? AOS.normalize(st.info.series) : '';

  try {
    let episode = st.manualEpisode
      || (st.info && st.info.episode ? st.info.episode + (episodeOffsets[key] || 0) : null);
    if (episode != null && episode < 1) episode = null;

    let mal = st.manualMal || (key && overrides[key]) || null;
    if (!mal && key && settings.useAniSkip) mal = await searchMal(st.info.series);

    next.episode = episode;
    next.mal = mal;
    const names = [...((mal && mal.names) || []), mal && mal.title, st.info && st.info.series];
    const [intervals, filler] = await Promise.all([
      mal && episode && settings.useAniSkip ? fetchSkipTimes(mal.malId, episode) : [],
      // Un fallo en la lista de relleno no debe estropear el salto de openings.
      findFiller(names).catch(() => null)
    ]);
    next.intervals = intervals;
    if (filler) next.filler = Object.assign({ show: filler.show, slug: filler.slug }, AOS.fillerSummary(filler.types, episode));

    if (settings.learn && key && learned[key] && !next.intervals.some(i => i.type === 'op')) {
      next.intervals.push(Object.assign({ type: 'op', source: 'learned', episodeLength: 0 }, learned[key]));
    }

    next.status = !episode ? 'no-episode'
      : !mal ? 'no-anime'
      : next.intervals.length ? 'ok' : 'no-data';
  } catch (e) {
    next.status = 'error';
    next.error = String((e && e.message) || e);
  }

  const cur = await getTabState(tabId);
  if (!cur || cur.token !== token) return; // llegó una navegación más nueva
  await setTabState(tabId, next);
  broadcast(tabId, next);
}

// ---------------- Mensajes ----------------

const handlers = {
  async pageInfo(msg, tabId) {
    const prev = await getTabState(tabId);
    const same = prev && JSON.stringify(prev.info) === JSON.stringify(msg.info);
    if (same && prev.status && prev.status !== 'error') return prev;
    await setTabState(tabId, {
      info: msg.info,
      url: msg.url,
      manualEpisode: same ? prev.manualEpisode : null,
      manualMal: same ? prev.manualMal : null
    });
    await resolveTab(tabId);
    return getTabState(tabId);
  },

  async getState(msg, tabId) {
    return getTabState(tabId);
  },

  async setOverride(msg, tabId) {
    const st = (await getTabState(tabId)) || { info: null };
    const key = st.info ? AOS.normalize(st.info.series) : '';
    const { overrides = {}, episodeOffsets = {} } = await chrome.storage.local.get(['overrides', 'episodeOffsets']);

    const malId = parseInt(msg.malId, 10);
    if (malId > 0) {
      const info = await getMalInfo(malId);
      const mal = { malId, title: info ? info.title : 'MAL #' + malId, names: info ? info.names : [] };
      if (key) overrides[key] = mal; else st.manualMal = mal;
    } else if (msg.malId === '' || msg.malId === null) {
      if (key) delete overrides[key]; else st.manualMal = null;
    }

    const ep = parseInt(msg.episode, 10);
    if (ep > 0) {
      if (key && st.info.episode) {
        const off = ep - st.info.episode;
        if (off) episodeOffsets[key] = off; else delete episodeOffsets[key];
        st.manualEpisode = null;
      } else {
        st.manualEpisode = ep;
      }
    }

    await chrome.storage.local.set({ overrides, episodeOffsets });
    await setTabState(tabId, st);
    await resolveTab(tabId);
    return getTabState(tabId);
  },

  async refresh(msg, tabId) {
    const st = await getTabState(tabId);
    if (st) {
      const { malCache = {}, skipCache = {} } = await chrome.storage.local.get(['malCache', 'skipCache']);
      if (st.info) delete malCache[AOS.normalize(st.info.series)];
      if (st.mal && st.episode) delete skipCache[st.mal.malId + ':' + st.episode];
      await chrome.storage.local.set({ malCache, skipCache });
      await resolveTab(tabId);
    }
    return getTabState(tabId);
  },

  async learn(msg, tabId) {
    const st = await getTabState(tabId);
    if (!st || !st.info) return null;
    const { learned = {} } = await chrome.storage.local.get('learned');
    learned[AOS.normalize(st.info.series)] = { start: msg.start, end: msg.end };
    await chrome.storage.local.set({ learned });
    return true;
  },

  async forgetLearned(msg, tabId) {
    const st = await getTabState(tabId);
    if (!st || !st.info) return null;
    const { learned = {} } = await chrome.storage.local.get('learned');
    delete learned[AOS.normalize(st.info.series)];
    await chrome.storage.local.set({ learned });
    await resolveTab(tabId);
    return getTabState(tabId);
  },

  async manualSkip(msg, tabId) {
    await chrome.tabs.sendMessage(tabId, { type: 'manualSkip' }).catch(() => {});
    return true;
  },

  // Cambiar de episodio: solo el frame principal puede cambiar la URL de la página.
  async navigate(msg, tabId) {
    await chrome.tabs.sendMessage(tabId, { type: 'navigate', target: msg.target }, { frameId: 0 }).catch(() => {});
    return true;
  },

  // El frame principal no encontró cómo avanzar: que lo intenten los iframes (botón del reproductor).
  async clickNextInFrames(msg, tabId) {
    await chrome.tabs.sendMessage(tabId, { type: 'clickNext' }).catch(() => {});
    return true;
  },

  // ---------- Cuenta de AniList ----------

  async anilistStatus() {
    const auth = await getAuth();
    const { anilistClientId = '' } = await chrome.storage.local.get('anilistClientId');
    return {
      connected: !!auth,
      user: auth ? auth.user : null,
      clientId: anilistClientId,
      redirectUrl: chrome.identity.getRedirectURL()
    };
  },

  async anilistConnect(msg) {
    const clientId = String(msg.clientId || '').trim();
    if (!/^\d+$/.test(clientId)) throw new Error('El Client ID de AniList es un número.');
    await chrome.storage.local.set({ anilistClientId: clientId });
    const url = 'https://anilist.co/api/v2/oauth/authorize?response_type=token&client_id=' + clientId;
    const back = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
    const p = new URLSearchParams(new URL(back).hash.slice(1));
    const token = p.get('access_token');
    if (!token) throw new Error('AniList no devolvió acceso (' + (p.get('error_description') || p.get('error') || 'cancelado') + ').');
    const expires = Date.now() + (parseInt(p.get('expires_in'), 10) || 365 * 24 * 3600) * 1000;
    await chrome.storage.local.set({ anilistAuth: { token, expires } });
    const { Viewer } = await anilistAuthed('query{Viewer{id name siteUrl avatar{medium}}}');
    const user = { id: Viewer.id, name: Viewer.name, url: Viewer.siteUrl, avatar: Viewer.avatar && Viewer.avatar.medium };
    await chrome.storage.local.set({ anilistAuth: { token, expires, user } });
    return handlers.anilistStatus();
  },

  async anilistDisconnect() {
    await chrome.storage.local.remove('anilistAuth');
    return handlers.anilistStatus();
  },

  /** Tu entrada en la lista para el anime de la pestaña: { status, progress, total, title }. */
  async anilistEntry(msg, tabId) {
    const st = await getTabState(tabId);
    if (!(await getAuth()) || !st || !st.mal) return null;
    const media = await getListMedia(st.mal.malId);
    if (!media) return null;
    return {
      title: media.title.english || media.title.romaji,
      total: media.episodes,
      status: media.mediaListEntry ? media.mediaListEntry.status : null,
      progress: media.mediaListEntry ? media.mediaListEntry.progress : 0
    };
  },

  /** El content script avisa de que se ha visto el episodio: actualiza el progreso en AniList. */
  async watched(msg, tabId) {
    const settings = await AOS.getSettings();
    const st = await getTabState(tabId);
    if (!settings.enabled || !settings.anilistSync || !st || !st.mal || !st.episode) return { skipped: 'no-data' };
    if (!(await getAuth())) return { skipped: 'not-connected' };
    const key = st.mal.malId + ':' + st.episode;
    if (st.syncedKey === key) return { skipped: 'already' };

    const media = await getListMedia(st.mal.malId);
    if (!media) return { skipped: 'not-on-anilist' };
    const entry = media.mediaListEntry;
    const title = media.title.english || media.title.romaji;
    const markSynced = async () => {
      const cur = await getTabState(tabId);
      if (cur) { cur.syncedKey = key; await setTabState(tabId, cur); }
    };

    // Nunca bajamos el progreso (ver un episodio antiguo no "desmarca" los siguientes).
    if (entry && (entry.status === 'COMPLETED' || entry.progress >= st.episode)) {
      await markSynced();
      return { skipped: 'already', title, progress: entry.progress, total: media.episodes };
    }
    let status = entry && entry.status === 'REPEATING' ? 'REPEATING' : 'CURRENT';
    if (media.episodes && st.episode >= media.episodes) status = 'COMPLETED';
    const { SaveMediaListEntry: saved } = await anilistAuthed(
      'mutation($m:Int,$p:Int,$s:MediaListStatus){SaveMediaListEntry(mediaId:$m,progress:$p,status:$s){progress status}}',
      { m: media.id, p: st.episode, s: status });
    await markSynced();
    return { ok: true, title, progress: saved.progress, status: saved.status, total: media.episodes };
  }
};

// ---------------- AniList con cuenta ----------------

async function getAuth() {
  const { anilistAuth } = await chrome.storage.local.get('anilistAuth');
  return anilistAuth && anilistAuth.expires > Date.now() ? anilistAuth : null;
}

async function anilistAuthed(query, variables) {
  const auth = await getAuth();
  if (!auth) throw new Error('No hay cuenta de AniList conectada.');
  const res = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'Authorization': 'Bearer ' + auth.token },
    body: JSON.stringify({ query, variables })
  });
  const j = await res.json().catch(() => ({}));
  const err = j.errors && j.errors[0] && j.errors[0].message;
  if (res.status === 401 || /invalid token|unauthorized/i.test(err || '')) {
    await chrome.storage.local.remove('anilistAuth');
    throw new Error('La sesión de AniList caducó: vuelve a conectar la cuenta.');
  }
  if (!res.ok || err) throw new Error('AniList: ' + (err || res.status));
  return j.data;
}

async function getListMedia(malId) {
  const data = await anilistAuthed(
    'query($id:Int){Media(idMal:$id,type:ANIME){id episodes title{romaji english} mediaListEntry{status progress}}}',
    { id: malId });
  return data && data.Media;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const h = msg && handlers[msg.type];
  if (!h) return false;
  const tabId = msg.tabId != null ? msg.tabId : sender.tab && sender.tab.id;
  if (tabId == null) return false;
  h(msg, tabId).then(sendResponse, e => sendResponse({ error: String(e) }));
  return true; // respuesta asíncrona
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'skip-now') return;
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) chrome.tabs.sendMessage(tab.id, { type: 'manualSkip' }).catch(() => {});
});

chrome.tabs.onRemoved.addListener(tabId => chrome.storage.session.remove(tabKey(tabId)));

// Si cambian los ajustes que afectan a la búsqueda, recalcula las pestañas abiertas.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'sync' || !changes.settings) return;
  const o = changes.settings.oldValue || {}, n = changes.settings.newValue || {};
  if (o.useAniSkip === n.useAniSkip && o.learn === n.learn) return;
  const all = await chrome.storage.session.get(null);
  for (const k of Object.keys(all)) if (k.startsWith('tab_')) resolveTab(+k.slice(4));
});
