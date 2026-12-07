import { byId, EXAMPLE, heroes, traits, SONA, SMEECH } from "./data.mjs";
import { pinyin, groups } from "./search-data.mjs";
import { equipment } from "./combat-data.mjs";
import { solve, finish, rebuildLineups } from "./solver.mjs";
import { analyzeLineup } from "./analysis.mjs";

const $ = id => document.getElementById(id);
const MAX = Math.max(...groups.map(group => group.length));
const selectable = heroes.filter(hero => hero.id !== SONA && hero.id !== SMEECH);
const display = hero => ({
  "烈娜塔·戈拉斯克": "烈娜塔", "努努和威朗普": "努努", "蒙多医生": "蒙多",
  "阿卡丽（真实伤害）": "阿卡丽·真伤", "阿卡丽（K/DA）": "阿卡丽·KDA",
})[hero.name] ?? hero.name;
const aliases = {
  "史密奇": ["米老鼠"], "可酷伯": ["可苦伯"], "伊泽瑞尔": ["ez", "黄毛"],
  "厄运小姐": ["赏金", "好运姐"], "塔里克": ["宝石"], "奎桑提": ["黑哥", "ksante"],
  "赛娜": ["塞纳", "赛纳"], "妮蔻": ["妮寇", "妮扣"], "希瓦娜": ["龙女"],
  "蕾欧娜": ["日女", "女坦"], "加里奥": ["石像鬼"], "雷克顿": ["鳄鱼"],
  "内瑟斯": ["狗头"], "阿卡丽（真实伤害）": ["真伤阿卡丽", "阿卡丽真伤"],
  "阿卡丽（K/DA）": ["KDA阿卡丽", "阿卡丽KDA", "阿卡丽"], "娑娜": ["琴女", "sona"],
  "凯隐": ["kayn"], "玛尔扎哈": ["蚂蚱", "马尔扎哈"], "吉格斯": ["炸弹人"],
  "烈娜塔·戈拉斯克": ["列娜塔"], "提伯斯": ["熊", "小熊"], "璐璐": ["露露", "lulu"],
};
const normalized = value => value.normalize("NFKC").trim().toLowerCase().replace(/[\s·/._-]/g, "");
const lookup = heroes.map(hero => ({
  hero, terms: [...new Set([hero.name, display(hero), hero.alias, ...(aliases[hero.name] ?? [])]
    .filter(Boolean).map(normalized))],
  keywords: hero.traits.map(normalized),
  pinyin: pinyin.get(hero.id) ?? [],
}));
const byName = value => lookup.find(entry => entry.terms.includes(normalized(value)))?.hero;
const title = { open: "合奏过渡", unlock: "解锁史密奇", end: "琴女大成" };
const gearByName = new Map(equipment.map(item => [item.name, item]));

let picked = [];
let fee = 0;
let goal = 3;
let sample = false;
let result;
let resultOptions;
let routeChoice = 0;
let running = false;
let timer;
let suggested = [];
let displayed = [];
const selectedMatch = new Map();
const arrivals = new Map();
let rebuildTimer;
let rebuildContext;
let rebuilt;

function el(tag, cls, value) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (value != null) node.textContent = value;
  return node;
}

