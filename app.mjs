import { byId, EXAMPLE, heroes, traits, SONA, SMEECH, RAKAN } from "./data.mjs";
import { solve } from "./solver.mjs";

const $ = id => document.getElementById(id);
const stages = { open: "合奏过渡", unlock: "解锁史密奇", end: "琴女大成" };
const MAX_PICKS = 7;
const displayName = hero => (["努努和威朗普", "蒙多医生", "烈娜塔·戈拉斯克"].includes(hero.name) ? hero.alias : hero.name);
const normalize = value => value.trim().normalize("NFKC").toLowerCase();
const preparedHeroes = heroes.map(hero => ({
  ...hero, terms: [hero.name, hero.alias].filter(Boolean).map(normalize),
  searchable: normalize([hero.name, hero.alias, ...hero.traits].join(" ")),
}));
const findHero = value => preparedHeroes.find(hero => hero.terms.includes(normalize(value)));
let picks = [];
let example = false;
let costFilter = 0;
let activeStage = "unlock";
let boards = null;
let lastOptions = null;
let request = 0;
let running = false;
let dirty = false;
let worker;
try {
  worker = new Worker(new URL("./worker.mjs", import.meta.url), { type: "module" });
  worker.addEventListener("message", ({ data }) => receive(data));
  worker.addEventListener("error", () => {
    worker.terminate();
    worker = null;
    if (running && lastOptions) runLocally(request, lastOptions);
  });
} catch {
  worker = null;
}

function el(tag, cls, value) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value != null) node.textContent = value;
  return node;
}

