"use strict";

const $ = (id) => document.getElementById(id);
const node = (tag, text, cls = "") => {
  const elem = document.createElement(tag);
  elem.textContent = text;
  elem.className = cls;
  return elem;
};
const fmt = (n) => (Number.isSafeInteger(n) && n >= 0 ? n.toLocaleString("zh-CN") : "—");
let zone, offsetMinutes;
function stamp(t) {
  if(typeof t==='string'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(t))return t.slice(5);
  if (!Number.isFinite(t) || t <= 0 || t >= 253402214400) return "—";
  try {
    if (!zone && Number.isInteger(offsetMinutes))
      return new Date(t * 1000 + offsetMinutes * 60000).toISOString().slice(5, 16).replace("T", " ");
    return new Date(t * 1000).toLocaleString("zh-CN", {
      timeZone: zone,
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    return "—";
  }
}

const day = (s) => (typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s) ? s : "—");
const states = new Map([
  ["ready", "独立运行"],
  ["empty", "等候快照"],
  ["updating", "正在同步"],
  ["error", "同步异常"],
]);
const warnings = new Map([
  ["snapshot", "当前快照校验未通过，等候下一轮同步。"],
  ["search", "最近一次检索未完成，统计可能不完整。"],
  ["encoder", "向量服务暂不可用，部分查询可能只用文字检索。"],
  ["storage", "检索记录暂时无法读取或保存。"],
]);
const labels = [...document.querySelectorAll("th")].map((th) => th.textContent);
let target = "local";
let channel = "all";
let recent = [];
let expanded = false;
let sequence = 0;
let timer;

const tone = window.matchMedia("(prefers-color-scheme:dark)");
let darkMode = document.documentElement.dataset.theme
  ? document.documentElement.dataset.theme === "dark"
  : tone.matches;
window.AstrBotPluginView?.onContext?.((ctx) => {
  darkMode = ctx.isDark ?? tone.matches;
  colorMode();
});
function colorMode() {
  document.documentElement.dataset.theme = darkMode ? "dark" : "light";
  $("theme").setAttribute("aria-pressed", String(darkMode));
}
colorMode();
$("theme").onclick = () => {
  darkMode = !darkMode;
  colorMode();
};
const icons = [
  "M4 7v14h13v-3 M8 3v14h12V3Z M11 8h6m-6 4h4",
  "M8 6a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0 M21 10a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0 M12 19a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0 M8 7l8 2m1 3-6 5M6 9l3 7",
  "M12 3 2 8l10 5 10-5Z M3 12l9 5 9-5M3 16l9 5 9-5",
  "M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z M12 8v8M8 12h8",
  "M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9l-5 4v-4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z M8 9h8m-8 4h5",
];
function invIcon(i) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(el.namespaceURI, "path");
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("aria-hidden", "true");
  path.setAttribute("d", icons[i]);
  el.append(path);
  return el;
}

function inventory(counts) {
  const entities = [
    ["独立收录", counts.new, "当前可见记录"],
    ["有效片段", counts.fragments, "已排除过期内容"],
    ["待补向量", counts.pending, "待建立索引"],
    ["异议更正", counts.revisions, "更正记录"],
    ["已归档", counts.archived, "不参与自动检索"],
  ];

  $("inventory").replaceChildren(
    ...entities.map(([label, number, caption], i) => {
      const item = document.createElement("div");
      item.append(node("dt", label), node("dd", fmt(number)), node("small", caption));
      item.firstChild.prepend(invIcon(i));
      return item;
    }),
  );
  $("sourceTitle").textContent = "来源与保护";
  $("sources").textContent =
    "社区见闻 " +
    fmt(counts.community) +
    " 段 · 社区互动 " +
    fmt(counts.exchanges) +
    " 段 · 旧措辞停用 " +
    fmt(counts.retired) +
    " 段";
  $("checks").textContent = "已归档或过期的内容不作为当前事实。";
}

