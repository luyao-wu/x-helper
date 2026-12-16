import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
  const page = await browser.newPage();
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
  const script = await readFile('src/content-main.js', 'utf8');
  await page.addInitScript({ content: script + `
    window.dispatchEvent(new CustomEvent('x-helper:connect', { detail: 'x-helper:settings:test' }));
    window.dispatchEvent(new CustomEvent('x-helper:settings:test', {
      detail: ${JSON.stringify({ enabled: true, ...config })}
    }));
  ` });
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
    window.dispatchEvent(new CustomEvent('x-helper:settings:test', { detail }));
  }, JSON.stringify(patch));
  await settle(page);
}

// The public layout exposes the count in accessible names, without tweet test IDs or React props.
async function addPublicTweet(page, { native = false } = {}) {
  await page.evaluate(native => {
    const article = document.createElement('article');
    article.id = 'post2';
    article.innerHTML = `<a href="/user/status/2"><time>12:00</time></a>
      <div role="group" aria-label="875 条回复、618 转帖、4271 次点赞、229 次收藏、2333116 次观看">
        <div data-engagement-action="like"><button>4271</button></div>
        <div data-engagement-action="generic">
          ${native ? `<button aria-label="2333116 次观看. 查看帖子分析">
            <svg><use href="#icon-bar-chart"></use></svg><span>233万</span>
          </button>` : '<button aria-label="解释这个帖子"></button>'}
        </div>
      </div>`;
    document.querySelector('main').append(article);
  }, native);
  await settle(page);
  return page.locator('#post2 [role="group"]');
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

test('public layout reads and updates views from the action group while keeping Grok', async t => {
  const page = await timeline(t);
  const group = await addPublicTweet(page);
  const links = group.locator('a');
  assert.deepEqual(await links.allTextContents(), ['233.3万']);
  assert.equal(await links.getAttribute('href'), '/user/status/2/analytics');
  await group.evaluate(node => node.setAttribute('aria-label',
    '875 条回复、618 转帖、4271 次点赞、229 次收藏、3456789 次观看'));
  await settle(page);
  assert.deepEqual(await links.allTextContents(), ['345.6万']);
  await configure(page, { exactCount: true });
  assert.deepEqual(await links.allTextContents(), ['3,456,789']);
  assert.equal(await group.getByRole('button', { name: '解释这个帖子' }).count(), 1);
});

test('Grok layout combines action and permalink fragments, without guessing from bookmark counts', async t => {
  const page = await timeline(t);
  const group = await addPublicTweet(page);
  await group.evaluate(node => {
    node.setAttribute('aria-label', '34 条回复、171 转帖、289 次点赞、129 次收藏');
    node.closest('article').querySelector('a').remove();
    node.querySelector('[data-engagement-action="like"]').__reactFiber$fixture = {
      memoizedProps: { tweet: { __id: 'a', views: { count: '987654' } } },
      return: { memoizedProps: { isFocal: false }, return: {
        memoizedProps: { tweet: { __id: 'a', permalink: { href: '/author/status/222' } } },
      } },
    };
  });
  await settle(page);
  const link = group.locator('a');
  assert.deepEqual(await link.allTextContents(), ['98.7万']);
  assert.equal(await link.getAttribute('href'), '/author/status/222/analytics');
  await group.evaluate(node => {
    const fiber = node.querySelector('[data-engagement-action="like"]').__reactFiber$fixture;
    fiber.return.return.memoizedProps.tweet.__id = 'b';
    node.setAttribute('aria-label', '8 likes, 9 bookmarks');
  });
  await settle(page);
  assert.equal(await link.count(), 0);
  await group.evaluate(node => {
    node.querySelector('[data-engagement-action="like"]').__reactFiber$fixture = null;
    node.closest('article').dataset.href = '/author/status/222';
    node.setAttribute('aria-label', '8 likes, 9 bookmarks, 3.4K views');
  });
  await settle(page);
  assert.equal(await link.count(), 0);
});

test('new client reads the classic mode boolean at boot and leaves unrelated flags intact', async t => {
  const page = await timeline(t, { mode: 'native' });
  await page.route('https://timeline.test/new', route => route.fulfill({
    contentType: 'text/html',
    body: `<link rel="icon" href="data:,">
      <script>
        window.__INITIAL_DATA__ = { featureSwitchPayload: { features: { other: true } } };
        window.flagsAtBoot = { ...window.__INITIAL_DATA__.featureSwitchPayload.features };
      </script>`,
  }));
  await page.goto('https://timeline.test/new');
  assert.deepEqual(await page.evaluate(() => window.flagsAtBoot), {
    other: true, responsive_web_grok_replaces_view_count_enabled: false,
  });
  assert.equal(await page.evaluate(() => '__INITIAL_STATE__' in window), false);
});

test('public layout reuses the native view button and restores its abbreviation', async t => {
  const page = await timeline(t);
  const group = await addPublicTweet(page, { native: true });
  const native = group.locator('button:has(use[href="#icon-bar-chart"]) span');
  assert.equal(await group.locator('a').count(), 0);
  assert.deepEqual(await native.allTextContents(), ['233万']);
  await configure(page, { exactCount: true });
  assert.equal(await group.locator('a').count(), 0);
  assert.deepEqual(await native.allTextContents(), ['2,333,116']);
  await configure(page, { exactCount: false });
  assert.deepEqual(await native.allTextContents(), ['233万']);
});

test('hidden, empty and unrelated analytics links do not suppress the legacy counter', async t => {
  const page = await timeline(t);
  await page.evaluate(() => {
    for (const [id, html] of [
      ['2', '<a hidden href="/user/status/2/analytics">99</a>'],
      ['3', '<a href="/user/status/3/analytics"></a>'],
      ['4', '<a href="/other/status/77/analytics">77</a>'],
    ]) {
      const group = window.addTweet(id).querySelector('[role="group"]');
      group.insertAdjacentHTML('beforeend', html);
    }
  });
  await settle(page);
  for (const id of ['2', '3', '4']) {
    const links = page.locator(`#post${id} a[href="/user/status/${id}/analytics"]:visible`);
    assert.deepEqual(await links.allTextContents(), ['1.2万'], `post ${id}`);
  }
  await configure(page, { exactCount: true });
  assert.equal(await page.locator('#post4 a[href="/other/status/77/analytics"]').textContent(), '77');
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
    window.dispatchEvent(new CustomEvent('x-helper:settings:test', { detail: { enabled: false } }));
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
