/* Content script: se ejecuta en todas las páginas y frames.
 * - En el frame principal detecta "serie + episodio" y lo manda al service worker.
 * - En cualquier frame con <video> salta los intervalos OP/ED recibidos.
 * - Pulsa automáticamente los botones "Saltar intro" de la propia web.
 */
(() => {
  if (window.__animeOpSkipper) return;
  window.__animeOpSkipper = true;

  const isTop = window === window.top;
  const MIN_EPISODE_SECONDS = 300; // no tocar anuncios ni vídeos cortos
  let settings = Object.assign({}, AOS.DEFAULT_SETTINGS);
  let state = null;
  let skipped = new WeakMap();      // video -> Set de intervalos ya saltados
  let playStats = new WeakMap();    // video -> { last, played } segundos reproducidos de verdad
  let statsKey = null;
  const tracked = new WeakSet();

  const send = msg => {
    try { return chrome.runtime.sendMessage(msg).catch(() => null); } catch (e) { return Promise.resolve(null); }
  };

  const settingsReady = AOS.getSettings().then(s => { settings = s; }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.settings) {
      settings = Object.assign({}, AOS.DEFAULT_SETTINGS, changes.settings.newValue || {});
    }
  });

  function setState(s) {
    if (!s || s.error && !s.status) return;
    if (!state || state.token !== s.token) skipped = new WeakMap();
    // Solo al cambiar de episodio se olvida lo reproducido (no al recalcular el mismo, p. ej. "Reintentar").
    if (s.episode) {
      const k = s.url + '|' + s.episode;
      if (k !== statsKey) { statsKey = k; playStats = new WeakMap(); }
    }
    state = s;
    if (isTop) handleFiller();
  }

  chrome.runtime.onMessage.addListener(msg => {
    if (msg.type === 'state') setState(msg.state);
    else if (msg.type === 'manualSkip') manualSkip();
    else if (msg.type === 'navigate' && isTop) navigate(msg.target);
    else if (msg.type === 'clickNext' && !isTop) clickNextButton();
  });

  // ---------------- Detección de la página (solo frame principal) ----------------

  function detectPageInfo() {
    const meta = n => {
      const el = document.querySelector(`meta[property="${n}"],meta[name="${n}"]`);
      return el && el.content;
    };
    const h1 = document.querySelector('h1');
    const candidates = [meta('og:title'), document.title, h1 && h1.textContent, meta('twitter:title')];
    for (const c of candidates) {
      const r = AOS.parseAnimeTitle(c);
      if (r) return r;
    }
    return AOS.parseAnimeUrl(location.href);
  }

  if (isTop) {
    let last = null;
    const report = () => {
      if (!settings.enabled) return;
      const info = detectPageInfo();
      const key = JSON.stringify(info) + location.href;
      if (key === last) return;
      last = key;
      send({ type: 'pageInfo', info, url: location.href }).then(setState);
    };
    report();
    setInterval(report, 2000); // webs SPA: el título cambia sin recargar
  }

  send({ type: 'getState' }).then(setState);

  // ---------------- Salto automático por tiempos ----------------

  function typeEnabled(type) {
    return (type === 'op' && settings.skipOp) || (type === 'ed' && settings.skipEd) || (type === 'recap' && settings.skipRecap);
  }

  /** Por cada tipo, el intervalo cuya duración de episodio se parece más a la del vídeo. */
  function pickIntervals(duration, accept = typeEnabled) {
    if (!state || !Array.isArray(state.intervals)) return [];
    const byType = {};
    for (const iv of state.intervals) {
      if (!accept(iv.type)) continue;
      const diff = iv.episodeLength ? Math.abs(iv.episodeLength - duration) : 60;
      if (!byType[iv.type] || diff < byType[iv.type].diff) byType[iv.type] = { iv, diff };
    }
    return Object.values(byType).map(x => x.iv);
  }

  function doneSet(v) {
    let set = skipped.get(v);
    if (!set) skipped.set(v, set = new Set());
    return set;
  }

  function onTimeUpdate(e) {
    const v = e.target;
    if (!settings.enabled || !state) return;
    const d = v.duration;
    if (!isFinite(d) || d < MIN_EPISODE_SECONDS) return;
    const t = v.currentTime;

    // Tiempo realmente reproducido (los saltos no cuentan): evita marcar como visto si solo has adelantado.
    const ps = playStats.get(v) || { last: t, played: 0 };
    const delta = t - ps.last;
    if (delta > 0 && delta < 2) ps.played += delta;
    ps.last = t;
    playStats.set(v, ps);
    checkWatched(v, false);

    // Modo maratón: al empezar el ending, pasar al siguiente episodio.
    if (settings.marathon && !v.paused) {
      const [ed] = pickIntervals(d, type => type === 'ed');
      if (ed && t >= ed.start && t < ed.start + 15) { startMarathon(v); return; }
    }

    if (state.status !== 'ok') return;
    for (const iv of pickIntervals(d)) {
      if (t < iv.start || t >= iv.end - 1) continue;
      const set = doneSet(v);
      const k = iv.type + iv.start + '-' + iv.end;
      if (set.has(k)) continue; // si el usuario vuelve atrás a propósito, no insistimos
      set.add(k);
      v.currentTime = Math.min(iv.end, d - 0.3);
      const label = { op: 'opening', ed: 'ending', recap: 'resumen' }[iv.type] || iv.type;
      toast(`⏭ Saltado ${label} (${AOS.formatTime(iv.start)} → ${AOS.formatTime(iv.end)})`);
      break;
    }
  }

  function trackVideos() {
    document.querySelectorAll('video').forEach(v => {
      if (tracked.has(v)) return;
      tracked.add(v);
      v.addEventListener('timeupdate', onTimeUpdate);
      // Sin datos del ending, el modo maratón actúa al terminar el vídeo.
      v.addEventListener('ended', () => {
        if (!settings.enabled || !(v.duration >= MIN_EPISODE_SECONDS)) return;
        checkWatched(v, true);
        if (settings.marathon) startMarathon(v);
      });
    });
  }
  trackVideos();
  setInterval(trackVideos, 1000);

  // ---------------- Sincronizar con AniList ----------------

  /** Un episodio cuenta como visto al llegar al ending (o al 85 % si no se conoce)
   *  y habiendo reproducido al menos el 30 % del vídeo. */
  function checkWatched(v, atEnd) {
    if (!settings.anilistSync || !state || !state.mal || !state.episode) return;
    const set = doneSet(v);
    if (set.has('watched')) return;
    const d = v.duration;
    const [ed] = pickIntervals(d, type => type === 'ed');
    const threshold = ed ? ed.start : d * 0.85;
    if (!atEnd && v.currentTime < threshold) return;
    const ps = playStats.get(v);
    if (!ps || ps.played < d * 0.3) return;
    set.add('watched');
    send({ type: 'watched' }).then(r => {
      if (r && r.ok) {
        toast(`✔ AniList: ${r.title} → episodio ${r.progress}${r.total ? '/' + r.total : ''}` + (r.status === 'COMPLETED' ? ' (¡completado!)' : ''));
      } else if (r && r.error) {
        toast('⚠ ' + String(r.error).replace(/^Error:\s*/, ''));
      }
    });
  }

  // ---------------- Modo maratón ----------------

  function nextTarget() {
    // Con "saltar relleno" activo, el maratón va directo al siguiente episodio canon.
    const f = state && state.filler;
    if (settings.skipFiller && f && f.nextCanon && state.episode && f.nextCanon > state.episode + 1) return f.nextCanon;
    return 'next';
  }

  function startMarathon(v) {
    const set = doneSet(v);
    if (set.has('marathon')) return;
    set.add('marathon');
    const target = nextTarget();
    const label = target === 'next' ? 'siguiente episodio' : `episodio ${target} (saltando relleno)`;
    countdown(`🏃 Maratón: ${label}`, settings.marathonCountdown, () => send({ type: 'navigate', target }));
  }

  // ---------------- Cambiar de episodio ----------------

  const NEXT_TEXT = /^(?:(?:siguiente|pr[oó]ximo|next|suivant|n[aä]chste|prossimo)\s+(?:episodio|episode|ep\.?|cap[ií]tulo|cap\.?|[eé]pisode|folge|epis[oó]dio)|(?:episodio|cap[ií]tulo|epis[oó]dio)\s+(?:siguiente|pr[oó]ximo)|up next|a continuaci[oó]n)\b/i;
  const NEXT_SELECTOR = [
    '[data-testid*="next-episode" i]', '[data-uia*="next-episode" i]', '[class*="next-episode" i]',
    '[class*="nextEpisode" i]', '[aria-label*="next episode" i]', '[aria-label*="siguiente episodio" i]',
    'button', 'a', '[role="button"]'
  ].join(',');

  function clickNextButton() {
    for (const el of document.querySelectorAll(NEXT_SELECTOR)) {
      const text = ((el.innerText || '').trim() || el.getAttribute('aria-label') || el.title || '').trim();
      const strong = el.matches('[data-testid*="next-episode" i],[data-uia*="next-episode" i],[class*="next-episode" i],[class*="nextEpisode" i]');
      if (!strong && (!text || text.length > 60 || !NEXT_TEXT.test(text))) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      el.click();
      return true;
    }
    return false;
  }

  /** Solo en el frame principal. target: 'next' o un número de episodio (numeración real). */
  function navigate(target) {
    const real = state && state.episode;
    const web = state && state.info && state.info.episode;
    if (typeof target === 'number' && real && web) {
      const url = AOS.replaceEpisodeInUrl(location.href, web, target - (real - web));
      if (url) { location.href = url; return; }
      // Si no se puede saltar directo, avanza de uno en uno: en cada episodio de relleno se volverá a saltar.
    }
    if (clickNextButton()) return;
    if (web) {
      const url = AOS.replaceEpisodeInUrl(location.href, web, web + 1);
      if (url) { location.href = url; return; }
    }
    send({ type: 'clickNextInFrames' });
  }

  // ---------------- Relleno ----------------

  let fillerHandled = null;

  async function handleFiller() {
    await settingsReady;
    if (!settings.enabled || !state || state.status === 'loading') return;
    const f = state.filler;
    const key = location.href + '|' + state.episode + '|' + !!f;
    if (fillerHandled === key) return;
    fillerHandled = key;
    if (!f || !state.episode) return;

    const series = `${f.show}: ${f.percent}% de relleno (${f.filler} de ${f.total} episodios)`;
    if (f.epType === 'f' && settings.skipFiller && f.nextCanon) {
      countdown(`⚠ El episodio ${state.episode} es RELLENO. Saltando al ${f.nextCanon}`, Math.max(settings.marathonCountdown, 5),
        () => navigate(f.nextCanon));
    } else if (!settings.fillerWarn) {
      return;
    } else if (f.epType === 'f') {
      notice(`⚠ El episodio ${state.episode} es RELLENO` + (f.nextCanon ? ` · siguiente canon: ${f.nextCanon}` : ''), series);
    } else if (f.epType === 'm') {
      notice(`◐ El episodio ${state.episode} mezcla canon y relleno`, series);
    } else if (f.percent >= settings.fillerWarnPercent) {
      notice(`ℹ Este anime tiene mucho relleno. El episodio ${state.episode} es canon`, series);
    }
  }

  // ---------------- Avisos con botones ----------------

  let banner = null;

  function makeBanner(lines, buttons) {
    if (banner) banner.close();
    const fs = document.fullscreenElement;
    const host = fs && fs.tagName !== 'VIDEO' ? fs : document.body || document.documentElement;
    const el = document.createElement('div');
    Object.assign(el.style, {
      position: 'fixed', bottom: '80px', right: '24px', zIndex: '2147483647', maxWidth: '360px',
      background: 'linear-gradient(rgba(15,15,26,.96),rgba(15,15,26,.96)) padding-box, linear-gradient(135deg,#ff5c8a,#8b5cf6) border-box',
      border: '1.5px solid transparent', color: '#fff', font: '14px/1.4 system-ui,sans-serif',
      padding: '12px 14px', borderRadius: '14px', boxShadow: '0 10px 30px rgba(0,0,0,.55)', backdropFilter: 'blur(6px)'
    });
    const texts = lines.map((t, i) => {
      const p = document.createElement('div');
      p.textContent = t;
      if (i === 0) p.style.fontWeight = '700'; else { p.style.opacity = '.75'; p.style.fontSize = '12px'; }
      el.appendChild(p);
      return p;
    });
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;margin-top:8px;justify-content:flex-end';
    for (const [label, fn, primary] of buttons) {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = `font:600 13px system-ui,sans-serif;border:0;border-radius:8px;padding:6px 12px;cursor:pointer;color:#fff;background:${primary ? 'linear-gradient(135deg,#ff5c8a,#8b5cf6)' : 'rgba(255,255,255,.12)'}`;
      b.addEventListener('click', ev => { ev.stopPropagation(); fn(); });
      row.appendChild(b);
    }
    el.appendChild(row);
    host.appendChild(el);
    const b = { el, texts, timers: [], close() {
      b.timers.forEach(clearInterval);
      document.removeEventListener('keydown', onKey, true);
      el.remove();
      if (banner === b) banner = null;
    } };
    const onKey = ev => { if (ev.key === 'Escape') b.close(); };
    document.addEventListener('keydown', onKey, true);
    banner = b;
    return b;
  }

  /** Cuenta atrás cancelable; al llegar a 0 ejecuta onGo. */
  function countdown(text, seconds, onGo) {
    let n = Math.max(1, Math.round(Number(seconds) || 5));
    let b;
    const go = () => { b.close(); onGo(); };
    b = makeBanner([`${text} en ${n} s`, 'Esc o "Cancelar" para quedarte'], [['Cancelar', () => b.close()], ['Ir ya', go, true]]);
    b.timers.push(setInterval(() => {
      n--;
      if (n <= 0) go(); else b.texts[0].textContent = `${text} en ${n} s`;
    }, 1000));
    return b;
  }

  function notice(text, sub) {
    const b = makeBanner([text, sub], [['Cerrar', () => b.close()]]);
    b.timers.push(setTimeout(() => b.close(), 12000));
    return b;
  }

  // ---------------- Salto manual (Alt+S / botón del popup) ----------------

  function pickVideo() {
    const vids = [...document.querySelectorAll('video')].filter(v => v.readyState > 0 && isFinite(v.duration));
    if (!vids.length) return null;
    const area = v => { const r = v.getBoundingClientRect(); return r.width * r.height; };
    vids.sort((a, b) => (a.paused - b.paused) || (area(b) - area(a)));
    return vids[0];
  }

  function manualSkip() {
    if (!settings.enabled) return;
    const v = pickVideo();
    if (!v) return;
    const secs = Number(settings.manualSkipSeconds) || 85;
    const start = v.currentTime;
    const end = Math.min(start + secs, v.duration - 0.3);
    v.currentTime = end;
    toast(`⏩ +${secs}s`);
    if (settings.learn && v.duration >= MIN_EPISODE_SECONDS) send({ type: 'learn', start, end });
  }

  // ---------------- Botones "Saltar intro" de la web ----------------

  const VERB = '(?:skip|saltar|omitir|pular|passer|ignorer|überspringen|salta|ignora)';
  const BTN = {
    op: new RegExp(VERB + '\\s*(?:the |la |el |a |l\'|o |le )?(?:intro|introducci[oó]n|opening|op|apertura|abertura|g[eé]n[eé]rique(?: de d[eé]but)?|vorspann|sigla(?: iniziale)?)(?![a-z])', 'i'),
    ed: new RegExp(VERB + '\\s*(?:the |los |el |la |o |os |le )?(?:outro|ending|credits|cr[eé]ditos|ed|encerramento|g[eé]n[eé]rique de fin|abspann|sigla finale)(?![a-z])', 'i'),
    recap: new RegExp(VERB + '\\s*(?:the |el |o |le |il )?(?:recap|resumen|resumo|r[eé]capitulatif|riassunto)(?![a-z])', 'i')
  };
  const BTN_SELECTOR = [
    'button', '[role="button"]', 'a',
    '[data-testid*="skip" i]', '[data-uia*="skip" i]', '[class*="skip" i]',
    '[aria-label*="skip" i]', '[aria-label*="saltar" i]', '[aria-label*="omitir" i]'
  ].join(',');
  const lastClick = { op: 0, ed: 0, recap: 0 };

  function scanButtons() {
    if (!settings.enabled || !settings.autoClickButtons) return;
    const now = Date.now();
    for (const el of document.querySelectorAll(BTN_SELECTOR)) {
      const text = ((el.innerText || '').trim() || el.getAttribute('aria-label') || el.title || '').trim();
      if (!text || text.length > 50) continue;
      const type = Object.keys(BTN).find(t => BTN[t].test(text));
      if (!type || !typeEnabled(type) || now - lastClick[type] < 4000) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') continue;
      lastClick[type] = now;
      el.click();
      toast(`⏭ Pulsado "${text}"`);
      return;
    }
  }
  setInterval(scanButtons, 700);

  // ---------------- Aviso en pantalla ----------------

  function toast(text) {
    if (!settings.notify) return;
    const fs = document.fullscreenElement;
    const host = fs && fs.tagName !== 'VIDEO' ? fs : document.body || document.documentElement;
    if (!host) return;
    const el = document.createElement('div');
    el.textContent = text;
    Object.assign(el.style, {
      position: 'fixed', top: '24px', right: '24px', zIndex: '2147483647',
      background: 'rgba(15,15,26,.9)', color: '#fff', font: '600 14px/1.3 system-ui,sans-serif', backdropFilter: 'blur(6px)',
      padding: '10px 14px 10px 16px', borderRadius: '12px', pointerEvents: 'none',
      boxShadow: 'inset 4px 0 0 #ff5c8a, 0 8px 24px rgba(0,0,0,.45)', transition: 'opacity .4s', opacity: '1'
    });
    host.appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; }, 2200);
    setTimeout(() => el.remove(), 2700);
  }
})();
