(() => {
  'use strict';

  const api = globalThis.browser ?? globalThis.chrome;
  const keys = ['consent', 'enabled', 'mode', 'exactCount'];
  const channel = 'x-helper:settings:' + crypto.randomUUID();
  let current;
  let revision = 0;

  function normalize(value) {
    return {
      enabled: value?.enabled === true,
      mode: value?.mode === 'native' ? 'native' : 'coexist',
      exactCount: value?.exactCount === true,
    };
  }

  function publish(value) {
    current = value;
    const allowed = value.consent === true && value.enabled === true;
    const detail = JSON.stringify(normalize(allowed ? value : null));
    window.dispatchEvent(new CustomEvent(channel, { detail }));
  }

  function connect() {
    const connectEvent = new CustomEvent('x-helper:connect', { detail: channel, cancelable: true });
    if (!window.dispatchEvent(connectEvent)) {
      window.removeEventListener('x-helper:ready', connect);
      if (current) publish(current);
    }
  }

  // Safari may load the page script asynchronously.
  window.addEventListener('x-helper:ready', connect, { once: true });
  connect();

  async function readStorage() {
    const request = ++revision;
    let stored;
    try {
      stored = await api.storage.local.get(keys);
    } catch {
      stored = {};
    }
    if (request === revision) publish(stored);
  }

  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !keys.some(key => key in changes)) return;
    if (!current) {
      void readStorage();
      return;
    }
    revision++;
    const next = { ...current };
    for (const key of keys) {
      if (key in changes) next[key] = changes[key].newValue;
    }
    publish(next);
  });

  // Page events are untrusted. Only return the expected scalar fields and
  // never let a page event write back to extension storage.
  function queryPage() {
    let report;
    function receive(event) {
      if (typeof event.detail !== 'string' || event.detail.length > 2048) return;
      try {
        const data = JSON.parse(event.detail);
        if (typeof data?.initialNativeSwitchApplied !== 'boolean' ||
            !Number.isSafeInteger(data.count) || data.count < 0) return;
        report = {
          config: normalize(data.config),
          nativeAtBoot: data.nativeAtBoot === true,
          initialNativeSwitchApplied: data.initialNativeSwitchApplied,
          count: data.count,
        };
      } catch {
        // Ignore malformed page events.
      }
    }
    window.addEventListener('x-helper:report', receive);
    try {
      window.dispatchEvent(new CustomEvent('x-helper:query'));
    } finally {
      window.removeEventListener('x-helper:report', receive);
    }
    return report;
  }

  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'GET_STATUS' || sender.id !== api.runtime.id) return;
    const data = current?.consent === true && queryPage();
    respond(data ? { ok: true, data } : { ok: false });
  });

  window.addEventListener('pagehide', event => {
    if (event.persisted) {
      revision++;
      publish({});
      current = undefined;
    }
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) void readStorage();
  });
  void readStorage();
})();
