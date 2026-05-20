// GitHub fetcher — cookie piggyback.
// Mirrors the approach Arc and Zen-native use: fetch github.com with the
// browser's existing session cookies, parse the JSON the new /pulls UI returns.

const PULLS_URL = 'https://github.com/pulls';
const LOGIN_URL = 'https://github.com/login';

const BASE_QUERY = 'is:pr is:open sort:updated-desc';

const FOLDER_QUERIES = {
  authored:        'author:@me',
  reviewRequested: 'review-requested:@me',
  reviewed:        'reviewed-by:@me -author:@me',
};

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
  const exclude = excludedRepos
    .filter(r => r && r.trim())
    .map(r => `-repo:${r.trim()}`)
    .join(' ');

  const entries = await Promise.all(
    Object.entries(FOLDER_QUERIES).map(async ([key, filter]) => {
      const q = `${BASE_QUERY} ${filter}${exclude ? ' ' + exclude : ''}`;
      const items = await fetchFolder(q);
      return [key, items];
    })
  );

  const result = Object.fromEntries(entries);
  const activeRepos = new Set();
  for (const items of Object.values(result)) {
    for (const pr of items) activeRepos.add(pr.repository);
  }
  return { prs: result, activeRepos: Array.from(activeRepos).sort() };
}

async function fetchFolder(query) {
  const url = new URL(PULLS_URL);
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
      'GitHub returned HTML instead of JSON. ' +
      'Make sure the new pull requests UI is enabled in your account.'
    );
  }

  const results = payload?.payload?.pullsDashboardSurfaceContentRoute?.results;
  if (!Array.isArray(results)) return [];

  return results.map(toPR);
}

function toPR(raw) {
  return {
    id:         `${raw.repoNameWithOwner}#${raw.number}`,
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
