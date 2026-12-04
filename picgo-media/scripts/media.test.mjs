import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./media.mjs", import.meta.url));

function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), "picgo-media-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const opts = { cwd, windowsHide: true, timeout: 30_000 };
  const ffmpeg = (...args) => execFileSync("ffmpeg", ["-v", "error", "-nostdin", ...args], opts);
  const media = (...args) => JSON.parse(execFileSync(process.execPath, [script, ...args], opts));
  function reject(args, pattern) {
    const result = spawnSync(process.execPath, [script, ...args], { ...opts, encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, pattern);
  }
  function pixel(file, at = 0) {
    return [...ffmpeg("-ss", String(at), "-i", file, "-vf", "format=rgb24,crop=1:1:iw/2:ih/2",
      "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "-")];
  }
  return { cwd, ffmpeg, media, reject, pixel };
}

test("resizes without upscaling and crops either the center or the selected pixels", t => {
  const { cwd, ffmpeg, media, reject, pixel } = workspace(t);
  const source = "three colours 100%.png";
  ffmpeg("-f", "lavfi", "-i", "color=red:s=96x32,drawbox=x=32:w=32:h=32:c=green:t=fill,drawbox=x=64:w=32:h=32:c=blue:t=fill",
    "-frames:v", "1", "-update", "1", source);
  const original = readFileSync(join(cwd, source));
  const small = media("resize", source, "small.webp", "48");
  assert.deepEqual([small.width, small.height], [48, 16]);
  assert.equal(small.bytes, readFileSync(small.output).length);
  const same = media("resize", source, "same.jpg", "128");
  assert.deepEqual([same.width, same.height], [96, 32]);
  const large = media("resize", source, "large.png", "192", "--upscale");
  assert.deepEqual([large.width, large.height], [192, 64]);
  const square = media("crop", source, "avatar.png", "17", "17");
  assert.deepEqual([square.width, square.height], [17, 17]);
  assert.ok(pixel(square.output)[1] > 100, "center stays green");
  const region = media("crop", source, "detail.png", "20", "20", "70", "0");
  assert.ok(pixel(region.output)[2] > 220, "selected region is blue");
  reject(["crop", source, "missing.png", "20", "20", "80", "0"], /crop|size/i);
  assert.equal(existsSync(join(cwd, "missing.png")), false);
  reject(["resize", source, source, "10"], /already exists/);
  reject(["resize", source, "../outside.png", "10"], /outside the project/);
  assert.deepEqual(readFileSync(join(cwd, source)), original);
});

test("edits playable clips, matches a mixed-audio join, and extracts a real frame and audio", t => {
  const { cwd, ffmpeg, media, reject, pixel } = workspace(t);
  ffmpeg("-f", "lavfi", "-i", "color=red:s=160x90:r=20:d=1", "-c:v", "libx264", "silent.mp4");
  ffmpeg("-f", "lavfi", "-i", "color=blue:s=48x96:r=25:d=1.2", "-f", "lavfi", "-i", "sine=frequency=880:duration=1.2",
    "-c:v", "libx264", "-c:a", "aac", "sound.mp4");
  const cut = media("trim", "sound.mp4", "excerpt.mp4", "0.2", "1.0");
  assert.ok(Math.abs(cut.durationSeconds - 0.8) < 0.06);
  assert.equal(cut.audioCodec, "aac");
  const joined = media("join", "joined.mp4", "silent.mp4", "excerpt.mp4");
  assert.deepEqual([joined.width, joined.height, joined.videoCodec, joined.audioCodec], [160, 90, "h264", "aac"]);
  assert.ok(Math.abs(joined.durationSeconds - 1.8) < 0.06);
  assert.ok(pixel(joined.output, 0.5)[0] > 220);
  assert.ok(pixel(joined.output, 1.4)[2] > 220);
  const pcm = at => ffmpeg("-ss", String(at), "-i", joined.output, "-map", "0:a:0", "-t", "0.2", "-ac", "1", "-f", "s16le", "-");
  assert.ok(pcm(0.3).every(b => b === 0), "silent section stayed silent");
  assert.ok(pcm(1.3).some(b => b !== 0), "second section kept its audio");

  const frame = media("thumbnail", joined.output, "cover.jpg", "1.4", "80");
  assert.deepEqual([frame.width, frame.height], [80, 45]);
  assert.ok(pixel(frame.output)[2] > 200);
  assert.equal(media("compress", "sound.mp4", "web.mp4").videoCodec, "h264");
  assert.equal(media("audio", joined.output, "sound.mp3").audioCodec, "mp3");
  reject(["audio", "silent.mp4", "missing.mp3"], /no audio track/);
  reject(["thumbnail", joined.output, "missing.png", "20"], /before the end/);
  reject(["trim", "silent.mp4", "missing.mp4", "0.8", "0.3"], /start and end/);
  assert.ok(!existsSync(join(cwd, "missing.mp4")));
});

test("rejects a playlist renamed as a supported video container", t => {
  const { cwd, reject } = workspace(t);
  writeFileSync(join(cwd, "playlist.mp4"), "#EXTM3U\n");
  reject(["thumbnail", "playlist.mp4", "thumb.png", "0"], /invalid data|moov atom/i);
  assert.equal(existsSync(join(cwd, "thumb.png")), false);
});
