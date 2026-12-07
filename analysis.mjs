import { byId, SONA, SMEECH } from "./data.mjs";
import { combatProfiles } from "./combat-data.mjs";

// Phase targets calibrate the two scores against boards of a similar cap.
const phaseTargets = {
  open: { front: 5.5, back: 5.3 },
  unlock: { front: 6.6, back: 6.3 },
  end: { front: 8.6, back: 8.5 },
};
const combatValue = { 1: 1.8, 2: 2.4, 3: 3.0, 4: 3.8, 5: 4.6, 7: 5.8 };
const supportUnits = new Set(["迦娜", "璐璐"]);
const tankPriority = { 蕾欧娜: .38, 蒙多医生: .32, 盖伦: .28, 加里奥: .2, 斯维因: .15 };
const carryPriority = { 娑娜: 1.4, 泽丽: .42, 阿狸: .27, 梅尔: .31, 吉格斯: .24, 德莱文: .2 };
const magicAttackers = new Set(["吉格斯", "巴德", "凯尔", "崔斯特"]);
const physicalCasters = new Set(["德莱文", "赛娜", "韦鲁斯", "伊泽瑞尔"]);
const offensiveTraits = [
  "花式射手", "编舞师", "非主流", "音乐制作人", "安可", "舞者", "法师", "主唱", "迅击鼓手", "天才",
  "海之歌", "离子火花", "五杀乐队", "摇滚恶魔", "真实伤害", "K/DA", "古典乐",
];

function fightersOnBoard(board) {
  return board.ids.map(id => {
    const hero = byId.get(id);
    const [role, range] = combatProfiles.get(id);
    return { ...hero, role, range, support: supportUnits.has(hero.name), physical: role.startsWith("物理") };
  });
}

function rankCombat(board) {
  const members = fightersOnBoard(board);
  const active = new Map(board.enabled.map(trait => [trait.name, trait]));
  const has = (hero, name) => active.get(name)?.units.includes(hero.id);
  const jazzTier = Math.min(active.get("爵士乐")?.count ?? 0, 4);
  const teamDefense = (active.has("护卫") ? .34 : 0) + (active.has("R&B") ? .22 : 0) + jazzTier * .12;
  const tanks = members.filter(hero => hero.tank).map(hero => ({
    ...hero,
    value: combatValue[hero.cost] + (tankPriority[hero.name] ?? 0) + (has(hero, "主宰") ? .4 : 0)
      + (has(hero, "K/DA") && active.get("K/DA")?.count >= 5 ? .18 : 0),
  })).sort((a, b) => b.value - a.value);
  const carries = members.filter(hero => !hero.tank).map(hero => ({
    ...hero,
    value: (combatValue[hero.cost] + (carryPriority[hero.name] ?? 0)
      + Math.min(offensiveTraits.filter(name => has(hero, name)).length, 4) * .21
      + (has(hero, "合奏") ? (board.collab >= 5 ? .51 : .28) : 0)) * (hero.support ? .47 : 1),
  })).sort((a, b) => b.value - a.value);
  const ranged = carries.filter(hero => hero.range >= 3);
  const melee = carries.filter(hero => hero.range < 3);
  const backups = members.filter(hero => !hero.tank && hero.role.includes("战士") && hero.range <= 2).length;

  const defense = tanks.reduce((value, tank, index) => value + tank.value * ([1, .64, .37, .13][index] ?? 0), 0)
    + (tanks.length ? teamDefense : 0) + Math.min(backups, 2) * .32;
  const offense = (ranged[0]?.value ?? 0) + (ranged[1]?.value ?? 0) * .34 + (ranged[2]?.value ?? 0) * .13
    + (ranged.length ? jazzTier * .13 : 0);
  return { tanks, ranged, melee, defense, offense, active };
}

function scoreAgainstTarget(value, target) {
  return Math.min(10, Math.max(0, value / target * 7)).toFixed(1);
}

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

