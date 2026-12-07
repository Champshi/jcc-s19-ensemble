import { heroes, byId, traits, idFor, SONA, SMEECH, RAKAN } from "./data.mjs";

const names = Object.keys(traits);
const traitIndex = new Map(names.map((name, index) => [name, index]));
const thresholds = names.map(name => traits[name][0]);
const jazz = traitIndex.get("爵士乐");
const collab = traitIndex.get("合奏");
const kda = traitIndex.get("K/DA");
const spotlight = new Map(Object.entries({
  加里奥: 1.7, 奎桑提: 1.4, 巴德: 1.3, 蕾欧娜: 2.7, 蒙多医生: 2.7,
  泽丽: 2.5, 努努和威朗普: 1.8, 盖伦: 1.3, 梅尔: 1.4, 阿狸: 1.2, 洛: 2.8,
}).map(([name, bonus]) => [idFor(name), bonus]));
const nativeTraits = heroes.map(hero => hero.traits.filter(name => traitIndex.has(name)));
const masks = heroes.map((_, index) => 1n << BigInt(index));
const akali = heroes.filter(hero => hero.name.startsWith("阿卡丽（"));
const akaliMask = akali.reduce((mask, hero) => mask | masks[hero.index], 0n);

function prepare(options, guest = "") {
  const selected = new Set(options.selected);
  const favorite = new Set(options.owned);
  return heroes.map(hero => {
    const contributions = new Set(nativeTraits[hero.index]);
    if (selected.has(hero.id)) contributions.add("合奏");
    if (hero.id === SONA && guest) contributions.add(guest);
    if (hero.id === options.emblemHolder && options.emblem) contributions.add(options.emblem);
    return {
      ...hero,
      selected: selected.has(hero.id),
      owned: favorite.has(hero.id),
      contributions: [...contributions].map(name => {
        const index = traitIndex.get(name);
        return [index, index === kda ? options.stars?.[hero.id] ?? 1 : 1];
      }),
    };
  });
}

function add(state, hero, ctx) {
  const counts = state.counts.slice();
  let active = state.active;
  let progress = state.progress;
  for (const [index, amount] of hero.contributions) {
    const threshold = thresholds[index];
    const previous = counts[index];
    counts[index] += amount;
    if (previous < threshold) {
      progress += (Math.min(counts[index], threshold) - previous) / threshold;
      if (counts[index] >= threshold) active++;
    }
  }
  const slots = state.slots + hero.slots;
  const tanks = state.tanks + Number(hero.tank);
  const cost = state.cost + hero.cost;
  const owned = state.owned + Number(hero.owned);
  const kept = state.kept + Number(ctx.previous.has(hero.id));
  const special = state.special + (spotlight.get(hero.id) ?? 0);
  const hard = state.hard + Number(hero.locked && !hero.owned && !ctx.required.has(hero.id));
  const expensive = state.expensive + Number(hero.cost >= 4 && !hero.owned);
  const ensemble = counts[collab];
  const jazzTier = counts[jazz] >= 2 ? Math.min(counts[jazz], 4) : 0;
  const front = Math.min(tanks, ctx.stage === "open" ? 2 : 3);
  let score;
  if (ctx.stage === "open") {
    score = (ensemble >= 3 ? 27 : ensemble * 6) + (ensemble >= 5 ? 4 : 0)
      + active * 3.4 + progress * 1.0 + jazzTier * 1.9 + front * 2.3
      + owned * 1.7 - Math.max(tanks - 3, 0) * 1.5 - cost * .29 - hard * 1.3 - expensive * 1.25;
  } else if (ctx.stage === "unlock") {
    score = (active >= 9 ? 40 : 0) + active * (slots === ctx.limit ? .75 : 5)
      + progress * (slots === ctx.limit ? .25 : 2)
      + Math.min(ensemble, ctx.goal) * (ctx.goal === 5 ? 4 : 2) + jazzTier * .8 + owned * 1.8
      + kept * .8 + front * .45 - cost * .37 - hard * 1.8 - expensive * .9;
  } else {
    score = active * 2.8 + progress * .6 + jazzTier * 2.5
      + (ensemble >= 3 ? 5 : ensemble * 1.15) + (ensemble >= 5 ? 2.6 : 0)
      + special + front * 3.15 + owned * .7 + kept * .45 + cost * .36
      - Math.max(tanks - 4, 0) * 1.8 - hard * 1.2;
  }
  return {
    counts, active, progress, slots, tanks, cost, owned, kept, special, hard, expensive, score,
    mask: state.mask | masks[hero.index],
    indices: [...state.indices, hero.index],
  };
}

