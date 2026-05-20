// Offscreen document — runs DOMParser on HTML payloads the service worker
// can't parse itself. Currently only used to scrape github.com/issues/assigned,
// which doesn't expose a usable JSON endpoint the way /pulls does.

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'parse-issues-html') return false;
  try {
    sendResponse({ ok: true, items: parseIssuesHtml(message.html) });
  } catch (error) {
    console.error('[live-folders/offscreen] parse failed', error);
    sendResponse({ ok: false, error: error.message });
  }
  return false;
});

function parseIssuesHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const links = doc.querySelectorAll('a[data-testid="issue-pr-title-link"]');
  const items = [];

  for (const link of links) {
    const href = link.getAttribute('href') ?? '';
    const match = href.match(/^\/([^/]+)\/([^/]+)\/issues\/(\d+)\b/);
    if (!match) continue;
    const [, owner, repoName, numberStr] = match;
    const repository = `${owner}/${repoName}`;
    const number = parseInt(numberStr, 10);
    const title = (link.textContent ?? '').trim();
    if (!title) continue;
    items.push({
      repository,
      number,
      title,
      url: 'https://github.com' + href,
    });
  }

  // GitHub's React shell embeds the same item multiple times (server-render
  // + hydration markers). De-dupe by id.
  const seen = new Set();
  return items.filter(item => {
    const id = `${item.repository}#${item.number}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
