import { execFileSync } from "node:child_process";
import { constants, statSync } from "node:fs";
import { copyFile, mkdtemp, realpath, rm, rmdir } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

const usage = `Usage: node media.mjs <operation> ...
  trim INPUT OUTPUT.mp4 START_SECONDS END_SECONDS
  join OUTPUT.mp4 CLIP1 CLIP2 [CLIP...]
  compress INPUT OUTPUT.mp4
  resize IMAGE OUTPUT LONGEST_EDGE [--upscale]
  crop IMAGE OUTPUT WIDTH HEIGHT [LEFT TOP]
  thumbnail VIDEO OUTPUT AT_SECONDS [MAX_EDGE]
  audio INPUT OUTPUT.mp3`;

const imageTypes = [".png", ".jpg", ".jpeg", ".webp"];
const videoTypes = [".mp4", ".m4v", ".mov", ".mkv", ".webm"];
const audioTypes = [...videoTypes, ".m4a", ".mp3", ".wav", ".flac", ".ogg"];
const imageOps = ["resize", "crop", "thumbnail"];
const argCounts = { trim: [4], compress: [2], resize: [3, 4], crop: [4, 6], thumbnail: [3, 4], audio: [2] };

function run(tool, args) {
  try {
    return execFileSync(tool, args, { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`Cannot find ${tool}. The FFmpeg package provides both ffmpeg and ffprobe. Check that both run in this terminal, then retry the edit.`);
    throw new Error(error.stderr?.trim() || error.message);
  }
}

function inputArgs(file) {
  const ext = extname(file).toLowerCase();
  if (imageTypes.includes(ext)) return ["-protocol_whitelist", "file", "-f", "image2", "-pattern_type", "none", "-i", file];
  // Select the standalone container before either tool opens the file.
  const format = { ".mp4": "mov", ".m4v": "mov", ".mov": "mov", ".m4a": "mov",
    ".mkv": "matroska", ".webm": "matroska", ".mp3": "mp3", ".wav": "wav", ".flac": "flac", ".ogg": "ogg" }[ext];
  if (!format) throw new Error(`Unsupported media extension: ${ext}`);
  return ["-protocol_whitelist", "file", "-f", format, ...(format === "mov" ? ["-enable_drefs", "0"] : []), "-i", file];
}

function probe(file) {
  const info = statSync(file);
  if (!info.isFile()) throw new Error(`Expected a local file: ${file}`);
  const data = JSON.parse(run("ffprobe", ["-v", "error", ...inputArgs(file), "-show_streams", "-show_format", "-of", "json"]));
  const video = data.streams.find(s => s.codec_type === "video" && !s.disposition?.attached_pic);
  const audio = data.streams.find(s => s.codec_type === "audio");
  const duration = Number(video?.duration ?? data.format.duration);
  return { file, video, audio, duration, fileDuration: Number(data.format.duration), bytes: info.size };
}

function seconds(text) {
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text) || !Number.isFinite(Number(text))) {
    throw new Error("Use a non-negative time in seconds, such as 12.5.");
  }
  return Number(text);
}

function pixels(text, minimum = 1) {
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) < minimum) {
    throw new Error(`Use a whole number of pixels of at least ${minimum}.`);
  }
  return Number(text);
}

function withinProject(root, path) {
  const local = relative(root, path);
  if (!local || local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local)) {
    throw new Error(`File is outside the project: ${path}`);
  }
  return path;
}

function extension(file, allowed) {
  const ext = extname(file).toLowerCase();
  if (!allowed.includes(ext)) throw new Error(`Expected ${allowed.join(", ")}: ${file}`);
  return ext;
}

function fit(edge, upscale = false) {
  const box = upscale ? `${edge}:${edge}` : `'min(iw,${edge})':'min(ih,${edge})'`;
  return `scale=${box}:force_original_aspect_ratio=decrease,setsar=1`;
}

// Normalize display pixels before concatenation or web playback, including anamorphic footage.
const squarePixels = "scale=w='max(2,round(iw*if(gt(sar,0),sar,1)/2)*2)':h='max(2,round(ih/2)*2)',setsar=1";
const mp4 = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "fast", "-c:a", "aac", "-movflags", "+faststart"];

function canvas(video) {
  const [num, den] = (video.sample_aspect_ratio || "1:1").split(":").map(Number);
  const width = Math.max(2, 2 * Math.round(video.width * (num / den || 1) / 2));
  const height = Math.max(2, 2 * Math.round(video.height / 2));
  const rotation = video.side_data_list?.find(side => side.rotation !== undefined)?.rotation || 0;
  return Math.abs(rotation) % 180 === 90 ? [height, width] : [width, height];
}

