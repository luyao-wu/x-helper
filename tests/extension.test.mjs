import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { chromium } from 'playwright';

// Chromium derives the ID of a keyless unpacked extension from its absolute path.
const root = process.cwd();
const extensionId = createHash('sha256')
  .update(root, process.platform === 'win32' ? 'utf16le' : 'utf8')
  .digest('hex').slice(0, 32)
  .replace(/./g, digit => String.fromCharCode(97 + parseInt(digit, 16)));

const fixture = `<!doctype html><html lang="zh-CN">
  <link rel="icon" href="data:,">
  <script>
    if (location.pathname === '/home') {
      window.__INITIAL_STATE__ = { featureSwitch: { defaultConfig: {
        responsive_web_grok_replaces_view_count_enabled: { value: true }
      } } };
    }
  </script>
  <article data-testid="tweet"><div role="group">
    <div><button data-testid="like"></button></div>
    <div><button data-testid="grok"></button></div>
  </div></article>
  <script>
    window.postReads = 0;
    document.querySelector('article').__reactFiber$test = { get memoizedProps() {
      window.postReads++;
      return {
      tweet: { id_str: '1', user: { screen_name: 'user' }, views: { count: '12345' } }
      };
    } };
  </script>`;

test('MV3 popup syncs changes across tabs, classic mode applies on reload', async t => {
  // An empty userDataDir creates a disposable profile, isolated from the user's browser.
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`],
  });
  t.after(() => context.close());
  context.setDefaultTimeout(5000);
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  await context.route(/^https?:\/\//, route => {
    if (/^https:\/\/x\.com\/(home|search)$/.test(route.request().url())) {
      return route.fulfill({ contentType: 'text/html', body: fixture });
    }
    errors.push('Unexpected request to ' + route.request().url());
    return route.abort();
  });
  const tabs = [await context.newPage(), await context.newPage()];
  const expectViews = text => Promise.all(tabs.map(tab => tab.waitForFunction(
    expected => (document.querySelector('article a')?.textContent ?? '') === expected, text
  )));
  await Promise.all([tabs[0].goto('https://x.com/home'), tabs[1].goto('https://x.com/search')]);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup.html`);
  await popup.locator('#consentPanel').waitFor();
  // Pre-consent settings from a legacy install must never bypass the choice.
  await popup.evaluate(() => chrome.storage.local.set({ enabled: true, mode: 'native' }));
  await tabs[0].evaluate(() => {
    localStorage.setItem('x-helper.settings', JSON.stringify({ enabled: true, mode: 'native' }));
  });
  await tabs[0].reload();
  // Late page events and legacy preferences cannot turn on an unapproved extension.
  const exposed = await tabs[0].evaluate(() => {
    let channel;
    window.addEventListener('x-helper:connect', e => { channel = e.detail; }, { once: true });
    window.dispatchEvent(new Event('x-helper:ready'));
    window.dispatchEvent(new CustomEvent('x-helper:settings', { detail: { enabled: true } }));
    return !!channel;
  });
  assert.equal(exposed, false);
  await popup.locator('#declineConsent').click();
  await popup.waitForFunction(async () => (await chrome.storage.local.get('consent')).consent === false);
  await expectViews('');
  for (const tab of tabs) {
    assert.equal(await tab.evaluate(() => window.postReads), 0);
  }
  assert.equal(await tabs[0].evaluate(() => window.__INITIAL_STATE__.featureSwitch.defaultConfig
    .responsive_web_grok_replaces_view_count_enabled.value), true);
  await popup.evaluate(() => chrome.storage.local.set({ mode: 'coexist' }));
  await popup.locator('#acceptConsent').click();
  await expectViews('1.2万');
  await popup.locator('#options').waitFor();
  await popup.locator('label[for="exactCountToggle"]').click();
  await expectViews('12,345');
  await popup.locator('label[for="enabledToggle"]').click();
  await expectViews('');
  await popup.locator('label[for="enabledToggle"]').click();
  await expectViews('12,345');
  await popup.locator('[data-mode="native"]').click();
  await popup.waitForFunction(async () => (await chrome.storage.local.get('mode')).mode === 'native');
  await tabs[0].reload();
  await expectViews('12,345');
  const readStatus = () => popup.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const replies = await Promise.all(tabs.map(tab =>
      chrome.tabs.sendMessage(tab.id, { type: 'GET_STATUS' }).catch(() => null)
    ));
    return replies.filter(reply => reply?.ok).map(reply => reply.data);
  });
  const status = await readStatus();
  assert.deepEqual(status.map(data => data.initialNativeSwitchApplied).sort(), [false, true]);
  assert.deepEqual(status.map(data => data.nativeAtBoot).sort(), [false, true]);
  assert.ok(status.every(data => data.config.mode === 'native' && data.config.exactCount));

  // Search has no legacy switch. Reloading still activates the fallback exactly once.
  await tabs[1].reload();
  await expectViews('12,345');
  const afterReload = await readStatus();
  assert.deepEqual(afterReload.map(data => data.initialNativeSwitchApplied).sort(), [false, true]);
  assert.ok(afterReload.every(data => data.nativeAtBoot && data.count === 1));
  await popup.locator('#revokeConsent').click();
  await expectViews('');
  await popup.locator('#consentPanel').waitFor();
  await Promise.all(tabs.map(tab => tab.reload()));
  await expectViews('');
  // Both tabs share the same origin. Neither should overwrite the old copy.
  assert.equal(await tabs[1].evaluate(() => localStorage.getItem('x-helper.settings')),
    JSON.stringify({ enabled: true, mode: 'native' }));
  for (const tab of tabs) {
    assert.equal(await tab.evaluate(() => window.postReads), 0);
  }
  await popup.locator('#acceptConsent').click();
  await expectViews('12,345');
  assert.deepEqual(errors, []);
});

