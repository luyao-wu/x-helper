// ==UserScript==
// @name               X Helper
// @namespace          https://github.com/luyao-wu/x-helper
// @version            1.0.2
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

  const CARD = 'article';
  const LIKE = '[data-testid="like"],[data-testid="unlike"],[data-engagement-action="like"]';
  const GROUP = '[role="group"]';
  const SWITCH = 'responsive_web_grok_replaces_view_count_enabled';
  let config = { enabled: false, mode: 'coexist', exactCount: false };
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

  function applySwitch(state) {
    // The new web client uses boolean overrides, not the legacy { value } maps.
    const features = state?.featureSwitchPayload?.features;
    if (features) {
      try {
        features[SWITCH] = false;
        initialNativeSwitchApplied = features[SWITCH] === false;
      } catch { /* Continue with the inline counter on read-only pages. */ }
    }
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
  let nativeAtBoot = false;
  let initialized = false;
  function interceptState(name) {
    if (name in window) applySwitch(window[name]);
    else if (document.readyState === 'loading') {
      const set = value => {
        Object.defineProperty(window, name, { value, writable: true, configurable: true, enumerable: true });
        if (config.enabled && config.mode === 'native') applySwitch(value);
      };
      Object.defineProperty(window, name, { configurable: true, enumerable: true, set });
      document.addEventListener('DOMContentLoaded', () => {
        if (Object.getOwnPropertyDescriptor(window, name)?.set === set) delete window[name];
      }, { once: true });
    }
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

  function permalink(href) {
    const match = /^\/(\w{1,15})\/status\/(\d+)\/?(?:[?#].*)?$/.exec(href);
    return match && { handle: match[1], id: match[2] };
  }

  function cardIdentity(card) {
    for (const anchor of card.querySelectorAll('a[id$="-time"], a[href*="/status/"]:has(time)')) {
      if (anchor.closest(CARD) !== card) continue;
      const post = permalink(anchor.getAttribute('href'));
      if (post) return post;
    }
    return permalink(card.closest('[data-href]')?.getAttribute('data-href'));
  }

  function ariaViews(element) {
    // Only accept a complete integer with an explicit views unit. A Grok action
    // group can end in a bookmark count instead, and compact text is lossy.
    const label = element?.getAttribute('aria-label') || '';
    const match = /(?:^|[、,，]\s*|\s)(\d{1,3}(?:,\d{3})+|\d+)\s*(?:views?\b|次(?:观看|觀看|浏览|瀏覽)|回(?:表示)?|件の表示)/i.exec(label);
    return match?.[1].replaceAll(',', '');
  }

  function readPost(card, group, like) {
    let identity = cardIdentity(card);
    let live, views, fragment;
    const visited = new Set();
    // In X's Relay layout the action has the views fragment, while a parent
    // supplies the permalink. Only combine fragments of the same post.
    for (const element of [like, group, card]) {
      for (const fiber of ancestors(element)) {
        if (visited.has(fiber) || (fiber.type === 'article' && fiber.stateNode !== card)) break;
        visited.add(fiber);
        const props = fiber.memoizedProps;
        if (!props) continue;
        if (props.isFocalTweet || props.isFocal) return;
        if (props.liveCounts?.viewCount != null) live ??= props.liveCounts;
        const post = props.tweet?.retweeted_status ?? props.tweet;
        if (!post) continue;
        if (fragment && post.__id && post.__id !== fragment) continue;
        const link = permalink(post.permalink?.href);
        const id = link?.id ?? post.id_str ?? post.rest_id;
        if (id != null && /^\d+$/.test(id)) {
          if (identity && identity.id !== String(id)) continue;
          const name = post.user?.screen_name;
          identity ??= link || { id: String(id), handle: typeof name === 'string' && /^\w{1,15}$/.test(name) ? name : 'i' };
        }
        if (post.views?.count != null || post.views?.state) {
          views ??= post.views;
          fragment ??= post.__id;
        }
        if (views && identity && live) break;
      }
    }
    if (!identity || location.pathname.split('/status/')[1]?.split('/')[0] === identity.id) return;
    if (/^(disabled|hidden|unavailable)/i.test(live?.viewCountState ?? views?.state)) return;
    const value = live?.viewCount ?? views?.count ?? ariaViews(group);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) return;
    const { id, handle } = identity;
    return { count: Number(value), id, path: '/' + handle + '/status/' + id + '/analytics' };
  }

  function nativeCounter(group, id, box) {
    for (const action of group.querySelectorAll('a[href*="/analytics"], [data-engagement-action="generic"]')) {
      if (box?.contains(action) || action.closest(GROUP) !== group) continue;
      if (action.matches('a[href*="/analytics"]')) {
        if (!action.pathname.replace(/\/$/, '').endsWith('/status/' + id + '/analytics')) continue;
      } else {
        const button = action.querySelector('button, a');
        if (!action.querySelector('use[href$="#icon-bar-chart"]') && !ariaViews(button)) continue;
      }
      if (/\p{Nd}/u.test(action.innerText) && !action.closest('[hidden]') &&
          action.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false) return action;
    }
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
    record.native = null;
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
    const like = [...card.querySelectorAll(LIKE)].find(action => action.closest(CARD) === card);
    const group = like?.closest(GROUP);
    if (!group || group === like || group.closest(CARD) !== card) return clearCounter(record);
    const post = readPost(card, group, like);
    if (!post) return clearCounter(record);
    const { exact, text } = format(post.count);
    const native = record.native = nativeCounter(group, post.id, record.box);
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
    if (like.hasAttribute('data-engagement-action')) {
      box.style.flex = '1 1 auto';
      link.style.paddingInline = '6px';
    }
    // Sample one neutral action icon per batch, including after theme changes.
    if (!iconColor) {
      const reply = group.querySelector('[data-testid="reply"] svg, [data-engagement-action="reply"] svg');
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
      attributeFilter: ['href', 'role', 'data-testid', 'data-engagement-action', 'data-href', 'aria-label', 'hidden', 'lang'],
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

  function configure(event) {
    const prev = config;
    config = preferences(event.detail);
    if (prev === config) return;
    if (!initialized) {
      initialized = true;
      nativeAtBoot = config.enabled && config.mode === 'native';
      if (nativeAtBoot) {
        interceptState('__INITIAL_STATE__');
        interceptState('__INITIAL_DATA__');
      }
    }
    if (prev.enabled !== config.enabled) config.enabled ? start() : stop();
    else if (config.enabled && prev.exactCount !== config.exactCount) {
      records.forEach((_, card) => enqueue(card));
    }
  }

  // Bind once at document start. No website storage, DOM scan or timer before
  // the isolated extension script supplies an explicitly enabled configuration.
  window.addEventListener('x-helper:connect', event => {
    if (typeof event.detail === 'string' && event.detail.startsWith('x-helper:settings:')) {
      window.addEventListener(event.detail, configure);
      event.preventDefault(); // Acknowledge the channel so the bridge stops announcing it.
    }
  }, { once: true });

  window.addEventListener('x-helper:query', () => {
    let count = 0;
    for (const { box, native } of records.values()) {
      if (box?.isConnected || native?.isConnected) count++;
    }
    const detail = JSON.stringify({ config, nativeAtBoot, initialNativeSwitchApplied, count });
    window.dispatchEvent(new CustomEvent('x-helper:report', { detail }));
  });

  window.dispatchEvent(new Event('x-helper:ready'));
})();

window.dispatchEvent(new CustomEvent('x-helper:connect', { detail: 'x-helper:settings:standalone' }));
window.dispatchEvent(new CustomEvent('x-helper:settings:standalone', { detail: { enabled: true } }));
