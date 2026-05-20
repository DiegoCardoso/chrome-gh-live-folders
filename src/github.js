// GitHub fetcher — cookie piggyback.
// Mirrors the approach Arc and Zen-native use: fetch github.com with the
// browser's existing session cookies, parse the JSON the new dashboard UIs return.

const PULLS_URL  = 'https://github.com/pulls';
const ISSUES_URL = 'https://github.com/issues/assigned';
const LOGIN_URL  = 'https://github.com/login';

const PR_BASE_QUERY    = 'is:pr is:open sort:updated-desc';
const ISSUE_BASE_QUERY = 'is:issue is:open sort:updated-desc';

const PR_FOLDER_QUERIES = {
  authored:        'author:@me',
  reviewRequested: 'review-requested:@me',
  reviewed:        'reviewed-by:@me -author:@me',
};

const ISSUE_FILTER = 'assignee:@me';

export class NotSignedInError extends Error {
  constructor() {
    super('not-signed-in');
    this.name = 'NotSignedInError';
  }
}

export function getLoginUrl() {
  return LOGIN_URL;
}

export async function getUsername() {
  const cookie = await chrome.cookies.get({
    url: 'https://github.com',
    name: 'dotcom_user',
  });
  return cookie?.value ?? null;
}

export async function fetchAllPRs({ excludedRepos = [] } = {}) {
  const exclude = repoExcludeClause(excludedRepos);

  const entries = await Promise.all(
    Object.entries(PR_FOLDER_QUERIES).map(async ([key, filter]) => {
      const q = `${PR_BASE_QUERY} ${filter}${exclude}`;
      const raw = await fetchDashboard(PULLS_URL, q, 'pullsDashboardSurfaceContentRoute', 'pull-requests');
      return [key, raw.map(toPR)];
    })
  );

  const result = Object.fromEntries(entries);
  const activeRepos = new Set();
  for (const items of Object.values(result)) {
    for (const pr of items) activeRepos.add(pr.repository);
  }
  return { prs: result, activeRepos: Array.from(activeRepos) };
}

// Issues: github.com/issues/assigned doesn't serve a usable JSON payload — the
// list only exists in the HTML response. We fetch as HTML and delegate parsing
// to an offscreen document (DOMParser isn't available in MV3 service workers).
export async function fetchIssues({ excludedRepos = [] } = {}) {
  const exclude = repoExcludeClause(excludedRepos);
  const q = `${ISSUE_BASE_QUERY} ${ISSUE_FILTER}${exclude}`;

  const url = new URL(ISSUES_URL);
  url.searchParams.set('q', q);

  const response = await fetch(url.href, {
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'text/html' },
  });

  if (response.status === 404) throw new NotSignedInError();
  if (!response.ok) throw new Error(`GitHub responded with ${response.status}`);

  const html = await response.text();

  await ensureOffscreen();
  const parsed = await chrome.runtime.sendMessage({ type: 'parse-issues-html', html });
  if (!parsed?.ok) throw new Error(parsed?.error ?? 'Failed to parse issues HTML');

  const issues = parsed.items.map(toIssue);
  const activeRepos = new Set();
  for (const item of issues) activeRepos.add(item.repository);
  return { issues, activeRepos: Array.from(activeRepos) };
}

let ensuringOffscreen = null;
async function ensureOffscreen() {
  if (ensuringOffscreen) return ensuringOffscreen;
  ensuringOffscreen = (async () => {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
    });
    if (contexts.length > 0) return;
    await chrome.offscreen.createDocument({
      url: chrome.runtime.getURL('src/offscreen/offscreen.html'),
      reasons: ['DOM_PARSER'],
      justification: 'Parse github.com/issues/assigned HTML for the assigned-issues folder.',
    });
  })();
  try {
    await ensuringOffscreen;
  } finally {
    ensuringOffscreen = null;
  }
}

function repoExcludeClause(repos) {
  const trimmed = repos
    .filter(r => r && r.trim())
    .map(r => `-repo:${r.trim()}`)
    .join(' ');
  return trimmed ? ' ' + trimmed : '';
}

async function fetchDashboard(baseUrl, query, payloadKey, uiKind) {
  const url = new URL(baseUrl);
  url.searchParams.set('q', query);

  const response = await fetch(url.href, {
    credentials: 'include',
    cache: 'no-store',
    headers: { Accept: 'application/json,text/html' },
  });

  if (response.status === 404) throw new NotSignedInError();
  if (!response.ok) throw new Error(`GitHub responded with ${response.status}`);

  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    console.warn(`[live-folders] ${uiKind}: response was not JSON.`, 'first 300 chars:', text.slice(0, 300));
    throw new Error(
      `GitHub returned HTML instead of JSON for the ${uiKind} dashboard. ` +
      `Make sure the new ${uiKind} UI is enabled in your account.`
    );
  }

  const results = payload?.payload?.[payloadKey]?.results;
  if (!Array.isArray(results)) {
    console.warn(
      `[live-folders] expected payload.${payloadKey}.results not found for ${uiKind}.`,
      'payload keys:', payload?.payload ? Object.keys(payload.payload) : '(no .payload)',
      'sample:', payload,
    );
    return [];
  }
  return results;
}

function toPR(raw) {
  return {
    id:         `${raw.repoNameWithOwner}#${raw.number}`,
    type:       'pr',
    number:     raw.number,
    title:      raw.title,
    url:        raw.permalink ?? `https://github.com/${raw.repoNameWithOwner}/pull/${raw.number}`,
    state:      raw.state ?? 'OPEN',
    isDraft:    !!raw.isDraft,
    repository: raw.repoNameWithOwner,
    author:     raw.author?.displayLogin ?? raw.author?.login ?? 'unknown',
    updatedAt:  raw.updatedAt ?? null,
  };
}

// Input shape comes from the offscreen HTML parser:
// { repository, number, title, url }.
function toIssue(raw) {
  return {
    id:         `${raw.repository}#${raw.number}`,
    type:       'issue',
    number:     raw.number,
    title:      raw.title,
    url:        raw.url,
    state:      'OPEN',
    repository: raw.repository,
    author:     null,
    updatedAt:  null,
  };
}