function btn(cls, value, onClick) {
  const node = el("button", cls, value);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function portrait(hero) {
  const image = el("span", "portrait", display(hero).slice(0, 1));
  image.setAttribute("aria-hidden", "true");
  image.style.setProperty("--x", (hero.index % 10 * 100 / 9) + "%");
  image.style.setProperty("--y", (Math.floor(hero.index / 10) * 100 / 9) + "%");
  return image;
}

function error(message = "") {
  $("input-error").hidden = !message;
  $("input-error").textContent = message;
}

function clearResult() {
  clearTimeout(timer);
  running = false;
  result = undefined;
  selectedMatch.clear();
  error();
  renderPlan();
  $("compute").disabled = false;
}

function updateSelection(ids, isSample = false) {
  picked = [...new Set(ids)].slice(0, MAX);
  sample = isSample;
  if (!picked.length || isSample) {
    arrivals.clear();
    $("rebuild-search").value = "";
    renderRebuildRoster();
  }
  clearResult();
  renderPicks();
  renderRoster();
  renderSuggestions();
}

function togglePick(id, fromSearch = false) {
  if (!picked.includes(id) && picked.length === MAX) {
    error("选择已满。先移除一名弈子。");
    return;
  }
  if (fromSearch) $("search").value = "";
  updateSelection(picked.includes(id) ? picked.filter(item => item !== id) : [...picked, id]);
  if (fromSearch) $("search").focus();
}

function renderPicks() {
  $("count").textContent = picked.length + " 已选";
  $("reset").disabled = !picked.length;
  $("picks").replaceChildren(...(picked.length ? picked.map(id => {
    const hero = byId.get(id);
    const node = btn("selected-unit", null, () => {
      togglePick(id);
      $("search").focus();
    });
    node.dataset.cost = hero.cost;
    node.setAttribute("aria-label", "移除" + hero.name);
    node.append(portrait(hero), el("span", "", display(hero)), el("span", "remove", "×"));
    return node;
  }) : [el("span", "pick-placeholder", "从下方图鉴点选弈子，或试算示例")]));
}

function renderFilters() {
  $("filters").replaceChildren(...[0, 1, 2, 3, 4, 5, 7].map(cost => {
    const node = btn("filter", cost ? cost + " 费" : "全部", () => {
      fee = cost;
      for (const child of $("filters").children) child.setAttribute("aria-pressed", String(child === node));
      $("roster").scrollTop = 0;
      renderRoster();
    });
    node.dataset.cost = cost;
    node.setAttribute("aria-pressed", String(fee === cost));
    return node;
  }));
}

function matchScore(entry, query) {
  if (!query) return 1;
  if (entry.terms.includes(query)) return 6;
  if (entry.terms.some(term => term.startsWith(query))) return 5;
  if (entry.terms.some(term => term.includes(query))) return 4;
  if (entry.pinyin.includes(query)) return 3;
  if (entry.pinyin.some(term => term.startsWith(query))) return 2;
  return entry.keywords.some(term => term.includes(query)) ? 1 : 0;
}

function renderRoster() {
  const query = normalized($("search").value);
  const focused = document.activeElement?.dataset.hero;
  displayed = lookup.filter(({ hero }) => hero.id !== SONA && hero.id !== SMEECH && (!fee || hero.cost === fee))
    .map(entry => ({ hero: entry.hero, score: matchScore(entry, query) }))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.hero.index - b.hero.index);
  const nodes = displayed.map(({ hero }) => {
    const selected = picked.includes(hero.id);
    const node = btn("champion", null, () => togglePick(hero.id));
    node.dataset.cost = hero.cost;
    node.dataset.hero = hero.id;
    node.setAttribute("aria-label", hero.name + "，" + hero.cost + "费");
    node.setAttribute("aria-pressed", String(selected));
    node.title = [hero.name, ...hero.traits].join(" · ");
    const frame = el("span", "champion-image");
    frame.append(portrait(hero), el("span", "coin", hero.cost), el("span", "picked-check", "✓"));
    node.append(frame, el("span", "champion-name", display(hero)));
    return node;
  });
  if (!nodes.length) {
    const empty = el("div", "empty-list");
    empty.append(el("p", "", fee ? "该费用下没有匹配弈子" : "没有匹配弈子"));
    if (fee) empty.append(btn("quiet", "搜索全部费用", () => {
      fee = 0;
      renderFilters();
      renderRoster();
    }));
    nodes.push(empty);
  }
  $("roster").replaceChildren(...nodes);
  if (focused) nodes.find(node => node.dataset.hero === focused)?.focus({ preventScroll: true });
}

function namesFor(ids) {
  return ids.map(id => display(byId.get(id))).join("、");
}

function renderSuggestions() {
  const container = $("suggestions");
  suggested = picked.length < 2 ? [] : groups
    .filter(group => picked.every(id => group.includes(id)) && group.length > picked.length)
    .map(group => group.filter(id => !picked.includes(id)).sort((a,b) => byId.get(a).index - byId.get(b).index))
    .sort((a,b) => a.length - b.length);
  container.hidden = !suggested.length;
  container.replaceChildren();
  if (!suggested.length) return;
  const head = el("div", "suggestion-head");
  head.append(el("strong", "", "补全合奏名单"), el("span", "", "匹配 " + suggested.length + " 组"));
  container.append(head);
  const list = el("div", "suggestion-list");
  for (const group of suggested) {
    const node = btn("suggestion", null, () => updateSelection([...picked, ...group]));
    node.append(el("span", "", namesFor(group)), el("strong", "", "补全"));
    list.append(node);
  }
  container.append(list);
}

function split(value) {
  return value.trim().split(/[\n\r、，,；;\s]+/).filter(Boolean);
}

function importPicks() {
  const raw = split($("paste").value);
  if (!raw.length) return error("先粘贴本局合奏名单。");
  const additions = [];
  const unknown = [];
  for (const token of raw) {
    const exact = byName(token);
    const scoring = exact ? [] : lookup.filter(entry => entry.pinyin.includes(normalized(token))
      && selectable.includes(entry.hero));
    const hero = exact ?? (scoring.length === 1 ? scoring[0].hero : undefined);
    if (!hero || hero.id === SMEECH) unknown.push(token);
    else if (hero.id !== SONA) additions.push(hero.id);
  }
  const combined = [...new Set([...picked, ...additions])];
  if (combined.length > MAX) return error("最多可选 " + MAX + " 名。请核对名单。");
  if (additions.length) updateSelection(combined);
  $("paste").value = unknown.join("、");
  error(unknown.length ? "待核对的棋子：" + unknown.join("、") : "");
  if (!unknown.length && additions.length) togglePaste(false);
}

function togglePaste(show) {
  $("paste-panel").hidden = !show;
  $("paste-toggle").setAttribute("aria-expanded", String(show));
  if (show) $("paste").focus();
}

