import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { once } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import { approve, cleanup, launch, receivedEntries } from "./desktop-peers.mjs";
import { closeApp } from "./quit.mjs";

async function digest(file) {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest("hex");
}
async function large(file) {
  const h = await fs.open(file, "wx");
  try {
    await h.truncate(128 * 1024 ** 2);
    const marker = Buffer.from(path.basename(file));
    await h.write(marker, 0, marker.length, 8 * 1024 ** 2);
  } finally {
    await h.close();
  }
}
try {
  let source = await launch("복구 원본"),
    receiver = await launch("복구 수신");
  await approve(source, receiver);
  let src = await source.state();
  const identity = (await receiver.state()).local.id;
  const deviceCard = () => receiver.page.locator(
    '#peer-cards [data-value="' + src.local.id + '"]',
  );
  await receiver.page.locator('aside [data-page="home"]').click();
  await expect(deviceCard().locator(".presence")).toHaveText("온라인");
  const destination = await receiver.state();
  const dest = destination.settings.receive;
  const documents = "최종 저장",
    saved = path.join(dest, documents);
  const names = Array.from(
    { length: 400 },
    (_, i) => String(i).padStart(3, "0") + ".txt",
  );
  await fs.mkdir(path.join(src.shelf, documents));
  for (const name of names)
    await fs.writeFile(path.join(src.shelf, documents, name), name);
  const list = async () =>
    (await receiver.call("vault-list", { peer: src.local.id })).rows;
  const pull = (item) =>
    receiver.call("vault-get", {
      peer: src.local.id,
      id: item.id,
      name: item.name,
    });
  const job = async (id) =>
    (await receiver.state()).jobs.find((j) => j.id === id);
  const state = (id, wanted, timeout = 60000) =>
    expect
      .poll(async () => (await job(id))?.state, {
        timeout,
        intervals: [100, 250],
      })
      .toBe(wanted);
  const partial = (id) =>
    expect
      .poll(
        async () => {
          const j = await job(id);
          return j.state === "수신 중" && j.done > 0 && j.done < j.total;
        },
        { timeout: 60000, intervals: [80] },
      )
      .toBe(true);
  const act = (id, op) => receiver.call("job", { id, op });
  const rootFiles = () => receivedEntries(destination);
  const { pid, profile } = await receiver.app.evaluate(({ app }) => ({
    pid: process.pid,
    profile: app.getPath("userData"),
  }));
  assert.equal(path.resolve(profile), path.resolve(receiver.profile));
  const finished = await pull((await list()).find((r) => r.name === documents));
  await expect
    .poll(async () => (await fs.readdir(saved).catch(() => [])).length, {
      timeout: 180000,
      intervals: [80],
    })
    .toBeGreaterThan(10);
  const child = receiver.app.process();
  const crashed = once(child, "exit", { signal: AbortSignal.timeout(15000) });
  // Playwright's Windows child is a command shell. Crash the Electron main
  // process itself so that its profile lock is released before the relaunch.
  if (process.platform === "win32") {
    execFileSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
  } else {
    process.kill(pid, "SIGKILL");
  }
  await crashed;
  await closeApp(source.app);
  const atRestart = (await fs.readdir(saved)).length;
  assert.ok(atRestart > 0 && atRestart < names.length);
  receiver = await launch(receiver.label, undefined, { configure: false });
  assert.equal((await receiver.state()).local.id, identity);
  await state(finished, "완료", 180000);
  assert.deepEqual((await fs.readdir(saved)).sort(), names);
  for (const name of names)
    assert.equal(await fs.readFile(path.join(saved, name), "utf8"), name);
  assert.deepEqual(await rootFiles(), [documents]);
  await receiver.page.locator('aside [data-page="home"]').click();
  const device = deviceCard();
  await expect(device.locator(".presence")).toHaveText("오프라인", {
    timeout: 30000,
  });
  await expect(
    device.getByRole("img", {
      name: process.platform === "win32" ? "Windows" : "Mac",
    }),
  ).toBeVisible();
  console.log(
    "PASS 최종 저장 중 앱 종료, 원본 오프라인에서 같은 작업 재개·400개 파일 전수 대조",
    atRestart,
  );

  // Keep the crashed scenario's source offline. Subsequent queue and failure
  // cases use a fresh source on its own loopback endpoint.
  source = await launch("전송 원본");
  await approve(source, receiver);
  src = await source.state();
  const first = "첫 파일.bin",
    second = "다음 파일.bin",
    queued = "대기 파일.txt";
  await large(path.join(src.shelf, first));
  await large(path.join(src.shelf, second));
  await fs.writeFile(path.join(src.shelf, queued), "대기");
  const items = new Map((await list()).map((r) => [r.name, r]));
  const [id, duplicate] = await Promise.all([
    pull(items.get(first)),
    pull(items.get(first)),
  ]);
  const other = await pull(items.get(second));
  const waiting = await pull(items.get(queued));
  assert.equal(duplicate, id);
  assert.equal((await job(waiting)).state, "대기");
  await act(waiting, "cancel");
  await act(other, "cancel");
  await partial(id);
  await receiver.app.evaluate(({ powerMonitor }) =>
    powerMonitor.emit("lock-screen"),
  );
  await state(id, "재연결 대기");
  await assert.rejects(fs.access(path.join(dest, first)), { code: "ENOENT" });
  await receiver.app.evaluate(({ powerMonitor }) =>
    powerMonitor.emit("unlock-screen"),
  );
  await state(id, "완료", 90000);
  assert.equal(
    await digest(path.join(src.shelf, first)),
    await digest(path.join(dest, first)),
  );
  await act(waiting, "retry");
  await state(waiting, "취소");
  assert.deepEqual(await rootFiles(), [documents, first].sort());
  assert.equal(
    (await receiver.state()).jobs.filter((j) => j.name === first).length,
    1,
  );
  console.log(
    "PASS 같은 항목 동시 요청 합치기, 대기·활성 작업 취소, 잠금 중 보류 및 해제 후 해시 일치",
  );

  const changed = await pull(items.get(second));
  await partial(changed);
  await fs.appendFile(path.join(src.shelf, second), "원본 변경");
  await state(changed, "오류");
  await assert.rejects(fs.access(path.join(dest, second)), { code: "ENOENT" });
  await act(changed, "cancel");
  const fresh = (await list()).find((r) => r.name === second);
  assert.notEqual(fresh.id, items.get(second).id);
  const replacement = await pull(fresh);
  await state(replacement, "완료", 90000);
  assert.equal(
    await digest(path.join(dest, second)),
    await digest(path.join(src.shelf, second)),
  );
  console.log(
    "PASS 수신 중 원본 변경 시 완성 파일 없음, 새 항목을 선택하면 변경본만 정상 저장",
  );

  // Simulate one failed write only inside this profile's private staging folder.
  await receiver.app.evaluate((_electron, dest) => {
    const fs = process.getBuiltinModule("node:fs/promises");
    const path = process.getBuiltinModule("node:path");
    const open = fs.open;
    let writes = 0;
    fs.open = async function (file, flags, ...rest) {
      if (
        typeof file === "string" &&
        path.dirname(path.dirname(file)) === dest &&
        path.basename(path.dirname(file)).startsWith(".sync-vault-") &&
        path.basename(file) === "0" &&
        typeof flags === "number" &&
        ++writes === 2
      ) {
        fs.open = open;
        throw Object.assign(new Error("test volume full"), { code: "ENOSPC" });
      }
      return open.call(this, file, flags, ...rest);
    };
  }, dest);
  const full = await pull(items.get(first));
  await state(full, "오류");
  const failed = await job(full);
  assert.match(failed.error, /여유 공간/);
  assert.ok(failed.done > 0 && failed.done < failed.total);
  assert.equal((await rootFiles()).filter((n) => n.endsWith(".bin")).length, 2);
  const alternate = path.join(receiver.profile, "다른 수신 위치");
  await fs.mkdir(alternate);
  await receiver.call("settings", { receive: alternate });
  await act(full, "retry");
  await state(full, "완료", 90000);
  const copy = "첫 파일 (1).bin";
  assert.equal(
    await digest(path.join(dest, copy)),
    await digest(path.join(src.shelf, first)),
  );
  assert.deepEqual(await fs.readdir(alternate), []);
  await state(await pull(items.get(queued)), "완료");
  assert.equal(await fs.readFile(path.join(alternate, queued), "utf8"), "대기");
  await receiver.call("settings", { receive: dest });
  console.log(
    "PASS 디스크 부족 주입·오류 안내·재시도, 기존 작업과 새 작업의 수신 경로 구분",
  );

  const revoked = await pull(items.get(first));
  await partial(revoked);
  await receiver.call("forget", src.local.id);
  await state(revoked, "취소");
  await expect.poll(async () => (await source.state()).peers.length).toBe(0);
  await assert.rejects(list(), /등록이 해제/);
  assert.deepEqual(await rootFiles(), [documents, first, second, copy].sort());
  assert.equal(
    await digest(path.join(dest, first)),
    await digest(path.join(src.shelf, first)),
  );
  console.log("PASS 전송 중 등록 해제, 진행 중 작업 취소·기존 완성 파일 보존");
} finally {
  await cleanup();
}
