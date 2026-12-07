import { byId, SONA, SMEECH } from "./data.mjs";
import { evaluateCombat } from "./combat-model.mjs";

const magicAttackers = new Set(["吉格斯", "巴德", "凯尔", "崔斯特"]);
const physicalCasters = new Set(["德莱文", "赛娜", "韦鲁斯", "伊泽瑞尔"]);

function carryGear(carry) {
  if (carry.id === SONA) return {
    items: ["蓝霸符", "适应性头盔", "珠光护手"],
    alternatives: ["灭世者的死亡之帽", "鬼索的狂暴之刃"],
    detail: "先做一件回蓝装。第二格可补回蓝，第三格补法强或技能暴击。",
  };
  if (carry.id === SMEECH) return {
    items: ["饮血剑", "鬼索的狂暴之刃", "泰坦的坚决"],
    alternatives: ["正义之手"],
    detail: "吸血提高存活时间，攻速帮助叠节拍，泰坦补双抗。",
  };
  if (carry.range < 3) return {
    items: ["饮血剑", "泰坦的坚决", carry.physical ? "无尽之刃" : "珠光护手"],
    alternatives: ["正义之手"],
    detail: "近战先保续航和生存，再补第三件伤害装。",
  };
  if (carry.physical) return {
    items: [physicalCasters.has(carry.name) ? "朔极之矛" : "鬼索的狂暴之刃", "无尽之刃", "巨人杀手"],
    alternatives: ["最后的轻语"],
    detail: "优先保证启动或持续输出，若队内缺护甲击碎可补轻语。",
  };
  return {
    items: [magicAttackers.has(carry.name) ? "鬼索的狂暴之刃" : "朔极之矛", "珠光护手", "灭世者的死亡之帽"],
    alternatives: ["蓝霸符", "适应性头盔"],
    detail: magicAttackers.has(carry.name)
      ? "攻速装可用于法系打工，后续转给合适的法系输出或琴女。"
      : "先让技能转起来，随后补法强。打工弈子被换下时，可把蓝霸符或头盔交给琴女。",
  };
}

function stageAdvice(stage, board, front, back, tank, carry) {
  const limits = [];
  if (stage === "unlock" && board.active < 9) limits.push("先补齐 " + (9 - board.active) + " 个非单人羁绊，再用本盘解锁史密奇。");
  if (stage === "open" && board.collab < 3) limits.push("补齐 " + (3 - board.collab) + " 名合奏弈子，再开 3 合奏积累进度。");
  if (!tank) limits.push("前排缺专职坦克，优先补能升二星的坦克。");
  else if (front < 6) limits.push("前排偏薄，先给" + tank.name + "合肉装，有二星主坦后再补输出。");
  if (back < 5 && carry) limits.push(carry.range < 3
    ? "主要依靠" + carry.name + "近战打伤害，可补一张高质量后排分担输出。"
    : "后排火力偏低，先升" + carry.name + "的星级，把输出装集中给它。");
  if (!limits.length && tank && carry) {
    if (stage === "unlock" && back < 6.3) {
      limits.push(tank.name + "能顶前排，" + carry.name + "以临时打工为主。若仍掉血，先保留场上已二星的输出位。");
    } else {
      limits.push("用" + tank.name + "承伤，把主要输出装集中给" + carry.name + "。");
    }
  }
  const direction = {
    open: "过渡先保血量，让当前二星主坦和打工输出穿成装，同时累计灵光一闪。",
    unlock: "九级先摆齐解锁盘，再根据血量决定是否留在九级补质量。换掉羁绊卡时重查 9 羁绊。",
    end: "装备优先围绕琴女启动和主坦承伤。主坦能撑住后，把剩余散件转给副输出和减抗位。",
  };
  return [...limits, direction[stage]].slice(0, 3);
}

const equipmentEffects = {
  armor: ["薄暮法袍", "最后的轻语"],
  magic: ["离子火花", "虚空之杖"],
  reduce: ["坚定之心", "振奋盔甲"],
  wound: ["日炎斗篷", "莫雷洛秘典", "红霸符"],
};

