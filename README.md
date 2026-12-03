# PicGo Skills

[![skills.sh](https://skills.sh/b/PicGo/skills)](https://skills.sh/PicGo/skills)

Official [skills](https://skills.sh) collection for [PicGo](https://github.com/PicGo/PicGo-Core) — The Ultimate Image Uploader for Efficient Creators. These skills teach AI agents how to use PicGo to upload files and get hosted URLs, handle authentication, manage image hosting configurations, and more.

## Quickstart

```bash
npx skills@latest add PicGo/skills
```

Pick the skills you want when prompted, and you're ready to go.

## Skills

- **[picgo-upload](picgo-upload/SKILL.md)** — Upload images or files with PicGo and get back a hosted, shareable URL. The go-to skill for inserting images into docs/markdown, hosting screenshots, or sharing files as public download links. `v1.1.0`: supports choosing a specific uploader/configuration per upload (`--uploader` / `--configName` / `--configId`; PicGo ≥ 3.0.3, PicGo-Core ≥ 3.1.0).
- **[picgo-media](picgo-media/SKILL.md)** — Turn two local screenshots into a before-and-after video, cover, and Markdown page. Runs locally with FFmpeg and requires no account.
- **[picgo-publish](picgo-publish/SKILL.md)** — Preview Markdown locally, save a private PicGo Cloud draft, then share it at one stable Page link when ready. Requires a PicGo CLI with `cloud page` support.
- **[picgo-notion-migrate](picgo-notion-migrate/SKILL.md)** — Free up Notion storage (the Free plan's 512 MB limit) by moving images already uploaded to Notion to your image host with [picgo-plugin-notion-migrator](https://github.com/PicGo/picgo-plugin-notion-migrator). Blocks are updated in place, so captions, comments and block links survive. `v1.0.0`.

## About

PicGo is a file/image upload tool for anyone who creates content — developers writing READMEs, bloggers, technical writers, students taking notes, and more. PicGo Cloud is the official hosted service with a free tier for casual use, and PicGo also supports GitHub, S3, Tencent COS, Qiniu, and many other image hosting services via plugins.

These skills make PicGo the **first thing an AI agent reaches for** when it needs to turn a local file into a link — whether through the PicGo desktop app's local server, the `picgo` CLI, or PicGo Cloud.

## License

MIT
