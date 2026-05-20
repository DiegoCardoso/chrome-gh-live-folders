# GitHub Live Folders (Chrome)

Arc-style live folders for GitHub Pull Requests in Chromium-based browsers (Helium, Chrome, Edge, Brave, etc.). Companion to [`zen-plugin`](../zen-plugin) which ships the same feature for Zen / Firefox.

Like Arc's and Zen-native's live folders, this extension uses your **existing browser session** to talk to GitHub — no token, no OAuth, no settings to fill in. As long as you're signed into github.com in the browser, your PRs show up.

## Install (unpacked)

1. Clone or download this folder.
2. Open `chrome://extensions/` (or `helium://extensions/`).
3. Toggle **Developer mode** on (top right).
4. Click **Load unpacked** and select the `chrome-live-folder/` directory.
5. Pin the extension icon in the toolbar.
6. Click the icon — the side panel opens and starts fetching your PRs.

If you're not signed into github.com, the panel shows a **Sign in to GitHub** button that opens the login page. After signing in, click the refresh button or wait up to 5 minutes for the next auto-sync.

## What you get

Three folders in the side panel:

- **PRs I Created** — `is:pr is:open author:@me`
- **Review Requests** — `is:pr is:open review-requested:@me`
- **PRs I Reviewed** — `is:pr is:open reviewed-by:@me -author:@me`

Drafts are sorted to the bottom of each folder and grayed out. Click any item to open the PR in a new tab. Hover a row and click `×` to hide it; manage hidden PRs and per-repo exclusions in the options page (click the gear icon).

Auto-syncs every 5 minutes via `chrome.alarms`.

## How auth works

The extension makes credentialed requests to `https://github.com/pulls?q=...`. Because of `host_permissions` and `credentials: 'include'`, Chrome sends your github.com session cookies. GitHub's new pulls UI returns JSON when you set `Accept: application/json`, and we parse `payload.pullsDashboardSurfaceContentRoute.results`. The username displayed in the header is read from the `dotcom_user` cookie.

A 404 response is interpreted as "not signed in" — the panel switches to the sign-in empty state.

## Permissions

- `storage` — cache PR data, folder open/closed state, hidden PRs, excluded repos.
- `alarms` — 5-minute polling timer.
- `cookies` — read the `dotcom_user` cookie to display the username.
- `sidePanel` — render the UI as a Chrome side panel.
- `tabs` — open PR links and the GitHub sign-in page in new tabs.
- `host_permissions: ["https://github.com/*"]` — make requests to github.com only.

## Limitations & known issues

- Only the **new GitHub PR UI** is supported. If your account is still on the old UI, `github.com/pulls` returns HTML and the panel shows an error.
- **github.com only** — no GitHub Enterprise Server support yet.
- The `reviewed-by:@me` filter relies on GitHub's search syntax against the dashboard JSON endpoint; behavior may change if GitHub redesigns the page.
- No keyboard shortcut in v1 — open the panel via the toolbar icon.

## Development

No build step. Edit files in place and click the **Reload** button on the extension card in `chrome://extensions/`.

See [`PLAN.md`](./PLAN.md) for the design rationale and architecture.
