import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { finished } from "node:stream/promises";
import os from "node:os";
import path from "node:path";

const suites = [
  ["resident", ["soak"], "tests/pull-e2e.mjs", "--soak"],
  ["large-source-restart", ["large"], "tests/pull-e2e.mjs", "--large"],
  [
    "large-receiver-restart",
    ["large"],
    "tests/pull-e2e.mjs",
    "--large",
    "--reverse",
    "--restart-receiver",
  ],
  ["latency", ["perf"], "tests/pull-e2e.mjs", "--perf"],
  ["login-start", ["e2e"], "tests/startup-tray.cjs"],
  ["session-lock", ["e2e"], "tests/session-start.cjs"],
  ["settings-update", ["e2e"], "tests/desktop.mjs"],
  ["paired-devices", ["e2e"], "tests/pull-e2e.mjs"],
  ["preferences", ["e2e"], "tests/settings-journeys.mjs"],
  ["tray-recovery", ["e2e"], "tests/tray.mjs"],
  ["pair-notifications", ["e2e"], "tests/pair-notifications.mjs"],
  ["transfer-recovery", ["e2e", "large"], "tests/transfer-recovery.mjs"],
  ["entry-limit", ["e2e", "large"], "tests/entry-limit.mjs"],
  ["explorer-queue", ["e2e", "large"], "tests/explorer-download.mjs"],
  ["update-rollback", ["e2e"], "tests/rollback.mjs"],
];
if (process.platform === "win32")
  suites.push(["windows-clipboard", ["e2e"], "scripts/test-osclip.mjs"]);
const group = process.argv[2] || "all";
if (group === "--list") {
  console.log(
    JSON.stringify(
      suites.map(([id, groups, file, ...args]) => ({ id, groups, file, args })),
    ),
  );
  process.exit(0);
}
const args = process.argv.slice(3);
const config =
  process.env.SYNC_VAULT_QA_PACKAGES || (group === "installed" && args[0]);
let packages;
if (config && ["all", "installed"].includes(group)) {
  packages = JSON.parse(await fs.readFile(config, "utf8"));
  for (const key of [
    "stableExe",
    "devExe",
    "legacyExe",
    "previousApp",
    "assets",
    "version",
  ])
    if (!packages[key]) throw Error("패키지 시험 설정에 필요한 값: " + key);
  suites.push(
    [
      "legacy-profile",
      ["installed"],
      "tests/pull-upgrade.mjs",
      packages.legacyExe,
    ],
    [
      "channels",
      ["installed"],
      "tests/installed-channels.mjs",
      packages.stableExe,
      packages.devExe,
    ],
    ["tray-bounds", ["installed"], "tests/native-tray.mjs", "--bounds-only"],
    ["tray-menu", ["installed"], "tests/native-tray.mjs", "--menu-callbacks"],
    [
      "signed-upgrade",
      ["installed"],
      "tests/upgrade.mjs",
      packages.previousApp,
      packages.version,
      packages.assets,
    ],
  );
  if (packages.nativeTray)
    suites.push(["tray-desktop", ["installed"], "tests/native-tray.mjs"]);
}
if (group === "installed" && !packages)
  throw Error("패키지 시험용 JSON 경로가 필요합니다. docs/e2e.md 참고");
let selected = suites.filter(
  ([id, groups]) => group === "all" || group === id || groups.includes(group),
);
// Preserve the published perf --large/--soak command lines.
if (group === "perf" && args.includes("--soak"))
  selected = suites.filter(([id]) => id === "resident");
else if (group === "perf" && args.includes("--large"))
  selected = [["large", ["perf"], "tests/pull-e2e.mjs", ...args]];
if (!selected.length)
  throw Error(
    "지원하는 시험 그룹은 all, e2e, large, perf, soak, installed입니다.",
  );
const base = path.resolve(
  process.env.SYNC_VAULT_QA_REPORT || "artifacts/scenarios",
);
await fs.mkdir(base, { recursive: true });
const dir = await fs.mkdtemp(path.join(base, group + "-"));
const git = (...args) => {
  const r = spawnSync("git", args, { encoding: "utf8", windowsHide: true });
  return r.status === 0 ? r.stdout.trim() : null;
};
const changes = git("status", "--porcelain");
const summary = {
  group,
  started: new Date().toISOString(),
  platform: process.platform,
  arch: process.arch,
  osRelease: os.release(),
  node: process.version,
  version: JSON.parse(await fs.readFile("package.json", "utf8")).version,
  commit: git("rev-parse", "HEAD"),
  worktreeModified: changes === null ? null : Boolean(changes),
  suites: selected.map(([id, , file, ...args]) => ({
    id,
    file,
    args,
    status: "NOT_RUN",
  })),
  ...(group === "all" && !packages
    ? { installed: "NOT_RUN: 패키지 시험 설정 미지정" }
    : {}),
};
const save = () =>
  fs.writeFile(
    path.join(dir, "summary.json"),
    JSON.stringify(summary, null, 2),
  );
console.log("시험 결과", dir);
await save();
for (const suite of summary.suites) {
  const output = path.join(dir, suite.id);
  await fs.mkdir(output);
  const start = Date.now();
  suite.status = "RUNNING";
  await save();
  console.log("RUN", suite.id);
  const log = createWriteStream(path.join(output, "run.log"));
  try {
    const env = { ...process.env, SYNC_VAULT_QA_REPORT: output };
    if (packages && suite.file === "tests/native-tray.mjs")
      env.SYNC_VAULT_QA_EXE = packages.devExe;
    if (packages && ["legacy-profile", "signed-upgrade"].includes(suite.id))
      env.SYNC_VAULT_QA_EXE = packages.stableExe;
    const child = spawn(process.execPath, [suite.file, ...suite.args], {
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.stdout.pipe(process.stdout, { end: false });
    child.stderr.pipe(process.stderr, { end: false });
    const status = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve({ code, signal }));
    });
    Object.assign(suite, status);
    suite.status = status.code === 0 ? "PASS" : "FAIL";
  } catch (e) {
    suite.status = "FAIL";
    suite.error = e.message;
  } finally {
    log.end();
    await finished(log);
    suite.seconds = Math.round((Date.now() - start) / 1000);
    await save();
    console.log(suite.status, suite.id, suite.seconds + "s");
  }
}
summary.finished = new Date().toISOString();
summary.passed = summary.suites.filter(s => s.status === "PASS").length;
summary.failed = summary.suites.length - summary.passed;
await save();
if (summary.failed) process.exitCode = 1;
