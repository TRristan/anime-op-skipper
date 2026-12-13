(async () => {
  const $ = id => document.getElementById(id);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabId = tab && tab.id;
  const ask = msg => chrome.runtime.sendMessage(Object.assign({ tabId }, msg)).catch(() => null);

  // ---------- Pestañas ----------
  const showTab = id => {
    if (!$(id)) id = 't-skip';
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === id));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === id));
    localStorage.setItem('aosTab', id);
  };
  document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)));
  showTab(localStorage.getItem('aosTab') || 't-skip');

  // ---------- Ajustes ----------
  let settings = await AOS.getSettings();
  const save = () => chrome.storage.sync.set({ settings });
  document.querySelectorAll('[data-setting]').forEach(el => {
    const k = el.dataset.setting;
    if (el.type === 'checkbox') el.checked = !!settings[k];
    else el.value = settings[k];
    el.addEventListener('change', () => {
      settings[k] = el.type === 'checkbox' ? el.checked
        : Math.max(+el.min, Math.min(+el.max, parseInt(el.value, 10) || AOS.DEFAULT_SETTINGS[k]));
      if (el.type !== 'checkbox') el.value = settings[k];
      $('skipSecs').textContent = settings.manualSkipSeconds;
      save();
    });
  });
  $('skipSecs').textContent = settings.manualSkipSeconds;

  // ---------- Estado de la pestaña ----------
  const STATUS = {
    'loading': ['Buscando tiempos…', ''],
    'ok': ['Listo: se saltará automáticamente.', 'ok'],
    'no-data': ['AniSkip no tiene tiempos para este episodio. Se usarán los botones "Saltar intro" de la web o Alt+S.', 'warn'],
    'no-anime': ['No encontré el anime. Corrígelo abajo con su ID.', 'warn'],
    'no-episode': ['No pude detectar el número de episodio. Indícalo abajo.', 'warn'],
    'no-detect': ['No se detecta un anime en esta página. Si lo es, indica el ID de MAL y el episodio abajo.', 'warn'],
    'error': ['Error consultando las APIs.', 'warn']
  };
  const LABEL = { op: 'Opening', ed: 'Ending', recap: 'Resumen' };
  let lastState = null;

  function render(st) {
    const info = st && st.info;
    $('series').textContent = info ? info.series : '—';
    $('episode').textContent = st && st.episode ? st.episode + (info && info.episode && info.episode !== st.episode ? ` (web: ${info.episode})` : '') : (info && info.episode) || '—';
    $('mal').textContent = st && st.mal ? `${st.mal.title} · MAL #${st.mal.malId}` : 'Abre un episodio de anime para empezar';

    const ivs = (st && st.intervals) || [];
    const seen = new Set();
    const enabled = { op: settings.skipOp, ed: settings.skipEd, recap: settings.skipRecap };
    $('intervals').innerHTML = '';
    ivs.filter(iv => !seen.has(iv.type) && seen.add(iv.type)).forEach(iv => {
      const line = document.createElement('div');
      line.textContent = `${LABEL[iv.type] || iv.type} ${AOS.formatTime(iv.start)}–${AOS.formatTime(iv.end)}`
        + (iv.source === 'learned' ? ' (aprendido)' : '')
        + (enabled[iv.type] ? '' : ' · no se salta');
      if (!enabled[iv.type]) line.className = 'off';
      $('intervals').appendChild(line);
    });
    if (!seen.size) $('intervals').textContent = '—';

    const f = st && st.filler;
    const fEl = $('filler');
    fEl.className = 'v';
    if (!f) {
      fEl.textContent = st && st.status === 'loading' ? '…' : 'Sin datos (probablemente no tiene)';
    } else {
      const ep = { f: 'este ep. es RELLENO', m: 'este ep. es mixto', c: 'este ep. es canon', a: 'este ep. es canon (anime)' }[f.epType] || '';
      fEl.textContent = `${f.percent}% (${f.filler}/${f.total})` + (ep ? ' · ' + ep : '')
        + (f.epType === 'f' && f.nextCanon ? ` · canon: ep. ${f.nextCanon}` : '');
      if (f.epType === 'f' || f.percent >= settings.fillerWarnPercent) fEl.className = 'v filler';
    }
    lastState = st;
    renderList(st);

    let [text, cls] = STATUS[(st && st.status) || 'no-detect'] || ['', ''];
    if (st && st.status === 'ok' && settings.skipOp && !seen.has('op')) {
      text = 'AniSkip no tiene el opening de este episodio (solo ' + [...seen].map(t => LABEL[t].toLowerCase()).join(', ') + '). Usa Alt+S para saltarlo.';
      cls = 'warn';
    } else if (st && st.status === 'ok' && ![...seen].some(t => enabled[t])) {
      text = 'Hay tiempos, pero ese tipo de salto está desactivado abajo.';
      cls = 'warn';
    }
    $('msg').textContent = text + (st && st.error ? ' ' + st.error : '');
    $('msg').className = 'msg ' + cls;
    if (st && ['no-anime', 'no-episode', 'no-detect'].includes(st.status)) $('fix').open = true;
    if (st && st.mal && !$('malInput').value) $('malInput').placeholder = st.mal.malId;
    if (st && st.episode && !$('epInput').value) $('epInput').placeholder = st.episode;
  }

  // ---------- AniList ----------
  const LIST_STATUS = { CURRENT: 'Viendo', PLANNING: 'Pendiente', COMPLETED: 'Completado', DROPPED: 'Abandonado', PAUSED: 'En pausa', REPEATING: 'Reviendo' };
  let alConnected = false, listKey = null;

  async function renderList(st) {
    const key = alConnected && st && st.mal ? st.mal.malId + ':' + st.episode : null;
    $('listRow').classList.toggle('hidden', !key);
    if (!key || key === listKey) return;
    listKey = key;
    $('list').textContent = '…';
    const e = await ask({ type: 'anilistEntry' });
    if (!e || e.error) { $('list').textContent = e && e.error ? 'Error' : '—'; return; }
    $('list').textContent = e.status
      ? `${LIST_STATUS[e.status] || e.status} · vas por el ${e.progress}${e.total ? '/' + e.total : ''}`
      : 'No está en tu lista (se añadirá al terminar el episodio)';
  }

  function alMsg(text, cls) { $('alMsg').textContent = text || ''; $('alMsg').className = 'msg ' + (cls || ''); }

  async function renderAccount(s) {
    if (!s || s.error) { alMsg(s && s.error ? String(s.error).replace(/^Error:\s*/, '') : '', 'warn'); return; }
    alConnected = s.connected;
    $('alConnected').classList.toggle('hidden', !s.connected);
    $('alSetup').classList.toggle('hidden', s.connected);
    $('alRedirect').textContent = s.redirectUrl;
    if (s.clientId && !$('alClientId').value) $('alClientId').value = s.clientId;
    if (s.connected && s.user) {
      $('alUser').textContent = s.user.name;
      $('alUser').href = s.user.url || 'https://anilist.co';
      if (s.user.avatar) $('alAvatar').src = s.user.avatar; else $('alAvatar').remove();
    }
    listKey = null;
    renderList(lastState);
  }

  $('alCopy').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('alRedirect').textContent);
    $('alCopy').textContent = '¡Copiado!';
    setTimeout(() => { $('alCopy').textContent = 'Copiar'; }, 1500);
  });
  $('alConnect').addEventListener('click', async () => {
    alMsg('Se abre una ventana de AniList: acepta y vuelve aquí (si el panel se cierra, ábrelo otra vez).');
    const s = await ask({ type: 'anilistConnect', clientId: $('alClientId').value });
    await renderAccount(s);
    if (s && s.connected) alMsg('¡Cuenta conectada!', 'ok');
  });
  $('alDisconnect').addEventListener('click', async () => { await renderAccount(await ask({ type: 'anilistDisconnect' })); alMsg(''); });

  await renderAccount(await ask({ type: 'anilistStatus' }));

  if (tabId == null) { render(null); return; }
  render(await ask({ type: 'getState' }));

  // Mientras el popup está abierto, refresca el estado (la búsqueda es asíncrona).
  setInterval(async () => render(await ask({ type: 'getState' })), 1000);

  $('skipNow').addEventListener('click', () => ask({ type: 'manualSkip' }));
  $('nextEp').addEventListener('click', () => {
    const f = lastState && lastState.filler;
    const target = settings.skipFiller && f && f.nextCanon && lastState.episode && f.nextCanon > lastState.episode + 1 ? f.nextCanon : 'next';
    ask({ type: 'navigate', target });
    window.close();
  });
  $('overrideForm').addEventListener('submit', async e => {
    e.preventDefault();
    render(await ask({ type: 'setOverride', malId: $('malInput').value || undefined, episode: $('epInput').value || undefined }));
  });
  $('clearMal').addEventListener('click', async () => {
    $('malInput').value = '';
    render(await ask({ type: 'setOverride', malId: '' }));
  });
  $('refresh').addEventListener('click', async () => render(await ask({ type: 'refresh' })));
})();
