// Side panel — reads state from chrome.storage.local, renders folders,
// reacts to user clicks by messaging the service worker.

const FOLDER_KEYS = ['authored', 'reviewRequested', 'reviewed'];

const els = {
  user:       document.getElementById('user-label'),
  empty:      document.getElementById('empty-state'),
  error:      document.getElementById('error-state'),
  errorMsg:   document.getElementById('error-message'),
  folders:    document.getElementById('folders'),
  syncStatus: document.getElementById('sync-status'),
  btnRefresh: document.getElementById('btn-refresh'),
  btnSettings:document.getElementById('btn-settings'),
  btnSignIn:  document.getElementById('btn-sign-in'),
  template:   document.getElementById('pr-item-template'),
};

let state = null;

init();

async function init() {
  bindControls();
  chrome.storage.onChanged.addListener(handleStorageChange);
  await refreshFromBackground();
  await chrome.runtime.sendMessage({ type: 'sync' });
}

function bindControls() {
  els.btnRefresh.addEventListener('click', async () => {
    els.syncStatus.textContent = 'Syncing…';
    await chrome.runtime.sendMessage({ type: 'sync' });
  });
  els.btnSettings.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });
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

async function refreshFromBackground() {
  const response = await chrome.runtime.sendMessage({ type: 'getState' });
  if (response?.ok) {
    state = response.state;
    render();
  }
}

function handleStorageChange(changes, area) {
  if (area !== 'local') return;
  if (!state) return;
  let dirty = false;
  for (const [key, change] of Object.entries(changes)) {
    if (key in state) {
      state[key] = change.newValue;
      dirty = true;
    }
  }
  if (dirty) render();
}

function render() {
  if (!state) return;

  renderHeader();
  renderFolders();
  renderSyncStatus();
  renderEmptyState();
}

function renderHeader() {
  els.user.textContent = state.githubUsername
    ? `Signed in as @${state.githubUsername}`
    : 'GitHub Live Folders';
}

function renderEmptyState() {
  const notSignedIn = state.lastSyncError === 'not-signed-in';
  els.empty.hidden = !notSignedIn;
  els.folders.hidden = notSignedIn;

  if (notSignedIn) {
    els.error.hidden = true;
    return;
  }
  if (state.lastSyncError) {
    els.error.hidden = false;
    els.errorMsg.textContent = state.lastSyncError;
  } else {
    els.error.hidden = true;
  }
}

function renderFolders() {
  const hiddenIds = new Set(state.hiddenPRs.map(pr => pr.id));

  for (const key of FOLDER_KEYS) {
    const folderEl = els.folders.querySelector(`.folder[data-folder="${key}"]`);
    const itemsEl  = folderEl.querySelector('[data-items]');
    const countEl  = folderEl.querySelector('[data-count]');
    const open = state.folderState?.[key] !== false;
    folderEl.dataset.open = String(open);

    const visible = (state.prs?.[key] ?? []).filter(pr => !hiddenIds.has(pr.id));
    const sorted = sortPRs(visible);

    countEl.textContent = `(${sorted.length})`;
    itemsEl.replaceChildren(...sorted.map(renderPR));
    if (sorted.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'folder-empty';
      empty.textContent = 'No items';
      itemsEl.appendChild(empty);
    }
  }
}

function sortPRs(prs) {
  const drafts    = prs.filter(pr => pr.isDraft);
  const nonDrafts = prs.filter(pr => !pr.isDraft);
  return [...nonDrafts, ...drafts];
}

function renderPR(pr) {
  const node = els.template.content.firstElementChild.cloneNode(true);
  if (pr.isDraft) node.classList.add('is-draft');
  const link   = node.querySelector('.pr-link');
  const title  = node.querySelector('.pr-title');
  const repo   = node.querySelector('.pr-repo');
  const number = node.querySelector('.pr-number');
  const hide   = node.querySelector('.pr-hide');

  link.href = pr.url;
  title.textContent = pr.title;
  repo.textContent = pr.repository;
  number.textContent = `#${pr.number}`;

  hide.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    chrome.runtime.sendMessage({
      type: 'hidePR',
      pr: { id: pr.id, title: pr.title, number: pr.number, repository: pr.repository },
    });
  });

  return node;
}

function renderSyncStatus() {
  if (!state.lastSyncAt) {
    els.syncStatus.textContent = 'Loading…';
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

setInterval(renderSyncStatus, 30_000);
