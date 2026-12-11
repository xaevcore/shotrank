// Shotrank bookmark button: opens the ranking as a full-screen layer on top of a Dribbble page.
// The bookmark loads this file from GitHub Pages; it then loads the page, styles and logic beside it.
(async () => {
  const BASE = new URL('.', (document.currentScript && document.currentScript.src) || 'https://xaevcore.github.io/shotrank/').href;

  if (!/(^|\.)dribbble\.com$/.test(location.hostname)) {
    alert('Shotrank works on Dribbble.\n\nOpen a profile like dribbble.com/design_monks, then click the Shotrank bookmark again.');
    return;
  }

  // Already open: bring it back to the front.
  const existing = document.getElementById('shotrank-host');
  if (existing) { existing.style.display = 'block'; return; }

  // Which profile? From the address, or from a shot page's "View profile" link.
  const RESERVED = /^(shots|search|jobs|designers|tags|stories|signup|session|following|popular|recent|explore|pro|hiring|learn|resources|account|settings|uploads|messages|notifications|services|collections|goods|projects)$/i;
  let user = location.pathname.split('/').filter(Boolean)[0] || '';
  if (!user || RESERVED.test(user)) {
    const link = [...document.querySelectorAll('a[href^="/"]')].find((a) => /view profile/i.test(a.textContent));
    user = link ? link.getAttribute('href').split('/').filter(Boolean)[0] : '';
  }

  // The font, loaded once into the page so the layer can use it.
  if (!document.getElementById('shotrank-font')) {
    const f = document.createElement('link');
    f.id = 'shotrank-font';
    f.rel = 'stylesheet';
    f.href = 'https://fonts.googleapis.com/css2?family=Mona+Sans:wght@400;500&display=swap';
    document.head.appendChild(f);
  }

  const host = document.createElement('div');
  host.id = 'shotrank-host';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#fff;display:block;overscroll-behavior:contain;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<div style="font:500 14px system-ui,sans-serif;color:#6e6d7a;padding:40px;">Loading Shotrank…</div>';
  document.body.appendChild(host);

  // Keep Dribbble's own keyboard shortcuts from firing while typing in Shotrank.
  ['keydown', 'keyup', 'keypress'].forEach((t) => host.addEventListener(t, (e) => {
    if (e.key === 'Escape' && t === 'keydown') page.close();
    e.stopPropagation();
  }));

  const prevOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = 'hidden';

  const page = {
    root, base: BASE, scroller: host, user: user || null,
    close() {
      if (page.onClose) page.onClose();
      host.remove();
      document.documentElement.style.overflow = prevOverflow;
      delete window.__SHOTRANK_PAGE__;
    },
  };

  try {
    const bust = '?v=' + Date.now();
    const [css, html] = await Promise.all(['results.css', 'results.html'].map((f) =>
      fetch(BASE + f + bust).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.text(); })));
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script, link').forEach((n) => n.remove());
    doc.querySelectorAll('[src^="icons/"]').forEach((n) => n.setAttribute('src', BASE + n.getAttribute('src')));
    root.innerHTML = `<style>${css}</style><div class="app">${doc.body.innerHTML}</div>`;

    window.__SHOTRANK_PAGE__ = page;
    for (const f of ['lib/dribbble.js', 'results.js']) {
      await new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = BASE + f + bust;
        s.onload = () => { s.remove(); ok(); };
        s.onerror = () => { s.remove(); fail(new Error('Could not load ' + f)); };
        document.body.appendChild(s);
      });
    }
  } catch (e) {
    root.innerHTML = `<div style="font:14px system-ui,sans-serif;padding:40px;color:#0d0c22">
      Shotrank couldn't load (${String(e.message || e)}). Check your connection and click the bookmark again.
      <p><button id="x" style="margin-top:12px;padding:8px 16px;border-radius:999px;border:1px solid #e7e7e9;background:#fff;cursor:pointer">Close</button></p></div>`;
    root.getElementById('x').onclick = () => page.close();
  }
})();
