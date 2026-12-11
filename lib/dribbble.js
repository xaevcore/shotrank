// Shared Dribbble helpers. Loaded by the service worker (importScripts) and results.html.
// Parsing functions that need DOMParser only run in the results page.
(function (root) {
  const RESERVED = new Set([
    'shots', 'search', 'jobs', 'designers', 'tags', 'stories', 'signup', 'session', 'about',
    'following', 'popular', 'recent', 'explore', 'pro', 'hiring', 'learn', 'resources',
    'account', 'settings', 'uploads', 'messages', 'notifications', 'contact', 'terms',
    'privacy', 'shop', 'teams', 'marketplace', 'services', 'freelance-jobs', 'collections',
    'blog', 'help', 'goods', 'projects', 'meetups', 'login', 'logout', 'password_resets',
    'agencies', 'freelancers', 'for-designers', 'courses', 'certified', 'business', 'categories',
  ]);

  // "https://dribbble.com/design_monks/shots" -> "design_monks"; also accepts "@design_monks" or a bare name.
  function userFromUrl(input) {
    if (!input) return null;
    let s = String(input).trim();
    if (/^@?[A-Za-z0-9_-]{2,40}$/.test(s)) s = s.replace(/^@/, '');
    else {
      try {
        const u = new URL(/^https?:/i.test(s) ? s : 'https://' + s);
        if (!/(^|\.)dribbble\.com$/i.test(u.hostname)) return null;
        s = u.pathname.split('/').filter(Boolean)[0] || '';
      } catch (e) { return null; }
    }
    if (!/^[A-Za-z0-9_-]{2,40}$/.test(s) || RESERVED.has(s.toLowerCase())) return null;
    return s;
  }

  function isChallenge(status, text) {
    if (status === 202 || status === 405) return true;
    return /<title>\s*(Human Verification|Let.s confirm you are human)/i.test(text || '');
  }

  function bestImage(img) {
    if (!img) return '';
    const set = img.getAttribute('data-srcset') || img.getAttribute('srcset') || '';
    const parts = set.split(',').map((p) => p.trim().split(/\s+/)).filter((p) => p[0]);
    let best = img.getAttribute('data-src') || img.getAttribute('src') || '';
    let bestW = 0;
    for (const [url, w] of parts) {
      const n = parseInt(w, 10) || 0;
      if (n >= bestW && n <= 1000) { best = url; bestW = n; }
    }
    if (best.startsWith('data:')) best = img.getAttribute('src') || '';
    return best;
  }

  // One page of the profile's shot list -> [{id, title, img, video}]
  function parseShotList(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const out = [];
    doc.querySelectorAll('li[id^="screenshot-"]').forEach((li) => {
      const id = li.id.replace('screenshot-', '');
      const title = (li.querySelector('.shot-title') || {}).textContent ||
        ((li.querySelector('a.shot-thumbnail-link .accessibility-text') || {}).textContent || '').replace(/^View\s+/, '');
      const link = li.querySelector('a.shot-thumbnail-link');
      out.push({
        id,
        title: (title || 'Untitled').trim(),
        path: link ? link.getAttribute('href') : `/shots/${id}`,
        img: bestImage(li.querySelector('figure img, img')),
        video: !!li.querySelector('.video, .is-motion'),
      });
    });
    return out;
  }

  function parseProfile(html, user) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const text = (doc.body && doc.body.innerText) || doc.body.textContent || '';
    const num = (re) => { const m = text.match(re); return m ? m[1] : null; };
    const og = (doc.querySelector('meta[property="og:title"]') || {}).content || '';
    const nameEl = doc.querySelector('.masthead-profile-name h1, h1');
    const avatar = doc.querySelector('img.profile-avatar');
    const headline = doc.querySelector('.masthead-profile-name ~ h2, .masthead-intro h2, h1 ~ h2') ||
      doc.querySelector('main h2');
    return {
      user,
      name: (nameEl ? nameEl.textContent : og.replace(/\s*\|\s*Dribbble.*$/i, '')).trim().split('\n')[0].trim() || user,
      avatar: avatar ? (avatar.getAttribute('src') || '') : '',
      headline: headline ? headline.textContent.trim().replace(/\s+/g, ' ') : '',
      followers: num(/([\d.,]+k?)\s+followers/i),
      following: num(/([\d.,]+k?)\s+following/i),
      likes: num(/([\d.,]+k?)\s+likes/i),
    };
  }

  // Shot page HTML -> {views, likes, saves, comments, posted}
  function parseShot(html) {
    const n = (k) => { const m = html.match(new RegExp('"' + k + '":(\\d+)')); return m ? +m[1] : null; };
    const p = html.match(/"postedOn":"([^"]+)"/);
    const tags = [];
    for (const m of html.matchAll(/\{"name":"([^"]{1,60})","url":"[^"]*\/tags\/[^"]*"\}/g)) {
      if (!tags.includes(m[1])) tags.push(m[1]);
    }
    return {
      views: n('viewsCount'),
      likes: n('likesCount'),
      saves: n('savesCount'),
      comments: n('commentsCount'),
      posted: p ? p[1] : null,
      tags,
    };
  }

  // Shot -> set of categories, from its title and tags. A shot can be in several.
  const CATS = [
    { key: 'website', label: 'Website', re: /web ?site|landing|homepage|home page|web design|web ui|webflow|framer|shopify|wordpress|\bweb\b|hero section|e-?commerce/ },
    { key: 'dashboard', label: 'Dashboard', re: /dashboard|admin|analytics|\bcrm\b|\berp\b|saas platform|data visuali[sz]ation|\bpanel\b|web ?app/ },
    { key: 'mobile', label: 'Mobile app', re: /mobile|\bios\b|android|iphone|\bapp\b|apps\b|app design|app ui/ },
  ];
  function categorize(shot) {
    const text = ((shot.title || '') + ' | ' + (shot.tags || []).join(' | ')).toLowerCase();
    const out = new Set();
    for (const c of CATS) {
      // "web app" means a dashboard-style product, not a website or a mobile app.
      const t = c.key === 'dashboard' ? text : text.replace(/web ?apps?/g, ' ');
      if (c.re.test(t)) out.add(c.key);
    }
    if (shot.video) out.add('motion');
    return out;
  }

  root.DR = { userFromUrl, isChallenge, parseShotList, parseProfile, parseShot, categorize };
})(typeof self !== 'undefined' ? self : this);