function compare(m) {
  $("sample").textContent = fmt(m.total) + " 次检索";
  const results = [
    ["初筛记录", m.candidates],
    ["选中片段", m.hits],
    ["行动回执", m.external],
  ];
  const max = Math.max(1, ...results.map(([, v]) => (Number.isSafeInteger(v) ? v : 0)));
  $("bars").replaceChildren(
    ...results.map(([label, value]) => {
      const line = node("div", "", "bar");
      const track = document.createElement("i");
      const bar = document.createElement("em");
      bar.style.width = (Number.isSafeInteger(value) && value > 0 ? (100 * value) / max : 0) + "%";
      track.append(bar);
      line.append(node("span", label), track, node("strong", fmt(value)));
      return line;
    }),
  );
  $("compareNote").textContent =
    m.total > 0
      ? "私聊 " + fmt(m.owner) + " 次。片段按事件筛选，回执单列。"
      : "等候第一条符合条件的私聊样本。";
  $("method").textContent = "混合检索 " + fmt(m.hybrid) + " 次";
  const measures = [
    ["多节点叙事", m.with_timeline, "次"],
    ["有原话依据", m.quotes, "处"],
    ["涉及纠正", m.corrected, "次"],
    ["排除记录", m.blocked, "条"],
  ];
  $("narrative").replaceChildren(
    ...measures.map(([label, number, unit]) => {
      const group = document.createElement("div");
      const amount = node("dd", fmt(number));
      amount.append(node("small", unit));
      group.append(node("dt", label), amount);
      return group;
    }),
  );
  $("narrativeNote").textContent =
    "本次启动后失败 " + fmt(m.failed) + " 次 · 跳过 " + fmt(m.dropped) + " 次。原话可追溯不代表事实已核实。";
}

function drawRows() {
  const selected = recent.filter((x) => channel === "all" || x.channel === channel);
  const visible = expanded ? selected : selected.slice(0, 6);
  $("filters").hidden = !recent.some((r) => r.channel === "peer");
  $("filters")
    .querySelectorAll("button")
    .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.channel === channel)));
  $("empty").hidden = !!selected.length;
  $("empty").textContent = !recent.length
    ? "目前还没有可显示的检索记录。"
    : "本组样本中还没有这个渠道的记录。";
  $("records").hidden = !selected.length;
  $("rows").replaceChildren(
    ...visible.map((r) => {
      const row = document.createElement("tr");
      const columns = [
        stamp(r.at),
        !!r.hybrid ? "混合" : "文字",
        fmt(r.candidates) + " / " + fmt(r.hits),
        fmt(r.external),
        fmt(r.steps) + " / " + fmt(r.quotes),
        day(r.oldest),
        fmt(r.blocked) + " / " + fmt(r.corrections),
        fmt(r.ms) + " ms",
      ];
      columns.forEach((v, i) => {
        const cell = node("td", v);
        if (i === 0) cell.append(node("b", r.channel === "peer" ? "串门" : "私聊", r.channel));
        cell.dataset.label = labels[i];
        row.append(cell);
      });
      return row;
    }),
  );
  $("more").hidden = selected.length <= 6;
  $("more").textContent = expanded ? "收起记录" : "查看全部 " + selected.length + " 条";
  $("more").setAttribute("aria-expanded", String(expanded));
}

function showMessage(text, warn = false) {
  $("message").classList.toggle("warn", warn);
  $("message").textContent = text;
}

let detailSeq = 0,
  offset = 0;
