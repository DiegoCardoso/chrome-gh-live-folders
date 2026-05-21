# Releasing

Releases are cut by pushing a `vX.Y.Z` tag. A GitHub Actions workflow
(`.github/workflows/release.yml`) builds the loadable zip, attaches it to a
GitHub Release, and auto-generates release notes from commits since the
previous tag.

## Steps

1. Bump the version in [`manifest.json`](./manifest.json).
2. Commit:
   ```sh
   git commit -am "Release v0.3.0"
   ```
3. Tag and push:
   ```sh
   git tag v0.3.0
   git push origin main --tags
   ```
4. Watch the workflow run under the Actions tab. When it finishes, the new
   release appears at <https://github.com/DiegoCardoso/chrome-gh-live-folders/releases>
   with `github-live-folders-0.3.0.zip` attached.

## What's in the zip

```
github-live-folders-<version>/
  manifest.json
  README.md
  src/
  public/
```

A user downloads, unzips, and points **Load unpacked** at the unpacked
folder — same shape as cloning the repo.

## Failure modes

- **Tag doesn't match manifest version** — the workflow's first step fails
  with a clear message. Fix: delete the bad tag (`git tag -d vX.Y.Z &&
  git push origin :refs/tags/vX.Y.Z`), bump the manifest, re-commit,
  re-tag.
- **Release already exists for the tag** — `gh release create` will error.
  Delete the GitHub Release first, then re-push the tag.
