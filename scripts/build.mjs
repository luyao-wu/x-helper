import assert from 'node:assert/strict';
import { readFile, mkdir, copyFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const read = file => readFile(file, 'utf8');
const [pkg, manifest, license, main] = await Promise.all([
  read('package.json').then(JSON.parse),
  read('manifest.json').then(JSON.parse),
  read('LICENSE'),
  read('src/content-main.js'),
]);
const [page, bridge] = manifest.content_scripts;
const resources = ['LICENSE', ...Object.values(manifest.icons), ...page.js, ...bridge.js,
  manifest.action.default_popup, 'src/popup.css', 'src/popup.js'];

// These checks catch common mistakes. They don't replace code review.
assert.equal(pkg.version, manifest.version);
assert.equal(pkg.author, manifest.author);
assert.equal(pkg.homepage, manifest.homepage_url);
assert.deepEqual(manifest.permissions.toSorted(), ['activeTab', 'storage']);
assert.deepEqual(manifest.host_permissions ?? [], []);
assert.deepEqual(page.matches, bridge.matches);
assert.equal(page.matches.length, 4);
assert(page.matches.every(url => /^https:\/\/(mobile\.)?(x|twitter)\.com\/\*$/.test(url)));
const forbidden = /\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|eval|insertAdjacentHTML)\s*\(|\bnew\s+Function\b|document\s*\.\s*(cookie|write)\b|\.(innerHTML|outerHTML)\s*=/;
for (const file of [...resources, 'src/safari.js']) {
  if (!file.endsWith('.js')) continue;
  execFileSync(process.execPath, ['--check', file]);
  assert.doesNotMatch(await read(file), forbidden, file);
}
console.log('Checked JS syntax, restricted APIs, package metadata and extension permissions.');

function userscript() {
  const fields = [
    ['name', manifest.name], ['namespace', pkg.homepage], ['version', pkg.version],
    ['author', pkg.author], ['license', pkg.license], ['homepageURL', pkg.homepage],
    ['description', 'Display post views alongside Grok on the X timeline.'],
    ['description:zh-CN', '在 X 时间线的点赞按钮旁显示浏览量，保留 Grok。'],
    ...page.matches.map(url => ['match', url]),
    ['run-at', 'document-start'], ['grant', 'none'],
  ];
  const meta = fields.map(([key, value]) => '// @' + key.padEnd(19) + value);
  return ['// ==UserScript==', ...meta, '// ==/UserScript==', '', '/*',
    license.trim(), '*/', '', main,
    // Standalone installation is controlled by the userscript manager.
    "window.dispatchEvent(new CustomEvent('x-helper:connect', { detail: 'x-helper:settings:standalone' }));",
    "window.dispatchEvent(new CustomEvent('x-helper:settings:standalone', { detail: { enabled: true } }));",
    ''].join('\n');
}

const safari = {
  ...manifest,
  content_scripts: [{ ...bridge, js: ['src/safari.js', ...bridge.js] }],
  web_accessible_resources: [{ matches: page.matches, resources: page.js }],
};
const firefox = {
  ...manifest,
  browser_specific_settings: {
    gecko: {
      id: 'x-helper@luyao-wu.github.io',
      strict_min_version: '128.0',
      data_collection_permissions: { required: ['none'] },
    },
    gecko_android: { strict_min_version: '128.0' },
  },
};

async function bundle(target, config, extra = []) {
  const dir = 'dist/' + target;
  await rm(dir, { force: true, recursive: true });
  await Promise.all(['src', 'icons'].map(name => mkdir(dir + '/' + name, { recursive: true })));
  await Promise.all([...resources, ...extra].map(file => copyFile(file, dir + '/' + file)));
  await writeFile(dir + '/manifest.json', JSON.stringify(config, null, 2) + '\n');
  if (process.argv[2] === 'zip') {
    const file = pkg.name + '-' + target + '-v' + pkg.version + '.zip';
    await rm('dist/' + file, { force: true });
    execFileSync('zip', ['-Xqr', '../' + file, '.'], { cwd: dir });
  }
  console.log('Built ' + dir);
}

if (process.argv[2] !== 'check') {
  await Promise.all(['userscript', 'dist'].map(dir => mkdir(dir, { recursive: true })));
  const script = userscript();
  await Promise.all([
    bundle('chrome', manifest),
    bundle('firefox', firefox),
    bundle('safari', safari, ['src/safari.js']),
    writeFile('userscript/x-helper.user.js', script),
    writeFile('dist/x-helper.user.js', script),
  ]);
  execFileSync(process.execPath, ['--check', 'userscript/x-helper.user.js']);
  console.log('Built userscript/x-helper.user.js');
}
