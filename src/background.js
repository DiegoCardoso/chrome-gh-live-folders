// MV3 service worker — orchestrates polling and persistence.

import {
  fetchAllPRs,
  getUsername,
  getLoginUrl,
  NotSignedInError,
} from './github.js';

const POLL_INTERVAL_MINUTES = 5;
const ALARM_NAME = 'sync-prs';

chrome.runtime.onInstalled.addListener(async details => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
  syncPRs();
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/onboarding/onboarding.html') });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (!existing) {
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
  }
  syncPRs();
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM_NAME) syncPRs();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message).then(sendResponse).catch(error => {
    console.error('Message handler failed:', error);
    sendResponse({ ok: false, error: error.message });
  });
  return true;
});

async function handleMessage(message) {
  switch (message?.type) {
    case 'sync':
      await syncPRs();
      return { ok: true };
    case 'getState':
      return { ok: true, state: await getFullState() };
    case 'hidePR': {
      const { hiddenPRs = [] } = await chrome.storage.local.get('hiddenPRs');
      if (!hiddenPRs.some(pr => pr.id === message.pr.id)) {
        hiddenPRs.push(message.pr);
        await chrome.storage.local.set({ hiddenPRs });
      }
      return { ok: true };
    }
    case 'restorePR': {
      const { hiddenPRs = [] } = await chrome.storage.local.get('hiddenPRs');
      await chrome.storage.local.set({
        hiddenPRs: hiddenPRs.filter(pr => pr.id !== message.id),
      });
      return { ok: true };
    }
    case 'restoreAllPRs':
      await chrome.storage.local.set({ hiddenPRs: [] });
      return { ok: true };
    case 'setFolderState': {
      const { folderState = {} } = await chrome.storage.local.get('folderState');
      folderState[message.folder] = message.open;
      await chrome.storage.local.set({ folderState });
      return { ok: true };
    }
    case 'setExcludedRepos':
      await chrome.storage.local.set({
        excludedRepos: (message.excludedRepos ?? []).slice().sort(),
      });
      syncPRs();
      return { ok: true };
    case 'setDensity':
      await chrome.storage.local.set({ density: message.density });
      return { ok: true };
    case 'openSignIn':
      await chrome.tabs.create({ url: getLoginUrl() });
      return { ok: true };
    default:
      return { ok: false, error: `unknown message type: ${message?.type}` };
  }
}

async function syncPRs() {
  const { excludedRepos = [] } = await chrome.storage.local.get('excludedRepos');
  try {
    const [{ prs, activeRepos }, githubUsername] = await Promise.all([
      fetchAllPRs({ excludedRepos }),
      getUsername(),
    ]);
    await chrome.storage.local.set({
      prs,
      activeRepos,
      githubUsername,
      lastSyncAt: Date.now(),
      lastSyncError: null,
    });
  } catch (error) {
    const message = error instanceof NotSignedInError ? 'not-signed-in' : error.message;
    await chrome.storage.local.set({
      lastSyncError: message,
      lastSyncAt: Date.now(),
    });
    console.warn('Sync failed:', error);
  }
}

async function getFullState() {
  const data = await chrome.storage.local.get([
    'prs',
    'activeRepos',
    'githubUsername',
    'lastSyncAt',
    'lastSyncError',
    'folderState',
    'hiddenPRs',
    'excludedRepos',
    'density',
  ]);
  return {
    prs: data.prs ?? { authored: [], reviewRequested: [], reviewed: [] },
    activeRepos: data.activeRepos ?? [],
    githubUsername: data.githubUsername ?? null,
    lastSyncAt: data.lastSyncAt ?? null,
    lastSyncError: data.lastSyncError ?? null,
    folderState: data.folderState ?? { authored: true, reviewRequested: true, reviewed: true },
    hiddenPRs: data.hiddenPRs ?? [],
    excludedRepos: data.excludedRepos ?? [],
    density: data.density ?? 'comfortable',
  };
}