const basisNames = {
  history: "聊天原文",
  snapshot: "原话快照",
  partial: "部分记录",
  missing: "待溯源",
  blocked: "来源受限",
  conflict: "来源冲突",
  live: "本地记录",
};
function clearDetail() {
  ++detailSeq;
  $("inspect").open = false;
  $("query").value = "";
  $("matches").replaceChildren();
}
function proof(data) {
  const evidence = data.evidence || {};
  const quotes = evidence.claims?.quote || 0;
  const notes = evidence.claims?.note || 0;
  const total = quotes + notes;
  $("proof").hidden = false;
  $("percent").textContent = fmt(total);
  $("covered").textContent = "可见记录";
  $("segments").replaceChildren();
  $("legend").replaceChildren();
  for (const [label, n, color] of [
    ["对话", quotes, "var(--tone)"],
    ["手记", notes, "var(--teal)"],
  ]) {
    if (n > 0) {
      const strip = node("i", "");
      strip.style.flex = String(n);
      strip.style.background = color;
      $("segments").append(strip);
    }
    const key = node("span", label + " " + fmt(n));
    key.style.borderColor = color;
    $("legend").append(key);
  }
  $("work").replaceChildren();
  for (const [label, n] of [
    ["对话记录", quotes],
    ["手记", notes],
    ["行动回执", evidence.receipts],
    ["关联记录", evidence.edges],
  ]) {
    const tile = node("div", "");
    tile.append(node("span", label), node("b", fmt(n)));
    $("work").append(tile);
  }
  const details = target === "local" && data.details_enabled === true;
  $("integrity").textContent = details ? "可查看明细" : "仅显示统计";
  $("scopeInfo").textContent =
    target === "peer"
      ? "配对端只提供汇总统计。"
      : details
        ? "管理员可查看本地记录。口述与手记仅证明当时的说法，执行结果需另查回执。"
        : "如需查看原文，请在「记忆与检索」中开启「允许面板查看明细」。";
  $("inspect").hidden = !details;
  if (!details || data.message) clearDetail();
}

async function loadMatches(n = 0) {
  if (target !== "local" || $("inspect").hidden || !$("inspect").open) return;
  const seq = ++detailSeq;
  offset = n;
  $("matches").textContent = "正在核对本机记录…";
  try {
    const sdk = window.AstrBotPluginView;
    await sdk.ready();
    const response = await sdk.apiGet("recall/status", {
      target: "local",
      detail: "1",
      q: $("query").value.trim(),
      offset: String(offset),
    });
    if (seq !== detailSeq || target !== "local") return;
    const rows = (response.data ?? response).rows;
    $("matches").replaceChildren();
    if (!rows?.length) $("matches").textContent = "本页没有符合条件的可见记录";
    for (const r of rows) {
      const card = node("article", "");
      const lane = { owner: "本机", peer: "配对交流", legacy: "旧会话" }[r.lane] || "";
      card.append(
        node("b", "#" + r.id + " · " + lane + " · " + r.kind + " · " + r.stage),
        node(
          "small",
          r.at +
            (r.through && r.at !== r.through ? " 至 " + r.through : "") +
            " · " +
            (basisNames[r.basis] || "待核"),
        ),
        node("p", r.line),
        node(
          "small",
          r.reason +
            (r.said ? " · 提及于 " + r.said : "") +
            (r.links ? " · 关联回执 " + r.links : "") +
            (r.partial ? " · 部分受保护" : ""),
        ),
      );
      $("matches").append(card);
    }
    window.bookStage?.read();
    $("page").textContent = "第 " + (1 + Math.floor(offset / 120)) + " 页";
    $("prev").disabled = !offset;
    $("next").disabled = !(response.data ?? response).more;
  } catch {
    if (seq === detailSeq) $("matches").textContent = "暂时无法读取本机明细";
  }
}
$("inspect").ontoggle = () => {
  if ($("inspect").open) loadMatches();
  else {
    detailSeq++;
    $("matches").replaceChildren();
  }
};
$("find").onsubmit = (ev) => {
  ev.preventDefault();
  loadMatches();
};
$("prev").onclick = () => loadMatches(Math.max(0, offset - 120));
$("next").onclick = () => loadMatches(offset + 120);
function renderCalendar(calendar) {
  const box = $("calendar");
  box.replaceChildren();
  box.hidden = true;
  const today = Date.parse((calendar?.today || "") + "T00:00:00Z");
  if (!Number.isFinite(today) || target !== "local") return;
  for (const [key, label] of [
    ["birthday", "角色生日"],
    ["met", "相识日期"],
  ]) {
    const date = day(calendar?.[key]);
    const start = Date.parse(date + "T00:00:00Z");
    if (!Number.isFinite(start) || today < start) continue;
    const card = node("div", "");
    const days = Math.floor((today - start) / 86400000);
    const time = node("time", date);
    time.dateTime = date;
    const caption =
      date.slice(5) === calendar.today.slice(5)
        ? key === "birthday"
          ? "今天生日"
          : "今天是纪念日"
        : "已过 " + fmt(days) + " 天";
    card.append(node("b", label), time, node("strong", caption));
    box.append(card);
  }
  box.hidden = !box.childElementCount;
}