function optionsFor(select, options) {
  for (const [value, label] of options) {
    const node = el("option", "", label);
    node.value = value;
    select.append(node);
  }
}

function updateHolders() {
  const select = $("emblem-holder");
  const previous = select.value;
  const value = $("emblem").value;
  select.length = 1;
  select.disabled = !value;
  if (value) {
    const available = heroes.filter(hero => !hero.traits.includes(value) && hero.id !== SMEECH);
    optionsFor(select, available.map(hero => [hero.id, hero.name]));
    if (available.some(hero => hero.id === previous)) select.value = previous;
  }
}

function parseList(field) {
  return [...new Set(split($(field).value).map(token => {
    const hero = byName(token);
    if (!hero) throw Error("找不到「" + token + "」，可使用弈子全名或常用简称。");
    return hero.id;
  }))];
}

function optionsFromInputs() {
  const owned = parseList("owned");
  const blocked = parseList("blocked");
  const emblem = $("emblem").value;
  const emblemHolder = $("emblem-holder").value;
  const guest = $("guest").value;
  if (blocked.includes(SONA) || blocked.includes(SMEECH)) throw Error("娑娜与史密奇是大成核心，请从排除名单移除。");
  if (owned.some(id => blocked.includes(id))) throw Error("可用和排除名单中有重复弈子。");
  if (owned.filter(id => byId.get(id).name.startsWith("阿卡丽（")).length > 1) throw Error("一局只能解锁一种阿卡丽。");
  if (emblem && !emblemHolder) throw Error("请选择纹章携带者。");
  const stars = Object.fromEntries(split($("stars").value).map(token => {
    const match = token.normalize("NFKC").match(/^(.+?)[=:]?([1-4])星?$/);
    const hero = match && byName(match[1]);
    if (!hero) throw Error("弈子星级请用「蕾欧娜2、娑娜2」这类格式。");
    return [hero.id, Number(match[2])];
  }));
  return {
    selected: [...picked], unlockCollab: goal, owned, blocked, emblem, emblemHolder, guest, stars,
    otherUnlocks: $("other").checked, opening: Number($("opening").value), ending: Number($("ending").value),
  };
}

function compute({ jump = true } = {}) {
  error();
  if (!picked.length) {
    error("请先选至少 1 名本局合奏弈子。");
    $("search").focus();
    return;
  }
  try {
    resultOptions = optionsFromInputs();
  } catch (problem) {
    $("advanced").open = true;
    error(problem.message);
    return;
  }
  running = true;
  $("compute").disabled = true;
  renderPlan();
  timer = setTimeout(() => {
    try {
      result = solve(resultOptions);
      routeChoice = 0;
      selectedMatch.clear();
      selectedMatch.set(0, result.end);
    } catch (problem) {
      console.error(problem);
      error("这次计算失败，请重新计算。");
    } finally {
      running = false;
      $("compute").disabled = false;
      renderPlan();
      if (jump && result && matchMedia("(max-width: 900px)").matches) $("plan").scrollIntoView({ block: "start" });
    }
  }, 30);
}

function statusCopy(node, text, fallback) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      node.textContent = "已复制";
      setTimeout(() => { node.textContent = "复制名单"; }, 1300);
    }, fallback);
  } else {
    fallback();
  }
}

function unitCard(id, board, previous) {
  const hero = byId.get(id);
  const ensemble = picked.includes(id) || id === SONA;
  const unit = el("li", "unit");
  unit.dataset.cost = hero.cost;
  unit.dataset.collab = ensemble;
  const art = el("div", "unit-art");
  art.append(portrait(hero), el("span", "coin", hero.cost));
  const stars = board.stars?.[id] ?? 1;
  if (stars > 1) art.append(el("span", "unit-stars", stars + "★"));
  if (ensemble) art.append(el("span", "marker", "合奏"));
  else if (previous.length && !previous.includes(id)) art.append(el("span", "marker add", "补"));
  const identity = el("span", "unit-name", display(hero));
  const detail = [...hero.traits];
  if (id === SONA && board.guests) detail.push(board.guests + "客串");
  if (resultOptions.emblemHolder === id) detail.push(resultOptions.emblem + "纹章");
  unit.title = [hero.name, stars + "星", ...detail].join(" · ");
  unit.append(art, identity);
  return unit;
}

function stat(stage, board) {
  if (stage === "unlock") return board.active >= 9 ? "羁绊达标" : "差 " + (9 - board.active) + " 个羁绊";
  if (stage === "open") return board.collab >= 3 ? (board.collab >= 5 ? "5 合奏" : "3 合奏") : "待开 3 合奏";
  return "双 7 费";
}

function gearIcon(item) {
  const icon = el("span", "gear-icon");
  icon.setAttribute("aria-hidden", "true");
  icon.style.setProperty("--item-x", item.index % 5 * 25 + "%");
  icon.style.setProperty("--item-y", Math.floor(item.index / 5) * 25 + "%");
  return icon;
}