function button(cls, value, onClick) {
  const node = el("button", cls, value);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function noteError(message = "") {
  $("input-error").hidden = !message;
  $("input-error").textContent = message;
}

function clearStaleResults() {
  if (running) {
    request++;
    running = false;
    $("compute").disabled = false;
  }
  dirty = true;
  boards = null;
  noteError();
  renderResults();
}

function changePicks(id) {
  if (picks.includes(id)) {
    picks = picks.filter(chosen => chosen !== id);
  } else {
    if (picks.length >= MAX_PICKS) {
      noteError("已选满 " + MAX_PICKS + " 名。先移除一名弈子，再添加。");
      return;
    }
    picks = [...picks, id];
  }
  example = false;
  clearStaleResults();
  renderPicks();
  renderRoster();
}

function renderPicks() {
  $("count").textContent = picks.length + " / " + MAX_PICKS;
  $("sample-note").textContent = example ? " 当前为示例对局。" : "";
  const slots = Array.from({ length: Math.min(MAX_PICKS, Math.max(6, picks.length + 1)) }, (_, index) => {
    const id = picks[index];
    if (!id) return el("span", "pick empty", "＋");
    const hero = byId.get(id);
    const node = button("pick", null, () => {
      changePicks(id);
      $("search").focus();
    });
    node.title = hero.name + " · 点击移除";
    node.setAttribute("aria-label", "移除" + hero.name);
    node.append(el("span", "name", displayName(hero)), el("span", "", "×"));
    return node;
  });
  $("picks").replaceChildren(...slots);
}

function renderFilters() {
  const controls = [0, 1, 2, 3, 4, 5, 7].map(cost => {
    const node = button("filter", cost ? cost + "费" : "全部", () => {
      costFilter = cost;
      for (const filter of $("filters").children) filter.setAttribute("aria-pressed", String(filter === node));
      $("roster").scrollTop = 0;
      renderRoster();
    });
    node.setAttribute("aria-pressed", String(cost === costFilter));
    return node;
  });
  $("filters").replaceChildren(...controls);
}

function renderRoster() {
  const query = normalize($("search").value);
  const focusId = document.activeElement?.dataset.pick;
  const roster = preparedHeroes.filter(hero => hero.id !== SONA && hero.id !== SMEECH
    && (!costFilter || hero.cost === costFilter) && hero.searchable.includes(query));
  const nodes = roster.map(hero => {
    const node = button("roster-button", null, () => changePicks(hero.id));
    node.dataset.cost = hero.cost;
    node.dataset.pick = hero.id;
    node.title = [hero.name, ...hero.traits].join(" · ");
    node.setAttribute("aria-label", hero.name + "，" + hero.cost + "费");
    node.setAttribute("aria-pressed", String(picks.includes(hero.id)));
    node.append(el("span", "cost", hero.cost), el("span", "name", displayName(hero)));
    return node;
  });
  $("roster").replaceChildren(...(nodes.length ? nodes : [el("p", "empty-roster", "没有匹配的弈子")]));
  if (focusId) nodes.find(node => node.dataset.pick === focusId)?.focus({ preventScroll: true });
}

function fillOptions(select, items) {
  for (const [value, title] of items) {
    const option = el("option", "", title);
    option.value = value;
    select.append(option);
  }
}

function updateHolders() {
  const select = $("emblem-holder");
  const previous = select.value;
  select.length = 1;
  select.disabled = !$("emblem").value;
  if (select.disabled) return;
  const available = heroes.filter(hero => !hero.traits.includes($("emblem").value) && hero.id !== SMEECH);
  fillOptions(select, available.map(hero => [hero.id, hero.name]));
  if (available.some(hero => hero.id === previous)) select.value = previous;
}

function tokens(input) {
  return input.trim().split(/[\s、，,；;]+/).filter(Boolean);
}

function parseHeroes(id) {
  const value = tokens($(id).value);
  return [...new Set(value.map(name => {
    const hero = findHero(name);
    if (!hero) throw new Error("找不到「" + name + "」，请用弈子全名或常用简称。");
    return hero.id;
  }))];
}

function getOptions() {
  const owned = parseHeroes("owned");
  const blocked = parseHeroes("blocked");
  if (blocked.includes(SONA) || blocked.includes(SMEECH)) throw new Error("大成方案需要娑娜和史密奇，请从排除名单移除这两张弈子。");
  if (owned.some(id => blocked.includes(id))) throw new Error("同一弈子同时出现在可用和排除名单，请核对。");
  if (owned.filter(id => byId.get(id).name.startsWith("阿卡丽（")).length > 1) {
    throw new Error("一局只能解锁一种阿卡丽，请在可用名单保留本局的形态。");
  }
  const stars = Object.fromEntries(tokens($("stars").value).map(token => {
    const match = normalize(token).match(/^(.+?)[=:：]?([1-4])星?$/);
    const hero = match && findHero(match[1]);
    const canGainKda = hero && ((hero.id === SONA && $("guest").value === "K/DA") ||
      (hero.id === $("emblem-holder").value && $("emblem").value === "K/DA"));
    if (!hero || (!hero.traits.includes("K/DA") && !canGainKda)) throw new Error("星级格式示例：妮蔻2、蕾欧娜2。请填写带 K/DA 的弈子。");
    return [hero.id, Number(match[2])];
  }));
  if ($("emblem").value && !$("emblem-holder").value) throw new Error("请选择纹章携带者。");
  return {
    selected: [...picks], owned, blocked, stars,
    opening: Number($("opening").value), ending: Number($("ending").value),
    emblem: $("emblem").value, emblemHolder: $("emblem-holder").value,
    guest: $("guest").value, otherUnlocks: $("other").checked,
  };
}

function receive(data) {
  if (data.request !== request) return;
  $("compute").disabled = false;
  running = false;
  boards = data.result ?? null;
  dirty = false;
  if (!boards) noteError("计算失败，请再试一次。");
  renderResults();
}

function runLocally(current, options) {
  setTimeout(() => {
    if (current !== request) return;
    try {
      receive({ request: current, result: solve(options) });
    } catch {
      receive({ request: current });
    }
  }, 20);
}

function compute() {
  noteError();
  try {
    lastOptions = getOptions();
  } catch (error) {
    $("advanced").open = true;
    noteError(error.message);
    return;
  }
  request++;
  running = true;
  $("compute").disabled = true;
  renderResults();
  if (worker) worker.postMessage({ request, options: lastOptions });
  else runLocally(request, lastOptions);
}

const listNames = ids => ids.map(id => displayName(byId.get(id))).join("、");
const notes = (container, label, value) => {
  const line = el("p");
  line.append(el("strong", "", label + " "), document.createTextNode(value));
  container.append(line);
};

function unitCard(id, board) {
  const hero = byId.get(id);
  const isCollab = lastOptions.selected.includes(id) || id === SONA;
  const item = el("div", "unit" + (isCollab ? " collab" : ""));
  item.dataset.cost = hero.cost;
  const meta = el("div", "unit-meta");
  const ability = id === SONA ? "主C" : id === SMEECH ? "核心" : id === RAKAN ? "可选7费" : hero.tank ? "前排" : "";
  meta.append(el("span", "cost", hero.cost + "费"), el("span", "tag", isCollab ? "◆ 合奏" : ability));
  let native = [...hero.traits.filter(trait => trait !== "合奏")];
  if (id === SONA && board.guests) native.push(board.guests + "客串");
  if (id === lastOptions.emblemHolder && lastOptions.emblem) native.push(lastOptions.emblem + "纹章");
  item.title = hero.name + (ability ? " · " + ability : "") + " · " + native.join("、");
  item.append(meta, el("strong", "", displayName(hero)), el("small", "", native.join(" · ")));
  return item;
}

function boardSummary(board) {
  if (activeStage === "unlock") return board.active >= 9 ? "满足羁绊门槛" : "还差 " + (9 - board.active) + " 个羁绊";
  if (activeStage === "open") return board.collab >= 3 ? (board.collab >= 5 ? "5 合奏已激活" : "3 合奏已激活") : "仍缺 " + (3 - board.collab) + " 个合奏弈子";
  return board.collab >= 3 ? "双 7 费 · " + board.collab + " 合奏弈子" : "双 7 费";
}

function describeBoard(board, index) {
  const main = el("article", "panel board");
  const inner = el("div", "board-inner");
  const heading = el("div", "board-head");
  const description = el("div");
  description.append(
    el("h3", "", (index === 0 ? "推荐 · " : "") + stages[activeStage]),
    el("p", "", board.population + " 人口 · " + board.active + " 个非单人羁绊 · " + board.cost + " 金"),
  );
  const warning = (activeStage === "unlock" && board.active < 9) || (activeStage === "open" && board.collab < 3);
  heading.append(description, el("span", "pill" + (warning ? " warn" : ""), boardSummary(board)));
  const cards = el("div", "cards");
  cards.append(...board.ids.map(id => unitCard(id, board)));
  const traitList = el("div", "traits");
  const details = el("p", "trait-detail");
  details.hidden = true;
  const sortTraits = t => t.name === "合奏" ? 0 : t.name === "爵士乐" ? 1 : 2;
  for (const trait of [...board.enabled].sort((a,b) => sortTraits(a) - sortTraits(b))) {
    const chip = button("trait" + (sortTraits(trait) < 2 ? " focus" : ""), null, () => {
      const wasOpen = chip.getAttribute("aria-pressed") === "true";
      for (const sibling of traitList.children) sibling.setAttribute("aria-pressed", "false");
      chip.setAttribute("aria-pressed", String(!wasOpen));
      details.hidden = wasOpen;
      details.textContent = trait.name + "由 " + listNames(trait.units) + " 激活";
    });
    chip.setAttribute("aria-pressed", "false");
    chip.append(el("b", "", trait.count + (trait.name === "K/DA" ? "★" : "")), el("span", "", trait.name));
    traitList.append(chip);
  }
  const boardNotes = el("div", "board-notes");
  if (activeStage === "open") {
    notes(boardNotes, "琴女进度", board.collab >= 3 ? "打玩家对战累计 20 次「灵光一闪」，随后可换阵。" : "找到第 3 名合奏弈子后，开始累计「灵光一闪」。");
  } else {
    const previous = boards[activeStage === "unlock" ? "open" : "unlock"][0]?.ids ?? [];
    const enter = board.ids.filter(id => !previous.includes(id));
    const leave = previous.filter(id => !board.ids.includes(id));
    if (enter.length && previous.length) notes(boardNotes, "补入", listNames(enter));
    if (leave.length) notes(boardNotes, "换下", listNames(leave));
    if (activeStage === "unlock") {
      if (board.active >= 9) notes(boardNotes, "解锁条件", "升到 9 级，摆齐上方羁绊，再从商店搜史密奇。");
      if (board.active < 9) notes(boardNotes, "调整条件", "可以放宽排除名单，或填入对局已有的纹章与星级后重算。");
    } else {
      notes(boardNotes, "成型条件", "9 级先解锁史密奇，10 级且灵光一闪累计 20 次后搜琴女。");
      if (board.population === 11) notes(boardNotes, "额外人口", "需要游戏内额外的人口来源。");
      if (board.guests) notes(boardNotes, "琴女客串", board.guests + "，请在局内选择对应乐队。");
    }
  }
  if (board.extraLocks.length) notes(boardNotes, "另需解锁", listNames(board.extraLocks));
  if (lastOptions.emblem && board.ids.includes(lastOptions.emblemHolder)) {
    notes(boardNotes, "纹章", byId.get(lastOptions.emblemHolder).name + "携带" + lastOptions.emblem + "纹章。");
  }
  inner.append(heading, cards, traitList, details, boardNotes);
  const end = el("div", "board-footer");
  const buttonCopy = button("copy", "复制名单", async () => {
    const summary = stages[activeStage] + "｜" + board.population + "人口 · " + board.active + "羁绊\n"
      + board.ids.map(id => byId.get(id).name).join("、") + "\n"
      + board.enabled.map(trait => trait.count + trait.name).join(" · ");
    try {
      await navigator.clipboard.writeText(summary);
      buttonCopy.textContent = "已复制";
    } catch {
      buttonCopy.textContent = "复制失败";
    }
    setTimeout(() => { buttonCopy.textContent = "复制名单"; }, 1700);
  });
  end.append(el("span", "", board.unique.length ? "专属 · " + board.unique.join("、") : "按当前对局设置计算"), buttonCopy);
  main.append(inner, end);
  return main;
}

function renderResults() {
  const target = $("results");
  $("open-level").textContent = $("opening").value;
  $("end-level").textContent = $("ending").value;
  const stageBoards = boards?.[activeStage];
  $("status").textContent = running ? "正在计算…" : stageBoards?.length
    ? (example ? "示例对局 · " : "") + stageBoards.length + " 套候选" : "";
  if (running || !stageBoards?.length) {
    const message = running ? "正在按本局弈子搜索阵容…" : boards
      ? "当前可用弈子不足。调整排除或解锁设置后再试。"
      : dirty && picks.length ? "对局条件已更新。点击「计算阵容」查看方案。"
      : "选好本局合奏弈子，再计算阵容。也可以先载入示例。";
    target.replaceChildren(el("div", "panel empty-result", message));
    return;
  }
  const primary = describeBoard(stageBoards[0], 0);
  const alternatives = stageBoards.slice(1).map((board, index) => {
    const item = el("details", "panel alternative");
    const summary = el("summary", "", "备选 " + (index + 1) + " ");
    summary.append(el("span", "", board.active + " 羁绊 · " + board.cost + " 金"));
    item.append(summary, describeBoard(board, index + 1));
    return item;
  });
  target.replaceChildren(primary, ...alternatives);
}

function loadExample() {
  picks = [...EXAMPLE];
  example = true;
  $("search").value = "";
  costFilter = 0;
  $("roster").scrollTop = 0;
  renderFilters();
  renderPicks();
  renderRoster();
  compute();
}

fillOptions($("emblem"), Object.entries(traits).filter(([, value]) => value[1]).map(([name]) => [name, name]));
fillOptions($("guest"), Object.keys(traits).slice(0, 14).map(name => [name, name]));
$("emblem").addEventListener("change", updateHolders);
$("advanced").addEventListener("input", clearStaleResults);
$("search").addEventListener("input", () => {
  $("roster").scrollTop = 0;
  renderRoster();
});
$("example").addEventListener("click", loadExample);
$("reset").addEventListener("click", () => {
  picks = [];
  example = false;
  $("search").value = "";
  costFilter = 0;
  $("roster").scrollTop = 0;
  clearStaleResults();
  renderFilters();
  renderPicks();
  renderRoster();
});
$("compute").addEventListener("click", () => {
  compute();
  if (running && matchMedia("(max-width: 820px)").matches) {
    $("result-title").scrollIntoView({ block: "start" });
  }
});
document.querySelector(".nav-link").addEventListener("click", () => { $("rules").open = true; });
for (const control of document.querySelectorAll("[data-stage]")) {
  control.addEventListener("click", () => {
    activeStage = control.dataset.stage;
    for (const sibling of control.parentElement.children) sibling.setAttribute("aria-pressed", String(sibling === control));
    renderResults();
  });
}
loadExample();
