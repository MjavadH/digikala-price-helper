/*
 * قیمت‌یار دیجی‌کالا
 * ------------------------------------------------------------------
 * روش کار:
 *  1) fetch / XHR صفحه را شنود می‌کند (فقط آدرس‌های price-expert).
 *  2) وقتی سؤال جدید «REVEALED» شد، عنوان محصول B را در API جست‌وجوی دیجی‌کالا می‌زند.
 *  3) ۳ نتیجه‌ی اول (بدون آگهی) + تطبیق دقیق با عکس محصول را در پنل شناور نشان می‌دهد
 *     و با مقایسه با قیمت A پیشنهاد «بالاتر / پایین‌تر» می‌دهد.
 *
 * نکته: قیمت‌های API جست‌وجو ریال است و قیمت‌های بازی تومان؛ پس /۱۰.
 */
(() => {
  'use strict';
  if (window.__dkPriceHelper) return;

  const API_SEARCH = 'https://api.digikala.com/discovery/api/v2/search';
  const GAME_PATH = '/games/higher-lower/price-expert';
  const EXCLUDE_ADS = true; // نتایج تبلیغاتی (is_ad) را از «۳ نتیجه‌ی اول» حذف کن
  const MAX_RESULTS = 3;

  // ───────────────────────── توابع خالص (قابل تست) ─────────────────────────
  const imgKey = (u) => (u || '').split('?')[0];

  const isGameApi = (url) => {
    try {
      const u = new URL(url, location.href);
      return u.hostname === 'api.digikala.com' && /\/price-expert(\/|$)/.test(u.pathname);
    } catch (_) {
      return false;
    }
  };

  // از پاسخ API بازی، سؤالِ در حالت REVEALED را بیرون می‌کشد (A = مرجع، B = محصولی که باید حدس زد)
  function extractRound(j) {
    if (!j || typeof j !== 'object') return null;
    const cands = [j.run, j.current_run, j.current_run && j.current_run.run, j];
    for (const c of cands) {
      if (c && c.a && c.question && c.question.state === 'REVEALED' && c.question.b) {
        return { runId: c.run_id || '', no: c.question.no, a: c.a, b: c.question.b };
      }
    }
    return null;
  }

  // همه‌ی ویجت‌های product را از پاسخ جست‌وجو (ساختار تودرتو) جمع می‌کند
  function collectProducts(node, out = []) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      node.forEach((n) => collectProducts(n, out));
      return out;
    }
    if (node.type === 'product' && node.data && node.data.default_variant) {
      out.push(node.data);
      return out;
    }
    if (node.widgets) collectProducts(node.widgets, out);
    if (node.data) collectProducts(node.data, out);
    return out;
  }

  function normalize(p) {
    const v = p.default_variant || {};
    const pr = v.price || {};
    const img = (p.images && p.images.main && (p.images.main.url || [])[0]) || '';
    const thumb = (p.images && p.images.main && (p.images.main.webp_url || [])[0]) || img;
    return {
      id: p.id,
      title: p.title_fa || p.title_en || '',
      url: 'https://www.digikala.com' + ((p.url && p.url.uri) || '/product/dkp-' + p.id),
      price: typeof pr.selling_price === 'number' ? Math.round(pr.selling_price / 10) : null, // تومان
      discount: pr.discount_percent || 0,
      img,
      thumb,
      key: imgKey(img),
      isAd: !!(p.properties && p.properties.is_ad),
      status: p.status,
    };
  }

  function pick(rawList, b) {
    const items = rawList.map(normalize).filter((x) => x.status === 'marketable' && x.price > 0);
    const pool = EXCLUDE_ADS ? items.filter((x) => !x.isAd) : items;
    const top = pool.slice(0, MAX_RESULTS);
    // تطبیق دقیق: همان عکسِ محصولِ بازی (حتی اگر آگهی باشد یا بیرون از ۳ تای اول)
    const exact = b && b.image_url ? items.find((x) => x.key && x.key === imgKey(b.image_url)) || null : null;
    const shown = exact ? [exact, ...top.filter((x) => x.id !== exact.id)].slice(0, MAX_RESULTS) : top;
    return { shown, exact, top };
  }

  function verdict(a, picked) {
    const ref = picked.exact ? picked.exact : picked.shown[0];
    if (!ref || !(a && a.price > 0)) return null;
    const sign = (x) => Math.sign(x - a.price);
    return {
      dir: ref.price > a.price ? 'HIGHER' : ref.price < a.price ? 'LOWER' : 'EQUAL',
      ref: ref.price,
      diffPct: Math.round(((ref.price - a.price) / a.price) * 100),
      exact: !!picked.exact,
      // اگر تطبیق دقیق نبود: آیا هر ۳ نتیجه نسبت به A هم‌جهت‌اند؟
      agree: picked.exact ? true : picked.shown.every((x) => sign(x.price) === sign(ref.price)),
    };
  }

  const shorten = (t) =>
    t.replace(/[|،,\-–()\[\]«»]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 7).join(' ');

  // ───────────────────────── شبکه ─────────────────────────
  const nativeFetch = window.fetch.bind(window);

  async function searchProducts(q) {
    const r = await nativeFetch(`${API_SEARCH}?q=${encodeURIComponent(q)}&page=1`, {
      headers: {
        accept: 'application/json, text/plain, */*',
        'x-web-client': 'desktop',
        'x-web-client-id': 'web',
        'x-web-optimize-response': '1',
      },
    });
    if (!r.ok) throw new Error('خطای شبکه (' + r.status + ')');
    const j = await r.json();
    return collectProducts(j && j.data, []);
  }

  // ───────────────────────── منطق بازی ─────────────────────────
  let current = null; // { key, a, b, suggestion, answered }
  let token = 0;
  const stats = { hit: 0, total: 0 };
  let lastResult = null;

  async function onRound(round, force) {
    const key = round.runId + ':' + round.no;
    if (!force && current && current.key === key) return; // تکراری
    const my = ++token;
    current = { key, round, a: round.a, b: round.b, suggestion: null, answered: false };
    ui.render({ state: 'loading', round });
    const t0 = performance.now();
    try {
      let picked = pick(await searchProducts(round.b.title), round.b);
      if (!picked.shown.length) picked = pick(await searchProducts(shorten(round.b.title)), round.b);
      if (my !== token) return; // سؤال جدیدتری آمده
      const v = verdict(round.a, picked);
      current.suggestion = v;
      ui.render({ state: 'done', round, picked, verdict: v, ms: Math.round(performance.now() - t0) });
    } catch (e) {
      if (my !== token) return;
      ui.render({ state: 'error', round, message: (e && e.message) || String(e) });
    }
  }

  function onAnswer(j) {
    if (!current || current.answered) return;
    current.answered = true;
    const a = current.a.price;
    const actual = j.b_price > a ? 'HIGHER' : j.b_price < a ? 'LOWER' : 'EQUAL';
    const suggested = current.suggestion && current.suggestion.dir;
    if (suggested) {
      stats.total++;
      if (suggested === actual) stats.hit++;
    }
    lastResult = { actual, suggested, bPrice: j.b_price, outcome: j.outcome, over: !!j.run_over };
    ui.setFooter();
  }

  function handleGame(j) {
    if (!j || typeof j !== 'object') return;
    if (typeof j.outcome === 'string' && typeof j.b_price === 'number') onAnswer(j);
    const r = extractRound(j);
    if (r) onRound(r, false);
  }

  // ───────────────────────── شنود fetch / XHR ─────────────────────────
  window.fetch = function (input, init) {
    const p = nativeFetch(input, init);
    try {
      const url = typeof input === 'string' ? input : (input && (input.url || input.href)) || String(input);
      if (isGameApi(url)) p.then((r) => r.clone().json()).then(handleGame).catch(() => {});
    } catch (_) {}
    return p;
  };

  const xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      if (isGameApi(String(url))) {
        this.addEventListener('load', () => {
          try {
            const t =
              this.responseType === '' || this.responseType === 'text'
                ? this.responseText
                : this.responseType === 'json'
                ? JSON.stringify(this.response)
                : null;
            if (t) handleGame(JSON.parse(t));
          } catch (_) {}
        });
      }
    } catch (_) {}
    return xhrOpen.apply(this, arguments);
  };

  // ───────────────────────── رابط کاربری (Shadow DOM) ─────────────────────────
  const fmt = (n) => Number(n).toLocaleString('fa-IR');
  const DIR_LABEL = { HIGHER: 'بالاتر', LOWER: 'پایین‌تر', EQUAL: 'برابر' };
  const DIR_ICON = { HIGHER: '⬆', LOWER: '⬇', EQUAL: '＝' };

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (const k of kids.flat()) {
      if (k == null || k === false) continue;
      e.append(k.nodeType ? k : document.createTextNode(String(k)));
    }
    return e;
  }

  const CSS = `
    :host{all:initial}
    *{box-sizing:border-box}
    .panel{width:340px;max-width:calc(100vw - 16px);font:13px/1.6 Vazirmatn,IRANSansX,IRANSans,Tahoma,sans-serif;color:#f1f5f9;
      background:rgba(15,23,42,.94);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.12);border-radius:14px;
      box-shadow:0 12px 40px rgba(0,0,0,.45);overflow:hidden;direction:rtl}
    .hd{display:flex;align-items:center;gap:8px;padding:9px 12px;background:rgba(255,255,255,.06);cursor:grab;user-select:none;touch-action:none}
    .hd b{flex:1;font-size:13px}
    .hd button{all:unset;cursor:pointer;width:22px;height:22px;text-align:center;border-radius:6px;color:#cbd5e1}
    .hd button:hover{background:rgba(255,255,255,.14)}
    .bd{padding:10px 12px;display:flex;flex-direction:column;gap:9px}
    .min .bd{display:none}
    .ref{font-size:12px;color:#94a3b8;display:flex;flex-direction:column;gap:2px}
    .ref span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ref em{font-style:normal;color:#e2e8f0}
    .verdict{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:10px;font-weight:700}
    .verdict.HIGHER{background:rgba(34,197,94,.16);border:1px solid rgba(34,197,94,.5);color:#86efac}
    .verdict.LOWER{background:rgba(239,68,68,.16);border:1px solid rgba(239,68,68,.5);color:#fca5a5}
    .verdict.EQUAL{background:rgba(250,204,21,.14);border:1px solid rgba(250,204,21,.5);color:#fde68a}
    .verdict .big{font-size:20px}
    .verdict small{display:block;font-weight:400;color:#cbd5e1;font-size:11.5px}
    .warn{font-size:11.5px;color:#fde68a}
    .item{display:flex;gap:9px;align-items:center;padding:6px;border-radius:10px;background:rgba(255,255,255,.05);text-decoration:none;color:inherit}
    .item:hover{background:rgba(255,255,255,.1)}
    .item.exact{outline:1.5px solid #38bdf8}
    .item img{width:46px;height:46px;border-radius:8px;object-fit:cover;background:#fff;flex:none}
    .t{flex:1;min-width:0}
    .t p{margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12px}
    .t strong{color:#fbbf24;font-size:13px}
    .tag{font-size:10.5px;padding:1px 6px;border-radius:99px;margin-inline-start:6px}
    .tag.ex{background:#0ea5e9;color:#fff}.tag.ad{background:#64748b;color:#fff}
    .muted{color:#94a3b8;font-size:12px}
    .err{color:#fca5a5;font-size:12px}
    .btn{all:unset;cursor:pointer;padding:4px 10px;border-radius:8px;background:#334155;font-size:12px;text-align:center}
    .ft{padding:7px 12px;border-top:1px solid rgba(255,255,255,.08);font-size:11.5px;color:#94a3b8}
    .spin{display:inline-block;width:12px;height:12px;border:2px solid #475569;border-top-color:#38bdf8;border-radius:50%;animation:s .7s linear infinite;vertical-align:-2px;margin-inline-end:6px}
    @keyframes s{to{transform:rotate(360deg)}}
  `;

  const ui = (() => {
    let host, panel, body, footer, closed = false, lastRound = null;

    function ensure() {
      if (host && host.isConnected) return;
      host = h('div', { id: 'dk-price-helper' });
      host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:90px;left:16px;';
      const root = host.attachShadow({ mode: 'open' });
      const hdTitle = h('b', {}, 'قیمت‌یار');
      const minBtn = h('button', { title: 'کوچک/بزرگ', onclick: () => panel.classList.toggle('min') }, '–');
      const closeBtn = h('button', { title: 'بستن تا سؤال بعدی', onclick: () => { closed = true; host.style.display = 'none'; } }, '×');
      const hd = h('div', { class: 'hd' }, hdTitle, minBtn, closeBtn);
      body = h('div', { class: 'bd' });
      footer = h('div', { class: 'ft' });
      panel = h('div', { class: 'panel', dir: 'rtl' }, hd, body, footer);
      root.append(h('style', {}, CSS), panel);
      (document.body || document.documentElement).appendChild(host);

      hd.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        const r = host.getBoundingClientRect();
        const dx = e.clientX - r.left, dy = e.clientY - r.top;
        hd.setPointerCapture(e.pointerId);
        const mv = (ev) => {
          host.style.left = Math.max(0, Math.min(innerWidth - 60, ev.clientX - dx)) + 'px';
          host.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy)) + 'px';
        };
        const up = () => { hd.removeEventListener('pointermove', mv); hd.removeEventListener('pointerup', up); };
        hd.addEventListener('pointermove', mv);
        hd.addEventListener('pointerup', up);
      });
    }

    function itemEl(it, exact) {
      const isExact = exact && exact.id === it.id;
      return h(
        'a', { class: 'item' + (isExact ? ' exact' : ''), href: it.url, target: '_blank', rel: 'noopener' },
        h('img', { src: it.thumb, alt: '', referrerpolicy: 'no-referrer' }),
        h('div', { class: 't' },
          h('p', {}, it.title),
          h('strong', {}, fmt(it.price) + ' تومان'),
          isExact && h('span', { class: 'tag ex' }, 'تطبیق دقیق'),
          it.isAd && h('span', { class: 'tag ad' }, 'آگهی'),
          it.discount > 0 && h('span', { class: 'muted' }, ' ' + fmt(it.discount) + '٪ تخفیف')
        )
      );
    }

    function refEl(round) {
      return h('div', { class: 'ref' },
        h('span', {}, 'A (مرجع): ', h('em', {}, round.a.title), ' — ', h('em', {}, fmt(round.a.price) + ' ت')),
        h('span', {}, 'B (حدسی): ', h('em', {}, round.b.title))
      );
    }

    function verdictEl(v) {
      if (!v) return h('div', { class: 'warn' }, 'قیمتی برای مقایسه پیدا نشد.');
      const sub = (v.diffPct === 0 ? 'هم‌قیمت با A' : fmt(Math.abs(v.diffPct)) + '٪ ' + (v.diffPct > 0 ? 'گران‌تر' : 'ارزان‌تر') + ' از A')
        + ' • ' + (v.exact ? 'تطبیق دقیق با عکس محصول' : 'تطبیق تقریبی (بر پایه‌ی نتیجه‌ی اول)');
      return h('div', {},
        h('div', { class: 'verdict ' + v.dir },
          h('span', { class: 'big' }, DIR_ICON[v.dir]),
          h('div', {}, 'پیشنهاد: ' + DIR_LABEL[v.dir], h('small', {}, sub))
        ),
        !v.exact && !v.agree && h('div', { class: 'warn' }, '⚠ نتایج هم‌جهت نیستند؛ اطمینان کم است.')
      );
    }

    function render(m) {
      ensure();
      closed = false;
      host.style.display = 'block';
      lastRound = m.round;
      body.replaceChildren(refEl(m.round));
      if (m.state === 'loading') {
        body.append(h('div', { class: 'muted' }, h('span', { class: 'spin' }), 'در حال جست‌وجوی «' + m.round.b.title + '»…'));
      } else if (m.state === 'error') {
        body.append(
          h('div', { class: 'err' }, 'خطا: ' + m.message),
          h('button', { class: 'btn', onclick: () => onRound(m.round, true) }, 'تلاش مجدد')
        );
      } else if (m.state === 'done') {
        body.append(verdictEl(m.verdict));
        if (!m.picked.shown.length) body.append(h('div', { class: 'warn' }, 'نتیجه‌ای در جست‌وجو پیدا نشد.'));
        m.picked.shown.forEach((it) => body.append(itemEl(it, m.picked.exact)));
        body.append(h('div', { class: 'muted' }, 'زمان جست‌وجو: ' + fmt(m.ms) + ' میلی‌ثانیه'));
      }
      setFooter();
    }

    function setFooter() {
      if (!footer) return;
      const parts = [];
      if (stats.total) parts.push('پیشنهادهای درست: ' + fmt(stats.hit) + ' از ' + fmt(stats.total));
      if (lastResult) {
        const ok = lastResult.suggested && lastResult.suggested === lastResult.actual;
        parts.push('سؤال قبل: قیمت واقعی ' + fmt(lastResult.bPrice) + ' ت (' + DIR_LABEL[lastResult.actual] + ')' +
          (lastResult.suggested ? (ok ? ' ✓' : ' ✗') : ''));
        if (lastResult.over) parts.push('این دور تمام شد.');
      }
      footer.textContent = parts.join(' | ') || 'منتظر سؤال بعدی…';
    }

    // وقتی از صفحه‌ی بازی خارج شدی (ناوبری SPA) پنل پنهان شود
    setInterval(() => {
      if (!host) return;
      const inGame = location.pathname.includes(GAME_PATH);
      host.style.display = inGame && !closed ? 'block' : 'none';
    }, 1500);

    return { render, setFooter };
  })();

  window.__dkPriceHelper = { extractRound, collectProducts, normalize, pick, verdict, shorten, imgKey, isGameApi };
})();