function tankGear(stage, tank) {
  return {
    label: "主坦",
    hero: tank?.id,
    items: stage === "open"
      ? ["日炎斗篷", "石像鬼石板甲", "狂徒铠甲"]
      : ["石像鬼石板甲", "狂徒铠甲", "振奋盔甲"],
    alternatives: ["坚定之心", "巨龙之爪", "棘刺背心"],
    detail: tank ? "主坦负责承伤。法系多换龙牙，普攻或暴击多换反甲。" : "当前阵容优先补一名坦克，再让升到二星的前排拿肉装。",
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

export function analyzeLineup(stage, board) {
  const { tanks, ranged, melee, defense, offense, active } = rankCombat(board);
  const { front: targetFront, back: targetBack } = phaseTargets[stage];
  const front = scoreAgainstTarget(defense, targetFront);
  const back = scoreAgainstTarget(offense, targetBack);
  const tank = tanks[0];
  const carry = ranged[0]?.support && melee[0] ? melee[0] : ranged[0] ?? melee[0];
  const supportTank = tanks[1];
  const frontGear = tankGear(stage, tank);
  const mainGear = carry && { label: stage === "end" ? "主 C" : "打工输出", hero: carry.id, ...carryGear(carry) };
  const secondary = board.ids.includes(SMEECH) && carry?.id !== SMEECH
    ? { label: "副输出", hero: SMEECH, ...carryGear(byId.get(SMEECH)) }
    : null;
  const extraRear = ranged.find(hero => hero.id !== carry?.id && !hero.support);
  const utility = supportTank
    ? {
        label: "补减抗", hero: supportTank.id,
        items: [carry?.physical ? "薄暮法袍" : "离子火花"],
        alternatives: [carry?.physical ? "最后的轻语" : "虚空之杖"],
        detail: "副坦补减抗。替代装备可交给同伤害类型的后排。",
      }
    : stage !== "open" && extraRear && {
        label: "补减疗", hero: extraRear.id,
        items: [extraRear.physical ? "红霸符" : "莫雷洛秘典"],
        alternatives: [],
        detail: "由副输出挂重伤。已经有日炎等减疗时可把散件留作其他用途。",
      };
  const gear = [mainGear, frontGear, secondary, utility].filter(Boolean);
  if (stage === "end") {
    const spare = [...ranged, ...melee, ...tanks].find(hero =>
      hero.cost >= 4 && !gear.some(set => set.hero === hero.id));
    if (spare) gear.push({
      label: "剩余拳套", hero: spare.id, items: ["窃贼手套"], alternatives: [],
      detail: "核心成装分配好后，可把两只多余拳套交给这个空装备位。手套占满三个装备格。",
    });
  }
  const earlyBurn = frontGear.items[0] === "日炎斗篷";
  const frontStep = {
    item: frontGear.items[0], hero: tank?.id, label: "承伤",
    reason: earlyBurn ? "过渡先补前排与减疗。" : "交给站前排的主坦，抗住集火。",
  };
  const mainStep = mainGear && {
    item: mainGear.items[0], hero: carry.id, label: stage === "end" ? "琴女启动" : "输出启动",
    reason: carry.id === SONA ? "两滴眼泪先合蓝霸符。只有眼泪和斗篷时可先做头盔。"
      : carry.range < 3 ? "近战打工先补吸血，留出持续输出时间。"
      : "先保当前输出，前排能站住时优先做。",
  };
  const frontFirst = !mainStep || Number(front) < 5.8 || stage !== "end" && Number(front) + .55 < Number(back);
  const orders = (frontFirst ? [frontStep, mainStep] : [mainStep, frontStep]).filter(Boolean);
  if (utility) orders.push({
    item: utility.items[0], hero: utility.hero, label: utility.label,
    reason: "核心装备有了再补功能装，同类效果选一件即可。",
  });
  else if (mainGear) orders.push({ item: mainGear.items[2], hero: mainGear.hero, label: "补伤害", reason: "前排与启动装齐了再补第三件输出装。" });
  return {
    front, back,
    frontEvidence: [tanks.length ? tanks.length + " 名坦克" : "缺专职坦克",
      ...["护卫", "主宰", "爵士乐", "R&B"].filter(name => active.has(name)).slice(0, 2)].join(" · "),
    backEvidence: ranged.length ? ranged[0].name + "领衔 · " + ranged.length + " 名后排"
      : melee.length ? "近战输出 · " + melee[0].name : "缺有效输出位",
    suggestions: stageAdvice(stage, board, Number(front), Number(back), tank, carry),
    gear, orders,
  };
}
