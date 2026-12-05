---
name: picgo-media
description: "Edits local video, images and audio with FFmpeg. Use when the user asks to trim, join or compress clips, resize or crop pictures, extract a thumbnail or audio track, or prepare media for a page."
metadata:
  version: "1.0.0"
---

# PicGo Media

Use this skill when someone wants a local edit, a smaller file for the web, or a cover image. Ask for a missing cut point or output size if it changes the requested edit. Keep originals and use a fresh output filename.

## First edit on a new computer

Keep the user's filename and requested edit throughout setup. Run `node --version`, `ffmpeg -version` and `ffprobe -version` in the shell that will run the edit. The helper needs Node.js 18+ and both FFmpeg tools. For MP4 output check that `ffmpeg -hide_banner -encoders` lists `libx264`. When ready, go straight to the requested edit.

If something is missing, explain it in one sentence and give just the step for their machine. Get permission before installing software. If an installer needs a click or administrator password, let the user complete that step.

- **Node.js** — Use the current LTS download for their OS. npm and npx are included with the Windows and macOS installers. [Node.js downloads](https://nodejs.org/en/download)
- **FFmpeg on Windows** — Run `winget install --id Gyan.FFmpeg.Essentials --exact --source winget`. If WinGet is unavailable, unpack the release essentials ZIP and add its `bin` directory to the current shell's PATH. It includes both ffmpeg and ffprobe. [Windows build](https://www.gyan.dev/ffmpeg/builds/)
- **FFmpeg on macOS** — Run `brew install ffmpeg`. If Homebrew is missing, explain that it is an additional install, use the official setup for their Mac if they agree, then continue with the same command. [Homebrew setup](https://docs.brew.sh/Installation) · [FFmpeg formula](https://formulae.brew.sh/formula/ffmpeg)
- **FFmpeg on Linux** — On Debian or Ubuntu, use `sudo apt install ffmpeg`. For other distributions, choose the matching package. [FFmpeg packages](https://ffmpeg.org/download.html)

After setup, check the tools again. If the agent still sees the old environment, open a new shell or restart the agent and resume the original request. For “keep seconds 8 through 28 of recording.mov,” run the trim recipe below, then give the user the output path and measured duration. A local edit needs no PicGo account.

## Run an edit

Run from the user's project directory. Resolve `scripts/media.mjs` relative to the installed skill; pass project file paths as separate arguments. The output directory must exist. Inputs and outputs stay within the project. On success the command prints JSON with the output path, bytes and applicable media properties.

| User request | Arguments after `node /path/to/picgo-media/scripts/media.mjs` |
| --- | --- |
| Keep 8 to 28 seconds of a screen recording | `trim "recording.mov" "clip.mp4" 8 28` |
| Join two clips in this order | `join "demo.mp4" "intro.mp4" "clip.mp4"` |
| Compress a video for the web | `compress "recording.mov" "web.mp4"` |
| Fit a screenshot within a 1600 px longest edge | `resize "screen.png" "screen-small.webp" 1600` |
| Make a centered square crop, exactly 400 × 400 | `crop "photo.jpg" "square.jpg" 400 400` |
| Keep a 400 × 200 px rectangle starting 50 px from the left and 20 px from the top | `crop "screen.png" "detail.png" 400 200 50 20` |
| Take a video frame at 3 seconds, longest edge 640 px | `thumbnail "demo.mp4" "cover.jpg" 3 640` |
| Extract the audio from a recording as MP3 | `audio "recording.mp4" "sound.mp3"` |

Use seconds (including fractions) for times. Trim takes **start and end**, measured from the original clip. MP4 edits produce H.264 with AAC when audio is present. Join uses the first clip's display size and fits later clips inside it; silent clips stay silent in a mixed sequence. Compression targets quality, so compare source and output bytes before reporting a reduction.

For still images use PNG, JPEG or WebP; the output extension selects the format. Resize preserves proportions and skips enlargement by default. Append `--upscale` when the user wants to enlarge a smaller image. Crop fills the requested dimensions and trims the center. Confirm the subject still fits the crop. For batches, use the same resize or crop command on each selected image and give each output a distinct name. For videos use MP4, MOV, M4V, MKV or WebM.

## Finish the task

Show the result path and relevant dimensions, duration or file size. If the user asks for a standalone file link, use `picgo-upload`. If they ask for a page with text and media, give the local files to `picgo-page`. Its Markdown can reference `![Cover](./cover.jpg)` and, in a separate paragraph, `[Play the demo](./demo.mp4)`. A request to edit media is complete once the local output is ready.

For a before-and-after demo from two PNG or JPEG screenshots, the optional `scripts/comparison.mjs "before.png" "after.png"` recipe produces a four-second clip, a side-by-side cover and a Markdown file under `comparison/`.

The probe/edit/check workflow and operation selection draw on [ffmpeg-skill](https://github.com/kajisho5/ffmpeg-skill) and [mediaskills](https://github.com/timelapsetech/mediaskills). The bundled Node helpers call the local [FFmpeg tools](https://ffmpeg.org/documentation.html) directly.