function selectBoards(ranked, stage, goal, limit) {
  let eligible = ranked;
  if (stage === "unlock" && ranked.some(state => state.active >= 9)) {
    eligible = ranked.filter(state => state.active >= 9);
  }
  if (stage === "unlock" && eligible.some(state => state.counts[collab] >= goal)) {
    eligible = eligible.filter(state => state.counts[collab] >= goal);
  }
  const boards = [];
  for (const state of eligible) {
    if (boards.some(board => board.mask === state.mask)) continue;
    if (boards.length && boards.some(board => state.indices.filter(index => !(board.mask & masks[index])).length < 2)) continue;
    boards.push(state);
    if (boards.length === limit) return boards;
  }
  for (const state of eligible) {
    if (!boards.some(board => board.mask === state.mask)) boards.push(state);
    if (boards.length === limit) break;
  }
  return boards;
}

function search(options, { stage, limit, previous = [], guest = "", requiredIds = [] }) {
  const roster = prepare(options, guest);
  const blocked = new Set(options.blocked);
  const ctx = { stage, limit, previous: new Set(previous), required: new Set(requiredIds), goal: options.unlockCollab };
  const ownedAkali = akali.find(hero => options.owned.includes(hero.id))?.id;
  const pool = roster.filter(hero => {
    if (ctx.required.has(hero.id)) return false;
    if (blocked.has(hero.id) || hero.id === SONA || hero.id === SMEECH) return false;
    if (hero.id === RAKAN && !options.owned.includes(RAKAN)) return false;
    if (ownedAkali && hero.id !== ownedAkali && (masks[hero.index] & akaliMask)) return false;
    if (stage === "open" && hero.cost > 4 && !hero.owned) return false;
    return !hero.locked || options.otherUnlocks || hero.owned;
  });
  const layers = Array.from({ length: limit + 1 }, () => []);
  let base = {
    counts: new Uint8Array(names.length), active: 0, progress: 0, slots: 0, tanks: 0, cost: 0,
    owned: 0, kept: 0, special: 0, hard: 0, expensive: 0, score: 0, mask: 0n, indices: [],
  };
  for (const id of requiredIds) base = add(base, roster[byId.get(id).index], ctx);
  if (base.slots > limit) return [];
  layers[base.slots].push(base);
  const compare = (a, b) => b.score - a.score || b.active - a.active || a.cost - b.cost;
  for (let slots = base.slots; slots < limit; slots++) {
    const width = stage === "unlock" ? (ctx.goal === 5 ? 425 : 250) : 145;
    const current = layers[slots].sort(compare).slice(0, width);
    const seen = [null, new Set(), new Set()];
    for (const state of current) {
      for (const hero of pool) {
        const heroMask = masks[hero.index];
        if (slots + hero.slots > limit || (state.mask & heroMask)) continue;
        if ((heroMask & akaliMask) && (state.mask & akaliMask)) continue;
        const mask = state.mask | heroMask;
        if (seen[hero.slots].has(mask)) continue;
        seen[hero.slots].add(mask);
        layers[slots + hero.slots].push(add(state, hero, ctx));
      }
    }
    layers[slots] = [];
  }
  const output = layers[limit].sort(compare);
  return selectBoards(output, stage, ctx.goal, 3).map(state => {
    const members = state.indices.map(index => roster[index]);
    return {
      ids: members.sort((a, b) => b.cost - a.cost || a.index - b.index).map(hero => hero.id),
      enabled: names.flatMap((name, index) => state.counts[index] >= thresholds[index]
        ? [{ name, count: state.counts[index], minimum: thresholds[index], units: members.filter(hero =>
          hero.contributions.some(([trait]) => trait === index)).map(hero => hero.id) }] : []),
      unique: [...new Set(members.flatMap(hero => hero.traits.filter(name => !traitIndex.has(name))))],
      active: state.active,
      collab: state.counts[collab],
      population: state.slots,
      cost: state.cost,
      guests: guest,
      goldCards: members.filter(hero => hero.cost >= 4 && !hero.owned).length,
      extraLocks: members.filter(hero => hero.locked && !hero.owned && hero.id !== SONA && hero.id !== SMEECH).map(hero => hero.id),
    };
  });
}

export function solve(raw) {
  const options = {
    selected: [], owned: [], blocked: [], otherUnlocks: false,
    opening: 7, ending: 10, guest: "", stars: {}, emblem: "", emblemHolder: "", unlockCollab: 3,
    ...raw,
  };
  const open = search(options, { stage: "open", limit: options.opening });
  const unlock = search(options, { stage: "unlock", limit: 9, previous: open[0]?.ids });
  return { open, unlock, end: finish(options, unlock[0]?.ids) };
}

export function finish(options, previous) {
  return search(options, {
    stage: "end", limit: options.ending,
    previous, guest: options.guest,
    requiredIds: [SONA, SMEECH, ...(options.owned.includes(RAKAN) && !options.blocked.includes(RAKAN) ? [RAKAN] : [])],
  });
}
