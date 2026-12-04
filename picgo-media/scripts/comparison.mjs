import { execFileSync } from "node:child_process";
import { mkdir, open, realpath, rmdir, rm, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

const ffmpegOptions = { windowsHide: true, timeout: 120_000, encoding: "utf8" };
const outputNames = ["comparison.mp4", "cover.png", "comparison.md"];
const markdown = [
  "# Before and after",
  "",
  "![Before and after screenshots side by side](./cover.png)",
  "",
  "[Play the four-second comparison](./comparison.mp4)",
  "",
].join("\n");

function runFfmpeg(args) {
  return execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", ...args], ffmpegOptions);
}

async function readScreenshot(root, input) {
  if (isAbsolute(input)) throw new Error(`Use a project-relative path for "${input}".`);
  const path = await realpath(resolve(root, input)).catch((error) => {
    if (error.code === "ENOENT") throw new Error(`Could not find screenshot "${input}".`);
    throw error;
  });
  const local = relative(root, path);
  if (!local || isAbsolute(local) || local === ".." || local.startsWith(`..${sep}`)) {
    throw new Error(`Screenshot "${input}" is outside the project.`);
  }
  if (!(await stat(path)).isFile()) throw new Error(`Screenshot "${input}" must be a file.`);
  const handle = await open(path, "r");
  try {
    const signature = Buffer.alloc(8);
    await handle.read(signature);
    if (signature.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { path, codec: "png" };
    if (signature[0] === 255 && signature[1] === 216 && signature[2] === 255) return { path, codec: "mjpeg" };
    throw new Error(`Screenshot "${input}" must be a PNG or JPEG.`);
  } finally {
    await handle.close();
  }
}

function inputArgs({ path, codec }, loop = false) {
  return [
    "-f", "image2", "-pattern_type", "none", "-protocol_whitelist", "file",
    "-c:v", codec, "-framerate", "24", ...(loop ? ["-loop", "1"] : []), "-i", path,
  ];
}

function fit(width, height) {
  return `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}

async function main() {
  const [before, after, folder = "comparison", ...more] = process.argv.slice(2);
  if (!before || !after || more.length || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(folder)) {
    throw new Error("Usage: node comparison.mjs <before.png> <after.png> [new-output-folder]");
  }

  try {
    runFfmpeg(["-version"]);
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("FFmpeg is missing. Install it and put ffmpeg on PATH.");
    throw error;
  }

  const root = await realpath(process.cwd());
  const shots = await Promise.all([readScreenshot(root, before), readScreenshot(root, after)]);
  const output = join(root, folder);
  await mkdir(output).catch((error) => {
    if (error.code === "EEXIST") throw new Error(`Output folder "${folder}" already exists. Choose a new folder name.`);
    throw error;
  });
  const [video, cover, source] = outputNames.map((name) => join(output, name));
  try {
    const fitVideo = fit(1280, 720);
    runFfmpeg([
      "-n", ...shots.flatMap((shot) => inputArgs(shot, true)), "-filter_complex_threads", "1",
      "-filter_complex", `[0:v]${fitVideo},format=yuv444p[l];[1:v]${fitVideo},format=yuv444p[r];[l][r]xfade=transition=fade:duration=0.4:offset=1.8[v]`,
      "-map", "[v]", "-t", "4", "-an", "-c:v", "libx264", "-threads", "2", "-pix_fmt", "yuv420p",
      "-preset", "fast", "-crf", "21", "-movflags", "+faststart", "-map_metadata", "-1", video,
    ]);
    const fitCover = fit(640, 720);
    runFfmpeg([
      "-n", ...shots.flatMap((shot) => inputArgs(shot)), "-filter_complex_threads", "1",
      "-filter_complex", `[0:v]${fitCover}[l];[1:v]${fitCover}[r];[l][r]hstack[v]`,
      "-map", "[v]", "-frames:v", "1", "-update", "1", "-map_metadata", "-1", cover,
    ]);
    await writeFile(source, markdown, { flag: "wx" });
  } catch (error) {
    await Promise.allSettled([video, cover, source].map((file) => rm(file, { force: true })));
    await rmdir(output).catch(() => {});
    throw error;
  }

  process.stdout.write(JSON.stringify({ markdown: source, video, cover }) + "\n");
}

main().catch((error) => {
  process.stderr.write((error.stderr?.trim() || error.message) + "\n");
  process.exitCode = 1;
});
