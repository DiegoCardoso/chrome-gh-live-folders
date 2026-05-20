// Side panel — reads state from chrome.storage.local, renders folders,
// reacts to user clicks by messaging the service worker.

import { icon } from '../icons.js';

const FOLDER_KEYS = ['authored', 'reviewRequested', 'reviewed', 'issuesAssigned'];
const PR_FOLDER_KEYS = new Set(['authored', 'reviewRequested', 'reviewed']);
const TOAST_TIMEOUT_MS = 5000;
const HIDE_FALLBACK_MS = 250;

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const els = {
  body:       document.body,
  avatar:     document.getElementById('avatar'),
  username:   document.getElementById('username'),
  empty:      document.getElementById('empty-state'),
  error:      document.getElementById('error-state'),
  errorMsg:   document.getElementById('error-message'),
  folders:    document.getElementById('folders'),
  syncStatus: document.getElementById('sync-status'),
  btnRefresh: document.getElementById('btn-refresh'),
  btnSettings:document.getElementById('btn-settings'),
  btnSignIn:  document.getElementById('btn-sign-in'),
  prTemplate: document.getElementById('pr-item-template'),
  skTemplate: document.getElementById('skeleton-row-template'),
  toasts:     document.getElementById('toast-container'),
};

let state = null;
let isSyncing = false;

init();

async function init() {
  bindControls();
  chrome.storage.onChanged.addListener(handleStorageChange);
  await refreshFromBackground();
  triggerSync();
}

function bindControls() {
  els.btnRefresh.addEventListener('click', triggerSync);
  els.btnSettings.addEventListener('click', () => chrome.runtime.openOptionsPage());
  els.btnSignIn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'openSignIn' });
  });
  for (const folder of els.folders.querySelectorAll('.folder')) {
    folder.querySelector('.folder-header').addEventListener('click', () => {
      const key = folder.dataset.folder;
      const next = folder.dataset.open === 'false';
      folder.dataset.open = String(next);
      chrome.runtime.sendMessage({ type: 'setFolderState', folder: key, open: next });
    });
  }
}

async function triggerSync() {
  if (isSyncing) return;
  setSyncing(true);
  await chrome.runtime.sendMessage({ type: 'sync' });
}

function setSyncing(syncing) {
  isSyncing = syncing;
  els.btnRefresh.classList.toggle('is-syncing', syncing);
}

async function refreshFromBackground() {
  const response = await chrome.runtime.sendMessage({ type: 'getState' });
  if (response?.ok) {
    state = response.state;
    render();
  }
}

function handleStorageChange(changes, area) {
  if (area !== 'local' || !state) return;
  let dirty = false;
  for (const [key, change] of Object.entries(changes)) {
    if (key in state) {
      state[key] = change.newValue;
      dirty = true;
    }
  }
  if (dirty) {
    if (changes.lastSyncAt || changes.lastSyncError) setSyncing(false);
    render();
  }
}

function render() {
  if (!state) return;

  els.body.dataset.density = state.density ?? 'comfortable';

  renderHeader();
  renderFolders();
  renderSyncStatus();
  renderEmptyState();
}

function renderHeader() {
  const username = state.githubUsername;
  if (username) {
    els.avatar.src = `https://github.com/${encodeURIComponent(username)}.png?size=48`;
    els.avatar.hidden = false;
    els.username.textContent = `@${username}`;
  } else {
    els.avatar.hidden = true;
    els.username.textContent = 'GitHub Live Folders';
  }
}

function renderEmptyState() {
  const notSignedIn = state.lastSyncError === 'not-signed-in';
  els.empty.hidden = !notSignedIn;
  els.folders.hidden = notSignedIn;

  if (notSignedIn) {
    els.error.hidden = true;
    return;
  }
  if (state.prsError) {
    els.error.hidden = false;
    els.errorMsg.textContent = `PR sync failed: ${state.prsError}`;
  } else {
    els.error.hidden = true;
  }
}

function renderFolders() {
  const hiddenIds = new Set((state.hiddenItems ?? []).map(item => item.id));
  const firstSync = state.lastSyncAt == null && !state.lastSyncError;

  for (const key of FOLDER_KEYS) {
    const folderEl = els.folders.querySelector(`.folder[data-folder="${key}"]`);
    const itemsEl  = folderEl.querySelector('[data-items]');
    const countEl  = folderEl.querySelector('[data-count]');
    const open = state.folderState?.[key] !== false;
    folderEl.dataset.open = String(open);

    if (firstSync) {
      countEl.textContent = '';
      itemsEl.replaceChildren(...skeletonRows(3));
      continue;
    }

    const folderItems = itemsForFolder(key);
    const visible = folderItems.filter(item => !hiddenIds.has(item.id));
    const sorted  = sortItems(visible, key);

    countEl.textContent = sorted.length > 0 ? String(sorted.length) : '';

    const children = [];
    const folderError = key === 'issuesAssigned' ? state.issuesError : null;
    if (folderError) children.push(renderFolderError(folderError));
    children.push(...sorted.map(renderItem));
    if (sorted.length === 0 && !folderError) {
      children.push(renderEmptyRow());
    }
    itemsEl.replaceChildren(...children);
  }
}