test('popup only offers a reload when it can connect to X or change the layout', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());

  // Simulate the active tab, including X pages that predate the extension installation.
  async function open({ url = 'https://x.com/home', mode = 'coexist', reply } = {}) {
    const popup = await browser.newPage();
    await popup.addInitScript(({ url, mode, reply }) => {
      window.browser = {
        runtime: { getManifest: () => ({ version: 'test' }) },
        storage: {
          local: { get: defaults => ({ ...defaults, consent: true, enabled: true, mode }) },
          onChanged: { addListener() {} },
        },
        tabs: {
          query: () => [{ id: 42, url }],
          sendMessage: async () => {
            if (!reply) throw new Error('No receiver');
            return reply;
          },
          reload: id => { window.reloaded = id; },
        },
      };
      window.close = () => {};
    }, { url, mode, reply });
    await popup.goto(new URL('../src/popup.html', import.meta.url).href);
    return popup;
  }

  const disconnected = await open();
  assert.match(await disconnected.locator('#status').textContent(), /未连接到 X.*刷新/);
  await disconnected.locator('#refresh').click({ timeout: 2000 });
  assert.equal(await disconnected.evaluate(() => window.reloaded), 42);

  const other = await open({ url: 'https://x.com.example.test/' });
  assert.equal(await other.locator('#status').textContent(), '打开 X 后自动生效');
  assert.ok(await other.locator('#refresh').isHidden());

  const data = { nativeAtBoot: false, initialNativeSwitchApplied: false, count: 0 };
  const empty = await open({ reply: { ok: true, data } });
  assert.match(await empty.locator('#status').textContent(), /暂无可显示的浏览量/);
  assert.ok(await empty.locator('#refresh').isHidden());

  const pending = await open({ mode: 'native', reply: { ok: true, data } });
  assert.ok(await pending.locator('#refresh').isVisible());
  const fallback = await open({ mode: 'native', reply: {
    ok: true, data: { ...data, nativeAtBoot: true, count: 3 },
  } });
  assert.match(await fallback.locator('#status').textContent(), /兼容显示.*3 条/);
  assert.ok(await fallback.locator('#refresh').isHidden());
});