function scoreTile(label, score, evidence, type) {
  const tile = el("div", "combat-score " + type);
  const top = el("div", "combat-score-top");
  const number = el("span", "combat-number");
  number.append(el("strong", "", score), el("small", "", " / 10"));
  top.append(el("span", "", label), number);
  const bar = el("div", "combat-bar");
  bar.setAttribute("aria-hidden", "true");
  const fill = el("span");
  fill.style.width = Number(score) * 10 + "%";
  bar.append(fill);
  tile.append(top, bar, el("p", "", evidence));
  return tile;
}

function gearStep(step, first = false) {
  const item = gearByName.get(step.item);
  const row = el(first ? "div" : "li", "gear-step" + (first ? " first" : ""));
  const text = el("div");
  const label = first ? "优先做" : step.label;
  const carrier = step.hero ? display(byId.get(step.hero)) : "待补主坦";
  const head = el("p", "gear-step-title");
  head.append(el("span", "", label), el("strong", "", item.name), el("span", "gear-carrier", "给" + carrier));
  text.append(head, el("p", "gear-recipe", item.recipe.join(" ＋ ")), el("p", "gear-reason", step.reason));
  row.append(gearIcon(item), text);
  return row;
}

function gearSet(set) {
  const card = el("div", "gear-set");
  const head = el("h5", "", set.label + " · " + (set.hero ? display(byId.get(set.hero)) : "待补坦克"));
  const list = el("ul", "gear-item-list");
  for (const name of set.items) {
    const item = gearByName.get(name);
    const row = el("li");
    const copy = el("span");
    copy.append(el("strong", "", item.name), el("small", "", item.recipe.join(" ＋ ")));
    row.append(gearIcon(item), copy);
    list.append(row);
  }
  card.append(head, list);
  const alternatives = set.alternatives.filter(item => !set.items.includes(item));
  if (alternatives.length) card.append(el("p", "gear-alternatives", "可替换 · " + alternatives.join("、")));
  card.append(el("p", "gear-detail", set.detail));
  return card;
}

function combatPanel(stage, board) {
  const report = analyzeLineup(stage, board);
  const panel = el("section", "combat-panel");
  const heading = el("div", "combat-heading");
  const fiveFees = board.ids.filter(id => byId.get(id).cost === 5).length;
  const projection = fiveFees && fiveFees === report.fiveStarCount ? "5 费全二星 · " + fiveFees + " 张"
    : "5 费二星 · " + report.fiveStarCount + " / " + fiveFees + " 张";
  heading.append(el("h4", "", "阵容分析"), el("span", "", stage === "end" ? projection : "同阶段估算"));
  const overall = el("div", "combat-overall");
  const total = el("div");
  total.append(el("strong", "", report.overall), el("small", "", " / 100"));
  const overallCopy = el("div");
  overallCopy.append(el("strong", "", stage === "end" ? "大成综合分" : "综合分"),
    el("p", "", "羁绊增益 +" + report.traitsDelta + " · 功能覆盖 +" + report.utility));
  overall.append(total, overallCopy);
  const scores = el("div", "combat-scores");
  scores.append(scoreTile("前排坦度", report.front, report.frontEvidence, "front"),
    scoreTile("后排输出", report.back, report.backEvidence, "back"));
  const advice = el("div", "combat-advice");
  advice.append(el("strong", "", "整体建议"), ...report.suggestions.map(line => el("p", "", line)));
  panel.append(heading, overall, scores, advice, utilityCoverage(report));
  if (report.orders.length) panel.append(gearStep(report.orders[0], true));
  const details = el("details", "gear-details");
  details.append(el("summary", "", "查看合成顺序和完整出装"));
  if (report.orders.length > 1) {
    const order = el("ol", "gear-order");
    order.start = 2;
    order.append(...report.orders.slice(1).map(step => gearStep(step)));
    details.append(order);
  }
  const sets = el("div", "gear-sets");
  sets.append(...report.gear.map(set => gearSet(set)));
  details.append(sets);
  panel.append(details, unitRatingDetails(report.reference));
  return panel;
}

function utilityCoverage(report) {
  const group = el("div", "utility-section");
  const head = el("div", "utility-head");
  head.append(el("h5", "", "功能覆盖"), el("span", "", "物理约 " + report.physicalShare + "% · 法系约 " + (100 - report.physicalShare) + "%"));
  const list = el("ul", "utility-list");
  for (const id of ["armor","magic","reduce","wound"]) {
    const value = report.coverage.find(row => row.id === id);
    const item = el("li", "utility-item");
    const text = el("div");
    const source = value.source?.label ?? (value.source ? display(value.source) + "自带" : "");
    const badge = value.equip ? "建议合成" : source ? "阵容自带" : value.desired ? "待补" : "低优先";
    const label = el("div", "utility-label");
    label.append(el("strong", "", value.label), el("span", "", badge));
    text.append(label);
    if (value.equip) {
      const info = el("p", "", value.equip.item + " · " + display(byId.get(value.equip.hero)));
      item.append(gearIcon(gearByName.get(value.equip.item)));
      text.append(info);
      if (source) text.append(el("p", "", "已有 " + source));
    } else {
      text.append(el("p", "", source || (value.desired ? "暂无合适携带位" : "对应输出占比较低")));
    }
    item.append(text);
    list.append(item);
  }
  group.append(head, list);
  return group;
}

