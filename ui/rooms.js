let roomPeer = "",
  roomTab = "history",
  crumbs = [],
  roomRows = [],
  nextPage = null;
let roomEpoch = 0,
  fetched = 0,
  fetching = false,
  roomMessage = "";
let folderView = "list", clipFilter = "all";
const roomMarkup = new WeakMap();
function setRoomMarkup(node, html) {
  if (roomMarkup.get(node) === html) return;
  const active = node.contains(document.activeElement) ? document.activeElement : null;
  node.innerHTML = html;
  roomMarkup.set(node, html);
  if (active?.dataset.action) {
    const selector = '[data-action="' + CSS.escape(active.dataset.action) + '"][data-value="' + CSS.escape(active.dataset.value || "") + '"]';
    node.querySelector(selector)?.focus({ preventScroll: true });
  }
}
function clearRoom() {
  ++roomEpoch;
  roomRows = [];
  nextPage = null;
  roomMessage = "";
  fetched = 0;
  fetching = false;
  for (const id of ["room-items", "room-tools", "room-summary"])
    setRoomMarkup(document.getElementById(id), "");
}
const osName = (os) =>
  os === "win32" ? "Windows" : os === "darwin" ? "Mac" : "운영체제 정보 없음";
function peerDetail(p) {
  if (!p.online)
    return p.seen ? "마지막 연결 " + new Date(p.seen).toLocaleString("ko") : "";
  if (!p.compatible) return "상대 앱 업데이트 필요";
  return p.locked ? "잠김" : "";
}
function pairing(p, out) {
  const controls = out
    ? (p.confirmed ? "" : button("코드가 같아요", "pair-confirm", p.attempt, "primary")) +
      button("요청 취소", "pair-cancel", p.attempt)
    : (p.confirmed
        ? ""
        : '<button class="primary" data-action="approve" data-value="' +
          esc(p.id) +
          '" data-attempt="' +
          esc(p.attempt) +
          '">수락</button>') +
      '<button data-action="deny" data-value="' +
      esc(p.id) +
      '" data-attempt="' +
      esc(p.attempt) +
      '">거절</button>';
  return (
    '<article class="pair-card"><strong>' +
    esc(p.name) +
    "</strong><p>" +
    (out
      ? (p.confirmed ? "상대 기기의 수락을 기다리고 있습니다." : "상대 기기 화면과 코드가 같으면 확인하세요.")
      : p.confirmed
        ? "연결을 완료하는 중입니다."
        : "요청을 보낸 기기의 코드와 같으면 수락하세요.") +
    '</p><div class="pair-code">' +
    esc(p.code) +
    '</div><div class="tools">' +
    controls +
    "</div></article>"
  );
}
function deviceCard({ id, name, os, online }, detail, local = false) {
  const platform = osName(os);
  return `<button class="device-card${local ? " local-device" : ""}" data-action="enter" data-value="${esc(id)}">
    <span class="computer" data-os="${esc(os)}" role="img" aria-label="${esc(platform)}" title="${esc(platform)}"></span>
    <span class="device-copy">
      <span class="device-title">
        <strong>${esc(name)}</strong>
        <span class="presence${online ? " online" : ""}">${online ? "온라인" : "오프라인"}</span>
      </span>
      ${detail ? `<small>${esc(detail)}</small>` : ""}
    </span>
    <span class="chevron" aria-hidden="true">›</span>
  </button>`;
}
function renderHome(m) {
  $("#home-requests").innerHTML = m.pending.length
    ? row(
        "기기 연결 요청",
        m.pending.map((p) => p.name).join(", "),
        '<button data-page="devices">코드 확인</button>',
      )
    : "";
  $("#local-card").innerHTML = deviceCard(
    { ...m.local, name: m.settings.name, online: Boolean(m.local.address && m.local.port) },
    m.locked ? "잠김" : "내 공유 공간",
    true,
  );
  $("#peer-cards").innerHTML =
    [...new Set(m.peers.map((p) => osName(p.os)))]
      .map(
        (os) =>
          '<div class="device-group"><h3>' +
          esc(os) +
          '</h3><div class="cards">' +
          m.peers
            .filter((p) => osName(p.os) === os)
            .map((p) => deviceCard(p, peerDetail(p)))
            .join("") +
          "</div></div>",
      )
      .join("") ||
    empty("연결한 기기가 없습니다. 기기 연결에서 주변 기기를 찾아보세요.");
}
function blocked(m) {
  if (m.locked) return "이 기기의 화면이 잠겼습니다.";
  if (roomPeer === m.local.id) return "";
  const p = m.peers.find((p) => p.id === roomPeer);
  if (!p) return "등록이 해제된 기기입니다.";
  return p.online ? peerDetail(p) : "오프라인";
}
async function fetchRoom(more = false) {
  if (page !== "room" || document.hidden || fetching || blocked(model)) return;
  const rev = roomEpoch;
  fetching = true;
  try {
    const folder = roomTab === "folder";
    const result = await api.call(folder ? "vault-list" : "vault-history", {
      peer: roomPeer,
      id: crumbs.at(-1)?.id || "",
      offset: more ? nextPage : 0,
    });
    if (rev !== roomEpoch || page !== "room" || blocked(model)) return;
    roomRows = folder
      ? more
        ? roomRows.concat(result.rows)
        : result.rows
      : result;
    nextPage = folder ? result.next : null;
    roomMessage = "";
  } catch (e) {
    if (rev === roomEpoch) {
      roomRows = [];
      nextPage = null;
      roomMessage = String(e.message).replace(/^.*?Error: /, "");
    }
  } finally {
    if (rev === roomEpoch) {
      fetching = false;
      fetched = Date.now();
      if (page === "room") drawRoom();
    }
  }
}
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
function roomButton(action, value, label, glyph, { compact = false, pressed } = {}) {
  return `<button class="${compact ? "icon-button" : "room-button"}" data-action="${action}" data-value="${esc(value)}" title="${esc(label)}" aria-label="${esc(label)}"${pressed === undefined ? "" : ' aria-pressed="' + pressed + '"'}>${icon(glyph)}${compact ? "" : "<span>" + esc(label) + "</span>"}</button>`;
}
const folderDate = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "2-digit", day: "2-digit" });
const clipDay = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
const clipTime = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit" });
const fileTypes = [
  [/^(png|jpe?g|gif|svg|webp|heic|tiff?|bmp|avif)$/, "이미지", "violet", "image"],
  [/^(xlsx?|csv|tsv|ods|numbers)$/, "스프레드시트", "green", "grid"],
  [/^pdf$/, "PDF 문서", "red"],
  [/^(docx?|hwpx?|odt|pages|txt|md|rtf)$/, "문서", "blue"],
  [/^(pptx?|odp|key)$/, "프레젠테이션", "red"],
  [/^(zip|7z|tar|gz|rar)$/, "압축 파일", "amber", "archive"],
  [/^(mov|mp4|avi|mkv|mp3|m4a|wav|ogg)$/, "미디어", "violet", "media"],
];
function fileRow(r, mine) {
  const ext = /.+\.([^.]+)$/.exec(r.name)?.[1].toLowerCase() || "";
  const [, type, tone, mark = "lines"] = fileTypes.find(([pattern]) => pattern.test(ext)) || [null, "파일", "neutral"];
  const layers = r.dir ? '<use href="#i-file-folder"/>' : `<use href="#i-file-sheet"/><use class="file-mark" href="#mark-${mark}"/>`;
  const glyph = `<svg class="file-glyph ${tone}" aria-hidden="true">${layers}</svg>`;
  const name = glyph + "<strong>" + esc(r.name) + "</strong>";
  const entry = r.dir
    ? `<button class="file-name" data-action="dir" data-value="${esc(r.id)}" title="${esc(r.name)} 열기">${name}</button>`
    : `<div class="file-name" title="${esc(r.name)}">${name}</div>`;
  return `<article class="file-row">
    ${entry}<span class="file-type">${r.dir ? "폴더" : type}${!r.dir && folderView === "grid" ? " · " + size(r.size) : ""}</span>
    <span class="file-modified">${r.modified == null ? "—" : folderDate.format(r.modified)}</span>
    <span class="file-size">${r.dir ? "—" : size(r.size)}</span>
    ${mine ? "" : roomButton("get-item", r.id, "가져오기", "download", { compact: true })}
  </article>`;
}
function folderTools(mine) {
  const rootName = mine ? model.shelf.split(/[\\/]/).pop() : "공유 폴더";
  const trail = [rootName, ...crumbs.map(c => c.name)].map((name, depth) => {
    const title = esc(name);
    const part = depth === crumbs.length
      ? `<span aria-current="location" title="${title}">${title}</span>`
      : `<button data-action="crumb" data-value="${depth}" title="${title}">${title}</button>`;
    return (depth ? icon("chevron") : icon("folder")) + part;
  }).join("");
  return `<div class="explorer-toolbar">
    <div class="path-tools">${crumbs.length ? roomButton("up-dir", "", "상위 폴더", "up", { compact: true }) : ""}
      <div class="folder-path" role="group" aria-label="현재 폴더 경로">${trail}</div>
    </div>
    <div class="toolbar-actions">${mine ? roomButton("shelf-open", "", "공유 폴더 위치 열기", "external", { compact: true }) : ""}
      <div class="view-switch" role="group" aria-label="보기 방식">
        ${roomButton("folder-view", "list", "목록 보기", "list", { compact: true, pressed: folderView === "list" })}
        ${roomButton("folder-view", "grid", "격자 보기", "grid", { compact: true, pressed: folderView === "grid" })}
      </div>
    </div>
  </div>`;
}
function clipboardTools(mine) {
  const options = [["all", "전체"], ["text", "텍스트"], ["image", "이미지"]];
  const filters = options.map(([value, label]) =>
    `<button data-action="clip-filter" data-value="${value}" aria-pressed="${clipFilter === value}">${label}</button>`).join("");
  return `<div class="explorer-toolbar"><div class="clip-filters" role="group" aria-label="기록 종류">${filters}</div>
    ${mine && roomRows.length ? roomButton("clear-history", "", "기록 비우기", "trash") : ""}</div>`;
}
function clipCard(r, mine) {
  const image = r.kind === "image";
  const preview = esc(r.preview || (image ? "PNG 이미지" : "서식 있는 텍스트"));
  return `<article class="clip-card">
    <div class="clip-meta"><span class="clip-kind ${image ? "image-kind" : ""}">${icon(image ? "image" : "text")}${image ? "이미지" : "텍스트"}</span>
      <time>${Number.isNaN(new Date(r.time).getTime()) ? "" : clipTime.format(r.time)}</time></div>
    <div class="clip-preview${r.thumb ? " with-image" : ""}">${r.thumb ? `<img class="clip-thumb" alt="클립보드 이미지 미리보기" src="data:image/png;base64,${esc(r.thumb)}">` : ""}<strong>${preview}</strong></div>
    <div class="clip-actions">${roomButton("copy-item", r.id, "내 클립보드에 복사", "copy")}
      ${mine ? roomButton("delete-item", r.id, "삭제", "trash", { compact: true }) : ""}</div>
  </article>`;
}
function clipGroups(records, mine) {
  const groups = new Map();
  for (const record of records) {
    const day = Number.isNaN(new Date(record.time).getTime()) ? "날짜 정보 없음" : clipDay.format(record.time);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(record);
  }
  const today = clipDay.format(Date.now());
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const previous = clipDay.format(yesterday);
  return [...groups].map(([day, items]) => {
    const relative = day === today ? "오늘" : day === previous ? "어제" : "";
    return `<div class="clip-group"><h2>${relative || day}${relative ? "<small>" + day + "</small>" : ""}</h2>
      <div class="clip-grid">${items.map(r => clipCard(r, mine)).join("")}</div></div>`;
  }).join("");
}
function roomEmpty(glyph, title, detail = "") {
  return `<div class="empty explorer-empty"><span class="empty-glyph">${icon(glyph)}</span><strong>${esc(title)}</strong>${detail ? "<p>" + esc(detail) + "</p>" : ""}</div>`;
}
function drawRoom() {
  const mine = roomPeer === model.local.id, folder = roomTab === "folder";
  const error = blocked(model);
  setRoomMarkup($("#room-tools"), error ? "" : folder ? folderTools(mine) : clipboardTools(mine));
  const records = folder || clipFilter === "all" ? roomRows : roomRows.filter(r => r.kind === clipFilter);
  let contents, summary = "";
  if (error || roomMessage) {
    contents = roomEmpty(error ? "lock" : "refresh", error || roomMessage);
  } else if (!fetched && !records.length) {
    contents = roomEmpty("refresh", "불러오는 중…");
  } else if (folder) {
    const headers = `<div class="file-columns" aria-hidden="true"><span>이름</span><span>종류</span><span class="file-modified">수정한 날짜</span><span class="file-size">크기</span></div>`;
    contents = records.length
      ? `<div class="file-list ${folderView}${mine ? "" : " remote"}">${folderView === "list" ? headers : ""}${records.map(r => fileRow(r, mine)).join("")}</div>`
      : roomEmpty("folder", "이 폴더는 비어 있습니다.", mine && !crumbs.length ? "공유 폴더 위치 열기를 눌러 공유할 파일을 넣어 주세요." : "");
    if (nextPage !== null) contents += '<div class="load-more">' + button("더 보기", "more") + "</div>";
    summary = icon("folder") + `<span>${records.length}개 항목${nextPage !== null ? " 표시 중" : ""}</span>`;
  } else {
    contents = records.length ? clipGroups(records, mine) : roomEmpty("clip",
      roomRows.length ? "이 종류의 기록이 없습니다." : "공개된 클립보드 기록이 없습니다.",
      mine && model.settings.paused && !roomRows.length ? "설정에서 클립보드 기록 수집 및 공유를 켤 수 있습니다." : "");
    summary = icon("clip") + `<span>${records.length}개 기록</span>`;
    if (mine) summary += `<span class="summary-end">최근 ${esc(model.settings.historyLimit)}건 · ${model.settings.paused ? "기록 일시 중지" : "기록 공유 중"}</span>`;
  }
  setRoomMarkup($("#room-items"), contents);
  setRoomMarkup($("#room-summary"), summary);
}
function renderRoom(m) {
  const p = m.peers.find((p) => p.id === roomPeer),
    mine = roomPeer === m.local.id;
  $("#room-name").textContent = mine ? m.settings.name : p?.name || "기기";
  $("#room-os").textContent =
    (mine ? "이 기기" : "등록한 기기") +
    " · " +
    osName(mine ? m.local.os : p?.os);
  $("#room-computer").dataset.os = mine ? m.local.os : p?.os || "";
  const online = mine ? Boolean(m.local.address && m.local.port) : Boolean(p?.online);
  $("#room-presence").classList.toggle("online", online);
  $("#room-presence").textContent = online ? "온라인" : "오프라인";
  for (const b of document.querySelectorAll(".switch button"))
    b.setAttribute("aria-pressed", String(b.dataset.value === roomTab));
  if (blocked(m)) {
    if (roomRows.length || fetching || fetched) clearRoom();
    drawRoom();
    return;
  }
  drawRoom();
  if (!fetched) void fetchRoom();
}
async function roomAction(a, v, b) {
  if (a === "enter" || a === "local-room") {
    if (!model) return true;
    clearRoom();
    roomPeer = a === "local-room" ? model.local.id : v;
    roomTab = a === "local-room" ? v : "history";
    clipFilter = "all";
    crumbs = [];
    nav("room");
    return true;
  }
  if (a === "clip-filter" || a === "folder-view") {
    if (a === "clip-filter") clipFilter = v;
    else folderView = v;
    drawRoom();
    return true;
  }
  if (a === "tab" || a === "reload-room" || a === "dir" || a === "up-dir" || a === "crumb") {
    if (a === "tab") {
      if (roomTab === v) return true;
      roomTab = v;
      clipFilter = "all";
      crumbs = [];
    }
    if (a === "dir") {
      const item = roomRows.find((r) => r.id === v);
      if (!item) return true;
      crumbs.push(item);
    }
    if (a === "up-dir") crumbs.pop();
    if (a === "crumb") crumbs = crumbs.slice(0, Number(v));
    clearRoom();
    renderRoom(model);
    renderNavigation();
    return true;
  }
  if (a === "more") {
    await fetchRoom(true);
    return true;
  }
  if (a === "get-item" || a === "copy-item") {
    const item = roomRows.find((r) => r.id === v);
    if (!item) return true;
    b.disabled = true;
    const result = await call(a === "get-item" ? "vault-get" : "vault-copy", {
      peer: roomPeer,
      id: v,
      name: item.name,
    });
    if (result !== null) {
      if (a === "get-item") {
        requestedJob = result;
        nav("transfers");
      } else {
        localError = "내 클립보드에 복사했습니다.";
        render();
      }
    }
    b.disabled = false;
    return true;
  }
  if (a === "delete-item" || a === "clear-history") {
    if (
      a === "clear-history" &&
      !window.confirm("이 기기의 클립보드 기록을 모두 비울까요?")
    )
      return true;
    await call(a === "delete-item" ? "history-delete" : "history-clear", v);
    clearRoom();
    await refresh();
    return true;
  }
  return false;
}
document.addEventListener("visibilitychange", () => {
  if (page === "room") {
    clearRoom();
    if (!document.hidden) void refresh();
  }
});
setInterval(() => {
  if (
    page === "room" &&
    !document.hidden &&
    !fetching &&
    Date.now() - fetched > 3000 &&
    roomRows.length <= 60
  )
    void fetchRoom();
}, 3000);
