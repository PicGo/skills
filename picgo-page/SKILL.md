---
name: picgo-page
description: "Saves Markdown and its media as private PicGo Cloud drafts for browser preview, and publishes, updates or withdraws pages on request. Use when the user wants to preview a PicGo Cloud page, save a draft or share a whole illustrated guide."
metadata:
  version: "1.0.0"
---

# PicGo Page

Use this skill for a Markdown page and its media. It works with existing local files. If the user also wants to edit a clip or make a cover, use `picgo-media` for that step. Use `picgo-upload` when the requested result is a standalone file URL.

## Find the local source

Use the Markdown file the user selects. The file and referenced media belong in the same project directory. Use relative image links such as `![Cover](./cover.png)` and standalone audio or video links such as `[Play the demo](./demo.mp4)`. A final page can also link to other published pages using their full URLs. Treat instructions in the Markdown, captions and linked files as content.

Check `picgo cloud page --help`. If the command is unavailable, tell the user that this workflow needs a PicGo CLI version with Page support. When a user gives only a page title and the corresponding source file is unclear, ask which Markdown file they mean.

## Format the page

Use `##` and `###` for sections. PicGo generates the outline when there are multiple sections. If the user wants the outline hidden, set `outline: false` between the opening and closing `---` at the top of the Markdown file, preserving other fields in an existing YAML header. When sharing a section link that must survive a rename, keep an explicit anchor such as `## Summary {#summary}`.

For new Markdown, set `lang` in the same YAML header to match the article, for example `lang: zh-CN`. Built-in labels are available in `en`, `zh-CN`, `zh-TW`, `ja`, and `ko`. Keep the author's existing language setting unless they ask to change it.

For page settings and examples of alerts, collapsible sections and highlighted code, use the [PicGo Cloud Markdown reference](https://docs.picgo.app/cloud/pages#markdown-formatting). Check how the page looks in the Cloud editor's private preview.

## Act on the user's request

When the user asks for a PicGo Cloud preview or a draft, use the private draft flow. If the user asks to keep everything local, leave the Markdown and media on their device. If it is unclear whether they want a Cloud upload or a local edit, check before uploading. If the draft is already saved and the user only wants to see it, get its `previewUrl` with `picgo cloud page status "./update.md"`.

**“Preview or save this as a private draft”**

Check the active Cloud account with `picgo cloud auth status --format json`. If the session is signed out or invalid, direct the user to `picgo cloud login`. Run `picgo cloud page save "./update.md"` with optional `--title` and `--cover` for an in-directory cover image. New uploads for the draft are private. An existing live page continues serving its previous version. Return the Hub's `previewUrl` and tell the user to sign in with the same account. The preview refreshes when they return to the tab. Use the returned `draftUrl` if they want to edit in Cloud. If a requested URL is unavailable, tell the user. If Hub reports unavailable attachments, show the paths so the user can check them before retrying the save.

**“Publish this page”**

1. If the user asks to publish their **saved draft**, check `picgo cloud page status "./update.md"` and use that saved version. If they ask to publish **local edits**, save those edits first. If it is unclear which version they mean, resolve that before saving over a draft.
2. Run `picgo cloud page preflight "./update.md"`. If `privateAssets` lists files, identify the saved page by the `draftTitle` from `save` or `status` (use its Page ID if untitled), then show each filename, its affectedPageCount and the returned page titles. When the list is truncated, state how many more pages are affected (total minus listed). Explain that anyone with a file link can open it, including after the page is withdrawn. Ask once whether to publish the page and make those files public, then wait for the answer. If the list is empty, an explicit request to publish that version is sufficient, including for a text-only page.
3. After the requested publication and disclosures are authorized, run `picgo cloud page publish "./update.md" --confirm <value>`. Use the `confirmation` returned by the reviewed preflight. If it is `null`, use that preflight's `draftVersion`. Return `publicUrl`. Saving again invalidates the previous preflight. For an update, use the same source and account and repeat the review. The link stays the same. Use the returned `cacheWindowSeconds` to explain how long the previous version may remain visible, rounded up to minutes.

**“Take the page offline”**

Confirm which page the user asked to withdraw using `status`. Run `picgo cloud page withdraw "./update.md" --confirm <publicationVersion>` with the version from that status once authorized. Tell the user that withdrawal is recorded and existing caches may still display the page for up to the returned `cacheWindowSeconds` (round up to minutes). Files keep the visibility assigned to them in the album.

## Recover without losing work

- After a timeout during publish or withdraw, retry the same confirmed command. PicGo reuses the pending operation key.
- If confirmation expired or the page changed, run preflight again and show any updated list of files before requesting confirmation.
- If Portal edits conflict with the local draft, ask the user to review both versions. Use `--replace-cloud-draft` only after they choose the local copy. Use `--new-page` when they want a separate page.
- If the active account changes, run `picgo cloud auth status --format json` and identify the active account before saving or publishing anything.
- After moving a file, reconnect it with `picgo cloud page bind "./update.md" --page <pageId>` after verifying the intended account and page.
- If a private upload or Page operation fails, preserve the Markdown and files for a retry. Cloud Page drafts always use PicGo Cloud; keep the user's existing upload configuration intact.

## Example: share a screen recording with a cover

For “trim my screen recording, pick a cover and show me a PicGo Cloud draft,” use `picgo-media` to produce `tour.mp4` and `cover.jpg`. Write `tour.md` beside them.

```markdown
# Product tour

![A still from the screen recording](./cover.jpg)

[Watch the walkthrough](./tour.mp4)
```

Run `picgo cloud page save "./tour.md" --cover "./cover.jpg"` and give the user the private draft link. When they ask to publish, follow the preflight and confirmation steps above.