function gearPlan(stage, board, model) {
  const { lead, native, physicalShare, tanks, ranged, melee } = model;
  const tank = tanks[0];
  const tankItems = stage === "open" && !native.wound
    ? ["日炎斗篷", "石像鬼石板甲"] : ["石像鬼石板甲", "狂徒铠甲"];
  if ((native.reduce?.strength ?? 0) < .9) tankItems.push("振奋盔甲");
  else if (tankItems[0] === "日炎斗篷") tankItems.push("狂徒铠甲");
  else tankItems.push(tank?.armor >= tank?.resist ? "巨龙之爪" : "棘刺背心");
  const tankGear = {
    label: "主坦", hero: tank?.id, items: tankItems,
    alternatives: ["坚定之心", "巨龙之爪", "棘刺背心"].filter(name => !tankItems.includes(name)),
    detail: tank ? "石像鬼负责顶集火，生命值装撑住开场。法系多换龙牙，普攻或暴击多换反甲。"
      : "先补能升二星的坦克，再考虑将肉装交给这名前排。",
  };
  const mainGear = lead && { label: stage === "end" ? "主 C" : "打工输出", hero: lead.id, ...carryGear(lead) };
  const secondary = board.ids.includes(SMEECH) && lead?.id !== SMEECH
    ? { label: "副输出", hero: SMEECH, ...carryGear(byId.get(SMEECH)) } : null;
  const gear = [mainGear, tankGear, secondary].filter(Boolean);
  const already = (effect) => {
    for (const set of gear) {
      if (!set.hero) continue;
      const item = set.items.find(name => equipmentEffects[effect].includes(name));
      if (item) return { item, hero: set.hero };
    }
    return null;
  };
  const allocated = new Set();
  const sideFront = [...tanks.slice(1), ...melee.filter(hero => hero.role.includes("战士") && hero.id !== lead?.id)];
  const sideRear = ranged.filter(hero => hero.id !== lead?.id && !hero.support);

  function assignEffect(effect, candidates) {
    const existing = already(effect);
    if (existing) return existing;
    const assign = (hero, item, replace) => {
      let set = gear.find(value => value.hero === hero.id);
      if (!set) {
        set = { label: "功能位", hero: hero.id, items: [], alternatives: [], detail: "同类减抗或重伤留一个稳定来源，空出的格子再给续航或输出。" };
        gear.push(set);
      }
      if (set.items.length < 3) set.items.push(item);
      else if (replace && !allocated.has(set.items.at(-1))) set.items[set.items.length - 1] = item;
      else return null;
      allocated.add(item);
      return { item, hero: hero.id };
    };
    for (const [pool, item] of candidates) {
      const slotsUsed = hero => gear.find(set => set.hero === hero.id)?.items.length ?? 0;
      for (const hero of [...pool].sort((a,b) => slotsUsed(a) - slotsUsed(b))) {
        const match = assign(hero, item, false);
        if (match) return match;
      }
    }
    const substitute = candidates.flatMap(([pool, item]) => pool.map(hero => [hero, item]));
    for (const [hero, item] of substitute) {
      if (hero.id === tank?.id && effect !== "reduce" && already("reduce")?.hero === tank.id) continue;
      const match = assign(hero, item, true);
      if (match) return match;
    }
    return null;
  }

  function coverageRow(id, label, desired, candidates, value) {
    const source = native[id];
    const intrinsic = source?.strength ?? (source ? .97 : 0);
    const equip = desired && intrinsic < .9 ? assignEffect(id, candidates) : null;
    const covered = equip ? Math.max(intrinsic, id === "reduce" ? .94 : .83) : intrinsic;
    return { id, label, intrinsic, source, equip, desired, covered, value };
  }

  const physNeeded = physicalShare >= .12;
  const magicNeeded = physicalShare <= .88;
  const damageModes = [
    ["armor", "护甲击碎", physNeeded,
      [[sideFront, "薄暮法袍"], [sideRear.filter(hero => hero.physical), "最后的轻语"],
        [lead?.physical ? [lead] : [], "最后的轻语"], [tank ? [tank] : [], "薄暮法袍"]],
      physNeeded ? .15 + .28 * physicalShare : 0],
    ["magic", "魔抗击碎", magicNeeded,
      [[sideFront, "离子火花"], [sideRear.filter(hero => !hero.physical), "虚空之杖"],
        [lead && !lead.physical ? [lead] : [], "虚空之杖"], [tank ? [tank] : [], "离子火花"]],
      magicNeeded ? .15 + .28 * (1 - physicalShare) : 0],
  ].sort((a,b)=>b[4]-a[4]);
  const reduction = coverageRow("reduce", "前排减伤", true, [[tank ? [tank] : [], "振奋盔甲"]], .28);
  const debuffs = damageModes.map(([id, label, desired, candidates, value]) => coverageRow(id, label, desired, candidates, value));
  const wounds = coverageRow("wound", "重伤", true,
    [[sideFront, "日炎斗篷"], [sideRear.filter(hero => !hero.physical), "莫雷洛秘典"],
      [sideRear.filter(hero => hero.physical), "红霸符"], [tank ? [tank] : [], "日炎斗篷"]], .14);
  const coverage = [...debuffs, reduction, wounds];
  if (stage === "end") {
    const spare = [...ranged, ...melee, ...tanks].find(hero =>
      hero.cost >= 4 && !gear.some(set => set.hero === hero.id));
    if (spare) gear.push({
      label: "多余拳套", hero: spare.id, items: ["窃贼手套"], alternatives: [],
      detail: "核心成装分配好后，可把两只多余拳套交给这个弈子。手套占满三个装备格。",
    });
  }
  const frontStep = {
    item: tankGear.items[0], hero: tank?.id, label: "先补前排",
    reason: tankGear.items[0] === "日炎斗篷" ? "过渡先补承伤和重伤。" : "主坦优先承受第一波集火。",
  };
  const leadStep = lead && {
    item: mainGear.items[0], hero: lead.id, label: stage === "end" ? "琴女启动" : "提升打工输出",
    reason: lead.id === SONA ? "两滴眼泪合蓝霸符。眼泪和斗篷可先做适应性头盔。"
      : lead.range < 3 ? "近战先补续航，留出持续输出时间。" : "前排能站住时先给后排装。",
  };
  const frontFirst = !leadStep || model.front < 5.8 || stage !== "end" && model.front + .55 < model.back;
  const orders = (frontFirst ? [frontStep, leadStep] : [leadStep, frontStep]).filter(Boolean);
  for (const value of [...coverage].sort((a,b) => b.value - a.value)) {
    if (!value.equip || orders.some(order => order.item === value.equip.item && order.hero === value.equip.hero)) continue;
    orders.push({
      ...value.equip, label: value.label,
      reason: value.id === "reduce" ? "给主坦补独立减伤，降低持续承伤压力。"
        : value.id === "wound" ? "补一处稳定减疗，同类装备选一件。"
          : "将减抗与当前输出类型搭配，同类效果选一件。",
    });
  }
  return { gear, orders, coverage };
}

