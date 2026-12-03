---
name: picgo-media
description: "Prepare media locally with FFmpeg, including a short before-and-after video and cover from two screenshots. Use when the user asks to compare two images, prepare a project demo, or turn screenshots into a short clip."
metadata:
  version: "1.0.0"
---

# PicGo Media

## Make a before-and-after comparison

1. Identify the two PNG or JPEG screenshots and their order. Use the current project directory and the two files the user selected.
2. Check `node --version` and `ffmpeg -version`. Use Node.js 18 or newer and FFmpeg with the `libx264` encoder. If either is missing, show the user how to install it for their operating system. [FFmpeg downloads](https://ffmpeg.org/download.html)
3. From the project directory run the bundled script. Resolve the script path relative to this skill. The screenshot arguments are relative to the project.

```sh
node /path/to/picgo-media/scripts/comparison.mjs "before.png" "after.png"
```

The script creates `comparison/comparison.md`, `comparison/comparison.mp4`, and `comparison/cover.png`. For a second version pass a new folder name as the third argument, for example `comparison-v2`.

Open the video and cover if the environment supports it. Tell the user where the three files are. If a screenshot is missing or outside the project, point to that file and ask which project file should replace it.

## Choose the next action by what the user asks for

- “Make a before-and-after video from these screenshots” → produce the local files above.
- “Give me a public link to the cover” → use the `picgo-upload` skill for the generated cover.
- “Show me a preview of the page” → open the local Markdown and linked media. Use PicGo's page preview when available.
- “Publish the notes and video as a page” → use the page-publishing command or skill when available. Follow its preview and explicit publication steps. Keep the local files ready if page publishing is unavailable.

Media processing runs on the user's machine and requires no PicGo Cloud account. Uploading or publishing requires its own user intent.
