import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import { launch, cleanup, wait, receivedEntries } from "./desktop-peers.mjs";

try {
  const host = await launch("알림 수신");
  const first = await launch("요청 기기 A");
  const second = await launch("요청 기기 B");
  for (const sender of [first, second])
    await sender.call("settings", { name: "작업실" });
  const [owner, one, two] = await Promise.all([
    host.state(),
    first.state(),
    second.state(),
  ]);
  const hide = () =>
    host.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].close(),
    );
  const visible = () =>
    host.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isVisible(),
    );
  await host.app.evaluate(({ Notification, Tray }) => {
    globalThis.testNotices = [];
    Notification.isSupported = () => true;
    Notification.prototype.show = function () {
      globalThis.testNotices.push(this);
    };
    Notification.prototype.close = function () {};
    const original = Tray.prototype.setContextMenu;
    Tray.prototype.setContextMenu = function (menu) {
      globalThis.testMenu = menu;
      return original.call(this, menu);
    };
  });
  const pair = (sender) =>
    sender.call("pair", {
      address: owner.local.address,
      port: owner.local.port,
    });
  const notices = () => host.app.evaluate(() => globalThis.testNotices.length);
  const pending = () => host.state().then((s) => s.pending);
  const count = async (n) =>
    expect.poll(async () => (await pending()).length).toBe(n);
  await hide();
  await pair(first);
  await expect.poll(notices).toBe(1);
  const old = (await pending())[0];
  await first.call("pair-cancel", old.attempt);
  await count(0);
  await wait(async () => !(await first.state()).outbound);
  await pair(first);
  await expect.poll(notices).toBe(2);
  assert.notEqual((await pending())[0].attempt, old.attempt);
  await host.app.evaluate(() => globalThis.testNotices[0].emit("click"));
  assert.equal(await visible(), false);
  await host.app.evaluate(() => globalThis.testNotices[1].emit("click"));
  await expect(host.page.locator("#devices")).toBeVisible();
  await expect(host.page.locator("#pending")).toContainText("작업실");
  await hide();
  await host.app.evaluate(({ Notification }) => {
    Notification.isSupported = () => false;
  });
  await pair(second);
  await count(2);
  const menuCount = () =>
    host.app.evaluate(
      () =>
        globalThis.testMenu.items.filter(
          (i) => i.label === "기기 등록 요청 열기",
        ).length,
    );
  await expect.poll(menuCount).toBe(2);
  assert.equal(await notices(), 2);
  assert.equal(await visible(), false);
  await host.app.evaluate(() =>
    globalThis.testMenu.items
      .find((i) => i.label === "기기 등록 요청 열기")
      .click(),
  );
  await host.page
    .locator('#pending [data-action="deny"][data-value="' + one.local.id + '"]')
    .click();
  await expect.poll(menuCount).toBe(1);
  await second.call("pair-confirm", (await second.state()).outbound.attempt);
  await host.page
    .locator(
      '#pending [data-action="approve"][data-value="' + two.local.id + '"]',
    )
    .click();
  await wait(async () =>
    (await host.state()).peers.some((p) => p.id === two.local.id && p.online),
  );
  assert.deepEqual(
    (await host.state()).peers.map((p) => p.id),
    [two.local.id],
  );
  assert.equal((await first.state()).peers.length, 0);
  await expect.poll(menuCount).toBe(0);
  await hide();
  await host.app.evaluate(() =>
    globalThis.testNotices.forEach((n) => n.emit("click")),
  );
  assert.equal(await visible(), false);
  console.log(
    "PASS 취소된 알림, 같은 이름인 두 기기의 동시 요청, 알림이 차단된 트레이에서 개별 거절·수락",
  );
  await wait(async () => !(await first.state()).outbound);
  await pair(first);
  await count(1);
  const request = (await pending())[0];
  await host.call("approve", { id: request.id, attempt: request.attempt });
  await assert.rejects(first.call("pair-confirm", old.attempt), /변경/);
  await first.call("pair-confirm", request.attempt);
  await wait(
    async () => (await host.state()).peers.filter((p) => p.online).length === 2,
  );
  const name = "회의록.txt";
  for (const sender of [one, two])
    await fs.writeFile(path.join(sender.shelf, name), sender.local.id);
  const jobs = await Promise.all(
    [one, two].map(async (sender) => {
      const peer = sender.local.id;
      const { rows } = await host.call("vault-list", { peer });
      return host.call("vault-get", {
        peer,
        id: rows.find((r) => r.name === name).id,
        name,
      });
    }),
  );
  assert.notEqual(jobs[0], jobs[1]);
  await wait(
    async () =>
      (await host.state()).jobs.filter(
        (j) => jobs.includes(j.id) && j.state === "완료",
      ).length === 2,
  );
  await host.app.evaluate(({ shell }) => {
    shell.showItemInFolder = (file) => {
      globalThis.testFileOpened = file;
    };
  });
  for (const [i, id] of jobs.entries()) {
    await host.call("job", { op: "open", id });
    const file = await host.app.evaluate(() => globalThis.testFileOpened);
    assert.equal(path.dirname(file), owner.settings.receive);
    assert.equal(await fs.readFile(file, "utf8"), [one, two][i].local.id);
  }
  assert.deepEqual(
    await receivedEntries(owner),
    ["회의록 (1).txt", name].sort(),
  );
  await fs.writeFile(path.join(one.shelf, "첫 기기 전용.txt"), "A");
  await fs.writeFile(path.join(two.shelf, "둘째 기기 전용.txt"), "B");
  await first.app.evaluate((_electron, shelf) => {
    const fs = process.getBuiltinModule("node:fs/promises");
    const original = fs.readdir;
    fs.readdir = async function (folder, ...rest) {
      if (folder === shelf) {
        fs.readdir = original;
        await new Promise((resolve) => {
          globalThis.releaseFolderRead = resolve;
        });
      }
      return original.call(this, folder, ...rest);
    };
  }, one.shelf);
  await host.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].showInactive(),
  );
  const openRoom = async (peer) => {
    await host.page.locator('aside [data-page="home"]').click();
    await host.page.locator('#peer-cards [data-value="' + peer + '"]').click();
    await host.page.locator('.switch [data-value="folder"]').click();
  };
  await host.page.evaluate((peer) => {
    const fetch = window.fetchRoom;
    window.fetchRoom = async function (...args) {
      if (roomPeer !== peer || roomTab !== "folder" || fetching)
        return fetch(...args);
      window.fetchRoom = fetch;
      try {
        return await fetch(...args);
      } finally {
        window.qaPreviousFolderSettled = true;
      }
    };
  }, one.local.id);
  await openRoom(one.local.id);
  await wait(() => first.app.evaluate(() => !!globalThis.releaseFolderRead));
  await openRoom(two.local.id);
  await expect(host.page.locator("#room-items")).toContainText(
    "둘째 기기 전용.txt",
  );
  await first.app.evaluate(() => globalThis.releaseFolderRead());
  await host.page.waitForFunction(() => window.qaPreviousFolderSettled);
  await expect(host.page.locator("#room-items")).toContainText(
    "둘째 기기 전용.txt",
  );
  await expect(host.page.locator("#room-items")).not.toContainText(
    "첫 기기 전용.txt",
  );
  await host.call("forget", one.local.id);
  assert.ok(
    (await host.call("vault-list", { peer: two.local.id })).rows.some(
      (r) => r.name === name,
    ),
  );
  console.log(
    "PASS 3기기에서 같은 파일명을 동시에 받아 각각의 원본·저장 위치 보존, 한 기기 해제 후 나머지 연결 유지",
  );
} finally {
  await cleanup();
}
