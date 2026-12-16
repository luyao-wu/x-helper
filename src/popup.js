'use strict';

const api = globalThis.browser ?? globalThis.chrome;
const defaults = { consent: false, enabled: false, mode: 'coexist', exactCount: false };
const consentPanel = document.getElementById('consentPanel');
const accept = document.getElementById('acceptConsent');
const decline = document.getElementById('declineConsent');
const revoke = document.getElementById('revokeConsent');
const enabled = document.getElementById('enabledToggle');
const exactCount = document.getElementById('exactCountToggle');
const modes = document.querySelectorAll('input[name="mode"]');
const options = document.getElementById('options');
const powerText = document.getElementById('powerText');
const statusText = document.getElementById('status');
const refresh = document.getElementById('refresh');
document.getElementById('version').textContent = 'v' + api.runtime.getManifest().version;

let settings;
let activeTab;
let page;
let error = '';
let consentNotice = '';
let saving = false;
let pending = {};
let readRevision = 0;
let statusRevision = 0;

function showStatus(text, state = 'idle') {
  statusText.textContent = text;
  statusText.dataset.state = state;
}

function render() {
  const allowed = settings?.consent === true;
  consentPanel.hidden = !settings || allowed;
  enabled.closest('label').hidden = !allowed;
  options.hidden = revoke.hidden = !allowed;
  accept.disabled = decline.disabled = revoke.disabled = saving;
  enabled.disabled = !allowed;
  options.disabled = !allowed || !settings.enabled;
  if (settings) {
    enabled.checked = settings.enabled;
    powerText.textContent = settings.enabled ? '已启用' : '已停用';
    exactCount.checked = settings.exactCount;
    for (const mode of modes) mode.checked = mode.value === settings.mode;
  }

  refresh.hidden = true;
  statusText.closest('footer').hidden = !!settings && !allowed && !error && !consentNotice;
  if (error) return showStatus(error, 'notice');
  if (!settings) return;
  if (!allowed) return showStatus(saving ? '正在保存…' : consentNotice);
  const wantsNative = settings.enabled && settings.mode === 'native';
  const unavailable = wantsNative && page?.nativeAtBoot && !page.initialNativeSwitchApplied;
  const disconnected = settings.enabled && !page &&
    /^https:\/\/(?:mobile\.)?(?:x|twitter)\.com\//i.test(activeTab?.url);
  if (disconnected || (page && !unavailable && page.initialNativeSwitchApplied !== wantsNative)) {
    refresh.hidden = false;
    refresh.disabled = saving;
    if (disconnected) return showStatus('未连接到 X，请刷新当前页', 'notice');
    return showStatus(settings.enabled ? '刷新此页以切换模式' : '刷新此页以完成停用', 'notice');
  }
  if (!settings.enabled) return showStatus('浏览量恢复功能已停用');
  if (!page) return showStatus(wantsNative ? '打开 X 后如未切换，请刷新页面' : '打开 X 后自动生效');
  const views = page.count ? `已显示 ${page.count} 条帖子的浏览量` : '暂无可显示的浏览量';
  if (unavailable) return showStatus(`经典模式不可用，已启用兼容显示。${views}`, 'notice');
  showStatus(`此页${views}`, page.count ? 'active' : 'idle');
}

async function readSettings() {
  const request = ++readRevision;
  statusRevision++;
  try {
    const stored = await api.storage.local.get(defaults);
    if (request !== readRevision) return;
    settings = {
      consent: stored.consent === true,
      enabled: stored.consent === true && stored.enabled === true,
      mode: stored.mode === 'native' ? 'native' : 'coexist',
      exactCount: stored.exactCount === true,
    };
  } catch {
    if (request !== readRevision) return;
    settings = undefined;
    error = '无法读取设置，请重新打开扩展';
  }
  if (!settings?.consent) {
    activeTab = undefined;
    page = undefined;
  }
  render();
  if (settings?.consent) void getStatus();
}

async function getStatus() {
  const request = ++statusRevision;
  let tab, reply;
  try {
    [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (request !== statusRevision || !settings?.consent) return;
    reply = await api.tabs.sendMessage(tab.id, { type: 'GET_STATUS' });
  } catch { /* A tab opened before extension installation may have no receiver. */ }
  if (request !== statusRevision) return;
  activeTab = tab;
  page = reply?.ok ? reply.data : undefined;
  render();
}

// Paint immediately. Serialize writes and combine changes made while a write
// is pending so an older response cannot undo a newer click.
async function change(patch) {
  if (!settings || (!settings.consent && !('consent' in patch))) return;
  readRevision++;
  statusRevision++;
  error = '';
  // Wait for consent to be persisted before accessing the active tab.
  if (!('consent' in patch)) Object.assign(settings, patch);
  Object.assign(pending, patch);
  if (saving) return render();
  saving = true;
  render();
  if ('consent' in patch) enabled.disabled = options.disabled = true;
  refresh.disabled = true;
  try {
    while (Object.keys(pending).length) {
      const batch = pending;
      pending = {};
      await api.storage.local.set(batch);
    }
  } catch {
    pending = {};
    error = '设置未保存，请重试';
  }
  saving = false;
  await readSettings();
}

function chooseConsent(consent) {
  if (!settings || saving) return;
  consentNotice = '';
  if (!consent) {
    consentNotice = settings.consent ? '已撤回同意，扩展已停用' : '暂未启用，随时可以重新选择';
    if (page?.initialNativeSwitchApplied) consentNotice = '已撤回同意，刷新 X 页面可还原布局';
  }
  void change({ consent, enabled: consent });
}

accept.addEventListener('click', () => chooseConsent(true));
decline.addEventListener('click', () => chooseConsent(false));
revoke.addEventListener('click', () => chooseConsent(false));
enabled.addEventListener('change', () => change({ enabled: enabled.checked }));
exactCount.addEventListener('change', () => change({ exactCount: exactCount.checked }));
for (const mode of modes) {
  mode.addEventListener('change', () => change({ mode: mode.value }));
}

refresh.addEventListener('click', async () => {
  if (!settings?.consent || !activeTab || saving) return;
  refresh.disabled = true;
  try {
    await api.tabs.reload(activeTab.id);
    window.close();
  } catch {
    refresh.hidden = true;
    showStatus('请手动刷新当前 X 页面', 'notice');
  }
});

api.storage.onChanged.addListener((changes, area) => {
  if (!saving && area === 'local' && Object.keys(defaults).some(key => key in changes)) {
    void readSettings();
  }
});

void readSettings();