function render(data) {
  proof(data);
  if (target === "local") $("devices").hidden = data.allow_peer !== true;
  $("name").textContent =
    target === "peer"
      ? "配对端汇总"
      : data.display_name
        ? String(data.display_name).slice(0, 24) + "的记忆"
        : "本地记忆";
  $("mode").textContent = states.get(data.state) || "状态待核";
  $("mode").classList.toggle("wait", data.state !== "ready" || !!data.last_error);
  $("embedding").textContent =
    data.embedding_enabled == null ? "—" : data.embedding_enabled ? "已启用" : "未启用";
  zone = data.timezone || undefined;
  offsetMinutes = data.utc_offset_minutes;
  $("zoneName").textContent = target === "peer" ? "配对端汇总" : zone || "服务器时间";
  renderCalendar(data.calendar);
  $("lastRun").textContent = stamp(data.last_run);
  if (data.last_error || data.state === "error") {
    showMessage(warnings.get(data.last_error) || "本轮检索遇到异常，请稍后刷新。", true);
  } else showMessage(data.message || "");
  inventory(data.counts || {});

  compare(data.metrics || {});
  $("recent").hidden = target !== "local";
  recent =
    target === "local" && Array.isArray(data.recent)
      ? data.recent.filter((r) => r && ["owner", "peer"].includes(r.channel)).sort((a, b) => b.at - a.at)
      : [];
  drawRows();
  $("view").hidden = false;
  window.bookStage?.book(data.last_run, !!data.last_error || data.state === "error");
}

async function refresh() {
  clearTimeout(timer);
  if (document.hidden) return;
  const current = ++sequence;
  const requested = target;
  $("refresh").disabled = true;
  if ($("view").hidden) showMessage(requested === "peer" ? "正在读取配对端统计…" : "正在读取本机统计…");
  let timeout;
  try {
    const sdk = window.AstrBotPluginView;
    if (!sdk) throw new Error("Dashboard unavailable");
    await sdk.ready();
    const response = await Promise.race([
      sdk.apiGet("recall/status", { target: requested }),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Timeout")), 35000);
      }),
    ]);
    if (current !== sequence) return;
    const data = response?.data ?? response;
    if (requested === "local" && (data?.configured === false || data?.state === "inactive")) {
      clearDetail();
      $("view").hidden = true;
      $("devices").hidden = true;
      $("setup").hidden = false;
      $("setupStatus").textContent = data.message || "";
      showMessage("");
      return;
    }
    $("setup").hidden = true;
    if (requested === "peer" && data?.online === false) {
      $("view").hidden = true;
      showMessage("暂时连不上配对端，请检查配对插件和统计共享设置。", true);
      return;
    }
    if (data?.online !== true || !states.has(data.state)) throw new Error("Unexpected dashboard status");

    render(data);
    if (!document.hidden) timer = setTimeout(refresh, 45000);
  } catch {
    if (current !== sequence) return;
    clearDetail();
    $("view").hidden = true;
    $("setup").hidden = true;
    showMessage(
      "未读取到" + (requested === "peer" ? "配对端" : "本机") + "统计。请检查管理账号和连接，稍后点击刷新。",
      true,
    );
  } finally {
    clearTimeout(timeout);
    if (current === sequence) $("refresh").disabled = false;
  }
}

$("devices")
  .querySelectorAll("button")
  .forEach((b) => {
    b.onclick = () => {
      if (b.dataset.target === target) return;
      clearDetail();
      target = b.dataset.target;
      channel = "all";
      recent = [];
      expanded = false;
      $("view").hidden = true;
      $("devices")
        .querySelectorAll("button")
        .forEach((other) => other.setAttribute("aria-pressed", String(other === b)));
      refresh();
    };
  });
$("filters")
  .querySelectorAll("button")
  .forEach((b) => {
    b.onclick = () => {
      channel = b.dataset.channel;
      window.bookStage?.read();
      expanded = false;
      drawRows();
    };
  });
$("more").onclick = () => {
  expanded = !expanded;
  drawRows();
};
$("refresh").onclick = refresh;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearTimeout(timer);
    clearDetail();
  } else if (!$("refresh").disabled) refresh();
});
refresh();