function unitRatingDetails(units) {
  const details = el("details", "gear-details rating-details");
  details.append(el("summary", "", "查看核心弈子同费名次"));
  const list = el("ul", "unit-rating-list");
  for (const unit of units) {
    const row = el("li");
    const star = unit.stars - 1;
    const hp = unit.hp[Math.min(star, unit.hp.length - 1)];
    const ad = unit.ad[Math.min(star, unit.ad.length - 1)];
    const stats = unit.tank ? hp + " 生命 · " + unit.armor + " 护甲 / " + unit.resist + " 魔抗"
      : unit.physical ? ad + " 攻击 · " + unit.speed.toFixed(2) + " 攻速"
        : "法力 " + unit.startMana + "/" + unit.maxMana + " · " + unit.speed.toFixed(2) + " 攻速";
    row.append(el("strong", "", display(unit) + " · " + unit.cost + "费 " + unit.stars + "★"),
      el("span", "", stats),
      el("span", "", (unit.tank ? "同费坦克" : "同费输出") + " · 属性 " + unit.statsRank + "/" + unit.size
        + " · 模拟 " + unit.skillRank + "/" + unit.size));
    list.append(row);
  }
  details.append(list, el("p", "gear-detail", "名次按同费用同职责比较，属性栏显示当前推演星级的数据。模拟参照统一使用二星裸装。"));
  return details;
}

function lineup(stage, board, previous = []) {
  const block = el("div", "lineup");
  const meta = el("div", "board-meta");
  const high = stage === "unlock" && board.active < 9 || stage === "open" && board.collab < 3;
  meta.append(el("span", high ? "pill warn" : "pill good", stat(stage, board)),
    el("span", "", board.population + " 人口 · " + board.active + " 羁绊 · " + board.cost + " 金"));
  const cards = el("ul", "lineup-cards");
  cards.style.setProperty("--lineup-count", board.ids.length);
  cards.append(...board.ids.map(id => unitCard(id, board, previous)));
  const traitsList = el("div", "trait-list");
  const traitInfo = el("p", "trait-info");
  traitInfo.hidden = true;
  const order = name => name === "合奏" ? 0 : name === "爵士乐" ? 1 : 2;
  for (const trait of [...board.enabled].sort((a,b) => order(a.name) - order(b.name))) {
    const chip = btn("trait" + (order(trait.name) < 2 ? " focus" : ""), null, () => {
      const open = chip.getAttribute("aria-pressed") !== "true";
      for (const item of traitsList.children) item.setAttribute("aria-pressed", "false");
      chip.setAttribute("aria-pressed", String(open));
      traitInfo.hidden = !open;
      traitInfo.textContent = trait.name + "贡献弈子 · " + namesFor(trait.units);
    });
    chip.setAttribute("aria-pressed", "false");
    chip.append(el("b", "", trait.count + (trait.name === "K/DA" ? "★" : "")), el("span", "", trait.name));
    traitsList.append(chip);
  }
  const notes = el("div", "board-notes");
  function note(label, value) {
    const row = el("p");
    row.append(el("strong", "", label), document.createTextNode(value));
    notes.append(row);
  }
  if (previous.length) {
    const enter = board.ids.filter(id => !previous.includes(id));
    const leave = previous.filter(id => !board.ids.includes(id));
    if (enter.length) note("补入", namesFor(enter));
    if (leave.length) note("换下", namesFor(leave));
  }
  if (stage === "unlock" && board.collab < resultOptions.unlockCollab) {
    note("合奏目标", "本盘有 " + board.collab + " 名合奏弈子。可切换目标或补全本局名单后重算。");
  }
  if (stage === "end" && board.guests) note("琴女客串", board.guests);
  if (stage === "end" && board.population > 10) note("额外人口", "需要局内提供额外人口。");
  if (board.extraLocks.length) note("还需解锁", namesFor(board.extraLocks));
  if (board.ids.includes(resultOptions.emblemHolder) && resultOptions.emblem) {
    note("纹章", display(byId.get(resultOptions.emblemHolder)) + "携带" + resultOptions.emblem);
  }
  const aux = el("div", "board-footer");
  const text = title[stage] + "｜" + board.population + "人口 · " + board.active + "羁绊\n"
    + board.ids.map(id => byId.get(id).name + (board.stars[id] > 1 ? board.stars[id] + "★" : "")).join("、") + "\n"
    + board.enabled.map(trait => trait.count + trait.name).join(" · ");
  const copyFallback = el("textarea", "copy-fallback");
  copyFallback.rows = 3;
  copyFallback.readOnly = true;
  copyFallback.value = text;
  copyFallback.hidden = true;
  copyFallback.setAttribute("aria-label","阵容名单，可长按复制");
  const copy = btn("quiet", "复制名单", () => statusCopy(copy, text, () => {
    copyFallback.hidden = false;
    copyFallback.focus();
    copyFallback.select();
  }));
  aux.append(el("span", "", board.unique.length ? "专属 · " + board.unique.join("、") : ""), copy);
  block.append(meta, cards, traitsList, traitInfo, notes, combatPanel(stage, board), aux, copyFallback);
  return block;
}

