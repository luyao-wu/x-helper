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
  <script>window.__INITIAL_STATE__ = { featureSwitch: { defaultConfig: {} } };</script>
  <article data-testid="tweet"><div role="group">
    <div><button data-testid="like"></button></div>
    <div><button data-testid="grok"></button></div>
  </div></article>
  <script>
    document.querySelector('article').__reactFiber$test = { memoizedProps: {
      tweet: { id_str: '1', user: { screen_name: 'user' }, views: { count: '12345' } }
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
  await expectViews('1.2万');

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/src/popup.html`);
  await popup.waitForFunction(() => !document.querySelector('#enabledToggle').disabled);
  await popup.locator('label[for="exactCountToggle"]').click();
  await expectViews('12,345');
  await popup.locator('label[for="enabledToggle"]').click();
  await expectViews('');
  await popup.locator('label[for="enabledToggle"]').click();
  await expectViews('12,345');
  await popup.locator('[data-mode="native"]').click();
  await Promise.all(tabs.map(tab => tab.waitForFunction(() =>
    JSON.parse(localStorage.getItem('x-helper.settings'))?.mode === 'native'
  )));
  await tabs[0].reload();
  await expectViews('12,345');
  const status = await popup.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const replies = await Promise.all(tabs.map(tab =>
      chrome.tabs.sendMessage(tab.id, { type: 'GET_STATUS' }).catch(() => null)
    ));
    return replies.filter(reply => reply?.ok).map(reply => reply.data);
  });
  assert.deepEqual(status.map(data => data.initialNativeSwitchApplied).sort(), [false, true]);
  assert.ok(status.every(data => data.config.mode === 'native' && data.config.exactCount));
  assert.deepEqual(errors, []);
});
