import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const groups = JSON.parse(await fs.readFile("tests/feature-coverage.json", "utf8"));
const source = await fs.readFile("src/main.ts", "utf8");
const implemented = new Set(Array.from(source.matchAll(/action === "([a-z-]+)"/g), m => m[1]));
const listed = groups.flatMap(g => g.actions);
assert.equal(new Set(listed).size, listed.length, "중복 IPC 동작");
assert.deepEqual(new Set(listed), implemented, "제품 IPC와 기능별 검증 목록의 차이");
for (const group of groups) {
  assert.ok(group.tests.length && group.desktop.length, group.feature);
  for (const file of group.tests) await fs.access("tests/" + file);
}
const scenarios = JSON.parse(execFileSync(process.execPath, ["scripts/scenarios.mjs", "--list"], { encoding: "utf8" }));
const mapped = new Set(groups.flatMap(g => g.tests));
assert.equal(new Set(scenarios.map(s => s.id)).size, scenarios.length, "중복 시나리오 ID");
for (const { file } of scenarios) {
  await fs.access(file);
  const test = file === "scripts/test-osclip.mjs" ? "osclip.ts" : file.slice("tests/".length);
  assert.ok(mapped.has(test), "기능별 대응표에 없는 실행 시나리오: " + file);
}
console.log("기능 " + groups.length + "개 영역, IPC 동작 " + listed.length + "개에 대한 검증 경로 확인");
