// Load the counter in the page context on WebKit versions without MAIN support.
(() => {
  function mount() {
    const entry = document.createElement('script');
    entry.async = false;
    entry.src = (globalThis.browser ?? globalThis.chrome).runtime.getURL('src/content-main.js');
    entry.addEventListener('load', () => entry.remove(), { once: true });
    entry.addEventListener('error', () => entry.remove(), { once: true });
    document.documentElement.prepend(entry);
  }

  if (document.documentElement) mount();
  else {
    const root = new MutationObserver(() => {
      if (!document.documentElement) return;
      root.disconnect();
      mount();
    });
    root.observe(document, { childList: true });
  }
})();
