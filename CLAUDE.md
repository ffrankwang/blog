# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

Hexo 8.1.2 static blog (Chinese-language, author: Frank Wang) using the Fluid 1.9.9 theme and a locally managed Hexo Pro 2.1.0-beta.3 admin. Deploys to GitHub Pages at `https://ffrankwang.github.io/`.

## Code change rules

**CRITICAL: When you modify any workflow, directory structure, command, or configuration that is documented in CLAUDE.md or README.md, you MUST update those files in the same commit.** Do not wait for the user to remind you. This is mandatory — check both files after every code change.

Additional rules for this repository:

- Hexo Pro is pinned to the exact npm version `2.1.0-beta.3` in `package.json` (locked by `package-lock.json`). Do not edit `node_modules/hexo-pro`; custom behavior lives in `lib/studio/`, `admin/studio/` and `scripts/studio-*.js`.
- Never commit secrets: `sync_config.json`, `.hexo-pro/` runtime sync state, `.studio-backups/`, `.env*` must stay local. Only `.hexo-pro/document-identities.json` is intentionally tracked.
- The web-optimized gallery images under `source/img/gallery/thumb/` and `source/img/gallery/display/` are tracked in Git on purpose. Do not add them back to `.gitignore`; fresh clones need them for local preview.
- Photo originals in `gallery-photos/` and `moments-photos/` are local-only and ignored.
- `npm run gallery` was removed. Use the Studio website admin or the `/studio/api/*` endpoints instead of reintroducing the legacy auto-running `scripts/generate-gallery.js`.

## Commands

```bash
npm ci
npx hexo server                    # default http://localhost:4001 (ip 0.0.0.0 and port 4001 set in _config.yml)
npx hexo generate                  # build public/
npx hexo clean                     # clears db.json and public/ (2.1 beta fixes this)
npx hexo deploy --generate         # build and deploy to GitHub Pages
npx hexo new post "post-title"
npx hexo new draft "draft-title"
npx hexo new page "page-name"
```

Local management pages while `hexo server` is running:

- `/pro/` — Hexo Pro: posts, pages, categories, image library, sync, deploy pages.
- `/pro/studio/gallery` — Studio gallery management.
- `/pro/studio/moments` — Studio moments management.

The local preview also runs as the user-level systemd service `hexo-blog.service` (`~/.config/systemd/user/hexo-blog.service`, listening on `0.0.0.0:4001`, auto-started with WSL because systemd and user linger are enabled). Binding IPv4 explicitly is required: Node's default listen binds IPv6 only here, which breaks Windows-side `localhost:4001` forwarding. Manage it with `systemctl --user status|restart hexo-blog.service` and `journalctl --user -u hexo-blog.service -f`.

Studio shares Hexo Pro's local login (JWT token in localStorage as `hexoProToken`). The API lives under `/studio/api/*` and requires that token.

## Architecture

### Content and themes

- `source/_posts/` — Markdown posts with YAML front matter (`title`, `date`, `tags`, `categories`). Tags remain in old front matter but are no longer shown; the tags menu/generator is disabled.
- `source/_data/gallery.yml` — gallery categories and photos (source of truth).
- `source/_data/moments.yml` — short notes (`version`, `items`).
- `source/gallery/index.md` — contains only `{% gallery_timeline %}` plus front matter.
- `source/moments/index.md` — contains only `{% moments_timeline %}` plus front matter.
- `source/css/gallery.css`, `source/css/moments.css`; `source/js/gallery.js`, `source/js/moments.js` — public page styles/scripts.
- `source/img/gallery/{thumb,display}/<id>.jpg` — Git-tracked web images (500px thumb, up to 1920px display).
- `source/img/moments/<id>.jpg` — Git-tracked web images for moments.
- `gallery-photos/` and `moments-photos/` — local-only original uploads (ignored).
- `scripts/studio-content.js` registers the `gallery_timeline` and `moments_timeline` tag plugins.
- `scripts/studio-data.js` generates `studio/data/gallery.json` and `studio/data/moments.html` during `hexo generate` for the static site.
- `lib/studio/render.js` builds the server-rendered gallery/moments markup and public JSON.
- The active Fluid theme comes from the npm package `hexo-theme-fluid`. Unused legacy themes and unreferenced legacy images were removed during repository size cleanup.

### Studio backend and admin