export function evaluateLineup(stage, board) {
  const model = evaluateCombat(stage, board);
  const plan = gearPlan(stage, board, model);
  const totalWeight = plan.coverage.reduce((sum, value) => sum + value.value, 0);
  const utility = 14 * plan.coverage.reduce((sum, value) => sum + value.value * value.covered, 0) / totalWeight;
  const overall = Math.min(100, model.basePoints + utility);
  return { model, ...plan, overall, utility };
}

export function analyzeLineup(stage, board) {
  const { model, gear, orders, coverage, overall, utility } = evaluateLineup(stage, board);
  const { tanks, ranged, melee, lead, front, back, physicalShare, traitsDelta } = model;
  const active = new Set(board.enabled.map(trait => trait.name));
  const missing = coverage.filter(value => value.desired && value.covered < .8);
  const suggestions = stageAdvice(stage, board, front, back, tanks[0], lead);
  if (missing.length) suggestions.push("功能位还可补 " + missing.map(value => value.label).join("、") + "。");
  const reference = [...new Set([tanks[0], lead, ranged.find(hero => hero !== lead), melee[0]].filter(Boolean))];
  return {
    front: front.toFixed(1), back: back.toFixed(1), overall: overall.toFixed(1), utility: utility.toFixed(1),
    traitsDelta: traitsDelta.toFixed(1), physicalShare: Math.round(physicalShare * 100),
    frontEvidence: [tanks.length ? tanks.length + " 名坦克" : "缺专职坦克",
      ...["护卫", "主宰", "爵士乐", "R&B"].filter(name => active.has(name)).slice(0, 2)].join(" · "),
    backEvidence: ranged.length ? ranged[0].name + "领衔 · " + ranged.length + " 名后排"
      : melee.length ? "近战输出 · " + melee[0].name : "缺有效输出位",
    suggestions, gear, orders, coverage, reference,
    fiveStarCount: board.ids.filter(id=>byId.get(id).cost === 5 && board.stars?.[id] >= 2).length,
  };
}
