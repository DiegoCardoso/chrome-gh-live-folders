// Options page — manages density, excluded repos, hidden PRs.

const els = {
  densityGroup: document.getElementById('density-group'),
  repoList:     document.getElementById('repo-list'),
  repoEmpty:    document.getElementById('repo-empty'),
  hiddenList:   document.getElementById('hidden-list'),
  hiddenEmpty:  document.getElementById('hidden-empty'),
  restoreAll:   document.getElementById('btn-restore-all'),
};

let state = null;

init();

async function init() {
  els.restoreAll.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'restoreAllPRs' });
  });
  els.densityGroup.addEventListener('change', event => {
    const value = event.target?.value;
    if (!value) return;
    chrome.runtime.sendMessage({ type: 'setDensity', density: value });
  });
  chrome.storage.onChanged.addListener(handleStorageChange);
  await load();
}

async function load() {
  const response = await chrome.runtime.sendMessage({ type: 'getState' });
  if (!response?.ok) return;
  state = response.state;
  render();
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
  if (dirty) render();
}

function render() {
  renderDensity();
  renderRepos();
  renderHidden();
}

function renderDensity() {
  const value = state.density ?? 'comfortable';
  for (const input of els.densityGroup.querySelectorAll('input[type="radio"]')) {
    input.checked = input.value === value;
  }
}

function renderRepos() {
  const excluded = new Set(state.excludedRepos ?? []);
  const active = state.activeRepos ?? [];
  const all = Array.from(new Set([...active, ...excluded])).sort();

  els.repoList.replaceChildren();
  els.repoEmpty.hidden = all.length > 0;

  for (const repo of all) {
    const label = document.createElement('label');
    label.className = 'checkbox-row';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !excluded.has(repo);
    cb.addEventListener('change', () => toggleRepo(repo, cb.checked));
    const span = document.createElement('span');
    span.textContent = repo;
    label.append(cb, span);
    els.repoList.appendChild(label);
  }
}

async function toggleRepo(repo, included) {
  const excluded = new Set(state.excludedRepos ?? []);
  if (included) excluded.delete(repo);
  else excluded.add(repo);
  await chrome.runtime.sendMessage({
    type: 'setExcludedRepos',
    excludedRepos: Array.from(excluded),
  });
}

function renderHidden() {
  const hidden = state.hiddenItems ?? [];
  els.hiddenList.replaceChildren();
  els.hiddenEmpty.hidden = hidden.length > 0;
  els.restoreAll.disabled = hidden.length === 0;

  for (const pr of hidden) {
    const row = document.createElement('div');
    row.className = 'hidden-row';

    const info = document.createElement('div');
    info.className = 'hidden-info';
    const title = document.createElement('span');
    title.className = 'hidden-title';
    title.textContent = pr.title;
    const meta = document.createElement('span');
    meta.className = 'hidden-meta';
    meta.textContent = `${pr.repository} #${pr.number}`;
    info.append(title, meta);

    const restore = document.createElement('button');
    restore.className = 'link-btn';
    restore.type = 'button';
    restore.textContent = 'Restore';
    restore.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'restorePR', id: pr.id });
    });

    row.append(info, restore);
    els.hiddenList.appendChild(row);
  }
}