- `lib/studio/store.js` — YAML-backed store for gallery/photos/categories/moments, image processing with sharp, local backups under `.studio-backups/`.
- `lib/studio/server.js` — Express middleware mounted with filter priority 1. Serves `/studio/api/*`, `/studio/data/gallery.json` and `/studio/data/moments.html`, the `/pro/studio/*` single-page admin, and injects `admin/studio/bridge.js` into Hexo Pro's `/pro` HTML.
- `admin/studio/` — container-agnostic plain JS/CSS admin UI (gallery, moments) and the bridge that adds Studio links to Hexo Pro.
- In local `hexo server`, the web images under `/img/gallery/**` and `/img/moments/**` are served straight from `source/` to avoid waiting for the file watcher after an upload.
- The public gallery JS fetches `/studio/data/gallery.json` with `cache: no-store`; the moments JS fetches `/studio/data/moments.html` and replaces the server-rendered fragment. This makes admin changes visible after a page refresh without restarting `hexo server`. On GitHub Pages the same files come from the static generator output.
- Photo records: `id`, `date` (`YYYY-MM-DDTHH:mm:ss`), `order` (per month, index asc), `categories` (array), optional `caption`, `alt`, width/height, `deletedAt`. Photo file paths are derived from the id (`thumb/<id>.jpg`, `display/<id>.jpg`).
- Soft delete sets `deletedAt`; `POST .../restore`; `DELETE .../permanent` removes files. Deleting a category removes its id from photos but never deletes photos.
- Moment records: `id`, `date`, `content`, `images` (array of `/img/moments/<id>.jpg`), optional `deletedAt`.

### Publishing

- The Studio top button calls `POST /studio/api/publish`. It runs `git add -A`, commits with a timestamped message, runs `git push origin HEAD` (non-force), then `npx hexo deploy --generate` to publish the generated site to the Pages repository.
- If source push succeeds but Pages deploy fails, the API reports both states; local changes remain committed. Preview steps are also backed by `.studio-backups/` and `.hexo-pro/cloud-sync/` (if using Hexo Pro's sync page).
- GitHub authentication uses HTTPS with a Personal Access Token stored in Windows Credential Manager via `/home/frank/bin/git-credential-wsl-gcm` (`git config --global credential.helper /home/frank/bin/git-credential-wsl-gcm`). Studio runs `git push` non-interactively (`GIT_TERMINAL_PROMPT=0`), so a configured credential helper is required. Direct access to `github.com` is unreliable on this network; git is configured to use the Windows-side Clash Verge/mihomo proxy, reachable from WSL at `127.0.0.1:7897` (`git config --global http.https://github.com/.proxy http://127.0.0.1:7897`). Never store tokens or private keys in tracked files.

### Configuration

- `_config.yml` — Hexo core config (site metadata, URL, deploy settings). **Contains deployment settings — do not commit tokens or passwords.**
- `_config.fluid.yml` — Fluid 1.9.9 theme config (988 lines): menu (`首页 / 归档 / 相册 / 分类 / 片刻 / 关于`), dark mode, code highlighting, favicon, `custom_css: /css/custom.css`, etc. `tag.enable` is `false`; do not re-enable it or the old `/tags/` page will return.

## Content workflows

### Gallery upload

1. Login to `/pro/` (Hexo Pro) or open `/pro/studio/gallery`.
2. Select an optional category in the left sidebar (so new uploads land in it), then drop files onto the upload zone or click 选择照片.
3. Server saves the original to `gallery-photos/<id>.<ext>` (local-only), generates `source/img/gallery/thumb/<id>.jpg` and `display/<id>.jpg`, and adds a record to `gallery.yml`.
4. Edit caption/alt/categories from a photo card; drag cards within a month section (only when filter = 全部照片) to reorder.
5. Click 发布到 GitHub to commit/push source and deploy Pages. A fresh clone shows gallery images because the web derivatives and `gallery.yml` are tracked.

### Moments

1. Open `/pro/studio/moments`, click 写一条片刻.
2. Fill text, optional date, optional up to 9 images, save.
3. It appears at `/moments/` after a public page refresh (dev data endpoints), and in the static build.
4. Soft-delete goes to 回收站; recover or permanently delete there.

## Post front matter / content model

```yaml
---
title: post-title
date: 2016-02-10 08:26:03
tags: tag1
categories: 技术
---
```

`post_asset_folder: true` means each post can have an associated asset directory. Tags are kept in historical files but are not rendered in the navigation or pages.

## Notes

- `npx hexo clean` deletes `db.json` and `public/` with beta.3; if admin changes are unexpectedly not reflected in HTML, stop the server, run `npx hexo clean`, then start the server. The public data endpoints already update dynamically, so this is rarely needed.
- Edit Fluid through `_config.fluid.yml` and custom CSS/JS; do not re-add unused theme directories or vendor tarballs to the repository.
- `docs/requirements/2026-12-17-blog-admin-gallery.md` is the confirmed requirements doc (v1.0). `docs/design/` holds the approved static design references.
