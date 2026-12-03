import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./comparison.mjs", import.meta.url));
const shellOptions = { windowsHide: true, encoding: "utf8" };

function makeScreenshot(path, color, size) {
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `color=${color}:size=${size}`,
    "-frames:v", "1", "-threads", "1", "-update", "1", path,
  ], shellOptions);
}

test("creates an offline, playable comparison and refuses overwrites or files outside the project", async (t) => {
  const temp = await realpath(tmpdir());
  const parent = await mkdtemp(join(temp, "picgo-media-test-"));
  assert.equal(dirname(await realpath(parent)), temp);
  t.after(() => rm(parent, { recursive: true, force: true }));
  const project = join(parent, "project with spaces");
  await mkdir(project);
  const before = join(project, "before shot.png");
  makeScreenshot(before, "red", "400x200");
  makeScreenshot(join(project, "after shot.jpg"), "blue", "200x400");
  makeScreenshot(join(parent, "outside.png"), "black", "100x100");
  const original = await readFile(before);

  const run = (...args) => spawnSync(process.execPath, [script, ...args], { ...shellOptions, cwd: project });
  const created = run("before shot.png", "after shot.jpg");
  assert.equal(created.status, 0, created.stderr);
  const output = JSON.parse(created.stdout);
  const probe = JSON.parse(execFileSync("ffprobe", [
    "-v", "error", "-show_entries", "stream=codec_name,width,height:format=duration", "-of", "json", output.video,
  ], shellOptions));
  assert.deepEqual(probe.streams, [{ codec_name: "h264", width: 1280, height: 720 }]);
  assert.equal(Number(probe.format.duration), 4);
  assert.ok((await readFile(output.cover)).length > 0);
  assert.match(await readFile(output.markdown, "utf8"), /\[Play.*?\]\(\.\/comparison\.mp4\)/);
  assert.deepEqual(await readFile(before), original);

  const existing = run("before shot.png", "after shot.jpg");
  assert.equal(existing.status, 1);
  assert.match(existing.stderr, /already exists/);
  const outside = run("../outside.png", "after shot.jpg", "other");
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /outside the project/);
  const missing = run("missing.png", "after shot.jpg", "other");
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Could not find screenshot/);
  await writeFile(join(project, "not-an-image.png"), "not an image");
  assert.match(run("not-an-image.png", "after shot.jpg", "other").stderr, /must be a PNG or JPEG/);
});
