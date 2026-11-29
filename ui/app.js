const api = window.vault,
  $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
let model,
  page = "home",
  dirty = false,
  localError = "",
  requestedJob = "",
  loading = false,
  again = false;
const button = (title, action, value = "", cls = "") =>
  '<button class="' +
  cls +
  '" data-action="' +
  esc(action) +
  '" data-value="' +
  esc(value) +
  '">' +
  esc(title) +
  "</button>";
const empty = (s) => '<div class="empty">' + esc(s) + "</div>";
const row = (name, detail, tools = "") =>
  '<article class="panel row"><div><strong>' +
  esc(name) +
  "</strong><small>" +
  esc(detail) +
  '</small></div><div class="tools">' +
  tools +
  "</div></article>";
const size = (b) =>
  b >= 1073741824
    ? (b / 1073741824).toFixed(2) + " GiB"
    : b >= 1048576
      ? (b / 1048576).toFixed(1) + " MiB"
      : b >= 1024
        ? Math.round(b / 1024) + " KiB"
        : b + " B";
async function call(action, v) {
  try {
    const r = await api.call(action, v);
    localError = "";
    return r;
  } catch (e) {
    localError = String(e.message).replace(/^.*?Error: /, "");
    return null;
  } finally {
    void refresh();
  }
}
async function refresh() {
  if (loading) {
    again = true;
    return;
  }
  loading = true;
  try {
    model = await api.call("state");
    render();
  } catch (e) {
    localError = e.message;
  } finally {
    loading = false;
    if (again) {
      again = false;
      void refresh();
    }
  }
}
function nav(p) {
  const switched = page !== p;
  if (switched) localError = "";
  if (p !== "transfers") requestedJob = "";
  if (p !== "room") clearRoom();
  page = p;
  document
    .querySelectorAll("main section")
    .forEach((s) => (s.hidden = s.id !== p));
  renderNavigation();
  if (switched) window.scrollTo(0, 0);
  if (model) render();
}
function renderNavigation() {
  const parent = page === "about" ? "settings" : page === "room" && roomPeer !== model?.local.id ? "home" : page;
  for (const b of document.querySelectorAll("aside nav button")) {
    const current = b.dataset.action === "local-room"
      ? page === "room" && roomPeer === model?.local.id && b.dataset.value === roomTab
      : b.dataset.page === parent;
    b.classList.toggle("selected", current);
    if (current) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
}
function renderTransfers(m) {
  const list = $("#jobs");
  if (!m.jobs.length) {
    if (!list.querySelector(".empty")) list.innerHTML = empty("아직 주고받은 파일이 없습니다.");
    return;
  }
  list.querySelector(".empty")?.remove();
  const previous = new Map(Array.from(list.children, (card) => [card.dataset.job, card]));
  let next = list.firstElementChild;
  for (const job of m.jobs) {
    let card = previous.get(job.id);
    if (!card) {
      card = document.createElement("article");
      card.className = "panel";
      card.dataset.job = job.id;
      card.innerHTML = '<div class="row"><strong></strong><span class="badge"></span></div>' +
        '<small></small><progress></progress><div class="tools"></div><small></small><span></span>';
    }
    previous.delete(job.id);
    const [heading, detail, progress, controls, location, error] = card.children;
    const peer = m.peers.find((p) => p.id === job.peer)?.name || "등록 해제된 기기";
    setText(heading.firstElementChild, job.name + (job.count > 1 ? " 외 " + (job.count - 1) + "개" : ""));
    setText(heading.lastElementChild, job.direction + " · " + job.state);
    setText(detail, peer + " · " + (job.done === undefined ? "" : size(job.done) + " / ") + size(job.total) +
      (job.saved === undefined ? "" : " · " + job.saved + " / " + job.count + "개 항목 저장"));
    progress.hidden = !job.total || job.done === undefined;
    if (!progress.hidden) {
      if (progress.max !== job.total) progress.max = job.total;
      if (!progress.hasAttribute("value") || progress.value !== job.done) progress.value = job.done;
    }
    const actions = [
      job.direction === "받음" && job.state === "승인 대기" && button("수락", "accept", job.id, "primary"),
      job.item && ["오류", "재연결 대기"].includes(job.state) && button("실패 항목 재시도", "retry", job.id),
      !job.saving && !["완료", "취소"].includes(job.state) && button("취소", "cancel", job.id),
      job.direction === "받음" && job.state === "완료" && button("저장 위치 열기", "open", job.id),
    ].filter(Boolean).join("");
    if (controls.innerHTML !== actions) controls.innerHTML = actions;
    location.hidden = !job.location;
    setText(location, job.location || "");
    setText(error, job.error || "");
    if (card !== next) list.insertBefore(card, next);
    next = card.nextElementSibling;
  }
  for (const card of previous.values()) card.remove();
  if (requestedJob) {
    const card = list.querySelector('[data-job="' + CSS.escape(requestedJob) + '"]');
    if (card) {
      card.scrollIntoView({ block: "nearest" });
      requestedJob = "";
    }
  }
}
function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}
function render() {
  const m = model,
    el = $("#notice"),
    n = localError || m.notice;
  el.hidden = !n;
  document.title = m.product;
  $("#brand").textContent = m.product;
  el.innerHTML = n ? button("닫기", "dismiss") + esc(n) : "";
  $("#selfname").textContent = m.settings.name;
  $("#myip").textContent = m.local.address
    ? m.local.address + ":" + m.local.port
    : "연결 대기";
  if (page === "home") renderHome(m);
  if (page === "room") renderRoom(m);
  if (page === "devices") {
    $("#outbound").innerHTML = m.outbound ? pairing(m.outbound, true) : "";
    $("#registered").innerHTML =
      m.peers
        .map((p) =>
          row(
            p.name,
            (p.online
              ? p.compatible
                ? "연결됨"
                : "버전 확인 필요"
              : "오프라인") +
              " · " +
              p.endpoint.address +
              (p.version ? " · v" + p.version : "") +
              (p.seen
                ? " · 마지막 연결 " + new Date(p.seen).toLocaleTimeString("ko")
                : ""),
            button("열기", "enter", p.id) + button("해제", "forget", p.id),
          ),
        )
        .join("") ||
      empty(
        "등록한 기기가 없습니다. 다른 컴퓨터에서도 Sync Vault를 열고 아래에서 등록하세요.",
      );
    $("#nearby").innerHTML =
      m.nearby
        .map((p) =>
          row(
            p.name,
            p.endpoint.address + ":" + p.endpoint.port,
            button("등록", "pair", p.id, "primary"),
          ),
        )
        .join("") || empty("주변에서 새 기기를 기다리고 있습니다.");
    $("#pending").innerHTML = m.pending.map((p) => pairing(p, false)).join("");
    $("#diagnostic").textContent = [
      m.diagnostic,
      "발견 " + m.nearby.length + "대",
      "등록 " + m.peers.length + "대",
      "연결 " + m.peers.filter((p) => p.online).length + "대",
    ].join(" · ");
  }
  if (page === "transfers") renderTransfers(m);
  if (page === "settings") {
    const f = $("#prefs").elements;
    $("#update-prefs").hidden = m.development;
    if (!dirty) {
      for (const k of ["name", "receive", "historyLimit"])
        f[k].value = m.settings[k];
      f.adapter.innerHTML =
        '<option value="">자동 선택</option>' +
        m.adapters
          .map(
            (a) =>
              '<option value="' +
              esc(a.name) +
              '">' +
              esc(a.name + " · " + a.address) +
              "</option>",
          )
          .join("");
      f.adapter.value = m.settings.adapter;
      for (const k of ["login", "text", "image", "updates"])
        f[k].checked = m.settings[k];
      f.shareHistory.checked = !m.settings.paused;
      f.updateCheckIntervalHours.value = String(m.settings.updateCheckIntervalHours);
      f.updateCheckIntervalHours.disabled = !f.updates.checked;
    }
  }
  if (page === "about") {
    const u = m.update;
    $("#about-product").textContent = m.product;
    $("#about-version").textContent = "현재 버전 " + m.version;
    $("#dev-update").hidden = !m.development;
    $("#stable-update").hidden = m.development;
    if (m.development) return;
    $("#update-checked").textContent = u.checkedAt
      ? "마지막 확인 " + new Date(u.checkedAt).toLocaleString("ko-KR")
      : "아직 확인하지 않았습니다.";
    const downloading = u.status === "다운로드 중";
    const retry = u.status === "다운로드 취소됨" || u.status.startsWith("다운로드 중단");
    const status = u.status === "대기" ? "GitHub에서 새 정식 버전을 확인할 수 있습니다." : u.status;
    $("#update-status").textContent = [
      status, u.next && "공개 버전 " + u.next,
      downloading && u.percent + "%", u.later && "전송 완료 후 설치 예정",
    ].filter(Boolean).join(" · ");
    $("#update-notes").textContent = u.notes;
    $("#update-notes").hidden = !u.notes;
    $("#update-progress").hidden = !downloading;
    $("#update-progress").value = u.percent;
    const check = $('#update [data-action="check"]');
    check.disabled = u.busy || u.ready;
    check.textContent = u.status === "버전 확인 중" ? "확인 중…" : "지금 확인";
    const download = $('#update [data-action="download"]');
    download.hidden = u.status !== "다운로드 가능" && !retry;
    download.textContent = retry ? "다시 다운로드" : "다운로드";
    $('#update [data-value="installer"]').hidden = !u.hasInstaller;
    $('#update [data-value="notes"]').hidden = !u.hasReleasePage;
    const manual = $("#manual-install");
    manual.hidden = !u.hasInstaller;
    if (u.hasInstaller) manual.textContent = m.local.os === "darwin"
      ? "메뉴 막대에서 Sync Vault를 종료한 뒤 DMG의 앱을 응용 프로그램 폴더에 대치하세요."
      : "트레이에서 Sync Vault를 종료한 뒤 받은 EXE를 실행하세요.";
    $('#update [data-action="cancel-update"]').hidden = !downloading;
    $('#update [data-action="update-later"]').hidden = !u.ready || u.later;
    $('#update [data-action="update-now"]').hidden = !u.ready;
  }
}
async function pairAt(value) {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(value.trim());
  if (!m) {
    localError = "기기에 표시된 IP:포트를 입력하세요.";
    render();
    return;
  }
  await call("pair", { address: m[1], port: Number(m[2]) });
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.page) {
    nav(b.dataset.page);
    return;
  }
  const a = b.dataset.action,
    v = b.dataset.value;
  if (!a) return;
  if (a === "dismiss") {
    localError = "";
    await call(a);
    return;
  }
  if (a === "pair") {
    const peer = model.nearby.find((p) => p.id === v);
    if (peer) await call("pair", { ...peer.endpoint, id: peer.id });
    return;
  }
  if (await roomAction(a, v, b)) return;
  if (a === "approve" || a === "deny") {
    const p = model.pending.find((p) => p.id === v);
    if (p) await call(a, { id: v, attempt: b.dataset.attempt });
    return;
  }

  if (["retry", "accept", "cancel", "open"].includes(a)) {
    await call("job", { id: v, op: a });
    return;
  }
  if (a === "defaults") dirty = false;
  b.disabled = true;
  try {
    await call(a, v);
  } finally {
    b.disabled = false;
  }
});
$("#connect").onsubmit = (e) => {
  e.preventDefault();
  void pairAt($("#endpoint").value);
};
$("#prefs").oninput = () => (dirty = true);
$("#prefs").onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target.elements,
    s = {
      name: f.name.value,
      receive: f.receive.value,
      adapter: f.adapter.value,
      historyLimit: Number(f.historyLimit.value),
      paused: !f.shareHistory.checked,
      updateCheckIntervalHours: Number(f.updateCheckIntervalHours.value),
    };
  for (const k of ["login", "text", "image", "updates"])
    s[k] = f[k].checked;
  const saved = await call("settings", s);
  if (saved !== null) {
    dirty = false;
    void refresh();
  }
};
$("#choose-folder").onclick = async () => {
  const folder = await call("folder");
  if (folder) {
    dirty = true;
    $("#prefs").elements.receive.value = folder;
  }
};
const interval = $("#prefs").elements.updateCheckIntervalHours;
for (let hours = 1; hours <= 24; hours++) interval.add(new Option(hours + "시간마다", String(hours)));
$("#prefs").elements.updates.onchange = (e) => { interval.disabled = !e.target.checked; };
api.listen(refresh);
api.onPrivacy((peer) => {
  if (page === "room" && (!peer || peer === roomPeer)) {
    clearRoom();
    $("#room-tools").replaceChildren();
    void refresh();
  }
});
api.onRequest(async ({ page, id }) => {
  if (page === "settings") {
    nav("settings");
    $("#prefs").elements.shareHistory.focus();
    return;
  }
  if (!["devices", "transfers"].includes(page)) return;
  nav(page);
  await refresh();
  const action = page === "devices" ? "approve" : "accept";
  const target = document.querySelector(
    '[data-action="' + action + '"][data-value="' + CSS.escape(id) + '"]',
  );
  target?.scrollIntoView({ block: "center" });
  target?.closest("article")?.setAttribute("tabindex", "-1");
  target?.closest("article")?.focus({ preventScroll: true });
});
void refresh();
