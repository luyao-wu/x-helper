// ==UserScript==
// @name               X Helper
// @namespace          https://github.com/luyao-wu/x-helper
// @version            1.0.0
// @author             luyao-wu
// @license            MIT
// @homepageURL        https://github.com/luyao-wu/x-helper
// @description        Display post views alongside Grok on the X timeline.
// @description:zh-CN  在 X 时间线的点赞按钮旁显示浏览量，保留 Grok。
// @match              https://x.com/*
// @match              https://mobile.x.com/*
// @match              https://twitter.com/*
// @match              https://mobile.twitter.com/*
// @run-at             document-start
// @grant              none
// ==/UserScript==

/*
MIT License

Copyright (c) 2026 luyao-wu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

(() => {
  'use strict';

  // The extension and standalone userscript can both run in the same page.
  const installed = Symbol.for('x-helper:installed');
  if (window[installed]) return;
  window[installed] = true;

  const SETTINGS = 'x-helper.settings';
  const CARD = 'article[data-testid="tweet"]';
  const ANALYTICS = 'a:is([href$="/analytics"],[href*="/analytics?"],[href*="/analytics#"])';
  const SWITCH = 'responsive_web_grok_replaces_view_count_enabled';
  let config = { enabled: true, mode: 'coexist', exactCount: false };
  let initialNativeSwitchApplied = false;

  function preferences(input) {
    if (typeof input === 'string') {
      try { input = JSON.parse(input); } catch { return config; }
    }
    if (!input || typeof input !== 'object') return config;
    const next = { ...config };
    for (const key of ['enabled', 'exactCount']) {
      if (typeof input[key] === 'boolean') next[key] = input[key];
    }
    if (['coexist', 'native'].includes(input.mode)) next.mode = input.mode;
    return next;
  }

  try { config = preferences(localStorage.getItem(SETTINGS)); } catch { /* Storage blocked */ }

  function applySwitch(state) {
    const flags = state?.featureSwitch;
    for (const map of [flags?.defaultConfig, flags?.user?.config]) {
      if (!map) continue;
      try {
        map[SWITCH] ??= {};
        map[SWITCH].value = false;
        initialNativeSwitchApplied = map[SWITCH].value === false;
      } catch { /* A read-only switch can still use the fallback counter. */ }
    }
  }

  // Only classic mode needs to intercept X's first state assignment. Restore a
  // regular writable property before returning control to the bootstrap script.
  if (config.enabled && config.mode === 'native') {
    const name = '__INITIAL_STATE__';
    if (name in window) applySwitch(window[name]);
    else Object.defineProperty(window, name, {
      configurable: true, enumerable: true,
      set(value) {
        Object.defineProperty(window, name, { value, writable: true, configurable: true, enumerable: true });
        applySwitch(value);
      },
    });
  }

  function* ancestors(element) {
    if (!element) return;
    const key = Object.keys(element).find(k => /^__react(?:Fiber|InternalInstance)\$/.test(k));
    if (!key) return;
    let fiber = element[key];
    // React can leave a DOM node pointing at the previous half of a committed tree.
    if (fiber?.alternate) {
      let root = fiber;
      for (let i = 0; root.return && i < 128; i++) root = root.return;
      if (root.alternate && root.stateNode?.current === root.alternate) fiber = fiber.alternate;
    }
    for (let i = 0; fiber && i < 64; i++, fiber = fiber.return) yield fiber;
  }

  function readPost(card, group, like) {
    let tweet, live;
    for (const element of [card, group, like]) {
      for (const fiber of ancestors(element)) {
        const props = fiber.memoizedProps;
        if (props?.isFocalTweet || props?.isFocal) return;
        tweet ??= props?.tweet;
        live ??= props?.liveCounts;
        if (tweet && live) break;
      }
      if (tweet && live) break;
    }
    const post = tweet?.retweeted_status ?? tweet;
    const id = String(post?.id_str ?? post?.rest_id);
    const value = live?.viewCount ?? post?.views?.count;
    const state = live?.viewCountState ?? post?.views?.state;
    if (!/^\d+$/.test(id) || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) return;
    if (/^(disabled|hidden|unavailable)/i.test(state)) return;
    const name = post.user?.screen_name;
    const handle = typeof name === 'string' && /^\w{1,15}$/.test(name) ? name : 'i';
    return { count: Number(value), path: `/${handle}/status/${id}/analytics` };
  }

  let language, full, compact, label;
  function format(count) {
    const lang = document.documentElement.lang || navigator.language || 'en';
    if (language !== lang) {
      language = lang;
      try { full = new Intl.NumberFormat(lang); } catch { full = new Intl.NumberFormat('en'); }
      const locale = full.resolvedOptions().locale;
      compact = new Intl.NumberFormat(locale, {
        notation: 'compact', maximumFractionDigits: 1, roundingMode: 'trunc',
      });
      label = { zh: '浏览量', ja: '表示回数', ko: '조회수' }[locale.split('-')[0]] || 'Views';
      if (/^zh-(Hant|TW|HK|MO)/i.test(locale)) label = '瀏覽量';
    }
    const exact = full.format(count);
    return { exact, text: config.exactCount ? exact : compact.format(count) };
  }

  function follow(event) {
    event.stopPropagation();
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey) return;
    const link = event.currentTarget;
    const path = link.getAttribute('href');
    if (!/^\/\w+\/status\/\d+\/analytics$/.test(path)) return;
    // Preserve standard link navigation when no React router is available.
    for (const root of [link.closest('[role="group"]'), link.closest(CARD)]) {
      for (const fiber of ancestors(root)) {
        const props = fiber.memoizedProps;
        const history = props?.history ?? props?.value?.history;
        if (typeof history?.push !== 'function') continue;
        try {
          history.push(path);
          event.preventDefault();
        } catch { /* Use the anchor. */ }
        return;
      }
    }
  }

  function createCounter() {
    const box = document.createElement('div');
    box.style.cssText = 'display:flex;align-items:center;flex:1 0 auto';
    const link = document.createElement('a');
    link.style.cssText = 'display:inline-flex;align-items:center;gap:4px;min-height:32px;' +
      'font:13px/1.3 system-ui,sans-serif;text-decoration:none;white-space:nowrap';
    link.addEventListener('click', follow);
    const ns = 'http://www.w3.org/2000/svg';
    const chart = document.createElementNS(ns, 'svg');
    chart.setAttribute('viewBox', '0 0 20 20');
    chart.setAttribute('width', '18');
    chart.setAttribute('height', '18');
    chart.setAttribute('aria-hidden', 'true');
    const bars = document.createElementNS(ns, 'path');
    bars.setAttribute('d', 'M2.5 16V9m5 7V4m5 12V7m5 9v-5');
    bars.setAttribute('stroke', 'currentColor');
    bars.setAttribute('stroke-width', '2');
    bars.setAttribute('stroke-linecap', 'round');
    chart.append(bars);
    link.append(chart, document.createElement('span'));
    box.append(link);
    return box;
  }

  // Only undo text we still own. X may have replaced the entire text node or
  // written a newer abbreviation into the same node between two render passes.
  function restore(record) {
    const edit = record.edit;
    if (edit && edit.node.data === edit.applied) edit.node.data = edit.original;
    record.edit = null;
  }

  function showExact(record, native, exact) {
    const walker = document.createTreeWalker(native, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (/^\s*\p{Nd}/u.test(node.data) && !node.parentElement.closest('svg')) break;
    }
    if (record.edit?.node !== node) restore(record);
    if (!node || node.data === exact) return;
    const original = record.edit?.applied === node.data ? record.edit.original : node.data;
    record.edit = { node, original, applied: exact };
    node.data = exact;
  }

  const records = new Map();
  const visible = new Set();
  const pending = new Set();
  let frame, timer, iconColor, scrollFrame;

  function clearCounter(record) {
    record.box?.remove();
    record.box = null;
    restore(record);
  }

  function render(card) {
    let record = records.get(card);
    if (!card.isConnected || !card.matches(CARD)) {
      if (record) {
        clearCounter(record);
        viewport?.unobserve(card);
        visible.delete(card);
        records.delete(card);
      }
      return;
    }
    if (!record) {
      record = {};
      records.set(card, record);
      viewport?.observe(card);
    }
    const like = card.querySelector('[data-testid="like"],[data-testid="unlike"]');
    const group = like?.closest('[role="group"]');
    const native = [...card.querySelectorAll(ANALYTICS)].find(a =>
      !record.box?.contains(a) && a.closest(CARD) === card
    );
    if (!native && (!group || group === like || group.closest(CARD) !== card)) return clearCounter(record);
    const post = readPost(card, group, like);
    if (!post) return clearCounter(record);
    const { exact, text } = format(post.count);
    if (native) {
      record.box?.remove();
      record.box = null;
      if (config.exactCount) showExact(record, native, exact);
      else restore(record);
      return;
    }
    restore(record);
    let slot = like;
    while (slot.parentElement !== group) slot = slot.parentElement;
    const box = record.box ??= createCounter();
    const link = box.firstChild;
    // Sample one neutral action icon per batch, including after theme changes.
    if (!iconColor) {
      const reply = group.querySelector('[data-testid="reply"] svg');
      iconColor = reply ? getComputedStyle(reply).color : 'rgb(102, 116, 128)';
    }
    if (link.style.color !== iconColor) link.style.color = iconColor;
    if (link.getAttribute('href') !== post.path) link.setAttribute('href', post.path);
    if (link.lastChild.textContent !== text) link.lastChild.textContent = text;
    const description = `${label} ${exact}`;
    if (link.title !== description) {
      link.title = description;
      link.setAttribute('aria-label', description);
    }
    if (slot.nextSibling !== box) slot.after(box);
  }

  function observe() {
    changes.observe(document, {
      subtree: true, childList: true, characterData: true,
      attributeFilter: ['href', 'role', 'data-testid', 'lang'],
    });
  }

  function flush() {
    frame = null;
    iconColor = null;
    // All DOM writes happen in this synchronous pass. Ignore our own changes.
    changes.disconnect();
    try {
      for (const card of pending) render(card);
    } finally {
      pending.clear();
      observe();
    }
  }

  function enqueue(card) {
    if (!card) return;
    pending.add(card);
    frame ??= requestAnimationFrame(flush);
  }

  function collect(root) {
    if (root.nodeType !== Node.ELEMENT_NODE && root !== document) return;
    if (root.matches?.(CARD) || records.has(root)) enqueue(root);
    root.querySelectorAll(CARD).forEach(enqueue);
  }

  const changes = new MutationObserver(mutations => {
    for (const change of mutations) {
      const node = change.target;
      if (node === document.documentElement && change.attributeName === 'lang') {
        records.forEach((_, card) => enqueue(card));
      }
      const target = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      enqueue(records.has(target) ? target : target?.closest?.(CARD));
      change.addedNodes.forEach(collect);
      change.removedNodes.forEach(collect);
    }
  });

  const viewport = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      const record = records.get(target);
      if (!record) continue;
      if (!isIntersecting) visible.delete(target);
      else {
        visible.add(target);
        if (record.observed) enqueue(target);
      }
      record.observed = true;
    }
  }) : null;

  function checkBounds() {
    scrollFrame = null;
    for (const card of records.keys()) {
      const rect = card.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= innerWidth) {
        visible.delete(card);
      } else if (!visible.has(card)) {
        visible.add(card);
        enqueue(card);
      }
    }
  }

  function scheduleBounds() {
    scrollFrame ??= requestAnimationFrame(checkBounds);
  }

  function refresh() {
    if (document.hidden) return;
    if (!viewport) checkBounds();
    visible.forEach(enqueue);
  }

  function start() {
    observe();
    collect(document);
    document.addEventListener('visibilitychange', refresh);
    if (!viewport) {
      window.addEventListener('scroll', scheduleBounds, { capture: true, passive: true });
      window.addEventListener('resize', scheduleBounds);
    }
    timer = setInterval(refresh, 3000);
  }

  function stop() {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', refresh);
    changes.disconnect();
    viewport?.disconnect();
    if (!viewport) {
      window.removeEventListener('scroll', scheduleBounds, true);
      window.removeEventListener('resize', scheduleBounds);
      cancelAnimationFrame(scrollFrame);
      scrollFrame = null;
    }
    cancelAnimationFrame(frame);
    frame = null;
    pending.clear();
    visible.clear();
    records.forEach(clearCounter);
    records.clear();
  }

  window.addEventListener('x-helper:settings', event => {
    const prev = config;
    config = preferences(event.detail);
    if (prev === config) return;
    try { localStorage.setItem(SETTINGS, JSON.stringify(config)); } catch { /* Session only */ }
    if (prev.enabled !== config.enabled) config.enabled ? start() : stop();
    else if (config.enabled && prev.exactCount !== config.exactCount) {
      records.forEach((_, card) => enqueue(card));
    }
  });

  window.addEventListener('x-helper:query', () => {
    const count = document.querySelectorAll(`${CARD} ${ANALYTICS}`).length;
    const detail = JSON.stringify({ config, initialNativeSwitchApplied, count });
    window.dispatchEvent(new CustomEvent('x-helper:report', { detail }));
  });

  if (config.enabled) start();
})();
