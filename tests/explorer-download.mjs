import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { expect } from "@playwright/test";
import { approve, cleanup, launch, receivedEntries } from "./desktop-peers.mjs";

const reportDir = process.env.SYNC_VAULT_QA_REPORT;
const count = 1200;
const collection = "프로젝트 자료";
const last = "자료-1199-" + "W".repeat(88) + ".bin";
const largeBytes = 96 * 1024 ** 2;
const names = Array.from({ length: count }, (_, i) =>
  i === count - 1 ? last : "자료-" + String(i).padStart(4, "0") + ".txt",
);
const report = { files: count, pages: [], checks: [] };
function passed(text) {
  report.checks.push(text);
  console.log("PASS", text);
}
async function digest(file) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest("hex");
}
async function batch(items, action) {
  for (let i = 0; i < items.length; i += 24)
    await Promise.all(items.slice(i, i + 24).map(action));
}
async function sampleFile(file, bytes) {
  const handle = await fs.open(file, "wx");
  try {
    await handle.truncate(bytes);
    await handle.write(Buffer.from("Sync Vault QA"), 0, 13, bytes - 13);
  } finally {
    await handle.close();
  }
}

try {
  if (reportDir) await fs.mkdir(reportDir, { recursive: true });
  const sender = await launch("원본 PC");
  const receiver = await launch("받는 PC");
  const { page } = receiver;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const sourceState = await sender.state();
  const root = sourceState.shelf;
  const source = path.join(root, collection);
  const destination = await receiver.state();
  const dest = destination.settings.receive;
  await fs.mkdir(source);
  await batch(names.slice(0, -1), (name) =>
    fs.writeFile(
      path.join(source, name),
      name === names[0] ? "" : "검수 " + name,
    ),
  );
  await sampleFile(path.join(source, last), largeBytes);
  const queueNames = Array.from(
    { length: 8 },
    (_, i) => "영상-" + (i + 1) + ".bin",
  );
  for (const name of queueNames)
    await fs.link(path.join(source, last), path.join(root, name));
  await approve(sender, receiver);
  await receiver.app.evaluate(({ BrowserWindow, shell }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(740, 600);
    // Capture the native shell handoff without opening a window on the user's desktop.
    shell.showItemInFolder = (target) => {
      globalThis.explorerTestReveal = target;
    };
  });
  await page.evaluate(() => {
    window.explorerSamples = { states: [], maxActive: 0, maxWaiting: 0 };
    const samples = window.explorerSamples;
    new MutationObserver(() => {
      const cards = Array.from(document.querySelectorAll("#jobs article"));
      const states = cards.map((c) =>
        c.querySelector(".badge")?.textContent.split(" · ").at(-1),
      );
      samples.maxActive = Math.max(
        samples.maxActive,
        states.filter((s) => ["준비 중", "수신 중", "저장 중"].includes(s))
          .length,
      );
      samples.maxWaiting = Math.max(
        samples.maxWaiting,
        states.filter((s) => s === "대기").length,
      );
      for (const state of states)
        if (!samples.states.includes(state)) samples.states.push(state);
    }).observe(document.querySelector("#jobs"), {
      childList: true,
      subtree: true,
    });
  });
  const goRoot = async () => {
    await page.locator('aside [data-page="home"]').click();
    await page
      .locator(
        '#peer-cards [data-action="enter"][data-value="' +
          sourceState.local.id +
          '"]',
      )
      .click();
    await page.locator('.switch [data-value="folder"]').click();
    await expect(page.locator(".file-row")).toHaveCount(queueNames.length + 1);
  };
  const rows = page.locator(".file-row");
  const fileRow = (name) =>
    rows.filter({ has: page.getByText(name, { exact: true }) });
  const get = (name) =>
    fileRow(name).getByRole("button", { name: "가져오기" }).click();
  const cards = page.locator("#jobs article");
  const card = (name) =>
    cards
      .filter({ has: page.locator(".row strong").filter({ hasText: name }) })
      .first();
  const screenshot = async (name) => {
    if (reportDir)
      await page.screenshot({
        path: path.join(reportDir, name + ".png"),
        mask: [page.locator("#myip"), page.locator("#jobs .tools + small")],
        maskColor: "#e0e9e4",
        animations: "disabled",
      });
  };
  const seePartial = async (name) => {
    await page.waitForFunction(
      (n) => {
        const c = Array.from(document.querySelectorAll("#jobs article")).find(
          (c) => c.querySelector("strong")?.textContent.includes(n),
        );
        const bar = c?.querySelector("progress");
        return (
          c?.querySelector(".badge")?.textContent.includes("수신 중") &&
          bar?.value > 0 &&
          bar.value < bar.max
        );
      },
      name,
      { timeout: 60000 },
    );
  };
  await goRoot();
  const openedAt = performance.now();
  await fileRow(collection)
    .getByRole("button", { name: collection, exact: true })
    .click();
  for (let n = 60; n <= count; n += 60) {
    const started = n === 60 ? openedAt : performance.now();
    if (n > 60) await page.getByRole("button", { name: "더 보기" }).click();
    await expect(rows).toHaveCount(n);
    report.pages.push({
      count: n,
      ms: Math.round(performance.now() - started),
    });
  }
  await expect(page.getByRole("button", { name: "더 보기" })).toHaveCount(0);
  const sortedPages = report.pages.map(p => p.ms).toSorted((a, b) => a - b);
  report.pageP95Ms = sortedPages[Math.ceil(sortedPages.length * 0.95) - 1];
  assert.ok(report.pageP95Ms <= 2000, "더 보기에서 행 표시까지 p95 " + report.pageP95Ms + " ms");
  assert.deepEqual(await rows.locator("strong").allTextContents(), names);
  await page.getByRole("button", { name: "격자 보기" }).click();
  await expect(page.locator(".file-list.grid .file-row")).toHaveCount(count);
  assert.deepEqual(await rows.locator("strong").allTextContents(), names);
  await page.getByRole("button", { name: "목록 보기" }).click();
  await fileRow(last).scrollIntoViewIfNeeded();
  passed("1,200개를 60개씩 끝까지 열어 목록·격자에서 전체 이름과 순서 대조");
  await get(last);
  await seePartial(last);
  const cancel = card(last).getByRole("button", { name: "취소", exact: true });
  await cancel.focus();
  await page.waitForFunction(() => {
    const bar = document.querySelector("#jobs article progress");
    window.explorerPreviousBytes ??= bar.value;
    return bar.value > window.explorerPreviousBytes;
  });
  await expect(cancel).toBeFocused();
  await screenshot("file-receiving");
  const widths = () =>
    page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
  report.narrowTransfer = await widths();
  await cancel.click();
  await expect(card(last).locator(".badge")).toContainText("취소");
  await expect.poll(() => receivedEntries(destination)).toEqual([]);
  passed("마지막 페이지의 96 MiB 파일 수신 중 취소, 최종 파일·임시 폴더 정리");
  await goRoot();
  const startedFolder = performance.now();
  await get(collection);
  await seePartial(collection);
  await screenshot("folder-receiving");
  for (const name of queueNames) {
    await goRoot();
    await get(name);
  }
  await expect(cards).toHaveCount(10);
  const saved = path.join(dest, collection);
  const folderCard = card(collection);
  await expect(folderCard).toContainText("저장 중", { timeout: 300000 });
  await expect(folderCard).toContainText(/\b[1-9]\d* \/ 1201개 항목 저장/, {
    timeout: 30000,
  });
  await expect(
    folderCard.getByRole("button", { name: "취소", exact: true }),
  ).toHaveCount(0);
  const folderId = await folderCard.getAttribute("data-job");
  await receiver.call("job", { id: folderId, op: "cancel" });
  await expect(folderCard.locator(".badge")).toContainText("저장 중");
  await folderCard.scrollIntoViewIfNeeded();
  await screenshot("folder-saving");
  await expect(
    page.locator("#jobs article").filter({ hasText: "받음 · 완료" }),
  ).toHaveCount(9, { timeout: 300000 });
  report.folderAndQueueSeconds = Math.round(
    (performance.now() - startedFolder) / 1000,
  );
  assert.deepEqual((await fs.readdir(saved)).sort(), [...names].sort());
  await batch(names, async (name) => {
    const [a, b] = await Promise.all([
      digest(path.join(source, name)),
      digest(path.join(saved, name)),
    ]);
    assert.equal(b, a, name);
  });
  report.largeSHA256 = await digest(path.join(source, last));
  await batch(queueNames, async (name) =>
    assert.equal(await digest(path.join(dest, name)), report.largeSHA256),
  );
  const rootNames = await receivedEntries(destination);
  assert.deepEqual(rootNames, [collection, ...queueNames].sort());
  const final = await receiver.state();
  for (const j of final.jobs.filter((j) => j.state === "완료")) {
    assert.equal(j.done, j.total, j.name);
    const bar = card(j.name).locator("progress");
    assert.deepEqual(await bar.evaluate((p) => [p.value, p.max]), [
      j.total,
      j.total,
    ]);
  }
  await card(collection)
    .getByRole("button", { name: "저장 위치 열기" })
    .click();
  assert.equal(
    await receiver.app.evaluate(() => globalThis.explorerTestReveal),
    saved,
  );
  passed(
    "폴더 전체와 추가 파일 8개 수신, 원본·수신본 SHA-256 전수 대조, 완료 막대 및 저장 위치 확인",
  );
  Object.assign(report, await page.evaluate(() => window.explorerSamples));
  assert.equal(report.maxActive, 2);
  assert.ok(report.maxWaiting > 0);
  assert.deepEqual(errors, []);
  await screenshot("finished");
  assert.ok(
    report.narrowTransfer.content <= report.narrowTransfer.viewport,
    JSON.stringify(report.narrowTransfer),
  );
  passed(
    "740px 창의 긴 파일명과 전송 상태 표시, 두 작업 동시 수신 및 대기열 소진",
  );
  passed(
    "최종 저장 단계에서 항목 수 표시 및 늦게 도착한 취소 요청에도 폴더 전체 저장",
  );
  await goRoot();
  await fileRow(collection)
    .getByRole("button", { name: collection, exact: true })
    .click();
  for (let n = 60; n < count; n += 60) {
    await expect(rows).toHaveCount(n);
    await page.getByRole("button", { name: "더 보기" }).click();
  }
  const bottomItem = names.at(-2);
  await get(bottomItem);
  const newCard = card(bottomItem);
  await expect(newCard).toBeInViewport();
  const top = await newCard.evaluate((el) => el.getBoundingClientRect().top);
  assert.ok(top >= 0, "새 작업의 파일명이 화면 위로 밀려났습니다.");
  await expect(newCard.locator(".badge")).toContainText("완료");
  assert.equal(
    await digest(path.join(dest, bottomItem)),
    await digest(path.join(source, bottomItem)),
  );
  passed(
    "전송 내역 10건이 있는 상태에서 마지막 페이지의 파일을 받으면 새 전송 카드가 즉시 보임",
  );
  assert.deepEqual(errors, []);
  report.status = "PASS";
} catch (error) {
  report.status = "FAIL";
  report.error = error.message;
  throw error;
} finally {
  try {
    if (reportDir)
      await fs.writeFile(
        path.join(reportDir, "audit.json"),
        JSON.stringify(report, null, 2),
      );
  } finally {
    await cleanup();
  }
}