function section(stage, level, detail, face = "") {
  const container = el("section", "panel stage " + stage + "-stage");
  container.id = "stage-" + stage;
  const heading = el("div", "stage-heading");
  const icon = el("span", "stage-icon " + face, face ? null : level);
  icon.setAttribute("aria-hidden", "true");
  const copy = el("div");
  copy.append(el("h3", "", level + "级 " + title[stage]), el("p", "", detail));
  heading.append(icon, copy);
  container.append(heading);
  return container;
}

function alternatives(parent, stage, candidateList, previous = []) {
  const extra = el("details", "alternative more-alternatives");
  if (candidateList.length > 3) extra.append(el("summary", "", "更多备选 · " + (candidateList.length - 3) + " 套"));
  for (let index = 1; index < candidateList.length; index++) {
    const board = candidateList[index];
    const alternative = el("details", "alternative");
    const summary = el("summary", "", "备选 " + index + " · " + board.overall.toFixed(1) + " 分 · "
      + board.active + " 羁绊 · " + board.cost + " 金");
    alternative.append(summary);
    alternative.addEventListener("toggle", () => {
      if (alternative.open && alternative.children.length === 1) alternative.append(lineup(stage, board, previous));
    });
    (index < 3 ? parent : extra).append(alternative);
  }
  if (candidateList.length > 3) parent.append(extra);
}

function chooseUnlock(index) {
  routeChoice = index;
  if (!selectedMatch.has(index)) selectedMatch.set(index, finish(resultOptions, result.unlock[index].ids));
  renderPlan();
  $("unlock-options")?.querySelector("[aria-pressed=true]")?.focus({ preventScroll: true });
}

const emptyPreview = $("results").firstElementChild.cloneNode(true);

function renderPlan() {
  $("open-level").textContent = $("opening").value;
  $("end-level").textContent = $("ending").value;
  const status = running ? "正在计算" : result ? (sample ? "示例阵容" : "本局阵容") : "等待求解";
  $("status").textContent = status;
  $("action-status").textContent = running ? "搜索羁绊组合中…" : result ? "阵容已生成" : picked.length
    ? (sample ? "示例 · " : "") + picked.length + " 名合奏弈子" : "先选本局弈子";
  for (const nav of document.querySelectorAll("[data-jump]")) nav.disabled = !result || running;
  refreshRebuildContext();
  if (!result || running) {
    $("results").replaceChildren(emptyPreview.cloneNode(true));
    return;
  }
  const unlock = result.unlock[routeChoice];
  const ends = selectedMatch.get(routeChoice) ?? result.end;
  const open = section("open", resultOptions.opening, "开出 3 合奏，累计灵光一闪");
  if (result.open.length) {
    const details = el("details", "open-details");
    const board = result.open[0];
    details.append(el("summary", "", "展开过渡 · " + stat("open", board)), lineup("open", board));
    alternatives(details, "open", result.open);
    open.append(details);
  } else open.append(el("p", "no-board", "当前可用弈子不足。"));

  const unlockPanel = section("unlock", 9, "激活至少 9 个非单人羁绊后搜史密奇", "smeech-face");
  if (unlock) {
    const switcher = el("div", "variant-list");
    switcher.id = "unlock-options";
    const more = el("details", "variant-overflow");
    const otherChoices = el("div", "variant-list");
    more.open = routeChoice >= 3;
    if (result.unlock.length > 3) {
      more.append(el("summary", "", "更多九级方案 · " + (result.unlock.length - 3) + " 套"), otherChoices);
    }
    result.unlock.forEach((board,index) => {
      const name = index === 0 ? "推荐" : "备选 " + index;
      const choice = btn("variant", name + " · " + board.overall.toFixed(1) + " 分", () => chooseUnlock(index));
      choice.title = board.cost + " 金 · " + board.active + " 个非单人羁绊";
      choice.setAttribute("aria-pressed", String(routeChoice === index));
      (index < 3 ? switcher : otherChoices).append(choice);
    });
    if (result.unlock.length > 3) switcher.append(more);
    unlockPanel.append(switcher, lineup("unlock", unlock, result.open[0]?.ids));
  } else unlockPanel.append(el("p", "no-board", "当前可用弈子不足，放宽排除条件后重算。"));

  const finalPanel = section("end", resultOptions.ending,
    unlock?.active >= 9 ? "已衔接上面的九级方案 · 灵光一闪需累计 20 次" : "需先解锁史密奇，并完成娑娜任务", "sona-face");
  if (ends.length) {
    finalPanel.append(lineup("end", ends[0], unlock?.ids));
    alternatives(finalPanel, "end", ends, unlock?.ids);
  } else finalPanel.append(el("p", "no-board", "当前可用弈子不足。"));
  $("results").replaceChildren(open, unlockPanel, finalPanel);
}

