# GitHub Live Folders (Chrome)

Arc-style live folders for GitHub Pull Requests and assigned Issues in Chromium-based browsers (Helium, Chrome, Edge, Brave, etc.). Companion to the `zen-plugin` project which ships the same feature for Zen / Firefox.

Like Arc's and Zen-native's live folders, this extension uses your **existing browser session** to talk to GitHub — no token, no OAuth, no settings to fill in. As long as you're signed into github.com in the browser, your PRs and assigned issues show up.

## Install (download a release)

1. Grab the latest zip from the [Releases page](https://github.com/DiegoCardoso/chrome-gh-live-folders/releases/latest) — `github-live-folders-<version>.zip`.
2. Unzip it. You'll get a `github-live-folders-<version>/` folder.
3. Open `chrome://extensions/` (or `helium://extensions/`).
4. Toggle **Developer mode** on (top right).
5. Click **Load unpacked** and select the unzipped folder.
6. Pin the extension icon in the toolbar and click it — the side panel opens.

## Install (clone for development)

1. Clone this repo.
2. Open `chrome://extensions/` (or `helium://extensions/`).
3. Toggle **Developer mode** on (top right).
4. Click **Load unpacked** and select the cloned directory.
5. Pin the extension icon in the toolbar.
6. Click the icon — the side panel opens and starts fetching your PRs and issues.

If you're not signed into github.com, the panel shows a **Sign in to GitHub** button that opens the login page. After signing in, click the refresh button or wait up to 5 minutes for the next auto-sync.

## What you get

Four folders in the side panel:

- **PRs I Created** — `is:pr is:open author:@me`
- **Review Requests** — `is:pr is:open review-requested:@me`
- **PRs I Reviewed** — `is:pr is:open reviewed-by:@me -author:@me`
- **Issues Assigned** — `is:issue is:open assignee:@me`

Drafts are sorted to the bottom of each PR folder and grayed out. Click any item to open it in a new tab. Hover a row and click `×` to hide it — a toast appears with an **Undo** action; hidden items can also be restored from the options page.

The header shows your GitHub avatar and `@username` (read from the `dotcom_user` cookie). The refresh button spins while a sync is in flight; the first sync shows skeleton placeholder rows. Auto-syncs every 5 minutes via `chrome.alarms`.

## Settings (gear icon)

- **Appearance / Density** — Comfortable (default), Compact, or Spacious.
- **Excluded repositories** — checklist of repos discovered in your recent items; uncheck to hide PRs and issues from that repo.
- **Hidden items** — list of PRs and issues you've hidden, with per-item Restore plus a "Restore all" button.

## How auth and fetching work

The extension makes credentialed requests to `https://github.com`. With `host_permissions` and `credentials: 'include'`, Chrome sends your github.com session cookies.

- **PRs**: `https://github.com/pulls?q=…` with `Accept: application/json`. GitHub's new pulls UI returns JSON; we parse `payload.pullsDashboardSurfaceContentRoute.results`.
- **Issues**: `https://github.com/issues/assigned?q=…` only serves the legacy page that returns HTML, so we fetch as HTML and parse it in an **offscreen document** (`src/offscreen/`). MV3 service workers can't use `DOMParser`, so the offscreen page is the standard escape hatch.

A 404 from either endpoint is treated as "not signed in" — the panel switches to the sign-in empty state. Other per-slice failures (PRs vs Issues) are surfaced independently so one broken endpoint doesn't blank the other.

## Permissions

- `storage` — cache PR / issue data, folder open/closed state, hidden items, excluded repos, density preference.
- `alarms` — 5-minute polling timer.
- `cookies` — read the `dotcom_user` cookie to display the username.
- `sidePanel` — render the UI as a Chrome side panel.
- `tabs` — open PR / issue links and the GitHub sign-in page in new tabs.
- `offscreen` — host a DOMParser-capable page for the issues HTML scrape.
- `host_permissions: ["https://github.com/*"]` — make requests to github.com only.

## Limitations & known issues

- Only the **new GitHub PR UI** is supported for the three PR folders. If your account is still on the old UI, `github.com/pulls` returns HTML and the panel shows an error.
- The Issues folder relies on scraping `github.com/issues/assigned`. The selector (`a[data-testid="issue-pr-title-link"]`) may break if GitHub redesigns the page.
- **github.com only** — no GitHub Enterprise Server support yet.
- No keyboard shortcut in v1 — open the panel via the toolbar icon.
- Issues don't show a relative-updated time on the row (the HTML scrape currently doesn't extract it). PRs do.

## Development

No build step. Edit files in place and click the **Reload** button on the extension card in `chrome://extensions/`.

```
chrome-live-folder/
├── manifest.json
├── src/
│   ├── background.js       # MV3 service worker
│   ├── github.js           # cookie-piggyback fetchers
│   ├── icons.js            # inline Octicon SVG paths
│   ├── panel/              # side panel UI
│   ├── options/            # options page (density, filters, hidden items)
│   ├── onboarding/         # first-install welcome tab
│   └── offscreen/          # DOMParser host for issues HTML
└── public/icons/           # extension icons (PNG + SVG)
```

See [`PLAN.md`](./PLAN.md) for the design rationale and architecture.
