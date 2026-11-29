import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import { launch, approve, job, wait, base, cleanup } from "./desktop-peers.mjs";

try {
  const device = await launch("Settings");
  const shelf = (await device.state()).shelf;
  const product = await device.app.evaluate(({ app }) => app.getName());
  const shareName = product === "Sync Vault Dev" ? "SyncVaultDev_shared" : "SyncVault_shared";
  assert.equal(shelf, path.join(device.profile, "Downloads", shareName));
  assert.ok((await fs.stat(shelf)).isDirectory());
  await device.app.evaluate(({ shell }) => {
    shell.openPath = async (value) => {
      globalThis.qaOpenedDirectory = value;
      return "";
    };
  });
  await device.page
    .locator('aside [data-action="local-room"][data-value="folder"]')
    .click();
  await device.page
    .getByRole("button", { name: "공유 폴더 위치 열기" })
    .click();
  assert.equal(
    await device.app.evaluate(() => globalThis.qaOpenedDirectory),
    shelf,
  );
  const originalDestination = (await device.state()).settings.receive;
  if (product === "Sync Vault") assert.equal(originalDestination, path.dirname(shelf));
  await device.page.locator('aside [data-page="settings"]').click();
  const choose = async (directory) => {
    await device.app.evaluate(({ dialog }, chosen) => {
      dialog.showOpenDialog = async () => ({
        canceled: !chosen,
        filePaths: chosen ? [chosen] : [],
      });
    }, directory);
    await device.page.locator("#choose-folder").click();
  };
  const field = device.page.locator('#prefs input[name="receive"]');
  await choose(null);
  await expect(field).toHaveValue(originalDestination);
  await choose(shelf);
  await expect(field).toHaveValue(shelf);
  await device.page.getByRole("button", { name: "변경 저장" }).click();
  await expect(device.page.locator("#notice")).toContainText(
    "공유 폴더와 다른 수신 위치",
  );
  assert.equal((await device.state()).settings.receive, originalDestination);
  const chosen = path.join(base, "선택한 수신 폴더");
  await fs.mkdir(chosen);
  await choose(chosen);
  await expect(field).toHaveValue(chosen);
  await device.page.getByRole("button", { name: "변경 저장" }).click();
  await wait(async () => (await device.state()).settings.receive === chosen);
  console.log(
    "PASS 공유 폴더 열기 OS 경로, 수신 폴더 선택 취소·중복 경로 거절·다른 경로 저장",
  );

  const name = "previously-received.txt";
  const existingShelf = path.join(base, "Registered", "Downloads", shareName);
  await fs.mkdir(existingShelf, { recursive: true });
  await fs.writeFile(path.join(existingShelf, name), "이전에 받은 파일");
  const peer = await launch("Registered");
  await approve(device, peer);
  const initial = await device.state();
  await device.call("settings", { historyLimit: 17 });
  await device.call("defaults");
  assert.equal((await device.state()).settings.historyLimit, 10);
  assert.equal((await device.state()).settings.receive, originalDestination);
  if (product === "Sync Vault") {
    // A received folder with the reserved name stays private even if the user
    // removed the local share while this app was running.
    const peerState = await peer.state();
    const duplicate = path.join(peerState.shelf, shareName);
    await fs.mkdir(duplicate);
    await fs.writeFile(path.join(duplicate, name), "받은 문서");
    const entry = (await device.call("vault-list", { peer: peerState.local.id })).rows.find(r => r.name === shareName);
    await fs.rmdir(shelf);
    await device.call("vault-get", { peer: peerState.local.id, id: entry.id, name: entry.name });
    await job(device, shareName, "완료");
    assert.equal(await fs.readFile(path.join(originalDestination, shareName + " (1)", name), "utf8"), "받은 문서");
    await assert.rejects(fs.stat(shelf), { code: "ENOENT" });
    await fs.mkdir(shelf);
  }
  const inbox = path.join(base, "receive");
  const received = path.join(inbox, name);
  await device.call("settings", {
    receive: inbox,
    name: device.label,
    paused: true,
    updates: false,
  });
  const source = await peer.state();
  assert.equal(source.shelf, existingShelf);
  await wait(async () =>
    (await device.state()).peers.some(
      (p) => p.id === source.local.id && p.online && p.compatible,
    ),
  );
  const item = (
    await device.call("vault-list", { peer: source.local.id })
  ).rows.find((r) => r.name === name);
  await device.call("vault-get", { peer: source.local.id, id: item.id, name });
  await job(device, name, "완료");
  const output = path.join(base, "snapshot.png");
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=";
  await device.app.evaluate(
    ({ clipboard, dialog }, { png, output }) => {
      clipboard.read = async () => [];
      globalThis.qaImage = () => [
        {
          types: ["image/png"],
          getType: async () =>
            new Blob([Buffer.from(png, "base64")], { type: "image/png" }),
        },
      ];
      dialog.showSaveDialog = async () => ({
        canceled: true,
        filePath: output,
      });
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    },
    { png, output },
  );
  assert.equal(await device.call("folder"), null);
  await assert.rejects(device.call("save-image"), /PNG 이미지가 없습니다/);
  await device.app.evaluate(({ clipboard }) => {
    clipboard.read = globalThis.qaImage;
  });
  await device.call("save-image");
  await assert.rejects(fs.access(output), { code: "ENOENT" });
  await device.app.evaluate(({ dialog }, output) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: output });
  }, output);
  await device.call("save-image");
  assert.deepEqual(await fs.readFile(output), Buffer.from(png, "base64"));

  // The fixture supplies both dialog answers; only its own profile is reset.
  await device.call("reset");
  assert.equal((await device.state()).local.id, initial.local.id);
  assert.deepEqual(
    (await device.state()).peers.map((p) => p.id),
    initial.peers.map((p) => p.id),
  );
  await device.app.evaluate(({ app, dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1 });
    app.relaunch = () => {}; // Reopen this same disposable profile under Playwright.
  });
  const exit = device.app.waitForEvent("close", { timeout: 10000 });
  await Promise.all([
    exit,
    device.call("reset").catch((e) => {
      if (!/closed|destroyed/i.test(e.message)) throw e;
    }),
  ]);
  await fs.rmdir(shelf);
  const restarted = await launch("Settings");
  assert.ok((await fs.stat(shelf)).isDirectory());
  assert.notEqual((await restarted.state()).local.id, initial.local.id);
  assert.deepEqual((await restarted.state()).peers, []);
  assert.equal(await fs.readFile(received, "utf8"), "이전에 받은 파일");
  console.log("PASS 공유 폴더 최초 생성, 기존 파일 가져오기, 삭제한 공유 폴더 재생성");
  console.log(
    "PASS defaults, PNG save/cancel/empty clipboard, registration reset cancellation and new identity after confirmation",
  );
} finally {
  await cleanup();
}
