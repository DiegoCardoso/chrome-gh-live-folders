// MV3 service worker — orchestrates polling and persistence.

import {
  fetchAllPRs,
  fetchIssues,
  getUsername,
  getLoginUrl,
  NotSignedInError,
} from './github.js';

const POLL_INTERVAL_MINUTES = 5;
const ALARM_NAME = 'sync-prs';

chrome.runtime.onInstalled.addListener(async details => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  await migrateStorage();
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
  syncAll();
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/onboarding/onboarding.html') });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await migrateStorage();
  const existing = await chrome.alarms.get(ALARM_NAME);
  if (!existing) {
    chrome.alarms.create(ALARM_NAME, { periodInMinutes: POLL_INTERVAL_MINUTES });
  }
  syncAll();
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM_NAME) syncAll();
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
      await syncAll();
      return { ok: true };
    case 'getState':
      return { ok: true, state: await getFullState() };
    case 'hidePR': {
      const { hiddenItems = [] } = await chrome.storage.local.get('hiddenItems');
      if (!hiddenItems.some(item => item.id === message.pr.id)) {
        hiddenItems.push(message.pr);
        await chrome.storage.local.set({ hiddenItems });
      }
      return { ok: true };
    }
    case 'restorePR': {
      const { hiddenItems = [] } = await chrome.storage.local.get('hiddenItems');
      await chrome.storage.local.set({
        hiddenItems: hiddenItems.filter(item => item.id !== message.id),
      });
      return { ok: true };
    }
    case 'restoreAllPRs':
      await chrome.storage.local.set({ hiddenItems: [] });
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
      syncAll();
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

async function migrateStorage() {
  const data = await chrome.storage.local.get(['hiddenPRs', 'hiddenItems']);
  if (Array.isArray(data.hiddenPRs) && !Array.isArray(data.hiddenItems)) {
    await chrome.storage.local.set({ hiddenItems: data.hiddenPRs });
    await chrome.storage.local.remove('hiddenPRs');
  }
}

async function syncAll() {
  const { excludedRepos = [] } = await chrome.storage.local.get('excludedRepos');

  const usernamePromise = getUsername().catch(() => null);
  const [prsResult, issuesResult] = await Promise.allSettled([
    fetchAllPRs({ excludedRepos }),
    fetchIssues({ excludedRepos }),
  ]);
  const githubUsername = await usernamePromise;

  // Global not-signed-in supersedes per-slice errors.
  const notSignedIn =
    (prsResult.status === 'rejected' && prsResult.reason instanceof NotSignedInError) ||
    (issuesResult.status === 'rejected' && issuesResult.reason instanceof NotSignedInError);

  if (notSignedIn) {
    await chrome.storage.local.set({
      lastSyncError: 'not-signed-in',
      lastSyncAt: Date.now(),
      githubUsername,
    });
    return;
  }

  const update = {
    lastSyncAt: Date.now(),
    lastSyncError: null,
    githubUsername,
  };

  if (prsResult.status === 'fulfilled') {
    update.prs = prsResult.value.prs;
    update.prsError = null;
  } else {
    update.prsError = prsResult.reason?.message ?? String(prsResult.reason);
    console.warn('PR sync failed:', prsResult.reason);
  }

  if (issuesResult.status === 'fulfilled') {
    update.issues = issuesResult.value.issues;
    update.issuesError = null;
  } else {
    update.issuesError = issuesResult.reason?.message ?? String(issuesResult.reason);
    console.warn('Issue sync failed:', issuesResult.reason);
  }

  // Union of all repos seen across all slices for the options page filter.
  const prRepos     = prsResult.status === 'fulfilled' ? prsResult.value.activeRepos     : [];
  const issueRepos  = issuesResult.status === 'fulfilled' ? issuesResult.value.activeRepos : [];
  update.activeRepos = Array.from(new Set([...prRepos, ...issueRepos])).sort();

  await chrome.storage.local.set(update);
}

async function getFullState() {
  const data = await chrome.storage.local.get([
    'prs',
    'issues',
    'activeRepos',
    'githubUsername',
    'lastSyncAt',
    'lastSyncError',
    'prsError',
    'issuesError',
    'folderState',
    'hiddenItems',
    'excludedRepos',
    'density',
  ]);
  return {
    prs: data.prs ?? { authored: [], reviewRequested: [], reviewed: [] },
    issues: data.issues ?? [],
    activeRepos: data.activeRepos ?? [],
    githubUsername: data.githubUsername ?? null,
    lastSyncAt: data.lastSyncAt ?? null,
    lastSyncError: data.lastSyncError ?? null,
    prsError: data.prsError ?? null,
    issuesError: data.issuesError ?? null,
    folderState: data.folderState ?? {
      authored: true,
      reviewRequested: true,
      reviewed: true,
      issuesAssigned: true,
    },
    hiddenItems: data.hiddenItems ?? [],
    excludedRepos: data.excludedRepos ?? [],
    density: data.density ?? 'comfortable',
  };
}
