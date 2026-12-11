// Shotrank results page: lists a profile's shots, reads each shot's view count, ranks them.
(() => {
  'use strict';

  // Three ways to run: inside the extension, as an overlay on dribbble.com (bookmark button),
  // or as a demo with sample data (opened from a local server, or ?demo=1).
  const PAGE = self.__SHOTRANK_PAGE__ || null;
  const ROOT = PAGE ? PAGE.root : document;
  const $ = (id) => ROOT.getElementById(id);
  const qsa = (sel) => ROOT.querySelectorAll(sel);
  const params = new URLSearchParams(PAGE ? '' : location.search);
  const DEMO = !PAGE && (!(self.chrome && chrome.storage && chrome.scripting) || params.has('demo'));
  const asset = (p) => (PAGE ? PAGE.base + p : p);

  // Dribbble rate-limits shot pages hard (HTTP 429 + "wait 60 s"), so shots are read one at a
  // time, gently, and the gap adapts: it doubles after each 429 and shrinks after a run of successes.
  const BASE_DELAY = DEMO ? 40 : 4000;
  const MAX_DELAY = DEMO ? 200 : 30000;
  const LIST_DELAY = DEMO ? 30 : 2000;
  const SCOPES = [48, 100, 0]; // newest 48, newest 100, all
  const LIST_TTL = 6 * 3600e3;   // re-list a profile's shots after 6 h
  const SHOT_TTL = 24 * 3600e3;  // re-read a shot's views after 24 h
  const CANCEL = Symbol('cancel');

  const ICON = {
    eye: '<svg viewBox="0 0 24 24"><path d="M12 5c5 0 9 4.5 10 7-1 2.5-5 7-10 7S3 14.5 2 12c1-2.5 5-7 10-7Zm0 3.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.2C1 8.7 2.8 5 6.4 5c2.1 0 3.6 1.2 4.6 2.6l1 1.3 1-1.3C14 6.2 15.5 5 17.6 5c3.6 0 5.4 3.7 4 6.8C19.5 16.4 12 21 12 21Z"/></svg>',
    save: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4V3Z"/></svg>',
    comment: '<svg viewBox="0 0 24 24"><path d="M4 4h16v12H8l-4 4V4Z"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M7 4v16l13-8L7 4Z"/></svg>',
  };

  // ---------- storage ----------
  const mem = {};
  const store = DEMO ? {
    get: async (keys) => { const o = {}; [].concat(keys).forEach((k) => { if (k in mem) o[k] = mem[k]; }); return o; },
    set: async (obj) => { Object.assign(mem, obj); },
  } : PAGE ? {
    // Overlay mode keeps its cache in dribbble.com's localStorage, under "shotrank:".
    get: async (keys) => {
      const o = {};
      [].concat(keys).forEach((k) => {
        try { const v = localStorage.getItem('shotrank:' + k); if (v != null) o[k] = JSON.parse(v); } catch (e) { /* skip */ }
      });
      return o;
    },
    set: async (obj) => {
      for (const [k, v] of Object.entries(obj)) {
        try { localStorage.setItem('shotrank:' + k, JSON.stringify(v)); } catch (e) { /* storage full: keep going without cache */ }
      }
    },
  } : {
    get: (keys) => chrome.storage.local.get(keys),
    set: (obj) => chrome.storage.local.set(obj),
  };

  // ---------- state ----------
  const state = {
    user: PAGE ? PAGE.user : DR.userFromUrl(params.get('u') || ''),
    profile: null,
    list: [],
    details: {},
    listTs: 0,
    n: 12,
    q: '',
    scope: 48,    // how many of the newest shots to read (0 = all)
    okStreak: 0,
    view: 'rank', // rank | month
    cat: 'all',   // all | website | dashboard | mobile | motion
    paused: false,
    pauseReason: null,
    delay: BASE_DELAY,
    phase: 'idle', // idle | listing | reading | done | error
    page: 0,
    queueTotal: 0,
    queueDone: 0,
    recentMs: [],
    workerTab: null,
    createdTab: false,
    message: '',
  };
  let runToken = 0;
  let resumeFn = null;

  // ---------- helpers ----------
  // Background tabs get their timers throttled (to once a minute after 5 minutes),
  // which would stall a long scan. Worker timers aren't throttled.
  const sleep = (() => {
    let worker = null;
    try {
      worker = PAGE
        ? new Worker(URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data.id),e.data.ms)'], { type: 'text/javascript' })))
        : new Worker('lib/timer-worker.js');
    } catch (e) { /* fall back below */ }
    if (!worker) return (ms) => new Promise((r) => setTimeout(r, ms));
    const waiting = new Map();
    let next = 0;
    worker.onmessage = (e) => { const r = waiting.get(e.data); waiting.delete(e.data); if (r) r(); };
    return (ms) => new Promise((r) => { const id = ++next; waiting.set(id, r); worker.postMessage({ id, ms }); });
  })();
  const full = (n) => (n == null ? '–' : Number(n).toLocaleString('en-US'));
  const compact = (n) => {
    if (n == null) return '–';
    if (n < 1000) return String(n);
    if (n < 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    if (n < 1e6) return Math.round(n / 1000) + 'k';
    return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'm';
  };
  const big = (n) => (n >= 1e7 ? compact(n) : full(n));
  const ago = (ts) => {
    const s = (Date.now() - ts) / 1000;
    if (s < 90) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    const d = Math.round(s / 86400);
    return d + (d === 1 ? ' day ago' : ' days ago');
  };
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const shotUrl = (s) => 'https://dribbble.com' + (s.path || '/shots/' + s.id);

  // ---------- fetching through a dribbble.com tab ----------
  // Requests run inside a Dribbble tab so they carry the user's normal Dribbble session
  // and its bot-check token, exactly like browsing.
  const isDribbble = (url) => /^https:\/\/dribbble\.com\//.test(url || '');

  async function waitComplete(tabId) {
    for (let i = 0; i < 100; i++) {
      const t = await chrome.tabs.get(tabId);
      if (t.status === 'complete') return t;
      await sleep(300);
    }
    return chrome.tabs.get(tabId);
  }

  async function getWorkerTab() {
    if (state.workerTab != null) {
      try {
        const t = await chrome.tabs.get(state.workerTab);
        if (isDribbble(t.url) && !t.discarded) { await waitComplete(t.id); return t.id; }
      } catch (e) { /* closed */ }
      state.workerTab = null;
      state.createdTab = false;
    }
    const tabs = await chrome.tabs.query({ url: 'https://dribbble.com/*' });
    const t = tabs.find((x) => !x.discarded && x.status === 'complete') || tabs.find((x) => !x.discarded);
    if (t) { state.workerTab = t.id; await waitComplete(t.id); return t.id; }
    const me = await chrome.tabs.getCurrent();
    const nt = await chrome.tabs.create({
      url: 'https://dribbble.com/' + state.user, active: false, index: me ? me.index + 1 : undefined,
    });
    state.workerTab = nt.id;
    state.createdTab = true;
    await waitComplete(nt.id);
    return nt.id;
  }

  async function tabFetch(path) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const tabId = await getWorkerTab();
        const [res] = await chrome.scripting.executeScript({
          target: { tabId },
          func: async (u) => {
            try {
              const r = await fetch(u, { credentials: 'include' });
              return { status: r.status, retry: r.headers.get('retry-after'), text: await r.text() };
            } catch (e) { return { status: 0, error: String(e) }; }
          },
          args: ['https://dribbble.com' + path],
        });
        if (res && res.result) return res.result;
      } catch (e) {
        state.workerTab = null; // tab closed, navigated away or showing an error page
      }
    }
    return { status: 0, error: 'Could not reach a Dribbble tab' };
  }

  // Overlay mode runs on dribbble.com itself, so it can read pages directly.
  async function pageFetch(path) {
    try {
      const r = await fetch(path, { credentials: 'include' });
      return { status: r.status, retry: r.headers.get('retry-after'), text: await r.text() };
    } catch (e) { return { status: 0, error: String(e) }; }
  }

  async function dfetch(path) {
    if (DEMO) return Demo.fetch(path);
    return PAGE ? pageFetch(path) : tabFetch(path);
  }

  // Fetch with rate-limit and bot-check handling. Returns HTML, or null for missing pages.
  async function request(path, token) {
    let tries = 0;
    for (;;) {
      await waitWhilePaused(token);
      const res = await dfetch(path);
      if (token !== runToken) throw CANCEL;
      const challenged = DR.isChallenge(res.status, res.text);
      if (res.status === 200 && !challenged) return res.text;
      if (res.status === 404) return null;
      if (res.status === 429) {
        state.delay = Math.min(MAX_DELAY, state.delay * 2);
        state.okStreak = 0;
        await countdown((parseInt(res.retry, 10) || 60) + 3, token);
        continue;
      }
      if (challenged) { pause('challenge'); continue; }
      if (++tries >= 3) return null;
      await sleep(DEMO ? 50 : 3000 * tries);
    }
  }

  function pause(reason) {
    state.paused = true;
    state.pauseReason = reason || 'user';
    renderScan();
  }
  function resume() {
    state.paused = false;
    state.pauseReason = null;
    const f = resumeFn; resumeFn = null;
    if (f) f();
    renderScan();
  }
  async function waitWhilePaused(token) {
    while (state.paused) {
      await new Promise((r) => { resumeFn = r; });
      if (token !== runToken) throw CANCEL;
    }
    if (token !== runToken) throw CANCEL;
  }
  async function countdown(secs, token) {
    for (let s = secs; s > 0; s--) {
      if (token !== runToken) throw CANCEL;
      state.message = `Dribbble asked us to slow down. Carrying on in <b>${s}s</b>.`;
      state.pauseReason = 'slow';
      renderScan();
      await sleep(DEMO ? 20 : 1000);
    }
    state.pauseReason = null;
    state.message = '';
  }

  // ---------- scan ----------
  async function run(force) {
    const token = ++runToken;
    if (resumeFn) { const f = resumeFn; resumeFn = null; state.paused = false; f(); }
    state.paused = false;
    state.pauseReason = null;
    // Keep the pace Dribbble last allowed (remembered between visits) rather than starting fast.
    const saved = (await store.get('pace')).pace;
    state.delay = Math.min(MAX_DELAY, Math.max(BASE_DELAY, saved || BASE_DELAY));
    state.okStreak = 0;
    try {
      if (force || !state.list.length || Date.now() - state.listTs > LIST_TTL) {
        await listShots(token);
      }
      const since = force ? Date.now() : Date.now() - SHOT_TTL;
      // Newest shots first (the list is newest-first), up to the chosen scope.
      // Shots cached before tags were read get read again once.
      const inScope = state.scope ? state.list.slice(0, state.scope) : state.list;
      const queue = inScope.filter((s) => { const d = state.details[s.id]; return !d || d.ts < since || (!d.missing && !d.tags); });
      state.phase = 'reading';
      state.queueTotal = queue.length;
      state.queueDone = 0;
      state.recentMs = [];
      renderScan();
      for (const s of queue) {
        const t0 = Date.now();
        const html = await request('/shots/' + s.id, token);
        const d = html ? DR.parseShot(html) : { views: null, missing: true };
        d.ts = Date.now();
        state.details[s.id] = d;
        store.set({ ['s:' + s.id]: d });
        state.queueDone++;
        scheduleRender();
        await sleep(state.delay + Math.random() * (DEMO ? 10 : 800));
        // After a run of successes, try going a little faster again.
        if (++state.okStreak >= 8) { state.okStreak = 0; state.delay = Math.max(BASE_DELAY, state.delay * 0.85); }
        store.set({ pace: Math.round(state.delay) });
        state.recentMs.push(Date.now() - t0);
        if (state.recentMs.length > 12) state.recentMs.shift();
      }
      state.phase = 'done';
      await store.set({ ['done:' + state.user]: Date.now() });
      state.doneTs = Date.now();
      if (state.createdTab && state.workerTab != null && !DEMO) {
        chrome.tabs.remove(state.workerTab).catch(() => {});
        state.workerTab = null; state.createdTab = false;
      }
      render();
    } catch (e) {
      if (e === CANCEL) return;
      console.error(e);
      state.phase = 'error';
      state.message = 'Something went wrong while reading Dribbble. Try Rescan.';
      renderScan();
    }
  }

  async function listShots(token) {
    state.phase = 'listing';
    state.page = 0;
    renderScan();
    const profHtml = await request('/' + state.user, token);
    if (!profHtml) {
      state.phase = 'error';
      state.message = `Couldn't find <b>@${escapeHtml(state.user)}</b> on Dribbble.`;
      renderScan();
      throw CANCEL;
    }
    state.profile = DR.parseProfile(profHtml, state.user);
    renderProfile();
    const list = [];
    const seen = new Set();
    for (let p = 1; p <= 300; p++) {
      state.page = p;
      state.listCount = list.length;
      renderScan();
      const html = await request(`/${state.user}/shots?page=${p}&per_page=24`, token);
      if (!html) break;
      const items = DR.parseShotList(html).filter((s) => !seen.has(s.id) && seen.add(s.id));
      if (!items.length) break;
      list.push(...items);
      await sleep(LIST_DELAY);
    }
    state.list = list;
    state.listTs = Date.now();
    await store.set({ ['p:' + state.user]: { profile: state.profile, list, ts: state.listTs } });
    await rememberRecent();
  }

  async function rememberRecent() {
    const { recent = [] } = await store.get('recent');
    const p = state.profile || {};
    const next = [{ user: state.user, name: p.name || state.user, avatar: p.avatar || '' }]
      .concat(recent.filter((r) => r.user !== state.user)).slice(0, 8);
    await store.set({ recent: next });
  }

  // ---------- rendering ----------
  let renderTimer = 0;
  function scheduleRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(() => { renderTimer = 0; render(); }, 500);
  }

  const CAT_TABS = [
    { key: 'all', label: 'All' },
    { key: 'website', label: 'Website' },
    { key: 'dashboard', label: 'Dashboard' },
    { key: 'mobile', label: 'Mobile app' },
    { key: 'motion', label: 'Motion' },
  ];
  const CAT_NOUN = { website: 'website', dashboard: 'dashboard', mobile: 'mobile app', motion: 'motion' };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function ranked() {
    return state.list
      .map((s) => {
        const o = Object.assign({}, s, state.details[s.id]);
        o.cats = DR.categorize(o);
        return o;
      })
      .filter((s) => s.views != null)
      .sort((a, b) => b.views - a.views || (b.likes || 0) - (a.likes || 0));
  }

  // "Dec 10, 2026" -> {key: "2026-12", label: "December 2026"}
  function monthOf(posted) {
    const d = posted ? new Date(posted) : null;
    if (!d || isNaN(d)) return { key: '0000-00', label: 'Date unknown' };
    return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` };
  }

  // Put `els` into `box` in this order, moving nodes only when needed.
  function sync(box, els) {
    els.forEach((node, i) => { if (box.children[i] !== node) box.insertBefore(node, box.children[i] || null); });
    while (box.children.length > els.length) box.lastChild.remove();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderProfile() {
    const p = state.profile;
    if (!p) return;
    $('profile').classList.remove('hidden');
    $('pAvatar').src = p.avatar || asset('icons/icon128.png');
    $('pAvatar').alt = p.name;
    $('pName').textContent = p.name;
    $('pHeadline').textContent = p.headline || '';
    const meta = [];
    if (p.followers) meta.push(`${p.followers} followers`);
    if (p.following) meta.push(`${p.following} following`);
    if (p.likes) meta.push(`${p.likes} likes`);
    $('pMeta').innerHTML = meta.map((m) => `<span>${escapeHtml(m)}</span>`).join('');
    $('pOpen').href = 'https://dribbble.com/' + state.user;
    if (!PAGE) document.title = `${p.name} · most viewed shots · Shotrank`;
  }

  function renderScan() {
    const box = $('scan');
    box.classList.remove('hidden', 'warn', 'done');
    const total = state.list.length;
    const scopeTotal = state.scope ? Math.min(state.scope, total) : total;
    const inScope = state.scope ? state.list.slice(0, state.scope) : state.list;
    const read = inScope.filter((s) => state.details[s.id]).length;
    const left = state.queueTotal - state.queueDone;
    const which = scopeTotal < total ? `newest ${full(scopeTotal)}` : `${full(total)}`;
    let text = '';
    let buttons = [];
    let pct = 0;
    if (state.phase === 'listing') pct = Math.min(8, state.page);
    else if (state.phase === 'reading') pct = scopeTotal ? 8 + (92 * read) / scopeTotal : 0;

    if (state.phase === 'error') {
      box.classList.add('warn', 'done');
      text = state.message;
    } else if (state.pauseReason === 'challenge') {
      box.classList.add('warn');
      text = 'Dribbble wants to confirm you\'re human. Click <b>Verify on Dribbble</b>, finish the check in the tab that opens, then come back and click Resume.';
      buttons = [['Verify on Dribbble', 'btn-dark', openVerify], ['Resume', 'btn-ghost', resume]];
    } else if (state.pauseReason === 'slow') {
      box.classList.add('warn');
      text = state.message;
    } else if (state.phase === 'listing') {
      text = state.page ? `Finding shots · page <b>${state.page}</b>${state.listCount ? ` · ${full(state.listCount)} found` : ''}` : 'Opening profile';
    } else if (state.phase === 'reading') {
      const avg = state.recentMs.length ? state.recentMs.reduce((a, b) => a + b, 0) / state.recentMs.length : state.delay + 900;
      const mins = Math.ceil((left * avg) / 60000);
      text = `Reading views · <b>${full(read)}</b> of ${which} shots`;
      if (left > 0 && !state.paused) text += ` · about ${mins < 90 ? mins + ' min' : (mins / 60).toFixed(1).replace(/\.0$/, '') + ' h'} left`;
      if (state.paused) text = 'Paused · ' + text;
      buttons = [[state.paused ? 'Resume' : 'Pause', 'btn-ghost', () => (state.paused ? resume() : pause('user'))]];
    } else if (state.phase === 'done') {
      box.classList.add('done');
      const ts = state.doneTs || Date.now();
      text = scopeTotal < total
        ? `Newest <b>${full(read)}</b> of ${full(total)} shots ranked · updated ${ago(ts)}`
        : `<b>${full(read)}</b> shots ranked · updated ${ago(ts)}`;
    } else {
      text = 'Getting ready';
    }
    $('scanText').innerHTML = text;
    $('barFill').style.width = pct + '%';

    // Rebuild the buttons only when they change, so a click mid-refresh isn't lost.
    const actions = $('scanActions');
    const key = buttons.map((b) => b[0]).join('|');
    if (actions.dataset.key !== key) {
      actions.dataset.key = key;
      actions.innerHTML = '';
      buttons.forEach(([label, cls, fn]) => { const b = el('button', 'btn btn-sm ' + cls, label); b.type = 'button'; b.onclick = fn; actions.append(b); });
    }

    // Scope picker: shown once the shot list is known.
    const showScope = total > 48 && ['reading', 'done'].includes(state.phase) && state.pauseReason !== 'challenge';
    $('scopeWrap').classList.toggle('hidden', !showScope);
    const allOpt = $('scopeSelect').querySelector('option[value="0"]');
    const allText = `All ${full(total)} shots`;
    if (allOpt.textContent !== allText) allOpt.textContent = allText;
    $('scopeSelect').querySelector('option[value="100"]').disabled = total <= 100;
    // A scope that already covers every shot reads as "All".
    const shown = !state.scope || state.scope >= total ? '0' : String(state.scope);
    if ($('scopeSelect').value !== shown) $('scopeSelect').value = shown;
    $('rescanBtn').classList.toggle('hidden', !(state.phase === 'done' || state.phase === 'error'));
  }

  const cards = new Map();
  function card(s, rank) {
    let li = cards.get(s.id);
    if (!li) {
      li = el('li', 'shot');
      li.addEventListener('animationend', () => li.classList.add('seen'), { once: true });
      li.innerHTML = `
        <a class="thumb" target="_blank" rel="noopener">
          <span class="rank"></span>
          <img loading="lazy" alt="">
          <div class="overlay"><span class="overlay-title"></span></div>
        </a>
        <div class="shot-meta">
          <span class="shot-title"></span>
          <span class="shot-stat likes">${ICON.heart}<span></span></span>
          <span class="shot-stat views">${ICON.eye}<span></span></span>
        </div>`;
      const a = li.querySelector('.thumb');
      a.href = shotUrl(s);
      const img = li.querySelector('img');
      img.src = s.img || '';
      img.alt = s.title;
      if (s.video) a.insertAdjacentHTML('beforeend', `<span class="motion" title="Motion shot">${ICON.play}</span>`);
      li.querySelector('.overlay-title').textContent = s.title;
      li.querySelector('.shot-title').textContent = s.title;
      li.querySelector('.shot-title').title = s.title;
      cards.set(s.id, li);
    }
    const badge = li.querySelector('.rank');
    badge.textContent = '#' + rank;
    badge.className = 'rank' + (rank <= 3 ? ' r' + rank : '');
    li.querySelector('.likes span').textContent = compact(s.likes);
    li.querySelector('.views span').textContent = compact(s.views);
    li.querySelector('.views').title = full(s.views) + ' views';
    li.querySelector('.likes').title = full(s.likes) + ' likes';
    return li;
  }

  function renderCats(everything) {
    const box = $('cats');
    if (!box.children.length) {
      CAT_TABS.forEach((c) => {
        const b = el('button', 'cat', `<span>${c.label}</span><span class="count"></span>`);
        b.type = 'button';
        b.dataset.cat = c.key;
        box.append(b);
      });
    }
    box.querySelectorAll('.cat').forEach((b) => {
      const k = b.dataset.cat;
      const n = k === 'all' ? everything.length : everything.filter((s) => s.cats.has(k)).length;
      b.querySelector('.count').textContent = full(n);
      b.classList.toggle('active', k === state.cat);
      b.disabled = n === 0 && k !== state.cat;
    });
  }

  function renderMonths(list) {
    const box = $('months');
    const groups = new Map();
    list.forEach((s) => {
      const m = monthOf(s.posted);
      if (!groups.has(m.key)) groups.set(m.key, { ...m, shots: [] });
      groups.get(m.key).shots.push(s);
    });
    const keys = [...groups.keys()].sort().reverse(); // newest month first, "unknown" last
    const sections = keys.map((k) => {
      const g = groups.get(k);
      let sec = box.querySelector(`[data-month="${k}"]`);
      if (!sec) {
        sec = el('section', 'month', `<div class="month-head"><h3 class="month-name"></h3><span class="month-meta"></span></div><ol class="grid"></ol>`);
        sec.dataset.month = k;
      }
      const views = g.shots.reduce((a, s) => a + s.views, 0);
      sec.querySelector('.month-name').textContent = g.label;
      sec.querySelector('.month-meta').innerHTML =
        `<b>${full(views)}</b> views · ${g.shots.length} shot${g.shots.length === 1 ? '' : 's'}`;
      sync(sec.querySelector('.grid'), g.shots.slice(0, 4).map((s, i) => card(s, i + 1)));
      return sec;
    });
    sync(box, sections);
  }

  function render() {
    renderProfile();
    renderScan();
    const everything = ranked();
    const all = state.cat === 'all' ? everything : everything.filter((s) => s.cats.has(state.cat));
    const has = everything.length > 0;
    const monthly = state.view === 'month';
    $('filters').classList.toggle('hidden', !has);
    $('stats').classList.toggle('hidden', !all.length);
    $('top').classList.toggle('hidden', !all.length || monthly);
    $('grid').classList.toggle('hidden', monthly);
    $('months').classList.toggle('hidden', !monthly);
    $('topWrap').classList.toggle('hidden', monthly);
    if (has) renderCats(everything);

    if (all.length) {
      const views = all.reduce((a, s) => a + s.views, 0);
      const likes = all.reduce((a, s) => a + (s.likes || 0), 0);
      $('sViews').textContent = big(views);
      $('sAvg').textContent = big(Math.round(views / all.length));
      $('sShots').textContent = full(all.length);
      $('sLikes').textContent = big(likes);

      const t = all[0];
      $('topPill').textContent = '#1 Most viewed' + (CAT_NOUN[state.cat] ? ' ' + CAT_NOUN[state.cat] : '');
      $('topImg').src = t.img || '';
      $('topImg').alt = t.title;
      $('topLink').href = $('topOpen').href = shotUrl(t);
      $('topTitle').textContent = t.title;
      $('topViews').textContent = full(t.views);
      const sub = [];
      if (t.likes != null) sub.push(`<span>${ICON.heart}${full(t.likes)}</span>`);
      if (t.saves != null) sub.push(`<span>${ICON.save}${full(t.saves)}</span>`);
      if (t.comments != null) sub.push(`<span>${ICON.comment}${full(t.comments)}</span>`);
      if (t.posted) sub.push(`<span>${escapeHtml(t.posted)}</span>`);
      $('topSub').innerHTML = sub.join('');
    }

    const q = state.q.trim().toLowerCase();
    all.forEach((s, i) => { s.rank = i + 1; });
    let shown = q ? all.filter((s) => s.title.toLowerCase().includes(q) || (s.tags || []).some((t) => t.includes(q))) : all;
    if (monthly) {
      sync($('grid'), []);
      renderMonths(shown);
    } else {
      sync($('months'), []);
      if (state.n) shown = shown.slice(0, state.n);
      sync($('grid'), shown.map((s) => card(s, s.rank)));
    }

    const empty = $('empty');
    if (has && q && !shown.length) {
      empty.textContent = `No shots match "${state.q}".`;
      empty.classList.remove('hidden');
    } else if (has && !all.length) {
      empty.textContent = `No ${CAT_NOUN[state.cat]} shots found yet.`;
      empty.classList.remove('hidden');
    } else if (!has && state.phase === 'done') {
      empty.textContent = 'This profile has no shots with view counts.';
      empty.classList.remove('hidden');
    } else empty.classList.add('hidden');
  }

  async function openVerify() {
    if (DEMO) { resume(); return; }
    // The check sits on shot pages, so open the next shot waiting to be read.
    const next = state.list.find((s) => !state.details[s.id]) || state.list[0];
    const url = next ? shotUrl(next) : 'https://dribbble.com/' + state.user;
    if (PAGE) { window.open(url, '_blank'); return; }
    const id = state.workerTab != null ? state.workerTab : await getWorkerTab();
    const t = await chrome.tabs.update(id, { active: true, url });
    chrome.windows.update(t.windowId, { focused: true });
  }

  // ---------- intro ----------
  async function showIntro() {
    $('intro').classList.remove('hidden');
    ['profile', 'scan', 'stats', 'top', 'filters', 'empty'].forEach((id) => $(id).classList.add('hidden'));
    $('rescanBtn').classList.add('hidden');
    sync($('grid'), []);
    sync($('months'), []);
    const { recent = [] } = await store.get('recent');
    if (recent.length) {
      $('recent').classList.remove('hidden');
      $('recentList').innerHTML = '';
      recent.forEach((r) => {
        const a = el('a', 'chip');
        a.href = PAGE ? 'https://dribbble.com/' + encodeURIComponent(r.user)
          : 'results.html?u=' + encodeURIComponent(r.user) + (DEMO && params.has('demo') ? '&demo=1' : '');
        if (PAGE) a.addEventListener('click', (e) => { e.preventDefault(); switchUser(r.user); });
        const img = el('img');
        img.src = r.avatar || asset('icons/icon48.png');
        img.alt = '';
        a.append(img, document.createTextNode(r.name));
        $('recentList').append(a);
      });
    }
    setTimeout(() => $('bigInput').focus(), 50);
  }

  function go(input) {
    const u = DR.userFromUrl(input);
    if (!u) {
      const f = ROOT.activeElement && ROOT.activeElement.closest('form');
      if (f) { f.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }], { duration: 240 }); }
      return;
    }
    if (PAGE) { switchUser(u); return; }
    const qs = new URLSearchParams({ u });
    if (params.has('demo')) qs.set('demo', '1');
    location.search = qs.toString();
  }

  // Overlay mode: load another profile in place (we're on dribbble.com, so any profile can be read).
  function switchUser(u) {
    runToken++;
    if (resumeFn) { const f = resumeFn; resumeFn = null; f(); }
    Object.assign(state, {
      user: u, profile: null, list: [], details: {}, listTs: 0, doneTs: 0, q: '', cat: 'all',
      paused: false, pauseReason: null, phase: 'idle', page: 0, queueTotal: 0, queueDone: 0, message: '',
    });
    $('filterInput').value = '';
    $('intro').classList.add('hidden');
    $('profile').classList.add('hidden');
    sync($('grid'), []);
    sync($('months'), []);
    cards.clear();
    if (PAGE.scroller) PAGE.scroller.scrollTop = 0;
    start();
  }

  // ---------- events ----------
  $('navSearch').addEventListener('submit', (e) => { e.preventDefault(); go($('navInput').value); });
  $('bigSearch').addEventListener('submit', (e) => { e.preventDefault(); go($('bigInput').value); });
  $('rescanBtn').addEventListener('click', () => run(true));
  $('viewTabs').addEventListener('click', (e) => {
    const b = e.target.closest('.tab');
    if (!b) return;
    qsa('#viewTabs .tab').forEach((t) => t.classList.toggle('active', t === b));
    state.view = b.dataset.view;
    render();
  });
  $('topSelect').addEventListener('change', (e) => { state.n = +e.target.value; render(); });
  $('scopeSelect').addEventListener('change', (e) => {
    state.scope = +e.target.value;
    store.set({ scope: state.scope });
    if (state.user && state.list.length) run(false); // already-read shots are kept; only new ones are read
  });
  $('cats').addEventListener('click', (e) => {
    const b = e.target.closest('.cat');
    if (!b || b.disabled) return;
    state.cat = b.dataset.cat;
    render();
  });
  $('filterInput').addEventListener('input', (e) => { state.q = e.target.value; render(); });
  const scroller = PAGE ? PAGE.scroller : window;
  scroller.addEventListener('scroll', () => {
    const y = PAGE ? PAGE.scroller.scrollTop : scrollY;
    ROOT.querySelector('.nav').classList.toggle('scrolled', y > 8);
  }, { passive: true });
  const timer = setInterval(() => { if (state.phase === 'done') renderScan(); }, 60000);

  if (PAGE) {
    // Overlay: show the close button, and stop the scan when the overlay closes.
    const close = $('closeBtn');
    close.classList.remove('hidden');
    close.addEventListener('click', () => PAGE.close());
    PAGE.onClose = () => { runToken++; clearInterval(timer); };
    ROOT.querySelector('.logo').addEventListener('click', (e) => {
      e.preventDefault();
      runToken++;
      state.user = null;
      showIntro();
    });
    // A read-only snapshot for troubleshooting from the browser console.
    PAGE.debug = () => ({
      user: state.user, phase: state.phase, paused: state.paused, pauseReason: state.pauseReason,
      delay: Math.round(state.delay), listCount: state.list.length, queueTotal: state.queueTotal, queueDone: state.queueDone,
      scanText: $('scanText').innerText, profile: state.profile,
      stats: ['sViews', 'sAvg', 'sShots', 'sLikes'].map((id) => $(id).textContent),
      top: $('top').classList.contains('hidden') ? null : { pill: $('topPill').textContent, title: $('topTitle').textContent, views: $('topViews').textContent },
      cats: [...qsa('.cat')].map((b) => b.innerText.replace(/\s+/g, ' ') + (b.classList.contains('active') ? ' *' : '')),
      grid: [...qsa('#grid .shot')].slice(0, 12).map((li) => li.querySelector('.rank').textContent + ' ' + li.querySelector('.shot-title').textContent + ' · ' + li.querySelector('.views span').textContent),
      months: [...qsa('.month')].slice(0, 6).map((m) => m.querySelector('.month-name').textContent + ' | ' + m.querySelector('.month-meta').textContent + ' | ' + m.querySelector('.shot-title').textContent),
      sample: ranked().slice(0, 5).map((s) => ({ id: s.id, title: s.title, views: s.views, likes: s.likes, posted: s.posted, tags: (s.tags || []).slice(0, 5), cats: [...s.cats], video: s.video, hasImg: !!s.img })),
      missing: Object.values(state.details).filter((d) => d.missing).length,
      noViews: Object.values(state.details).filter((d) => d.views == null && !d.missing).length,
    });
  }

  // ---------- start ----------
  async function start() {
    if (!state.user) { showIntro(); return; }
    $('navInput').value = 'dribbble.com/' + state.user;
    const cached = await store.get(['p:' + state.user, 'done:' + state.user, 'scope']);
    if (SCOPES.includes(cached.scope)) state.scope = cached.scope;
    $('scopeSelect').value = String(state.scope);
    const p = cached['p:' + state.user];
    if (p) {
      state.profile = p.profile;
      state.list = p.list || [];
      state.listTs = p.ts || 0;
      state.doneTs = cached['done:' + state.user];
      const keys = state.list.map((s) => 's:' + s.id);
      const details = keys.length ? await store.get(keys) : {};
      state.list.forEach((s) => { if (details['s:' + s.id]) state.details[s.id] = details['s:' + s.id]; });
      rememberRecent();
    }
    render();
    run(false);
  }

  // ---------- demo data (opened outside the extension, or with ?demo=1) ----------
  const Demo = {
    shots: null,
    hits: 0,
    make() {
      const words = ['Finance Dashboard', 'Travel App', 'Coffee Shop Website', 'Banking Mobile App', 'Smart Home UI', 'Fitness Tracker', 'Real Estate Landing', 'Crypto Wallet', 'Food Delivery App', 'SaaS Analytics', 'Music Player', 'Hotel Booking', 'Skincare Brand Site', 'EV Charging App', 'Logistics Dashboard', 'Podcast App', 'Book Reader App', 'Fashion Store', 'AI Assistant', 'Meditation App'];
      const palettes = [['#ffd6e5', '#ea4c89'], ['#d9f2ff', '#3a7bd5'], ['#e8ffe0', '#3fae6a'], ['#fff1d6', '#f29f05'], ['#ece6ff', '#6c4bd8'], ['#1d1d2c', '#4b4b6e'], ['#ffe3d9', '#e4572e']];
      this.shots = Array.from({ length: 60 }, (_, i) => {
        const [a, b] = palettes[i % palettes.length];
        const title = `${words[i % words.length]}${i >= words.length ? ' ' + (Math.floor(i / words.length) + 1) : ''}`;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><rect x="260" y="90" width="280" height="420" rx="36" fill="#fff" opacity=".85"/><rect x="290" y="130" width="160" height="16" rx="8" fill="${b}" opacity=".6"/><rect x="290" y="170" width="220" height="120" rx="16" fill="${a}"/></svg>`;
        const views = Math.round(Math.pow(Math.random(), 2.4) * 48000) + 120;
        return {
          id: String(27000000 + i * 1373), title, svg: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg),
          views, likes: Math.round(views * (0.02 + Math.random() * 0.05)), saves: Math.round(views * 0.006),
          comments: Math.round(Math.random() * 12),
          posted: `${['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i % 6]} ${1 + ((i * 7) % 28)}, 2026`,
          tags: /App/.test(title) ? ['mobile app', 'ios app'] : /Website|Landing|Store|Site/.test(title) ? ['website', 'landing page'] : /Dashboard|Analytics/.test(title) ? ['dashboard', 'saas'] : ['branding'],
        };
      });
    },
    async fetch(path) {
      if (!this.shots) this.make();
      await sleep(15);
      this.hits++;
      if (params.get('demo') === 'slow' && this.hits === 30) return { status: 429, retry: '3', text: '' };
      if (params.get('demo') === 'check' && this.hits === 40) return { status: 405, text: '<title>Human Verification</title>' };
      let m;
      if ((m = path.match(/^\/[^/]+\/shots\?page=(\d+)/))) {
        const p = +m[1];
        const items = this.shots.slice((p - 1) * 24, p * 24);
        if (!items.length) return { status: 404, text: '' };
        return { status: 200, text: '<ol>' + items.map((s) => `<li id="screenshot-${s.id}" class="shot-thumbnail"><div class="dribbble-shot${s.id.endsWith('3') ? ' video' : ''}"></div><figure><img src="${s.svg}"></figure><a class="shot-thumbnail-link" href="/shots/${s.id}"></a><div class="shot-title">${s.title}</div></li>`).join('') + '</ol>' };
      }
      if ((m = path.match(/^\/shots\/(\d+)/))) {
        const s = this.shots.find((x) => x.id === m[1]);
        if (!s) return { status: 404, text: '' };
        const tags = s.tags.map((t) => `{"name":"${t}","url":"https://dribbble.com/tags/${t.replace(/ /g, '-')}"}`).join(',');
        return { status: 200, text: `{"commentsCount":${s.comments},"likesCount":${s.likes},"postedOn":"${s.posted}","savesCount":${s.saves},"tags":[${tags}],"viewsCount":${s.views}}` };
      }
      return { status: 200, text: '<div class="masthead-profile-name"><h1>Studio Demo</h1></div><h2>Product design for brands that move fast</h2><img class="profile-avatar" src="icons/icon128.png"><p>2,042 followers</p><p>354 following</p><p>6,871 likes</p>' };
    },
  };

  start();
})();
