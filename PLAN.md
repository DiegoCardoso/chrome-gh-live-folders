# GitHub Live Folders (Chrome)

A Chrome MV3 extension that brings Arc-style GitHub Live Folders to Chromium-based browsers (built on and tested with [Helium](https://helium.computer/)). Companion to [zen-plugin](../zen-plugin) which ships the same feature for Zen / Firefox.

## What it does

Adds a Side Panel that surfaces your open GitHub Pull Requests grouped by your relationship to them — Created, Review Requested, Reviewed. PRs appear and disappear as their state changes on GitHub. Click to open in a tab.

Authentication is **cookie piggyback**: the extension makes credentialed requests to `https://github.com` and reuses the user's existing browser session. No token, no OAuth, no settings to fill in. Same approach Arc and Zen-native use.

## Decisions (from interview)

| Decision | Choice |
|---|---|
| UI surface | Chrome Side Panel API (MV3) |
| Code reuse | Fresh rewrite; cherry-pick from zen-plugin where useful |
| Stack | Plain JS/HTML/CSS, no build step |
| Auth | Cookie piggyback — `fetch('https://github.com/...', { credentials: 'include' })`, no token |
| Item types | PRs only in v1; provider-style architecture so Issues can be added later |
| Folder model | 3 folders: PRs I Created / Review Requests / PRs I Reviewed |
| Onboarding | Auto-open side panel on install + immediate fetch |
| Refresh | `chrome.alarms` every 5 min + manual refresh button |
| Parsing | JSON only — `https://github.com/pulls?q=...` with `Accept: application/json` → `payload.pullsDashboardSurfaceContentRoute.results` |
| Not-signed-in UX | Empty state with "Sign in to GitHub" button → opens `github.com/login` |
| Hide PR UX | Hover row → "x" button; restore from options page |
| Per-repo excludes | Options page with checkboxes per discovered repo |
| MVP features | Collapsible folders + saved state; drafts at bottom grayed out; hide+restore; dark/light mode; last-sync timestamp + error display; status icons; per-repo excludes |
| Out of scope v1 | Keyboard shortcut, OAuth, Issues, GH Enterprise, multi-account |
| Header info | "Signed in as @username" (read `dotcom_user` cookie) |
| Permissions | `storage`, `alarms`, `cookies`, `sidePanel`, `tabs`; `host_permissions: ["https://github.com/*"]` only |
| Distribution | Personal / unpacked load |
| Layout | `src/{background.js, github.js, panel/, options/}` + `public/icons/` |
| Naming | "GitHub Live Folders" |
| Git | `git init` in `chrome-live-folder/` |
| Icons | Reuse SVGs from `zen-plugin/icons/` |

## Architecture

```
┌────────────────────────────────────────────────────────────────┐
│                    Background Service Worker                    │
│                                                                  │
│  chrome.alarms (5 min) ──┐                                      │
│  chrome.runtime.onMessage┤                                      │
│  chrome.runtime.onInstalled──┐                                  │
│                              ▼                                  │
│                  ┌─────────────────────┐                        │
│                  │  github.js          │                        │
│                  │  fetch(             │                        │
│                  │   'github.com/pulls'│                        │
│                  │   credentials:'include'                      │
│                  │  )                  │                        │
│                  └──────────┬──────────┘                        │
│                             ▼                                   │
│                  chrome.storage.local                           │
│                  { prs, lastSyncAt, lastSyncError,              │
│                    hiddenPRs, folderState, excludedRepos,       │
│                    githubUsername }                             │
└────────────────────────────────────────────────────────────────┘
                              │
              storage.onChanged
                              ▼
┌────────────────────────────────────────────────────────────────┐
│                       Side Panel (panel.html)                   │
│  Signed in as @diego                              [⚙] [🔄]      │
│  ─────────────────────────────────────────────────────────────  │
│  📁 PRs I Created (3)                                  ▼        │
│     ├─ #142 Fix login bug              owner/repo  ●     [x]    │
│     ├─ #138 Add dark mode              owner/repo  ○     [x]    │
│     └─ #135 Update deps (draft)        owner/repo  ○     [x]    │
│                                                                  │
│  📁 Review Requests (2)                                ▼        │
│     ├─ #156 New feature                other/repo  🔴    [x]    │
│     └─ #149 Refactor API               other/repo  ○     [x]    │
│                                                                  │
│  📁 PRs I Reviewed (1)                                 ▼        │
│     └─ #151 Bug fix                    owner/repo  ✓     [x]    │
│  ─────────────────────────────────────────────────────────────  │
│  Last sync: 2 min ago                                            │
└────────────────────────────────────────────────────────────────┘
```

## Project structure

```
chrome-live-folder/
├── manifest.json
├── PLAN.md
├── README.md
├── src/
│   ├── background.js           # MV3 service worker
│   ├── github.js               # github.com fetcher + parser
│   ├── panel/
│   │   ├── panel.html
│   │   ├── panel.css
│   │   └── panel.js
│   └── options/
│       ├── options.html
│       ├── options.css
│       └── options.js
└── public/
    └── icons/
        ├── icon-16.svg
        ├── icon-32.svg
        ├── icon-48.svg
        └── icon-128.svg
```

## GitHub fetching

Three parallel requests per refresh, one per filter, all against `https://github.com/pulls`:

| Folder | Query string `q=` |
|---|---|
| PRs I Created | `is:pr is:open author:@me sort:updated-desc` |
| Review Requests | `is:pr is:open review-requested:@me sort:updated-desc` |
| PRs I Reviewed | `is:pr is:open reviewed-by:@me -author:@me sort:updated-desc` |

Each request:
- `Accept: application/json,text/html`
- `credentials: 'include'` (sends github.com session cookies)
- `cache: 'no-store'`

Response shape (from JSON mode):
```
payload.pullsDashboardSurfaceContentRoute.results[]
  .number, .title, .permalink, .repoNameWithOwner,
  .author.displayLogin, .isDraft, .state, ...
```

Excluded repos (from options): appended as `-repo:owner/name` to each query.

## Storage schema

```typescript
{
  // Last successful sync
  prs: {
    authored:        PullRequest[];
    reviewRequested: PullRequest[];
    reviewed:        PullRequest[];
  };
  githubUsername: string | null;   // from dotcom_user cookie
  lastSyncAt: number;
  lastSyncError: string | null;

  // User state
  folderState:    Record<'authored'|'reviewRequested'|'reviewed', boolean>;
  hiddenPRs:      HiddenPR[];     // { id, title, number, repository }
  excludedRepos:  string[];        // ['owner/name', ...]
}
```

## Sign-in detection

On any fetch returning HTTP 404, treat as "not signed in":
- Stored as `lastSyncError = 'not-signed-in'`
- Panel renders empty state with "Sign in to GitHub" button → opens `https://github.com/login` in a new tab
- Next 5-min alarm or manual refresh resumes normal behavior once the user is logged in

## Open implementation notes

- **`chrome.sidePanel.open()` requires a user gesture**, so we can't unconditionally open it from `onInstalled`. Plan: `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` so the user just clicks the toolbar icon. On install, open a small onboarding tab whose button calls `chrome.sidePanel.open()` (the click is the gesture).
- **`DOMParser` is not available in MV3 service workers.** Not a problem since we're JSON-only.
- **`reviewed-by:@me` against `github.com/pulls`** — same GitHub search syntax that GraphQL accepts; should work via the JSON endpoint, but to be verified at first run.
- **`dotcom_user` cookie** read via `chrome.cookies.get({ url: 'https://github.com', name: 'dotcom_user' })`. Requires `cookies` permission.

## Future work (post-MVP)

- Issues folder (mirrors Zen-native's `/issues/assigned`)
- HTML scraping fallback (offscreen document) for users on the old PR UI
- Keyboard shortcut to open panel
- GitHub Enterprise support
- Multi-account
- Badge count on toolbar icon for outstanding review requests
- Listen for github.com tab updates to refresh more responsively
- Refresh after wake-from-sleep
