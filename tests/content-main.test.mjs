import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

// Let the MutationObserver, the scheduled render and any follow-up mutations finish.
async function settle(page) {
  await page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  ));
}

async function timeline(t, config = {}) {
  const origin = 'https://timeline.test';
  const page = await browser.newPage({
    storageState: {
      cookies: [],
      origins: [{ origin, localStorage: [{
        name: 'x-helper.settings',
        value: JSON.stringify({ configVersion: 2, ...config }),
      }] }],
    },
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route('**/*', route => {
    if (route.request().url() === origin + '/') {
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html lang="zh-CN">
          <link rel="icon" href="data:,">
          <script>
            const key = 'responsive_web_grok_replaces_view_count_enabled';
            const defaults = { [key]: { value: true } };
            const user = { config: { [key]: { value: true } } };
            window.__INITIAL_STATE__ = { featureSwitch: { defaultConfig: defaults, user } };
            window.switchesAtBoot = [defaults[key].value, user.config[key].value];
          </script>
          <body><main></main><aside></aside>`,
      });
    }
    errors.push('Unexpected request to ' + route.request().url());
    return route.abort();
  });
  await page.addInitScript({ path: 'src/content-main.js' });
  await page.goto(origin);
  await page.evaluate(() => {
    window.reads = [];
    window.addTweet = (id, { focal = false, native = false, live } = {}) => {
      const article = document.createElement('article');
      article.id = 'post' + id;
      article.dataset.testid = 'tweet';
      article.innerHTML = `<p>Post ${id}</p><div role="group">
        <div><button data-testid="reply"><div></div></button></div>
        <div><button data-testid="retweet"></button></div>
        <div><button data-testid="like"></button></div>
        <div><button data-testid="grok"></button></div>
      </div>`;
      const group = article.querySelector('[role="group"]');
      if (native) group.insertAdjacentHTML('beforeend',
        `<a href="/user/status/${id}/analytics"><span>1.2万</span></a>`);
      const tweet = { id_str: id, user: { screen_name: 'user' }, views: { count: '12345' } };
      article.__reactFiber$test = {
        get memoizedProps() {
          window.reads.push(id);
          return { tweet, isFocalTweet: focal };
        },
      };
      group.__reactFiber$test = { memoizedProps: { liveCounts: { viewCount: live } } };
      document.querySelector('main').append(article);
      return article;
    };
    window.addTweet('1');
  });
  await settle(page);
  return page;
}

async function configure(page, patch) {
  await page.evaluate(detail => {
    window.dispatchEvent(new CustomEvent('x-helper:settings', { detail }));
  }, JSON.stringify(patch));
  await settle(page);
}

test('shows views between Like and Grok and switches number formats in place', async t => {
  const page = await timeline(t);
  const link = page.locator('div:has(> [data-testid="like"]) + div:has(+ div > [data-testid="grok"]) a');
  assert.deepEqual(await link.allTextContents(), ['1.2万']);
  assert.equal(await link.getAttribute('href'), '/user/status/1/analytics');
  await configure(page, { exactCount: true });
  assert.deepEqual(await link.allTextContents(), ['12,345']);
  await configure(page, { exactCount: false });
  assert.deepEqual(await link.allTextContents(), ['1.2万']);
});

test('handles inserts, removals and recycled cards with fresh counts and links', async t => {
  const page = await timeline(t);
  await page.evaluate(() => {
    window.addTweet('2', { live: 98765 });
    document.querySelector('#post1').remove();
  });
  await settle(page);
  const links = page.locator('article a');
  assert.deepEqual(await links.allTextContents(), ['9.8万']);
  await page.evaluate(() => {
    const card = document.querySelector('#post2');
    card.__reactFiber$test.memoizedProps.tweet.id_str = '3';
    card.querySelector('[role="group"]').__reactFiber$test.memoizedProps.liveCounts.viewCount = 0;
    card.querySelector('p').textContent = 'Post 3';
  });
  await settle(page);
  assert.deepEqual(await links.allTextContents(), ['0']);
  assert.equal(await links.getAttribute('href'), '/user/status/3/analytics');
});

test('skips focal tweets and existing analytics, restores native text on disable', async t => {
  const page = await timeline(t);
  await page.evaluate(() => {
    window.addTweet('2', { native: true });
    window.addTweet('3', { focal: true });
  });
  await settle(page);
  const links = page.locator('article a');
  assert.deepEqual(await links.allTextContents(), ['1.2万', '1.2万']);
  await configure(page, { exactCount: true });
  assert.deepEqual(await links.allTextContents(), ['12,345', '12,345']);
  await configure(page, { enabled: false });
  assert.deepEqual(await links.allTextContents(), ['1.2万']);
  assert.equal(await links.getAttribute('href'), '/user/status/2/analytics');
  await configure(page, { enabled: true });
  assert.deepEqual(await links.allTextContents(), ['12,345', '12,345']);
});

for (const mode of ['native', 'coexist']) {
  test(`${mode} mode sets the correct Grok switch before hydration`, async t => {
    const page = await timeline(t, { mode });
    const values = await page.evaluate(() => window.switchesAtBoot);
    assert.deepEqual(values, [mode === 'coexist', mode === 'coexist']);
  });
}

test('unrelated mutations do not reread timeline cards', async t => {
  const page = await timeline(t);
  await page.evaluate(() => {
    window.reads.length = 0;
    document.querySelector('aside').innerHTML = '<strong>New notification</strong>';
  });
  await settle(page);
  assert.deepEqual(await page.evaluate(() => window.reads), []);
});

test('a change to one card does not reread neighboring cards', async t => {
  const page = await timeline(t);
  await page.evaluate(() => {
    window.addTweet('2');
    window.addTweet('3');
  });
  await settle(page);
  await page.evaluate(() => {
    window.reads.length = 0;
    const card = document.querySelector('#post2');
    const group = card.querySelector('[role="group"]');
    group.__reactFiber$test.memoizedProps.liveCounts.viewCount = 42;
    group.querySelector('[data-testid="like"]').textContent = 'Liked';
  });
  await settle(page);
  assert.deepEqual(await page.locator('article a').allTextContents(), ['1.2万', '42', '1.2万']);
  assert.deepEqual(await page.evaluate(() => [...new Set(window.reads)]), ['2']);
});

test('refreshes visible cards and catches up on scroll without polling offscreen cards', async t => {
  const page = await timeline(t);
  await page.evaluate(() => {
    const second = window.addTweet('2', { live: 50 });
    second.style.marginTop = '200vh';
  });
  await settle(page);
  await page.evaluate(() => {
    const group = document.querySelector('#post2 [role="group"]');
    group.__reactFiber$test.memoizedProps.liveCounts.viewCount = 99;
    window.reads.length = 0;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await settle(page);
  assert.deepEqual(await page.evaluate(() => [...new Set(window.reads)]), ['1']);
  assert.equal(await page.locator('#post2 a').textContent(), '50');
  await page.locator('#post2').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('#post2 a')?.textContent === '99',
    undefined, { timeout: 2000 });
});

test('restores the latest native abbreviation and leaves newer X text untouched', async t => {
  const page = await timeline(t, { exactCount: true });
  await page.evaluate(() => window.addTweet('2', { native: true }));
  await settle(page);
  await page.evaluate(() => {
    const card = document.querySelector('#post2');
    card.__reactFiber$test.memoizedProps.tweet.views.count = '46500';
    card.querySelector('a span').textContent = '4.6万';
  });
  await settle(page);
  assert.equal(await page.locator('#post2 a').textContent(), '46,500');
  await configure(page, { exactCount: false });
  assert.equal(await page.locator('#post2 a').textContent(), '4.6万');
  await configure(page, { exactCount: true });
  await page.evaluate(() => {
    document.querySelector('#post2 a span').textContent = '5万';
    window.dispatchEvent(new CustomEvent('x-helper:settings', { detail: { enabled: false } }));
  });
  assert.equal(await page.locator('#post2 a').textContent(), '5万');
});

test('the distributed userscript can run alone and does not duplicate an extension', async t => {
  const page = await timeline(t);
  await page.addScriptTag({ path: 'userscript/x-helper.user.js' });
  await settle(page);
  assert.deepEqual(await page.locator('article a').allTextContents(), ['1.2万']);
  const single = await browser.newPage();
  t.after(() => single.close());
  await single.setContent('<html lang="en"><article data-testid="tweet"><div role="group"><button data-testid="like"></button></div></article></html>');
  await single.evaluate(() => {
    document.querySelector('article').__reactFiber$fixture = {
      memoizedProps: { tweet: { rest_id: '49', views: { count: '12500' } } },
    };
  });
  await single.addScriptTag({ path: 'userscript/x-helper.user.js' });
  await settle(single);
  assert.deepEqual(await single.locator('article a').allTextContents(), ['12.5K']);
});

test('skips disabled counters, resolves reposts and ignores unsafe handles', async t => {
  const page = await timeline(t);
  await page.evaluate(() => {
    const disabled = window.addTweet('2');
    disabled.__reactFiber$test.memoizedProps.tweet.views.state = 'Disabled';
    const repost = window.addTweet('3');
    repost.__reactFiber$test.memoizedProps.tweet.retweeted_status = {
      rest_id: '123', views: { count: '888' }, user: { screen_name: '../invalid' },
    };
  });
  await settle(page);
  assert.equal(await page.locator('#post2 a').count(), 0);
  assert.equal(await page.locator('#post3 a').textContent(), '888');
  assert.equal(await page.locator('#post3 a').getAttribute('href'), '/i/status/123/analytics');
});
