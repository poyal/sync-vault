import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import { approve, cleanup, launch, receivedEntries } from "./desktop-peers.mjs";

const folder = "항목 한도";
const names = Array.from(
  { length: 8000 },
  (_, i) => String(i + 1).padStart(4, "0") + ".txt",
);
const acceptedNames = names.slice(0, -1); // The selected folder itself is one entry.
const content = (name) =>
  ["0001.txt", "4000.txt", "7999.txt"].includes(name) ? "검수 " + name : "";
async function each(items, fn) {
  for (let i = 0; i < items.length; i += 32)
    await Promise.all(items.slice(i, i + 32).map(fn));
}
try {
  const source = await launch("한도 원본");
  const receiver = await launch("한도 수신");
  const src = await source.state();
  const dir = path.join(src.shelf, folder);
  const dest = (await receiver.state()).settings.receive;
  await fs.mkdir(dir);
  await each(acceptedNames, (name) =>
    fs.writeFile(path.join(dir, name), content(name)),
  );
  await approve(source, receiver);
  const list = (id = "", offset = 0) =>
    receiver.call("vault-list", { peer: src.local.id, id, offset });
  const pull = (item) =>
    receiver.call("vault-get", {
      peer: src.local.id,
      id: item.id,
      name: item.name,
    });
  const accepted = await pull((await list()).rows[0]);
  const started = Date.now();
  let lastLog = 0;
  await expect
    .poll(
      async () => {
        const j = (await receiver.state()).jobs.find((j) => j.id === accepted);
        if (j.state === "오류" || j.state === "취소")
          throw Error(j.error || j.state);
        if (Date.now() - lastLog > 60000) {
          console.log("8,000개 항목", j.state, j.saved ?? "", j.count);
          lastLog = Date.now();
        }
        return j.state;
      },
      { timeout: 45 * 60000, intervals: [1000] },
    )
    .toBe("완료");
  const saved = path.join(dest, folder);
  assert.deepEqual((await fs.readdir(saved)).sort(), acceptedNames);
  await each(acceptedNames, async (name) =>
    assert.equal(
      await fs.readFile(path.join(saved, name), "utf8"),
      content(name),
    ),
  );
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(
    "PASS 폴더 포함 정확히 8,000개 완료, 파일명과 내용 전수 대조",
    seconds + "초",
  );
  await fs.writeFile(path.join(dir, names.at(-1)), "한도 초과 후 개별 전송");
  const updated = (await list()).rows[0];
  const page = await list(updated.id, 7980);
  assert.deepEqual(
    page.rows.map((r) => r.name),
    names.slice(7980),
  );
  assert.equal(page.next, null);
  const denied = await pull(updated);
  await receiver.page.locator('aside [data-page="transfers"]').click();
  const card = receiver.page.locator('#jobs [data-job="' + denied + '"]');
  await expect(card).toContainText("8,000개까지", { timeout: 180000 });
  await expect(card).toContainText("나눠 선택");
  assert.deepEqual(await receivedEntries(await receiver.state()), [folder]);
  const individual = await pull(page.rows.at(-1));
  await expect
    .poll(
      async () =>
        (await receiver.state()).jobs.find((j) => j.id === individual)?.state,
    )
    .toBe("완료");
  assert.equal(
    await fs.readFile(path.join(dest, names.at(-1)), "utf8"),
    "한도 초과 후 개별 전송",
  );
  if (process.env.SYNC_VAULT_QA_REPORT) {
    await fs.mkdir(process.env.SYNC_VAULT_QA_REPORT, { recursive: true });
    await fs.writeFile(
      path.join(process.env.SYNC_VAULT_QA_REPORT, "results.json"),
      JSON.stringify(
        {
          completedEntries: 8000,
          filesCompared: acceptedNames.length,
          seconds,
          rejectedEntries: 8001,
          individualFile: names.at(-1),
        },
        null,
        2,
      ),
    );
  }
  console.log(
    "PASS 8,001개 요청의 안내·부분 파일 없음, 마지막 페이지 파일의 개별 수신",
  );
} finally {
  await cleanup();
}
