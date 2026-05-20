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

export async function fetchIssues({ excludedRepos = [] } = {}) {
  const exclude = repoExcludeClause(excludedRepos);
  const q = `${ISSUE_BASE_QUERY} ${ISSUE_FILTER}${exclude}`;
  const raw = await fetchDashboard(ISSUES_URL, q, 'issuesDashboardSurfaceContentRoute', 'issues');
  const issues = raw.map(toIssue);
  const activeRepos = new Set();
  for (const item of issues) activeRepos.add(item.repository);
  return { issues, activeRepos: Array.from(activeRepos) };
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
    throw new Error(
      `GitHub returned HTML instead of JSON for the ${uiKind} dashboard. ` +
      `Make sure the new ${uiKind} UI is enabled in your account.`
    );
  }

  const results = payload?.payload?.[payloadKey]?.results;
  return Array.isArray(results) ? results : [];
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

function toIssue(raw) {
  return {
    id:         `${raw.repoNameWithOwner}#${raw.number}`,
    type:       'issue',
    number:     raw.number,
    title:      raw.title,
    url:        raw.permalink ?? `https://github.com/${raw.repoNameWithOwner}/issues/${raw.number}`,
    state:      raw.state ?? 'OPEN',
    repository: raw.repoNameWithOwner,
    author:     raw.author?.displayLogin ?? raw.author?.login ?? 'unknown',
    updatedAt:  raw.updatedAt ?? null,
  };
}
