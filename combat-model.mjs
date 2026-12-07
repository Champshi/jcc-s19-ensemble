import { heroes, SONA } from "./data.mjs";
import { combatProfiles } from "./combat-data.mjs";
import { combatStats } from "./combat-stats.mjs";

const tierWeight = { 1: 1.8, 2: 2.45, 3: 3.15, 4: 3.9, 5: 4.7, 7: 6.1 };
const phaseTargets = {
  open: [5.9, 5.9, 6.5],
  unlock: [6.9, 6.8, 7.8],
  end: [13.0, 10.3, 12.6],
};
const support = new Set(["迦娜", "璐璐"]);
const memberAttack = {
  "合奏": [[3,.12],[5,.22]], "五杀乐队": [[3,.12],[5,.24],[7,.35]],
  "古典乐": [[2,.08],[4,.20],[6,.37]], "非主流": [[2,.10],[3,.14],[4,.19],[5,.26]],
  "花式射手": [[2,.10],[3,.14],[4,.24]], "安可": [[2,.12],[4,.24]],
  "舞者": [[2,.10],[4,.175],[6,.275]], "电子舞曲": [[2,.11]],
  "海之歌": [[3,.08],[5,.15],[7,.22]], "高能流行": [[2,.08],[3,.12],[4,.16],[5,.23]],
  "离子火花": [[3,.028],[5,.085],[7,.11]], "酷炫节拍": [[2,.04],[3,.085],[4,.13]],
  "音乐制作人": [[2,.12],[4,.22]],
};
const memberHealth = {
  "离子火花": [[3,100],[5,225],[7,400]], "高能流行": [[2,100],[3,150],[4,200],[5,350]],
};
const targetedReduction = new Set(["莉莉娅", "盖伦"]);
const knownControl = new Set(["加里奥", "奎桑提", "扎克", "布隆", "阿木木", "阿利斯塔", "塔莉垭", "洛", "娑娜", "纳什男爵"]);

const step = (value, tiers) => tiers.reduce((current, [threshold, effect]) => value >= threshold ? effect : current, 0);
const ratio = (value, target) => 10 * (1 - Math.exp(-Math.max(0, value) / target * 1.15));

export function plannedStars(hero, stage, options) {
  if (options.arrivalStars?.[hero.id] != null) return options.arrivalStars[hero.id];
  const stars = options.stars?.[hero.id] ?? 1;
  return stage === "end" && hero.cost === 5 ? Math.max(2, stars) : stars;
}

function effectiveHealth(hp, armor, resist) {
  return hp / (.5 / (1 + armor / 100) + .5 / (1 + resist / 100));
}

const cohorts = new Map();
const units = heroes.map(hero => {
  const [role, range] = combatProfiles.get(hero.id);
  const [hp, ad, speed, armor, resist, startMana, maxMana, benchmark] = combatStats.get(hero.id);
  const physical = role.startsWith("物理");
  // Use mana and attack cadence as a base stat signal. Special cast rules are represented in the skill benchmark.
  const manaGap = Math.max(32, maxMana - startMana * .45);
  const castingRate = maxMana >= 15 ? (9 * speed + 3) / manaGap : .22;
  const baseStat = hero.tank ? effectiveHealth(hp[0], armor, resist)
    : ad[0] * speed * (physical ? 1 : .42) + castingRate * (physical ? 68 : 250);
  const unit = { ...hero, role, range, hp, ad, speed, armor, resist, startMana, maxMana,
    benchmark, baseStat, physical, support: support.has(hero.name) };
  const key = hero.cost + (hero.tank ? "-tank" : "-damage");
  if (!cohorts.has(key)) cohorts.set(key, []);
  cohorts.get(key).push(unit);
  return unit;
});

function cohortPosition(group, attr, value) {
  let stronger = 0;
  let equal = 0;
  for (const peer of group) {
    if (peer[attr] > value) stronger++;
    else if (peer[attr] === value) equal++;
  }
  return { place: stronger + 1, percentile: group.length > 1 ? 1 - (stronger + (equal - 1) / 2) / (group.length - 1) : .5 };
}

export const unitRatings = new Map();
for (const group of cohorts.values()) {
  for (const unit of group) {
    const base = cohortPosition(group, "baseStat", unit.baseStat);
    const skill = cohortPosition(group, "benchmark", unit.benchmark);
    const normalized = .6 * base.percentile + .4 * skill.percentile;
    const weight = tierWeight[unit.cost] * (.74 + .52 * normalized);
    unitRatings.set(unit.id, { ...unit, weight, size: group.length, statsRank: base.place, skillRank: skill.place, normalized });
  }
}

