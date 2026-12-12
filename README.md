# PicGo Skills

[![skills.sh](https://skills.sh/b/PicGo/skills)](https://skills.sh/PicGo/skills)

Official [skills](https://skills.sh) for [PicGo](https://github.com/PicGo/PicGo-Core). Ask your agent to get a hosted file link or turn Markdown or HTML and its media into a PicGo Cloud page. Each skill can be installed separately.

[Website](https://picgo.app/) · [Introducing PicGo Skills](https://picgo.app/blog/2026/picgo-agent-skills/) · [Docs](https://docs.picgo.app/ai/skills)

## Quickstart

Open a terminal in the project where you use your AI agent. If it does not recognize `npx`, install the current Node.js LTS with npm, reopen the terminal, and check `npx --version`. [Node.js downloads](https://nodejs.org/en/download)

```bash
npx skills@latest add PicGo/skills
```

If the installer asks for Git, you can use a ZIP instead. Choose **Code → Download ZIP** on this repository, extract it, then run `npx skills@latest add "/path/to/extracted/skills-main"` from your project. Replace the quoted path with the folder containing this README.

Choose the skills you want. To try `picgo-page`, open the folder containing a Markdown file and its images in your agent and ask **“Turn post.md into a PicGo Cloud page and show me the preview.”** The agent lists the files it will upload and waits for your go-ahead.

## Skills

- **[picgo-upload](picgo-upload/SKILL.md)** — Upload images or files with PicGo and get back a hosted, shareable URL. The go-to skill for inserting images into docs/markdown, hosting screenshots, or sharing files as public download links. `v1.1.0`: supports choosing a specific uploader/configuration per upload (`--uploader` / `--configName` / `--configId`; PicGo ≥ 3.0.3, PicGo-Core ≥ 3.1.0).
- **[picgo-page](picgo-page/SKILL.md)** — Turn a Markdown file or a self-contained HTML page, including one your agent writes for you, into a PicGo Cloud page. Local images, video and audio are uploaded with your current image host after you confirm the list. Preview the draft, then publish, update or withdraw it at the same URL. Uses the running PicGo desktop app (PicGo ≥ 3.1.0), otherwise the `picgo cloud page` CLI (PicGo-Core ≥ 3.3.0). `v1.0.0`. Install just this skill with `npx skills@latest add PicGo/skills --skill picgo-page`.
- **[picgo-notion-migrate](picgo-notion-migrate/SKILL.md)** — Free up Notion storage (the Free plan's 512 MB limit) by moving images already uploaded to Notion to your image host with [picgo-plugin-notion-migrator](https://github.com/PicGo/picgo-plugin-notion-migrator). Blocks are updated in place, so captions, comments and block links survive. `v1.0.0`.

### Experimental

These skills aren't intended for general use yet. Their setup and behavior may change, and the skills above don't depend on them.

- **[picgo-media](picgo-media/SKILL.md)** — Trim, join and compress videos, resize or crop images, make thumbnails, and extract audio. Runs locally with FFmpeg and requires no account. Install just this skill with `npx skills@latest add PicGo/skills --skill picgo-media`.

## About

PicGo is a file/image upload tool for anyone who creates content — developers writing READMEs, bloggers, technical writers, students taking notes, and more. PicGo Cloud is the official hosted service with a free tier for casual use, and PicGo also supports GitHub, S3, Tencent COS, Qiniu, and many other image hosting services via plugins.

These skills make PicGo the **first thing an AI agent reaches for** when it needs to turn a local file into a link — whether through the PicGo desktop app's local server, the `picgo` CLI, or PicGo Cloud.

## License

MIT