function renderRebuildRoster() {
  const query = normalized($("rebuild-search").value);
  const cost = Number($("rebuild-cost").value);
  const focusId = document.activeElement?.dataset.arrival;
  const matches = lookup.filter(({ hero }) => cost ? hero.cost === cost : hero.cost === 4 || hero.cost === 5)
    .map(entry => ({ hero: entry.hero, score: matchScore(entry, query) }))
    .filter(entry => entry.score > 0)
    .sort((a,b) => b.score - a.score || a.hero.index - b.hero.index);
  const nodes = matches.map(({ hero }) => {
    const selected = arrivals.has(hero.id);
    const node = btn("champion", null, () => {
      if (selected) arrivals.delete(hero.id);
      else arrivals.set(hero.id, resultOptions?.stars?.[hero.id] ?? 1);
      invalidateRebuild();
      renderRebuildRoster();
    });
    node.dataset.cost = hero.cost;
    node.dataset.arrival = hero.id;
    node.setAttribute("aria-label", "来牌 " + hero.name + "，" + hero.cost + "费");
    node.setAttribute("aria-pressed", String(selected));
    const frame = el("span", "champion-image");
    frame.append(portrait(hero), el("span", "coin", hero.cost), el("span", "picked-check", "✓"));
    node.append(frame, el("span", "champion-name", display(hero)));
    return node;
  });
  $("rebuild-roster").replaceChildren(...(nodes.length ? nodes : [el("p", "empty-list", "当前费用没有匹配弈子。")]));
  if (focusId) nodes.find(node => node.dataset.arrival === focusId)?.focus({ preventScroll: true });

  $("rebuild-picks").replaceChildren(...[...arrivals].map(([id, stars]) => {
    const hero = byId.get(id);
    const row = el("div", "arrival-pick");
    const star = el("select");
    star.setAttribute("aria-label", hero.name + "实际星级");
    optionsFor(star, [1, 2, 3, 4].map(level => [level, level + "★"]));
    star.value = stars;
    star.addEventListener("change", () => {
      arrivals.set(id, Number(star.value));
      invalidateRebuild();
    });
    const remove = btn("quiet", "×", () => {
      arrivals.delete(id);
      invalidateRebuild();
      renderRebuildRoster();
      $("rebuild-search").focus();
    });
    remove.setAttribute("aria-label", "移除来牌" + hero.name);
    row.append(el("strong", "", display(hero)), star, remove);
    return row;
  }));
}

function invalidateRebuild() {
  clearTimeout(rebuildTimer);
  rebuilt = undefined;
  $("rebuild-result").replaceChildren();
  $("rebuild-run").disabled = !arrivals.size;
  $("rebuild-message").textContent = arrivals.size ? "按来牌实际星级计算，其余沿用本局设置。" : "点选来牌并确认星级。";
  $("rebuild-message").classList.remove("failed");
}

function refreshRebuildContext() {
  const enabled = Boolean(result) && !running;
  $("rebuild-empty").hidden = enabled;
  $("rebuild-controls").hidden = !enabled;
  if (!enabled) {
    rebuildContext = undefined;
    invalidateRebuild();
    return;
  }
  const stage = $("rebuild-stage").value;
  const candidates = stage === "unlock" ? result.unlock : selectedMatch.get(routeChoice) ?? result.end;
  if (rebuildContext?.stage === stage && rebuildContext?.candidates === candidates && rebuildContext?.routeChoice === routeChoice) return;
  rebuildContext = { stage, candidates, routeChoice };
  const select = $("rebuild-base");
  select.replaceChildren();
  optionsFor(select, candidates.length ? candidates.map((board,index) =>
    [index, "原方案 " + (index + 1) + " · " + board.overall.toFixed(1) + " 分"])
    : [["", "暂无同阶段基准"]]);
  if (candidates.length) select.value = stage === "unlock" ? routeChoice : 0;
  invalidateRebuild();
}

function showRebuilt(index, focus = false) {
  const { stage, baseline, boards, newIds } = rebuilt;
  const panel = $("rebuild-result");
  const selector = el("div", "rebuild-ranks");
  selector.setAttribute("role", "group");
  selector.setAttribute("aria-label", "重构排名");
  for (const [rank, board] of boards.entries()) {
    const option = btn("variant", (rank + 1) + " · " + board.overall.toFixed(1) + " 分", () => showRebuilt(rank, true));
    option.title = board.active + " 个羁绊 · " + board.cost + " 金";
    option.setAttribute("aria-pressed", String(rank === index));
    selector.append(option);
  }
  const board = boards[index];
  const original = baseline?.ids ?? [];
  const entered = board.ids.filter(id => !original.includes(id));
  const buy = entered.reduce((sum, id) => sum + (newIds.includes(id) || resultOptions.owned.includes(id) ? 0 : byId.get(id).cost), 0);
  const kept = board.ids.filter(id => original.includes(id)).length;
  const delta = baseline ? Number((board.overall - baseline.overall).toFixed(1)) : null;
  const detail = el("section", "rebuild-board");
  const heading = el("div", "rebuild-board-head");
  const chips = el("div", "rebuild-deltas");
  if (delta != null) {
    chips.append(el("span", "pill " + (delta >= 0 ? "good" : "warn"), "综合分 " + (delta >= 0 ? "+" : "") + delta.toFixed(1)),
      el("span", "rebuild-chip", "保留 " + kept + " 名"),
      el("span", "rebuild-chip", "补卡 " + buy + " 金"));
  }
  heading.append(el("h3", "", "第 " + (index + 1) + " 名 · " + title[stage]), chips);
  const newcomers = newIds.filter(id => board.ids.includes(id));
  const note = el("p", "rebuild-note", newcomers.length ? "来牌上场 · " + namesFor(newcomers) : "这套保留原有组合，来牌留在备战席。");
  detail.append(heading, note, lineup(stage, board, original));
  panel.replaceChildren(selector, detail);
  if (focus) selector.children[index].focus({ preventScroll: true });
}