function combatTraitValues(hero, pool, count, strength, active) {
  const belongs = name => strength(name).has(hero.id) ? count(name) : 0;
  const jazz = count("爵士乐") >= 2 ? Math.min(4, count("爵士乐")) : 0;
  const groupCount = jazz ? Math.min(active.length, 16) : 0;
  const guard = count("护卫");
  const choir = count("主唱");
  const choreo = count("编舞师");
  const groupMana = count("天才");
  const memberKda = belongs("K/DA");
  const rb = count("R&B");
  const health = 1 + groupCount * ([0,0,.01,.015,.02][jazz])
    + step(belongs("主唱"), [[2,.20],[4,.31],[6,.47]])
    + step(belongs("国风"), [[3,pool.level * .02]])
    + (pool.disco ? .09 : 0);
  const flatHealth = (choir >= 2 ? 100 : 0) + (pool.steel.has("瑟提") ? 75 : 0)
    + Object.entries(memberHealth).reduce((sum, [name, tiers]) => sum + step(belongs(name), tiers), 0);
  const front = hero.tank || hero.range < 3;
  const shield = (front ? step(choreo, [[2,150],[3,225],[4,375],[5,550]]) : 0) * (belongs("编舞师") ? 2 : 1) * .64;
  const kdaShield = memberKda >= 5 ? .084 * (memberKda >= 10 ? 1.25 : 1) : 0;
  const resist = (guard >= 2 ? (belongs("护卫") ? step(guard, [[2,22],[4,55],[6,105]]) : 15) : 0)
    + (pool.steel.has("奎桑提") ? 8 : 0) + (belongs("国风") >= 2 ? 2 * pool.level : 0);
  const juggernaut = step(belongs("主宰"), [[2,.215],[4,.315],[6,.415]]);
  const durability = 1 - (1 - juggernaut) * (1 - (rb ? .03 : 0)) * (1 - (belongs("非主流") >= 5 ? .10 : 0))
    * (1 - (count("古典乐") >= 2 ? .027 : 0));
  const castBonus = step(belongs("天才"), [[2,.06],[3,.09],[4,.14],[5,.17]]) + (groupMana >= 2 ? .027 : 0);
  const apBonus = step(count("法师"), [[2,.12],[4,.18],[6,.30]]);
  const mageBonus = step(belongs("法师"), [[2,.25],[4,.50],[6,.75]]);
  const speedBonus = count("迅击鼓手") >= 2 ? .065 + step(belongs("迅击鼓手"), [[2,.07],[3,.11],[4,.18],[5,.25]]) : 0;
  const steelAttack = (pool.steel.has("凯隐") ? (hero.physical ? .055 : .017) : 0)
    + (pool.steel.has("拉露恩") ? (hero.physical ? .026 : .05) : 0)
    + (pool.steel.has("厄斐琉斯") ? .04 : 0) + (pool.steel.has("伊泽瑞尔") ? .027 : 0);
  const spotlightBonus = hero.id === pool.spotlight ? step(count("经纪人"), [[2,.055],[3,.09],[4,.12]]) : 0;
  const rock = step(count("摇滚恶魔"), [[3,.022],[4,.035],[5,.071],[7,.106]]);
  const damage = 1 + Object.entries(memberAttack).reduce((total, [name, tiers]) => total + step(belongs(name), tiers), 0)
    + groupCount * ([0,0,.01,.015,.0175][jazz])
    + (front ? 0 : step(choreo, [[2,.06],[3,.09],[4,.13],[5,.18]]) * (belongs("编舞师") ? 2 : 1))
    + (hero.physical ? .37 : .72) * Math.max(apBonus, mageBonus)
    + castBonus + speedBonus + steelAttack + spotlightBonus + rock
    + (memberKda >= 3 ? .055 : 0) + (memberKda >= 7 ? .071 : 0)
    + step(belongs("真实伤害"), [[3,.06],[5,.10]])
    + step(belongs("国风"), [[2,pool.level * .014]]);
  return { health, flatHealth, shield, kdaShield, resist, durability, damage };
}

function weighted(values, weights) {
  return values.reduce((sum, value, index) => sum + value * (weights[index] ?? 0), 0);
}