function itemsForFolder(key) {
  if (key === 'issuesAssigned') return state.issues ?? [];
  return state.prs?.[key] ?? [];
}

function sortItems(items, key) {
  if (!PR_FOLDER_KEYS.has(key)) return items;
  // PRs: drafts to bottom.
  const drafts    = items.filter(pr => pr.isDraft);
  const nonDrafts = items.filter(pr => !pr.isDraft);
  return [...nonDrafts, ...drafts];
}

function skeletonRows(count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push(els.skTemplate.content.firstElementChild.cloneNode(true));
  }
  return out;
}

function renderFolderError(message) {
  const li = document.createElement('li');
  li.className = 'folder-error';
  li.textContent = message;
  return li;
}

function renderEmptyRow() {
  const empty = document.createElement('li');
  empty.className = 'folder-empty';
  empty.textContent = 'No items';
  return empty;
}

function renderItem(item) {
  const node = els.prTemplate.content.firstElementChild.cloneNode(true);
  if (item.type === 'pr' && item.isDraft) node.classList.add('is-draft');
  if (item.type === 'issue') node.classList.add('is-issue');

  const link    = node.querySelector('.pr-link');
  const iconEl  = node.querySelector('[data-icon]');
  const title   = node.querySelector('.pr-title');
  const metaL   = node.querySelector('.pr-meta-left');
  const number  = node.querySelector('.pr-number');
  const hide    = node.querySelector('.pr-hide');

  link.href = item.url;
  iconEl.innerHTML = icon(iconNameFor(item));
  title.textContent = item.title;

  const relTime = formatShortRelative(item.updatedAt);
  metaL.textContent = relTime ? `${item.repository} · ${relTime}` : item.repository;
  number.textContent = `#${item.number}`;

  hide.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    handleHide(node, item);
  });

  return node;
}

function iconNameFor(item) {
  if (item.type === 'issue') return 'issue-opened';
  if (item.isDraft) return 'git-pull-request-draft';
  return 'git-pull-request';
}

function handleHide(li, item) {
  showToast(item);

  const send = () => chrome.runtime.sendMessage({
    type: 'hidePR',
    pr: {
      id: item.id,
      title: item.title,
      number: item.number,
      repository: item.repository,
      type: item.type,
    },
  });

  if (reducedMotion.matches) {
    send();
    return;
  }

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    send();
  };
  li.addEventListener('transitionend', e => {
    if (e.propertyName === 'max-height') finish();
  });
  setTimeout(finish, HIDE_FALLBACK_MS + 50);
  li.classList.add('is-removing');
}

function showToast(item) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');

  const msg = document.createElement('span');
  msg.className = 'toast-message';
  msg.textContent = `Hidden #${item.number} from ${item.repository}`;

  const undo = document.createElement('button');
  undo.className = 'toast-action';
  undo.type = 'button';
  undo.textContent = 'Undo';

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.remove();
  };

  undo.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'restorePR', id: item.id });
    dismiss();
  });

  toast.append(msg, undo);
  els.toasts.appendChild(toast);
  setTimeout(dismiss, TOAST_TIMEOUT_MS);
}

function renderSyncStatus() {
  if (state.lastSyncError === 'not-signed-in') {
    els.syncStatus.textContent = '';
    return;
  }
  if (state.prsError || state.issuesError) {
    els.syncStatus.textContent = 'Sync had errors';
    return;
  }
  if (!state.lastSyncAt) {
    els.syncStatus.textContent = isSyncing ? 'Syncing…' : '';
    return;
  }
  els.syncStatus.textContent = `Last sync: ${formatRelative(state.lastSyncAt)}`;
}

function formatRelative(timestamp) {
  const seconds = Math.round((Date.now() - timestamp) / 1000);
  if (seconds < 10)   return 'just now';
  if (seconds < 60)   return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60)   return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24)     return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

function formatShortRelative(iso) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const seconds = Math.round((Date.now() - t) / 1000);
  if (seconds < 60)   return 'now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60)   return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24)     return `${hours}h`;
  const days = Math.round(hours / 24);
  return `${days}d`;
}

setInterval(() => {
  if (state) {
    renderSyncStatus();
    renderFolders();
  }
}, 30_000);
