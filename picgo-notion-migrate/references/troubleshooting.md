# Troubleshooting picgo-plugin-notion-migrator

Read the newest report in `~/.picgo/notion-migrator/reports/` first: every failed item has a `stage` (`refresh`, `download`, `upload`, `patch`) and an `error`. The journal is `~/.picgo/notion-migrator/journal.jsonl`; don't edit or delete it, it's what makes re-runs resume. If the user runs PicGo with a custom config path (`picgo -c <file>`), these live next to that config instead.

## The scan finds nothing, or too little

- **The token can't see the pages.** An internal connection only sees pages shared with it under **Content access** (or **•••** → **Connections** on the page). A personal access token sees what the user sees. Run `picgo notion config --check`, then scan a page you know has uploaded images with `--page <url>`.
- **Without `--page`, the scan starts from Notion search, which doesn't guarantee every page.** Add the missing parent pages with `--page` or `picgo notion config set --pages`.
- **The images are already links.** Only images uploaded to Notion are listed; embedded links are skipped because they use no storage.

## Errors by stage

| Error | Meaning | What to do |
| --- | --- | --- |
| `401 unauthorized` | Token invalid, expired or revoked | Have the user create a new one and store it again (interactive prompt or `--token-file`) |
| `403 restricted_resource` on `patch` | The token can read but not update content | Give the connection the update content capability, then re-run; uploads are reused |
| `404 object_not_found` | Page not shared with the connection, or deleted | Share it, or ignore if it was deleted |
| `429` / `rate_limited` | Notion's API limit (~3 requests per second) | The plugin waits and retries; re-run if it gave up |
| `upload` failures | The image host rejected the file: login expired, quota full, file too large, upload rate limit | Fix it in PicGo (`picgo cloud auth status`, the host's console), then re-run |
| `patch` with `Invalid URL ... for blockType image` | Notion rejected the uploaded link | Usually an `.avif` link (a PicGo plugin converted the file) or a URL over 2000 characters; turn off the conversion and re-run |
| `download` failures | Notion's file link expired or the file is gone | Re-run; each attempt fetches a fresh link |

## The image doesn't display in Notion after migrating

- Open the new URL in a private browser window. If it needs a login, the host is private: switch to a host that serves public links.
- If it opens in the browser but not in Notion, the host is blocking hotlinks. Notion loads linked images through its own proxy, so referer whitelists can refuse it; allow empty or any referer for that bucket or domain.
- To undo one image, open the page history in Notion (**•••** → **Page history**) and restore the earlier version, or replace the image manually.

## Storage didn't go down

Notion recalculates usage once a day; check **Settings → Usage** the next day. A file used in several blocks counts once and is freed only when every block using it has been migrated. Files that are not images (PDFs, videos, attachments) aren't migrated yet.