export function evaluateCombat(stage, board) {
  const members = board.ids.map(id => unitRatings.get(id));
  const traits = new Map(board.enabled.map(({ name, count, units }) => [name, { count, units: new Set(units) }]));
  const count = name => traits.get(name)?.count ?? 0;
  const none = new Set();
  const strength = name => traits.get(name)?.units ?? none;
  const pool = {
    disco: members.some(hero => hero.name === "努努和威朗普"), level: board.population,
    steel: new Set(members.filter(hero => strength("心之钢").has(hero.id)).map(hero => hero.name)),
    spotlight: members.filter(hero => !hero.tank && !hero.support).sort((a,b) => b.weight - a.weight)[0]?.id,
  };
  const unitScores = members.map(hero => {
    const stars = board.stars?.[hero.id] ?? 1;
    const hp = hero.hp[Math.min(stars, hero.hp.length) - 1];
    const ad = hero.ad[Math.min(stars, hero.ad.length) - 1];
    const bonus = combatTraitValues(hero, pool, count, strength, board.enabled);
    const nakedEhp = effectiveHealth(hp, hero.armor, hero.resist);
    const empoweredEhp = effectiveHealth(hp * (bonus.health + bonus.kdaShield) + bonus.flatHealth + bonus.shield,
      hero.armor + bonus.resist, hero.resist + bonus.resist) / (1 - bonus.durability);
    const baseTank = hero.weight * (nakedEhp / effectiveHealth(hero.hp[0], hero.armor, hero.resist)) ** .78;
    const adScale = hero.ad[0] ? ad / hero.ad[0] : 1 + (stars - 1) * .48;
    const skillScale = [1,1.48,2.05,2.72][stars - 1] ?? 1;
    const baseDamage = hero.weight * (hero.physical ? .68 * adScale + .32 * skillScale : .14 * adScale + .86 * skillScale)
      * (hero.support ? .48 : 1) / Math.sqrt(hero.slots);
    return {
      ...hero, stars, baseTank, baseDamage, bonus,
      tankScore: baseTank * empoweredEhp / nakedEhp,
      damageScore: baseDamage * bonus.damage,
    };
  });
  const tanks = unitScores.filter(hero => hero.tank).sort((a, b) => b.tankScore - a.tankScore);
  const ranged = unitScores.filter(hero => !hero.tank && hero.range >= 3).sort((a, b) => b.damageScore - a.damageScore);
  const melee = unitScores.filter(hero => !hero.tank && hero.range < 3).sort((a, b) => b.damageScore - a.damageScore);
  const tankWeights = [1,.7,.43,.22];
  const damageWeights = [1,.43,.21,.10];
  const bruisers = [...melee].sort((a,b) => b.tankScore - a.tankScore);
  const defense = weighted(tanks.map(hero => hero.tankScore), tankWeights)
    + weighted(bruisers.map(hero => hero.tankScore), [.15,.08]);
  const bareDefense = weighted(tanks.map(hero => hero.baseTank), tankWeights)
    + weighted(bruisers.map(hero => hero.baseTank), [.15,.08]);
  const backPower = weighted(ranged.map(hero => hero.damageScore), damageWeights);
  const meleePower = weighted(melee.map(hero => hero.damageScore), [1,.32,.12]);
  const attack = Math.max(backPower + meleePower * .26, meleePower * .78);
  const bareBack = weighted(ranged.map(hero => hero.baseDamage), damageWeights);
  const bareMelee = weighted(melee.map(hero => hero.baseDamage), [1,.32,.12]);
  const bareAttack = Math.max(bareBack + bareMelee * .26, bareMelee * .78);
  const attackWeights = [...ranged.slice(0, 3), ...melee.slice(0, 2)].map(hero => ({
    score: hero.damageScore * (hero.range < 3 ? .7 : 1),
    share: hero.role.startsWith("混伤") ? .5 : hero.physical ? 1 : 0,
  }));
  const totalWeight = attackWeights.reduce((sum, value) => sum + value.score, 0);
  const physicalShare = totalWeight ? attackWeights.reduce((sum, value) => sum + value.score * value.share, 0) / totalWeight : .5;
  const [frontTarget, backTarget, damageTarget] = phaseTargets[stage];
  const lead = ranged.find(hero => hero.id === SONA) ?? ranged.find(hero => !hero.support) ?? melee[0] ?? ranged[0];
  const tank = tanks[0];
  const native = {
    armor: null,
    magic: unitScores.find(hero => hero.name === "玛尔扎哈" || hero.name === "弗拉基米尔" && hero.stars >= 3),
    wound: unitScores.find(hero => hero.name === "安妮" || hero.name === "崔斯特"),
    reduce: tank?.bonus.durability >= .10 ? { label: "主坦羁绊减伤", strength: 1 }
      : count("R&B") ? { label: "R&B 技能减伤", strength: .56 }
      : count("古典乐") ? { label: "古典乐沉醉减伤", strength: .42 }
      : unitScores.some(hero => targetedReduction.has(hero.name)) ? { label: "弱化敌方伤害", strength: .42 } : null,
  };
  const traitsDelta = 4.2 * (ratio(defense, frontTarget) - ratio(bareDefense, frontTarget))
    + 4 * (ratio(attack, damageTarget) - ratio(bareAttack, damageTarget));
  const control = Math.min(unitScores.filter(hero => knownControl.has(hero.name)).length, 4) * .85;
  return {
    front: ratio(defense, frontTarget), back: ratio(backPower, backTarget),
    basePoints: .42 * ratio(defense, frontTarget) * 10 + .40 * ratio(attack, damageTarget) * 10 + control,
    traitsDelta,
    physicalShare, tanks, ranged, melee, unitScores, lead, native,
  };
}