function joinArgs(clips) {
  const [w, h] = canvas(clips[0].video);
  const sound = clips.some(clip => clip.audio);
  const filters = [];
  const segments = [];
  for (const [i, clip] of clips.entries()) {
    if (!(clip.duration > 0)) throw new Error(`Could not determine clip duration: ${clip.file}`);
    const fitCanvas = `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
    const timeline = `setpts=PTS-STARTPTS,fps=30:eof_action=pass,tpad=stop_mode=clone:stop=-1,trim=duration=${clip.duration}`;
    filters.push(`[${i}:${clip.video.index}]${squarePixels},${fitCanvas},format=yuv420p,${timeline}[v${i}]`);
    if (sound) {
      const source = clip.audio
        ? `[${i}:${clip.audio.index}]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad`
        : "anullsrc=r=48000:cl=stereo";
      filters.push(`${source},atrim=duration=${clip.duration},asetpts=PTS-STARTPTS[a${i}]`);
    }
    segments.push(`[v${i}]` + (sound ? `[a${i}]` : ""));
  }
  filters.push(`${segments.join("")}concat=n=${clips.length}:v=1:a=${sound ? 1 : 0}[video]${sound ? "[audio]" : ""}`);
  return [...clips.flatMap(clip => inputArgs(clip.file)), "-filter_complex", filters.join(";"),
    "-map", "[video]", ...(sound ? ["-map", "[audio]"] : []), ...mp4];
}

function transform(op, clips, params) {
  if (op === "join") return joinArgs(clips);
  const [clip] = clips;
  const input = inputArgs(clip.file);
  if (op === "audio") {
    if (!clip.audio) throw new Error("This file has no audio track.");
    return [...input, "-map", `0:${clip.audio.index}`, "-c:a", "libmp3lame", "-q:a", "2"];
  }

  const video = ["-map", `0:${clip.video.index}`];
  if (imageOps.includes(op)) {
    let filter;
    if (op === "crop") {
      const w = pixels(params[0]);
      const h = pixels(params[1]);
      if (params.length === 4) {
        const x = pixels(params[2], 0);
        const y = pixels(params[3], 0);
        // Check against the decoded (auto-rotated) frame; crop would silently clamp an offset.
        filter = `crop=w='if(lte(${x + w},iw),${w},0)':h='if(lte(${y + h},ih),${h},0)':x=${x}:y=${y}:exact=1`;
      } else {
        filter = `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}:exact=1,setsar=1`;
      }
    } else if (op === "thumbnail") {
      const at = seconds(params[0]);
      if (at >= clip.duration) throw new Error("Choose a frame before the end of the video.");
      input.unshift("-ss", String(at));
      filter = squarePixels + "," + fit(pixels(params[1] ?? "640"));
    } else {
      if (params[1] && params[1] !== "--upscale") throw new Error(usage);
      filter = fit(pixels(params[0]), params[1] === "--upscale");
    }
    return [...input, ...video, "-vf", filter, "-frames:v", "1", "-f", "image2", "-update", "1"];
  }

  const timing = [];
  if (op === "trim") {
    const [start, end] = params.map(seconds);
    if (end <= start || start >= clip.duration || end > clip.duration) {
      throw new Error("Choose a start and end within the clip, with end after start.");
    }
    input.unshift("-ss", String(start));
    timing.push("-t", String(end - start));
  }
  return [...input, ...timing, ...video, ...(clip.audio ? ["-map", `0:${clip.audio.index}`] : []),
    "-vf", squarePixels, ...mp4, "-crf", op === "compress" ? "28" : "20"];
}

async function main() {
  const [op, ...args] = process.argv.slice(2);
  if (op === "--help") return console.log(usage);
  const valid = op === "join" ? args.length >= 3 : Object.hasOwn(argCounts, op) && argCounts[op].includes(args.length);
  if (!valid) throw new Error(usage);

  const root = await realpath(process.cwd());
  const inputs = op === "join" ? args.slice(1) : [args[0]];
  const destination = op === "join" ? args[0] : args[1];
  const dir = await realpath(resolve(root, dirname(destination)));
  const output = withinProject(root, join(dir, basename(destination)));
  const ext = extension(output, imageOps.includes(op) ? imageTypes : [op === "audio" ? ".mp3" : ".mp4"]);
  const clips = [];
  for (const name of inputs) {
    const file = withinProject(root, await realpath(resolve(root, name)));
    extension(file, op === "audio" ? audioTypes : ["resize", "crop"].includes(op) ? imageTypes : videoTypes);
    const clip = probe(file);
    if (op !== "audio" && !clip.video) throw new Error(`No image or video stream: ${name}`);
    clips.push(clip);
  }

  const command = transform(op, clips, args.slice(2));
  const temp = await mkdtemp(join(dir, ".picgo-media-"));
  const encoded = join(temp, "output" + ext);
  try {
    run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-n", ...command, "-map_metadata", "-1", encoded]);
    const result = probe(encoded);
    if (!(result.bytes > 0) || !(op === "audio" ? result.audio : result.video)) throw new Error("No output media was produced.");
    await copyFile(encoded, output, constants.COPYFILE_EXCL);
    console.log(JSON.stringify({ output, bytes: result.bytes, width: result.video?.width, height: result.video?.height,
      durationSeconds: imageOps.includes(op) ? undefined : result.fileDuration, videoCodec: result.video?.codec_name, audioCodec: result.audio?.codec_name }));
  } finally {
    await rm(encoded, { force: true });
    await rmdir(temp);
  }
}

main().catch(error => {
  console.error(error.code === "EEXIST" ? "Output already exists. Choose a new filename." : error.message);
  process.exitCode = 1;
});