function computeRebuild() {
  if (!rebuildContext || !arrivals.size) return;
  const { stage, candidates } = rebuildContext;
  const baseline = candidates[Number($("rebuild-base").value)];
  const request = {
    stage, baseline, seeds: candidates, arrivals: Object.fromEntries(arrivals),
    lock: $("rebuild-lock").value === "locked",
  };
  invalidateRebuild();
  $("rebuild-run").disabled = true;
  $("rebuild-message").textContent = "正在重构候选阵容…";
  rebuildTimer = setTimeout(() => {
    try {
      const boards = rebuildLineups(resultOptions, request);
      if (!boards.length) throw Error("当前锁定和排除条件下凑不满人口，请放宽条件重算。");
      rebuilt = { stage, baseline, boards, newIds: Object.keys(request.arrivals) };
      const warning = stage === "unlock" && boards[0].active < 9 ? " · 最高仍差 " + (9 - boards[0].active) + " 个解锁羁绊" : "";
      $("rebuild-message").textContent = "已重构 " + boards.length + " 套方案" + warning;
      showRebuilt(0);
    } catch (problem) {
      $("rebuild-message").textContent = problem.message;
      $("rebuild-message").classList.add("failed");
    } finally {
      $("rebuild-run").disabled = !arrivals.size;
    }
  }, 30);
}

optionsFor($("emblem"), Object.entries(traits).filter(([, value]) => value[1]).map(([name]) => [name, name]));
optionsFor($("guest"), Object.keys(traits).slice(0, 14).map(name => [name, name]));
$("guest").value = "K/DA";
$("emblem").addEventListener("change", updateHolders);
$("advanced").addEventListener("input", clearResult);
$("example").addEventListener("click", () => {
  $("search").value = "";
  fee = 0;
  renderFilters();
  updateSelection(EXAMPLE, true);
  compute({ jump: false });
});
$("reset").addEventListener("click", () => {
  fee = 0;
  $("search").value = "";
  renderFilters();
  updateSelection([]);
});
$("search").addEventListener("input", () => {
  $("roster").scrollTop = 0;
  renderRoster();
});
$("search").addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
  const first = displayed[0];
  if (!normalized($("search").value) || !first) return;
  if (displayed.length === 1 || (first.score >= 3 && first.score > displayed[1].score)) {
    event.preventDefault();
    if (picked.includes(first.hero.id)) {
      $("search").value = "";
      renderRoster();
    } else togglePick(first.hero.id, true);
  }
});
$("paste-toggle").addEventListener("click", () => togglePaste($("paste-panel").hidden));
$("paste-add").addEventListener("click", importPicks);
$("compute").addEventListener("click", () => compute());
for (const node of document.querySelectorAll("[data-goal]")) {
  node.addEventListener("click", () => {
    goal = Number(node.dataset.goal);
    for (const sibling of node.parentElement.children) sibling.setAttribute("aria-pressed", String(sibling === node));
    const hadResult = Boolean(result);
    clearResult();
    if (hadResult) compute();
  });
}
for (const node of document.querySelectorAll("[data-jump]")) {
  node.addEventListener("click", () => {
    const panel = $("stage-" + node.dataset.jump);
    if (node.dataset.jump === "open") panel.querySelector("details")?.setAttribute("open", "");
    panel?.scrollIntoView({ block: "start" });
  });
}
$("rebuild-stage").addEventListener("change", refreshRebuildContext);
$("rebuild-base").addEventListener("change", invalidateRebuild);
$("rebuild-lock").addEventListener("change", invalidateRebuild);
$("rebuild-cost").addEventListener("change", () => {
  $("rebuild-roster").scrollTop = 0;
  renderRebuildRoster();
});
$("rebuild-search").addEventListener("input", () => {
  $("rebuild-roster").scrollTop = 0;
  renderRebuildRoster();
});
$("rebuild-run").addEventListener("click", computeRebuild);
document.querySelector(".nav-link").addEventListener("click", () => { $("rules").open = true; });
renderFilters();
renderPicks();
renderRoster();
renderRebuildRoster();
refreshRebuildContext();
