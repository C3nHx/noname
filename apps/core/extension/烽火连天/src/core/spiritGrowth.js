// 将灵养成与家园锻造核心逻辑：升级/进化/升阶(SA·SS·SSA)/转生/五维属性加点/锻造/分解/洗练/战斗快照/结算发奖
import { GRADE_ORDER, SPIRIT_ATTR_DEFS, SPIRIT_ATTR_PRESETS, SPIRIT_GRADE_META, SPIRIT_MAP, SPIRIT_QUALITY_MAP, SPIRIT_QUALITY_TIERS, SPIRIT_STAGE_META, SPIRITS } from "../data/spirits.js";
import { EQUIP_AFFIX_MAP, EQUIP_AFFIX_POOL, EQUIP_QUALITY_META, EQUIP_QUALITY_RANK, EQUIP_SLOT_MAP, FORGE_CRIT_THRESHOLD, FORGE_FURNACES, SPIRIT_EQUIP_MAP, SPIRIT_EQUIP_TEMPLATES } from "../data/spiritEquips.js";
import { pickOne, uid } from "./helpers.js";
import { createDefaultGrowth, getExtConfig, loadMeta, saveMeta } from "./storage.js";

/** 确保 meta.growth 字段完整 */
export function ensureGrowth(meta) {
	if (!meta.growth || typeof meta.growth !== "object") {
		meta.growth = createDefaultGrowth();
	}
	const def = createDefaultGrowth();
	if (!meta.growth.resources || typeof meta.growth.resources !== "object") {
		meta.growth.resources = { ...def.resources };
	} else {
		for (const [k, v] of Object.entries(def.resources)) {
			if (meta.growth.resources[k] === undefined) meta.growth.resources[k] = v;
		}
	}
	if (!meta.growth.forge || typeof meta.growth.forge !== "object") {
		meta.growth.forge = { ...def.forge };
	} else {
		for (const [k, v] of Object.entries(def.forge)) {
			if (meta.growth.forge[k] === undefined) meta.growth.forge[k] = v;
		}
	}
	if (!meta.growth.spirits || typeof meta.growth.spirits !== "object") meta.growth.spirits = {};
	if (!Array.isArray(meta.growth.equipBag)) meta.growth.equipBag = [];
	if (!Array.isArray(meta.growth.favoriteSpirits)) {
		meta.growth.favoriteSpirits = [];
	} else {
		meta.growth.favoriteSpirits = [...new Set(meta.growth.favoriteSpirits.filter(id => typeof id === "string" && id !== "none" && !!SPIRIT_MAP[id]))];
	}
	if (typeof meta.growth.lastSpiritId !== "string") meta.growth.lastSpiritId = "";
	// 将旧存档已洗出的装备词条数值同步对齐至最新 EQUIP_AFFIX_MAP 数值表，防止残留旧版绝版超模数值
	for (const eq of meta.growth.equipBag) {
		if (!Array.isArray(eq?.affixes)) continue;
		for (const af of eq.affixes) {
			const def = af?.id ? EQUIP_AFFIX_MAP[af.id] : null;
			const expected = def?.values?.[af.tier];
			if (typeof expected === "number" && af.value !== expected) {
				af.value = expected;
			}
		}
	}
	if (meta.growth.enableGrowthInBattle === undefined) meta.growth.enableGrowthInBattle = true;
	if (meta.growth.adaptiveScale === undefined) meta.growth.adaptiveScale = true;
	return meta.growth;
}

/** 是否启用「将灵威压（动态难度平衡）」（需扩展配置与家园开关均未关闭） */
export function isAdaptiveGrowthScaleEnabled(metaOrNull = null) {
	if (!getExtConfig("adaptive_growth_scale", true)) return false;
	const meta = metaOrNull || loadMeta();
	return meta?.growth?.adaptiveScale !== false;
}

const EQUIP_POWER_WEIGHT = { common: 2, rare: 4, epic: 6, legend: 9 };
const AFFIX_POWER_WEIGHT = { white: 0.5, green: 1, blue: 1.5, purple: 2.5, red: 4 };

/** 根据将灵快照计算透明战力分（0~100；零养成/纯净挑战为 0） */
export function calcGrowthPowerScore(spSnap) {
	if (!spSnap || !spSnap.enabled || !spSnap.spiritId || spSnap.spiritId === "none") return 0;
	const def = SPIRIT_MAP[spSnap.spiritId];
	const maxLv = Math.max(1, def?.maxLevel || 100);
	const lvRatio = Math.max(0, Math.min(1, ((spSnap.level || 1) - 1) / Math.max(1, maxLv - 1)));
	const lvScore = lvRatio * 14 + Math.max(0, spSnap.qualityIndex || 0) * 3;
	const stageScore = Math.max(0, spSnap.stage || 0) * 4;
	const spentAttrs = Object.values(spSnap.attrPoints || {}).reduce((s, v) => s + Math.max(0, Number(v) || 0), 0);
	const attrScore = Math.min(25, spentAttrs) * 1.4;
	let equipScore = 0;
	let affixScore = 0;
	for (const eq of spSnap.equips || []) {
		equipScore += EQUIP_POWER_WEIGHT[eq.quality] || 2;
		for (const af of eq.affixes || []) {
			affixScore += AFFIX_POWER_WEIGHT[af.tier] || 0.5;
		}
	}
	const raw = lvScore + stageScore + attrScore + equipScore + affixScore;
	// 低于 3 分视作新手起步，不施加任何威压补偿
	if (raw < 3) return 0;
	return Math.min(100, Math.round(raw));
}

/**
 * 计算局外养成触发的「将灵威压」动态敌方补偿（不削弱玩家装备，且玩家成长收益始终显著高于敌方补偿）
 * 返回值含：active, score, diffWeight, hpMult, hpBonusPct, extraArmor, extraStartDraw, extraTurnDraw, rewardBonusPct
 */
export function calcAdaptiveEnemyBonus(run, spSnap, { isBoss = false, isElite = false, kind = "minion", floorIdx = 0, meta = null } = {}) {
	const zero = {
		active: false,
		score: 0,
		effectiveScore: 0,
		hpMult: 1,
		hpBonusPct: 0,
		extraArmor: 0,
		extraStartDraw: 0,
		extraTurnDraw: 0,
		rewardBonusPct: 0,
	};
	if (!run || !isAdaptiveGrowthScaleEnabled(meta)) return zero;
	const score = calcGrowthPowerScore(spSnap);
	if (score < 4) return zero;
	// 华容道五虎将严格维持原版 4 血彩蛋，不吃血量/护甲膨胀
	if (kind === "huarong") return { ...zero, score };

	const diffWeight = run.difficulty === "hard" ? 1.0 : run.difficulty === "normal" ? 0.5 : 0.2;
	const effective = score * diffWeight;
	const rewardBonusPct = Math.round(effective * 0.55);
	// 前层补偿略高以解决“满配进困难 1 层像打木桩”，高层逐步收敛防止 99 血过度膨胀
	const earlyWeight = Math.max(0.45, 1 - Math.max(0, floorIdx) * 0.09);
	const ratio = (effective / 100) * earlyWeight;

	const baseHpPct = isBoss ? 0.5 : isElite ? 0.58 : 0.62;
	const hpBonusPct = Math.round(ratio * baseHpPct * 100);
	const hpMult = 1 + hpBonusPct / 100;

	const armorCap = isBoss ? 3 : isElite ? 2 : 1;
	const extraArmor = Math.min(armorCap, Math.floor((effective / 100) * (armorCap + 0.65)));

	const drawCap = isBoss ? 3 : isElite ? 2 : 1;
	const extraStartDraw = Math.min(drawCap, Math.floor((effective / 100) * (drawCap + 0.45)));

	const extraTurnDraw = (isBoss || isElite) && effective >= 55 ? 1 : 0;
	const active = hpBonusPct > 0 || extraArmor > 0 || extraStartDraw > 0 || extraTurnDraw > 0;
	return {
		active,
		score,
		effectiveScore: Math.round(effective),
		hpMult,
		hpBonusPct,
		extraArmor,
		extraStartDraw,
		extraTurnDraw,
		rewardBonusPct,
	};
}

/** 判断是否处于沙盒自由养成模式（任一开关开启即生效） */
export function isSandboxGrowth(meta) {
	return !!(meta?.growth?.sandboxMode || getExtConfig("sandbox_growth", false));
}

/** 构造单个将灵的默认养成状态（全部 57 将灵默认直接解锁 1 级，随时可选可养） */
export function createDefaultSpiritState(spiritId) {
	const def = SPIRIT_MAP[spiritId];
	if (!def || def.id === "none") return null;
	return {
		unlocked: true,
		level: 1,
		quality: "common", // common | rare | epic | legend
		stage: 0, // 0=单S/A, 1=SA/AA(解锁二技能), 2=SS/AS, 3=SSA/ASA
		rebirths: 0,
		attrPoints: { hp: 0, armor: 0, atk: 0, draw: 0, slash: 0 },
		equipUids: { weapon: null, armor: null, treasure: null },
	};
}

/** 读取或初始化某个将灵的养成状态 */
export function getSpiritState(meta, spiritId) {
	if (!spiritId || spiritId === "none" || !SPIRIT_MAP[spiritId]) return null;
	const g = ensureGrowth(meta);
	const raw = g.spirits[spiritId];
	const base = createDefaultSpiritState(spiritId);
	if (!raw) {
		g.spirits[spiritId] = base;
		return base;
	}
	const merged = {
		...base,
		...raw,
		attrPoints: { ...base.attrPoints, ...(raw.attrPoints || {}) },
		equipUids: { ...base.equipUids, ...(raw.equipUids || {}) },
	};
	g.spirits[spiritId] = merged;
	return merged;
}

/** 获取将灵当前品质所允许的最高等级（受评级 maxLevel 截断） */
export function getQualityLevelCap(spiritDef, qualityKey) {
	const q = SPIRIT_QUALITY_MAP[qualityKey] || SPIRIT_QUALITY_TIERS[0];
	return Math.min(spiritDef.maxLevel, q.maxLv);
}

/** 获取将灵当前显示阶级徽章（如 S/SA/SS/SSA、A/AA/AS/ASA、B/C/D/E） */
export function getSpiritStageBadge(spiritDef, state) {
	if (!spiritDef || spiritDef.id === "none") return "无";
	const gm = SPIRIT_GRADE_META[spiritDef.grade];
	if (!gm?.hasSk2) return `${spiritDef.grade}级`;
	const st = SPIRIT_STAGE_META[Math.min(3, Math.max(0, state?.stage || 0))];
	return st.badgeFor(spiritDef.grade);
}

/** 计算将灵升下一级所需灵韵 */
export function getLevelUpCost(currentLevel) {
	return Math.round(25 + currentLevel * 6 + Math.floor(currentLevel / 25) * 40);
}

/** 计算将灵当前拥有的总属性点（随等级成长 + 成就/通关局外奖励，最高 15 点） */
export function getTotalAttrPoints(meta, spiritDef, state) {
	if (!spiritDef || spiritDef.id === "none" || !state) return 0;
	if (isSandboxGrowth(meta)) return 25;
	const gm = SPIRIT_GRADE_META[spiritDef.grade] || SPIRIT_GRADE_META.C;
	const ratio = spiritDef.maxLevel > 1 ? (state.level - 1) / (spiritDef.maxLevel - 1) : 1;
	const fromLevel = Math.min(gm.maxAttrBonus, Math.floor(ratio * gm.maxAttrBonus) + 1);
	const totalWins = (meta?.wins?.easy || 0) + (meta?.wins?.normal || 0) + (meta?.wins?.hard || 0);
	const fromWins = Math.min(3, Math.floor(totalWins / 2));
	const fromRebirth = Math.min(2, state.rebirths || 0);
	return Math.min(20, fromLevel + fromWins + fromRebirth);
}

/** 计算已分配属性点总数 */
export function getSpentAttrPoints(state) {
	if (!state?.attrPoints) return 0;
	return SPIRIT_ATTR_DEFS.reduce((sum, d) => sum + (state.attrPoints[d.key] || 0), 0);
}

/**
 * 计算将灵某技能（sk1 / sk1b / sk2）在当前等级、品质、阶数与词条加成下的精确触发概率（0-100，保留 1 位小数）
 * - 最高可进化品质段（cap === maxLevel）直接平滑插值至 BWIKI 满级概率 probs.max，消除 A/B/C/D 级满级前 1 级虚高→满级暴跌问题
 * - 其余品质段按完整品质段跨度（25 级）线性递增，严格对齐十周年原版每级增幅
 */
export function getSpiritSkillProb(spiritDef, blockKey, state, extraProbBonus = 0) {
	const block = spiritDef?.[blockKey];
	if (!block) return 0;
	if (spiritDef.grade === "E") return 100;
	const maxLv = Math.max(1, spiritDef.maxLevel || 100);
	const lv = Math.max(1, Math.min(maxLv, state?.level || 1));
	const qKey = state?.quality || "common";
	const qTier = SPIRIT_QUALITY_MAP[qKey] || SPIRIT_QUALITY_TIERS[0];
	const range = block.probs?.[qKey] || [40, 60];
	const cap = getQualityLevelCap(spiritDef, qKey);
	let base;
	if (lv >= maxLv) {
		base = block.probs?.max ?? range[1];
	} else if (cap === maxLv && block.probs?.max !== undefined) {
		const span = Math.max(1, cap - qTier.minLv);
		const t = Math.max(0, Math.min(1, (lv - qTier.minLv) / span));
		base = range[0] + (block.probs.max - range[0]) * t;
	} else {
		const fullSpan = Math.max(1, qTier.maxLv - qTier.minLv + 1);
		const t = Math.max(0, Math.min(1, (lv - qTier.minLv) / fullSpan));
		base = range[0] + (range[1] - range[0]) * t;
	}
	// 高阶突破概率加成：SS +3%，SSA +6%
	const stageBonus = state?.stage >= 3 ? 6 : state?.stage >= 2 ? 3 : 0;
	return Math.min(100, Math.round((base + stageBonus + extraProbBonus) * 10) / 10);
}

/** 获取当前品质对应的 BWIKI 技能描述原文 */
export function getSpiritSkillText(spiritDef, blockKey, state) {
	const block = spiritDef?.[blockKey];
	if (!block) return "";
	if ((state?.level || 1) >= (spiritDef.maxLevel || 100)) return block.tiers.max;
	return block.tiers[state?.quality || "common"] || block.tiers.max;
}

/** 按品质档位计算数值强度等级（0=普通, 1=稀有, 2=史诗, 3=传说） */
export function getQualityTierIndex(qualityKey) {
	return SPIRIT_QUALITY_MAP[qualityKey]?.index ?? 0;
}

const SPIRIT_GRADE_RANK = Object.fromEntries(GRADE_ORDER.map((g, i) => [g, i]));
const SPIRIT_BASE_INDEX = Object.fromEntries(SPIRITS.map((s, i) => [s.id, i]));

/** 获取已收藏的将灵 ID 列表 */
export function getFavoriteSpiritIds(meta) {
	const g = ensureGrowth(meta);
	return g.favoriteSpirits.slice();
}

/** 判断某个将灵是否已收藏 */
export function isSpiritFavorite(meta, spiritId) {
	if (!spiritId || spiritId === "none") return false;
	const g = ensureGrowth(meta);
	return g.favoriteSpirits.includes(spiritId);
}

/** 切换将灵收藏状态并立即持久化 */
export function toggleSpiritFavorite(meta, spiritId) {
	if (!spiritId || spiritId === "none" || !SPIRIT_MAP[spiritId]) {
		return { ok: false, favorite: false, count: 0, msg: "无将灵不支持收藏" };
	}
	const g = ensureGrowth(meta);
	const idx = g.favoriteSpirits.indexOf(spiritId);
	let favorite;
	if (idx !== -1) {
		g.favoriteSpirits.splice(idx, 1);
		favorite = false;
	} else {
		g.favoriteSpirits.unshift(spiritId);
		favorite = true;
	}
	saveMeta(meta);
	const name = SPIRIT_MAP[spiritId]?.name || spiritId;
	return {
		ok: true,
		favorite,
		count: g.favoriteSpirits.length,
		msg: favorite ? `已收藏【${name}】，将优先置顶展示` : `已取消收藏【${name}】`,
	};
}

/** 记录上次选中的出战将灵 ID */
export function setLastSelectedSpirit(meta, spiritId) {
	if (!spiritId || (spiritId !== "none" && !SPIRIT_MAP[spiritId])) return;
	const g = ensureGrowth(meta);
	if (g.lastSpiritId === spiritId) return;
	g.lastSpiritId = spiritId;
	saveMeta(meta);
}

/**
 * 对将灵列表按「收藏置顶（可选） → 等级降序 → 品质降序 → 升阶降序 → 装备数降序 → 加点降序 → 评级 S→E」排序
 * - 不修改原数组，也不主动污染未初始化将灵存档
 */
export function sortSpiritsByGrowth(meta, list = SPIRITS, { favoritesFirst = true, keepNoneLast = true } = {}) {
	const g = ensureGrowth(meta);
	const favSet = new Set(g.favoriteSpirits || []);
	const rawSpirits = g.spirits || {};

	const readMetrics = sp => {
		if (!sp || sp.id === "none") {
			return { isNone: true, fav: 0, level: -1, qualityIdx: -1, stage: -1, eqCnt: -1, attrCnt: -1, gradeRank: 99, baseIdx: SPIRIT_BASE_INDEX[sp?.id] ?? 999 };
		}
		const raw = rawSpirits[sp.id];
		const level = raw?.level || 1;
		const qualityIdx = getQualityTierIndex(raw?.quality || "common");
		const stage = raw?.stage || 0;
		const eqCnt = raw?.equipUids ? Object.values(raw.equipUids).filter(Boolean).length : 0;
		const attrCnt = raw?.attrPoints ? SPIRIT_ATTR_DEFS.reduce((s, d) => s + (raw.attrPoints[d.key] || 0), 0) : 0;
		return {
			isNone: false,
			fav: favSet.has(sp.id) ? 1 : 0,
			level,
			qualityIdx,
			stage,
			eqCnt,
			attrCnt,
			gradeRank: SPIRIT_GRADE_RANK[sp.grade] ?? 99,
			baseIdx: SPIRIT_BASE_INDEX[sp.id] ?? 999,
		};
	};

	const cache = new Map();
	const getM = sp => {
		let m = cache.get(sp.id);
		if (!m) {
			m = readMetrics(sp);
			cache.set(sp.id, m);
		}
		return m;
	};

	return list.slice().sort((a, b) => {
		const ma = getM(a);
		const mb = getM(b);
		if (keepNoneLast && ma.isNone !== mb.isNone) return ma.isNone ? 1 : -1;
		if (favoritesFirst && ma.fav !== mb.fav) return mb.fav - ma.fav;
		if (ma.level !== mb.level) return mb.level - ma.level;
		if (ma.qualityIdx !== mb.qualityIdx) return mb.qualityIdx - ma.qualityIdx;
		if (ma.stage !== mb.stage) return mb.stage - ma.stage;
		if (ma.eqCnt !== mb.eqCnt) return mb.eqCnt - ma.eqCnt;
		if (ma.attrCnt !== mb.attrCnt) return mb.attrCnt - ma.attrCnt;
		if (ma.gradeRank !== mb.gradeRank) return ma.gradeRank - mb.gradeRank;
		return ma.baseIdx - mb.baseIdx;
	});
}

/** 获取入口默认选中的出战将灵：优先上次选中，其次收藏首个或最高等级将灵，兜底曹婴 */
export function getDefaultSelectedSpiritId(meta) {
	const g = ensureGrowth(meta);
	if (g.lastSpiritId && (g.lastSpiritId === "none" || SPIRIT_MAP[g.lastSpiritId])) {
		return g.lastSpiritId;
	}
	if (g.favoriteSpirits.length && SPIRIT_MAP[g.favoriteSpirits[0]]) {
		return g.favoriteSpirits[0];
	}
	const sorted = sortSpiritsByGrowth(meta, SPIRITS.filter(s => s.id !== "none"), { favoritesFirst: true, keepNoneLast: true });
	const top = sorted[0];
	if (top) {
		const raw = g.spirits?.[top.id];
		if ((raw?.level || 1) > 1 || (raw?.stage || 0) > 0 || (raw?.equipUids && Object.values(raw.equipUids).some(Boolean))) {
			return top.id;
		}
	}
	return "caoying";
}

/** 升级将灵（支持 +1 / +5 / 升至当前品质上限） */
export function upgradeSpiritLevel(meta, spiritId, steps = 1) {
	const def = SPIRIT_MAP[spiritId];
	if (!def || def.id === "none") return { ok: false, msg: "无效将灵" };
	const g = ensureGrowth(meta);
	const st = getSpiritState(meta, spiritId);
	const cap = getQualityLevelCap(def, st.quality);
	if (st.level >= def.maxLevel) return { ok: false, msg: `${def.name} 已达满级（Lv.${def.maxLevel}）` };
	if (st.level >= cap) return { ok: false, msg: `已达【${SPIRIT_QUALITY_MAP[st.quality].label}】品质上限 Lv.${cap}，请先消耗进化灵石进化品质！` };

	const sandbox = isSandboxGrowth(meta);
	let gained = 0;
	let spent = 0;
	const targetSteps = steps === "cap" ? cap - st.level : Math.max(1, steps);
	for (let i = 0; i < targetSteps && st.level < cap; i++) {
		const cost = sandbox ? 0 : getLevelUpCost(st.level);
		if (!sandbox && g.resources.lingyun < cost) break;
		g.resources.lingyun -= cost;
		spent += cost;
		st.level++;
		gained++;
	}
	if (gained === 0) {
		return { ok: false, msg: `灵韵不足（需要 ${getLevelUpCost(st.level)}，当前 ${g.resources.lingyun}）` };
	}
	saveMeta(meta);
	return { ok: true, gained, spent, level: st.level, msg: `${def.name} 升至 Lv.${st.level}${spent ? `（消耗灵韵 ${spent}）` : "（沙盒免费）"}` };
}

/** 品质进化（普通25→稀有26→史诗51→传说76） */
export function evolveSpiritQuality(meta, spiritId) {
	const def = SPIRIT_MAP[spiritId];
	if (!def || def.id === "none") return { ok: false, msg: "无效将灵" };
	const g = ensureGrowth(meta);
	const st = getSpiritState(meta, spiritId);
	const curIdx = getQualityTierIndex(st.quality);
	const nextTier = SPIRIT_QUALITY_TIERS[curIdx + 1];
	if (!nextTier || nextTier.minLv > def.maxLevel) {
		return { ok: false, msg: `${def.name}（${def.grade} 级）已达最高可进化品质！` };
	}
	const curCap = getQualityLevelCap(def, st.quality);
	if (st.level < curCap) {
		return { ok: false, msg: `需先升至 Lv.${curCap} 方可进化至【${nextTier.label}】品质` };
	}
	const sandbox = isSandboxGrowth(meta);
	const cost = sandbox ? 0 : nextTier.evoCost;
	if (!sandbox && g.resources.evoStone < cost) {
		return { ok: false, msg: `进化灵石不足（需要 ${cost}，当前 ${g.resources.evoStone}）` };
	}
	g.resources.evoStone -= cost;
	st.quality = nextTier.key;
	st.level = Math.min(def.maxLevel, nextTier.minLv);
	saveMeta(meta);
	return { ok: true, quality: st.quality, level: st.level, msg: `${def.name} 进化为【${nextTier.label}】品质（Lv.${st.level}）！` };
}

/** S/A 级升阶（0→1 SA 解锁二技能 → 2 SS 解锁传说装备 → 3 SSA 满阶） */
export function ascendSpiritStage(meta, spiritId) {
	const def = SPIRIT_MAP[spiritId];
	if (!def || def.id === "none") return { ok: false, msg: "无效将灵" };
	const gm = SPIRIT_GRADE_META[def.grade];
	if (!gm?.hasSk2) return { ok: false, msg: "仅 S / A 级将灵可觉醒二技能与升阶" };
	const g = ensureGrowth(meta);
	const st = getSpiritState(meta, spiritId);
	if (st.stage >= 3) return { ok: false, msg: `${def.name} 已达满阶 ${getSpiritStageBadge(def, st)}！` };
	const nextMeta = SPIRIT_STAGE_META[st.stage + 1];
	const sandbox = isSandboxGrowth(meta);
	const cost = sandbox ? 0 : nextMeta.soulCost;
	if (!sandbox && g.resources.soulSeal < cost) {
		return { ok: false, msg: `觉醒魂印不足（需要 ${cost}，当前 ${g.resources.soulSeal}）` };
	}
	g.resources.soulSeal -= cost;
	st.stage++;
	const badge = getSpiritStageBadge(def, st);
	saveMeta(meta);
	return { ok: true, stage: st.stage, msg: `${def.name} 晋升为【${badge}】！${st.stage === 1 ? `已解锁二技能「${def.sk2Name}」` : nextMeta.desc}` };
}

/** 将灵转生（满级后可转生：随机化身为同级或高一评级将灵并继承已解锁阶数，高级转生丹必升评级；S 级转生获得 +1 永久属性点与返还灵韵） */
export function rebirthSpirit(meta, spiritId, useAdvanced = false) {
	const def = SPIRIT_MAP[spiritId];
	if (!def || def.id === "none") return { ok: false, msg: "无效将灵" };
	const g = ensureGrowth(meta);
	const st = getSpiritState(meta, spiritId);
	const sandbox = isSandboxGrowth(meta);
	if (!sandbox && st.level < def.maxLevel) {
		return { ok: false, msg: `需先将 ${def.name} 培养至满级（Lv.${def.maxLevel}）方可转生` };
	}
	const key = useAdvanced ? "advRebirthPill" : "rebirthPill";
	const label = useAdvanced ? "高级转生丹" : "转生丹";
	if (!sandbox && g.resources[key] < 1) {
		return { ok: false, msg: `${label}不足（可在困难/普通通关结算获得）` };
	}
	if (!sandbox) g.resources[key]--;
	st.rebirths = (st.rebirths || 0) + 1;

	const gm = SPIRIT_GRADE_META[def.grade];
	const upgrade = gm?.nextGrade && (useAdvanced || Math.random() < 0.45);
	const bonusLingyun = Math.round(def.maxLevel * 12);
	const bonusSeals = def.grade === "S" ? 6 : upgrade ? 4 : 2;
	g.resources.lingyun += bonusLingyun;
	g.resources.soulSeal += bonusSeals;

	let targetDef = def;
	if (upgrade) {
		const pool = SPIRITS.filter(s => s.id !== "none" && s.grade === gm.nextGrade);
		if (pool.length) {
			targetDef = pickOne(pool);
			const tSt = getSpiritState(meta, targetDef.id);
			tSt.stage = Math.max(tSt.stage, st.stage);
			tSt.level = Math.max(tSt.level, Math.min(targetDef.maxLevel, Math.max(1, Math.floor(def.maxLevel * 0.5))));
			// 自动对齐目标品质
			for (const qt of SPIRIT_QUALITY_TIERS) {
				if (tSt.level >= qt.minLv) tSt.quality = qt.key;
			}
			tSt.rebirths = (tSt.rebirths || 0) + 1;
		}
	}
	saveMeta(meta);
	if (upgrade && targetDef.id !== def.id) {
		return {
			ok: true,
			upgraded: true,
			targetId: targetDef.id,
			msg: `转生飞升！${def.name} 化灵共鸣【${targetDef.name}】（${targetDef.grade} 级 Lv.${getSpiritState(meta, targetDef.id).level}，继承阶数），获灵韵 +${bonusLingyun}、魂印 +${bonusSeals}！`,
		};
	}
	return {
		ok: true,
		upgraded: false,
		targetId: def.id,
		msg: `${def.name} 完成第 ${st.rebirths} 次轮回转生！永久属性点上限 +1（至多+2），返还灵韵 +${bonusLingyun}、魂印 +${bonusSeals}。`,
	};
}

/** 沙盒模式一键满级 + 传说品质 + SSA 满阶 */
export function maxOutSpiritInSandbox(meta, spiritId) {
	if (!isSandboxGrowth(meta)) return { ok: false, msg: "请先开启「沙盒自由养成」开关" };
	const def = SPIRIT_MAP[spiritId];
	if (!def || def.id === "none") return { ok: false, msg: "无效将灵" };
	const st = getSpiritState(meta, spiritId);
	st.level = def.maxLevel;
	let topQ = "common";
	for (const qt of SPIRIT_QUALITY_TIERS) {
		if (def.maxLevel >= qt.minLv) topQ = qt.key;
	}
	st.quality = topQ;
	if (SPIRIT_GRADE_META[def.grade]?.hasSk2) st.stage = 3;
	saveMeta(meta);
	return { ok: true, msg: `${def.name} 已一键拉满至 Lv.${st.level} · ${SPIRIT_QUALITY_MAP[st.quality].label} · ${getSpiritStageBadge(def, st)}！` };
}

/** 沙盒模式一键拉满全部 57 个将灵 */
export function maxOutAllSpiritsInSandbox(meta) {
	if (!isSandboxGrowth(meta)) return { ok: false, msg: "请先开启「沙盒自由养成」开关" };
	for (const def of SPIRITS) {
		if (def.id === "none") continue;
		const st = getSpiritState(meta, def.id);
		st.level = def.maxLevel;
		let topQ = "common";
		for (const qt of SPIRIT_QUALITY_TIERS) {
			if (def.maxLevel >= qt.minLv) topQ = qt.key;
		}
		st.quality = topQ;
		if (SPIRIT_GRADE_META[def.grade]?.hasSk2) st.stage = 3;
	}
	saveMeta(meta);
	return { ok: true, msg: "全部 57 个将灵已一键满级、最高品质、满阶（SSA/ASA）！" };
}

/** 调整单维属性加点（delta = +1 或 -1） */
export function adjustSpiritAttr(meta, spiritId, attrKey, delta) {
	const def = SPIRIT_MAP[spiritId];
	const attrDef = SPIRIT_ATTR_DEFS.find(a => a.key === attrKey);
	if (!def || def.id === "none" || !attrDef) return { ok: false, msg: "参数无效" };
	const st = getSpiritState(meta, spiritId);
	const cur = st.attrPoints[attrKey] || 0;
	const next = cur + delta;
	if (next < 0) return { ok: false, msg: "已为 0 点" };
	if (next > attrDef.max) return { ok: false, msg: `${attrDef.name}上限为 ${attrDef.max} 点` };
	const total = getTotalAttrPoints(meta, def, st);
	const spent = getSpentAttrPoints(st);
	if (delta > 0 && spent + delta > total) {
		return { ok: false, msg: `剩余属性点不足（${spent}/${total}），升级将灵或通关可获得更多点数` };
	}
	st.attrPoints[attrKey] = next;
	saveMeta(meta);
	return { ok: true, value: next };
}

/** 一键免费重置属性点 */
export function resetSpiritAttrs(meta, spiritId) {
	const def = SPIRIT_MAP[spiritId];
	if (!def || def.id === "none") return { ok: false, msg: "无效将灵" };
	const st = getSpiritState(meta, spiritId);
	st.attrPoints = { hp: 0, armor: 0, atk: 0, draw: 0, slash: 0 };
	saveMeta(meta);
	return { ok: true, msg: `已免费重置 ${def.name} 的全部属性点` };
}

/** 一键套用经典属性加点预设（按当前可用点数依次填满） */
export function applySpiritAttrPreset(meta, spiritId, presetId) {
	const def = SPIRIT_MAP[spiritId];
	const preset = SPIRIT_ATTR_PRESETS.find(p => p.id === presetId);
	if (!def || def.id === "none" || !preset) return { ok: false, msg: "无效预设" };
	const st = getSpiritState(meta, spiritId);
	let rem = getTotalAttrPoints(meta, def, st);
	const next = { hp: 0, armor: 0, atk: 0, draw: 0, slash: 0 };
	for (const a of SPIRIT_ATTR_DEFS) {
		const want = Math.min(a.max, preset.values[a.key] || 0);
		const give = Math.min(rem, want);
		next[a.key] = give;
		rem -= give;
	}
	st.attrPoints = next;
	saveMeta(meta);
	return { ok: true, msg: `已套用【${preset.name}】（剩余可用 ${rem} 点）` };
}

// ======================== 家园锻造室 & 将灵装备 ========================

function rollWeightedKey(weights) {
	const entries = Object.entries(weights).filter(([, w]) => w > 0);
	const total = entries.reduce((s, [, w]) => s + w, 0);
	let r = Math.random() * total;
	for (const [k, w] of entries) {
		r -= w;
		if (r <= 0) return k;
	}
	return entries[entries.length - 1][0];
}

function rollSingleAffix(affixWeights, excludeIds = new Set(), forceRed = false) {
	const candidates = EQUIP_AFFIX_POOL.filter(a => !excludeIds.has(a.id));
	const def = pickOne(candidates.length ? candidates : EQUIP_AFFIX_POOL);
	const tier = forceRed ? "red" : rollWeightedKey(affixWeights);
	return { id: def.id, tier, value: def.values[tier] };
}

/** 获取当前锻造炉配置 */
export function getCurrentFurnace(meta) {
	const g = ensureGrowth(meta);
	const lv = Math.max(1, Math.min(FORGE_FURNACES.length, g.forge.level || 1));
	return FORGE_FURNACES[lv - 1];
}

/** 检查某将灵是否允许穿戴指定品质的装备（还原原版 S/SA/SS 门槛，沙盒无限制） */
export function canSpiritWearEquip(meta, spiritDef, state, equipQuality) {
	if (!spiritDef || spiritDef.id === "none") return { ok: false, reason: "无将灵无法穿戴装备" };
	if (isSandboxGrowth(meta)) return { ok: true };
	const qRank = EQUIP_QUALITY_RANK[equipQuality] ?? 0;
	if (spiritDef.grade === "S") {
		const st = state?.stage || 0;
		const maxQ = st >= 2 ? "legend" : st >= 1 ? "epic" : "rare";
		if (qRank > EQUIP_QUALITY_RANK[maxQ]) {
			const need = equipQuality === "legend" ? "SS / SSA" : "SA";
			return { ok: false, reason: `【${EQUIP_QUALITY_META[equipQuality].label}】装备需 ${need} 阶将灵方可穿戴` };
		}
		return { ok: true };
	}
	if (spiritDef.grade === "A") {
		const st = state?.stage || 0;
		const maxQ = st >= 2 ? "epic" : "rare";
		if (qRank > EQUIP_QUALITY_RANK[maxQ]) {
			return { ok: false, reason: `A 级将灵最高穿戴【${EQUIP_QUALITY_META[maxQ].label}】装备（升至 AS 可穿史诗，传说限 SS/SSA 或沙盒模式）` };
		}
		return { ok: true };
	}
	// B/C/D/E 级：允许普通装备（单机适度放宽，原版仅 S 级可穿戴）
	if (qRank > EQUIP_QUALITY_RANK.common) {
		return { ok: false, reason: `${spiritDef.grade} 级将灵仅可穿戴【普通】装备（高阶装备需 A/S 级或开启沙盒模式）` };
	}
	return { ok: true };
}

/** 查找某件装备当前被哪个将灵穿戴 */
export function findEquipOwner(meta, equipUid) {
	const g = ensureGrowth(meta);
	for (const [sid, st] of Object.entries(g.spirits)) {
		if (!st?.equipUids) continue;
		for (const slot of ["weapon", "armor", "treasure"]) {
			if (st.equipUids[slot] === equipUid) return sid;
		}
	}
	return null;
}

/** 锻造一件指定部位装备（支持 200 暴击保底必出传说；沙盒可指定传说/双红） */
export function forgeSpiritEquip(meta, slot, { forceQuality = null, forceDoubleRed = false, templateId = null } = {}) {
	const slotMeta = EQUIP_SLOT_MAP[slot];
	if (!slotMeta) return { ok: false, msg: "无效装备部位" };
	const g = ensureGrowth(meta);
	const furnace = getCurrentFurnace(meta);
	const sandbox = isSandboxGrowth(meta);
	const matCost = sandbox ? 0 : furnace.matCost;
	if (!sandbox && (g.resources[slotMeta.materialKey] || 0) < matCost) {
		return { ok: false, msg: `${slotMeta.materialLabel}不足（需要 ${matCost}，当前 ${g.resources[slotMeta.materialKey] || 0}）` };
	}
	g.resources[slotMeta.materialKey] = Math.max(0, (g.resources[slotMeta.materialKey] || 0) - matCost);

	let usedCrit = false;
	let quality;
	let tpl;
	if (templateId && SPIRIT_EQUIP_MAP[templateId] && sandbox) {
		tpl = SPIRIT_EQUIP_MAP[templateId];
		quality = tpl.quality;
	} else {
		if (forceQuality && sandbox && EQUIP_QUALITY_META[forceQuality]) {
			quality = forceQuality;
		} else if ((g.resources.critValue || 0) >= FORGE_CRIT_THRESHOLD) {
			quality = "legend";
			g.resources.critValue = Math.max(0, g.resources.critValue - FORGE_CRIT_THRESHOLD);
			usedCrit = true;
		} else {
			quality = rollWeightedKey(furnace.weights);
		}
		const pool = SPIRIT_EQUIP_TEMPLATES.filter(t => t.slot === slot && t.quality === quality);
		tpl = pickOne(pool);
	}

	const qMeta = EQUIP_QUALITY_META[quality];
	const affixes = [];
	const usedIds = new Set();
	for (let i = 0; i < qMeta.affixCount; i++) {
		const af = rollSingleAffix(furnace.affixWeights, usedIds, sandbox && forceDoubleRed);
		usedIds.add(af.id);
		affixes.push(af);
	}

	const equip = {
		uid: uid("eq"),
		templateId: tpl.id,
		slot: tpl.slot,
		quality: tpl.quality,
		affixes,
		createdAt: Date.now(),
	};
	g.equipBag.unshift(equip);
	g.forge.totalForged = (g.forge.totalForged || 0) + 1;
	if (quality === "legend") g.forge.legendForged = (g.forge.legendForged || 0) + 1;

	// 积累熟练度自动升级锻造炉
	let leveledUp = false;
	g.forge.exp = (g.forge.exp || 0) + furnace.expGain;
	for (const f of FORGE_FURNACES) {
		if (g.forge.exp >= f.needExp && g.forge.level < f.level) {
			g.forge.level = f.level;
			leveledUp = true;
		}
	}
	saveMeta(meta);
	return {
		ok: true,
		equip,
		template: tpl,
		usedCrit,
		leveledUp,
		msg: `${usedCrit ? "★ 暴击保底！" : ""}打造出【${qMeta.label}·${tpl.name}】${leveledUp ? `，锻造炉升至【${getCurrentFurnace(meta).name}】！` : ""}`,
	};
}

/** 穿戴装备（单件装备互斥，不会同时给多个将灵共用） */
export function equipItemOnSpirit(meta, spiritId, equipUid) {
	const def = SPIRIT_MAP[spiritId];
	if (!def || def.id === "none") return { ok: false, msg: "无效将灵" };
	const g = ensureGrowth(meta);
	const eq = g.equipBag.find(e => e.uid === equipUid);
	if (!eq) return { ok: false, msg: "装备不存在" };
	const st = getSpiritState(meta, spiritId);
	const check = canSpiritWearEquip(meta, def, st, eq.quality);
	if (!check.ok) return { ok: false, msg: check.reason };

	// 若已被其他将灵穿戴，先从原将灵卸下（严格互斥）
	const prevOwner = findEquipOwner(meta, equipUid);
	if (prevOwner && prevOwner !== spiritId) {
		const prevSt = getSpiritState(meta, prevOwner);
		if (prevSt?.equipUids?.[eq.slot] === equipUid) {
			prevSt.equipUids[eq.slot] = null;
		}
	}
	st.equipUids[eq.slot] = equipUid;
	saveMeta(meta);
	const tpl = SPIRIT_EQUIP_MAP[eq.templateId];
	return {
		ok: true,
		msg: `${def.name} 已装备【${tpl?.name || eq.templateId}】${prevOwner && prevOwner !== spiritId ? `（已自动从 ${SPIRIT_MAP[prevOwner]?.name} 卸下）` : ""}`,
	};
}

/** 卸下指定栏位装备 */
export function unequipSlotOnSpirit(meta, spiritId, slot) {
	const st = getSpiritState(meta, spiritId);
	if (!st || !st.equipUids?.[slot]) return { ok: false, msg: "该栏位未穿戴装备" };
	st.equipUids[slot] = null;
	saveMeta(meta);
	return { ok: true, msg: "已卸下装备" };
}

/** 分解单件装备（返还对应材料 + 累计暴击值；allowEquipped=true 时自动先卸下再分解） */
export function dismantleSpiritEquip(meta, equipUid, { allowEquipped = false } = {}) {
	const g = ensureGrowth(meta);
	const idx = g.equipBag.findIndex(e => e.uid === equipUid);
	if (idx === -1) return { ok: false, msg: "装备不存在" };
	const eq = g.equipBag[idx];
	const owner = findEquipOwner(meta, equipUid);
	if (owner) {
		if (!allowEquipped) {
			return { ok: false, msg: `该装备正被 ${SPIRIT_MAP[owner]?.name} 穿戴，请先卸下` };
		}
		const ownerSt = getSpiritState(meta, owner);
		if (ownerSt?.equipUids?.[eq.slot] === equipUid) {
			ownerSt.equipUids[eq.slot] = null;
		}
	}
	const qMeta = EQUIP_QUALITY_META[eq.quality] || EQUIP_QUALITY_META.common;
	const slotMeta = EQUIP_SLOT_MAP[eq.slot];
	g.equipBag.splice(idx, 1);
	g.resources.critValue = (g.resources.critValue || 0) + qMeta.dismantleCrit;
	if (slotMeta) {
		g.resources[slotMeta.materialKey] = (g.resources[slotMeta.materialKey] || 0) + qMeta.dismantleMat;
	}
	saveMeta(meta);
	return {
		ok: true,
		critGain: qMeta.dismantleCrit,
		matGain: qMeta.dismantleMat,
		materialKey: slotMeta?.materialKey || "",
		msg: `分解成功：${slotMeta?.materialLabel || "材料"} +${qMeta.dismantleMat}，暴击值 +${qMeta.dismantleCrit}（${g.resources.critValue}/${FORGE_CRIT_THRESHOLD}）`,
	};
}

/** 预览指定品质上限内可一键分解的闲置装备数量与预计收益（maxQuality = "common" | "rare" | "epic" | "all"） */
export function previewDismantleUnused(meta, maxQuality = "common") {
	const g = ensureGrowth(meta);
	const capRank = maxQuality === "all" ? 99 : EQUIP_QUALITY_RANK[maxQuality] ?? 0;
	const list = g.equipBag.filter(e => (EQUIP_QUALITY_RANK[e.quality] ?? 0) <= capRank && !findEquipOwner(meta, e.uid));
	let totalCrit = 0;
	const mats = { ore: 0, cloth: 0, jade: 0 };
	for (const eq of list) {
		const qMeta = EQUIP_QUALITY_META[eq.quality] || EQUIP_QUALITY_META.common;
		const slotMeta = EQUIP_SLOT_MAP[eq.slot];
		totalCrit += qMeta.dismantleCrit;
		if (slotMeta) mats[slotMeta.materialKey] += qMeta.dismantleMat;
	}
	return { count: list.length, totalCrit, mats, uids: list.map(e => e.uid) };
}

/** 批量分解指定 UID 列表的装备（默认自动跳过已穿戴，返回汇总材料与暴击值） */
export function dismantleSelectedEquips(meta, equipUids = [], { allowEquipped = false } = {}) {
	const g = ensureGrowth(meta);
	const uidSet = new Set(Array.isArray(equipUids) ? equipUids : []);
	if (!uidSet.size) return { ok: false, msg: "请先选择要分解的装备" };
	const toRemove = [];
	for (const eq of g.equipBag) {
		if (!uidSet.has(eq.uid)) continue;
		const owner = findEquipOwner(meta, eq.uid);
		if (owner) {
			if (!allowEquipped) continue;
			const ownerSt = getSpiritState(meta, owner);
			if (ownerSt?.equipUids?.[eq.slot] === eq.uid) ownerSt.equipUids[eq.slot] = null;
		}
		toRemove.push(eq);
	}
	if (!toRemove.length) return { ok: false, msg: "所选装备均在穿戴中或不存在" };
	let totalCrit = 0;
	const mats = { ore: 0, cloth: 0, jade: 0 };
	const removeSet = new Set(toRemove.map(e => e.uid));
	for (const eq of toRemove) {
		const qMeta = EQUIP_QUALITY_META[eq.quality] || EQUIP_QUALITY_META.common;
		const slotMeta = EQUIP_SLOT_MAP[eq.slot];
		totalCrit += qMeta.dismantleCrit;
		if (slotMeta) mats[slotMeta.materialKey] += qMeta.dismantleMat;
	}
	g.equipBag = g.equipBag.filter(e => !removeSet.has(e.uid));
	g.resources.critValue = (g.resources.critValue || 0) + totalCrit;
	g.resources.ore += mats.ore;
	g.resources.cloth += mats.cloth;
	g.resources.jade += mats.jade;
	saveMeta(meta);
	const matParts = [];
	if (mats.ore) matParts.push(`铁+${mats.ore}`);
	if (mats.cloth) matParts.push(`布+${mats.cloth}`);
	if (mats.jade) matParts.push(`玉+${mats.jade}`);
	return {
		ok: true,
		count: toRemove.length,
		totalCrit,
		mats,
		msg: `批量分解 ${toRemove.length} 件装备：暴击值 +${totalCrit}${matParts.length ? `（${matParts.join(" ")}）` : ""}`,
	};
}

/** 一键分解未穿戴的低品质装备（maxQuality = "common" | "rare" | "epic" | "all"） */
export function dismantleUnusedByQuality(meta, maxQuality = "common") {
	const preview = previewDismantleUnused(meta, maxQuality);
	if (!preview.count) return { ok: false, msg: "没有符合条件的未穿戴装备" };
	return dismantleSelectedEquips(meta, preview.uids, { allowEquipped: false });
}

/** 洗练装备随机附加词条（支持锁定其中 1 条刷“双红”） */
export function reforgeEquipAffixes(meta, equipUid, { lockIndex = -1, forceRed = false } = {}) {
	const g = ensureGrowth(meta);
	const eq = g.equipBag.find(e => e.uid === equipUid);
	if (!eq) return { ok: false, msg: "装备不存在" };
	const qMeta = EQUIP_QUALITY_META[eq.quality];
	if (!qMeta || qMeta.affixCount <= 0) return { ok: false, msg: "普通品质装备没有附加词条" };
	const slotMeta = EQUIP_SLOT_MAP[eq.slot];
	const sandbox = isSandboxGrowth(meta);
	const lockExtra = lockIndex >= 0 && lockIndex < eq.affixes.length && eq.affixes.length > 1 ? 1.6 : 1;
	const cost = sandbox ? 0 : Math.ceil(qMeta.reforgeCost * lockExtra);
	if (!sandbox && (g.resources[slotMeta.materialKey] || 0) < cost) {
		return { ok: false, msg: `${slotMeta.materialLabel}不足（洗练需要 ${cost}，当前 ${g.resources[slotMeta.materialKey] || 0}）` };
	}
	g.resources[slotMeta.materialKey] = Math.max(0, (g.resources[slotMeta.materialKey] || 0) - cost);

	// 传说装备洗练额外提高紫/红概率
	const furnace = getCurrentFurnace(meta);
	const weights = eq.quality === "legend" ? { white: 2, green: 10, blue: 24, purple: 36, red: 28 } : furnace.affixWeights;
	const nextAffixes = [];
	const usedIds = new Set();
	if (lockIndex >= 0 && eq.affixes[lockIndex]) {
		usedIds.add(eq.affixes[lockIndex].id);
	}
	for (let i = 0; i < qMeta.affixCount; i++) {
		if (i === lockIndex && eq.affixes[i]) {
			nextAffixes.push({ ...eq.affixes[i] });
		} else {
			const af = rollSingleAffix(weights, usedIds, sandbox && forceRed);
			usedIds.add(af.id);
			nextAffixes.push(af);
		}
	}
	eq.affixes = nextAffixes;
	saveMeta(meta);
	return { ok: true, affixes: eq.affixes, msg: `词条洗练完成${cost ? `（消耗${slotMeta.materialLabel} ${cost}）` : "（沙盒免费）"}` };
}

// ======================== 战斗快照与汇总 ========================

/** 生成单局锁定的将灵战斗快照（含等级、品质、阶数、属性加点、3 件装备与汇总词条） */
export function buildSpiritSnapshot(metaOrNull, spiritId) {
	const meta = metaOrNull || loadMeta();
	const def = SPIRIT_MAP[spiritId] || SPIRIT_MAP.none;
	if (!def || def.id === "none") {
		return {
			spiritId: "none",
			enabled: false,
			level: 0,
			quality: "common",
			qualityIndex: 0,
			stage: 0,
			badge: "无",
			attrPoints: { hp: 0, armor: 0, atk: 0, draw: 0, slash: 0 },
			equips: [],
			affixTotals: {},
			probs: { sk1: 0, sk1b: 0, sk2: 0 },
		};
	}
	const g = ensureGrowth(meta);
	const st = getSpiritState(meta, def.id);
	const enabled = g.enableGrowthInBattle !== false;

	const equips = [];
	const affixTotals = {};
	if (enabled) {
		for (const slot of ["weapon", "armor", "treasure"]) {
			const uidVal = st.equipUids?.[slot];
			if (!uidVal) continue;
			const eq = g.equipBag.find(e => e.uid === uidVal);
			if (!eq) continue;
			const tpl = SPIRIT_EQUIP_MAP[eq.templateId];
			if (!tpl) continue;
			equips.push({
				uid: eq.uid,
				templateId: tpl.id,
				name: tpl.name,
				slot: tpl.slot,
				quality: tpl.quality,
				skillId: tpl.skillId,
				desc: tpl.desc,
				affixes: (eq.affixes || []).map(a => ({ ...a })),
			});
			for (const af of eq.affixes || []) {
				affixTotals[af.id] = Math.round(((affixTotals[af.id] || 0) + (Number(af.value) || 0)) * 10) / 10;
			}
		}
	}

	const probBonus = enabled ? affixTotals.spirit_prob || 0 : 0;
	const attrPoints = enabled ? { ...st.attrPoints } : { hp: 0, armor: 0, atk: 0, draw: 0, slash: 0 };
	return {
		spiritId: def.id,
		enabled,
		level: st.level,
		quality: st.quality,
		qualityIndex: getQualityTierIndex(st.quality),
		stage: st.stage,
		badge: getSpiritStageBadge(def, st),
		attrPoints,
		equips,
		affixTotals,
		probs: {
			sk1: getSpiritSkillProb(def, "sk1", st, probBonus),
			sk1b: def.sk1b ? getSpiritSkillProb(def, "sk1b", st, probBonus) : 0,
			sk2: def.sk2 && st.stage >= 1 ? getSpiritSkillProb(def, "sk2", st, probBonus) : 0,
		},
	};
}

// ======================== 战局结算与成就资源发放 ========================

/** 按难度、到达层数、胜场/首领击杀、将灵威压加成与是否通关结算将灵养成资源 */
export function grantRunEndResources(meta, run, victory) {
	const g = ensureGrowth(meta);
	const baseMult = run.difficulty === "hard" ? 2.2 : run.difficulty === "normal" ? 1.5 : 1.0;
	const adaptiveBonusPct = Math.max(0, Math.min(60, Math.round(run.adaptiveRewardBonusPct || 0)));
	const mult = baseMult * (1 + adaptiveBonusPct / 100);
	const floor = Math.max(1, run.floor || 1);
	const wins = run.stats?.battlesWon || 0;
	const bosses = run.stats?.bossesDefeated || 0;

	const rewards = {
		lingyun: Math.round((160 + floor * 110 + wins * 45 + bosses * 140 + (victory ? 550 : 0)) * mult),
		evoStone: Math.round((bosses * 2 + (victory ? 6 : Math.floor(floor / 2))) * mult),
		soulSeal: Math.round((bosses * 1 + (victory ? 5 : 0)) * mult),
		rebirthPill: victory && (run.difficulty === "normal" || run.difficulty === "hard") ? 1 : 0,
		advRebirthPill: victory && run.difficulty === "hard" ? 1 : 0,
		ore: Math.round((8 + floor * 4 + bosses * 6 + (victory ? 16 : 0)) * mult),
		cloth: Math.round((8 + floor * 4 + bosses * 6 + (victory ? 16 : 0)) * mult),
		jade: Math.round((8 + floor * 4 + bosses * 6 + (victory ? 16 : 0)) * mult),
		pickToken: bosses + (victory ? (run.difficulty === "hard" ? 3 : run.difficulty === "normal" ? 2 : 1) : 0),
	};
	for (const [k, v] of Object.entries(rewards)) {
		if (v > 0) g.resources[k] = (g.resources[k] || 0) + v;
	}
	if (adaptiveBonusPct > 0) rewards.adaptiveBonusPct = adaptiveBonusPct;
	return rewards;
}

/** 成就首次解锁赠送养成材料 */
export function grantAchievementResources(meta, newlyUnlocked) {
	if (!newlyUnlocked?.length) return;
	const g = ensureGrowth(meta);
	for (const ach of newlyUnlocked) {
		const isMilestone = ach.category === "里程碑";
		g.resources.lingyun += isMilestone ? 450 : 200;
		g.resources.evoStone += isMilestone ? 5 : 2;
		g.resources.soulSeal += isMilestone ? 4 : 1;
		g.resources.ore += isMilestone ? 12 : 5;
		g.resources.cloth += isMilestone ? 12 : 5;
		g.resources.jade += isMilestone ? 12 : 5;
		if (isMilestone) g.resources.pickToken = (g.resources.pickToken || 0) + 1;
	}
}

export const PICK_TOKEN_LINGYUN_COST = 400;

/** 查询当前持有【点将令】数量 */
export function getPickTokenCount(meta) {
	const g = ensureGrowth(meta);
	if (typeof g.resources.pickToken !== "number") g.resources.pickToken = 5;
	return g.resources.pickToken;
}

/** 增加【点将令】数量并保存 */
export function addPickToken(meta, amount = 1) {
	const g = ensureGrowth(meta);
	g.resources.pickToken = Math.max(0, (g.resources.pickToken ?? 5) + amount);
	saveMeta(meta);
	return g.resources.pickToken;
}

/** 消耗【点将令】（沙盒模式下免消耗） */
export function consumePickToken(meta, amount = 1) {
	const g = ensureGrowth(meta);
	if (isSandboxGrowth(meta)) {
		return { ok: true, free: true, left: getPickTokenCount(meta) };
	}
	const cur = getPickTokenCount(meta);
	if (cur < amount) {
		return { ok: false, msg: `【点将令】不足（需要 ${amount} 枚，当前 ${cur} 枚；可通过击杀首领、通关、宝物商人或 400 灵韵兑换获得）` };
	}
	g.resources.pickToken = cur - amount;
	saveMeta(meta);
	return { ok: true, free: false, left: g.resources.pickToken };
}

/** 使用灵韵兑换 1 枚【点将令】 */
export function exchangePickToken(meta) {
	const g = ensureGrowth(meta);
	if (isSandboxGrowth(meta)) {
		return { ok: true, msg: "沙盒模式下点将免消耗，无需兑换！" };
	}
	if ((g.resources.lingyun || 0) < PICK_TOKEN_LINGYUN_COST) {
		return { ok: false, msg: `灵韵不足（需要 ${PICK_TOKEN_LINGYUN_COST} 灵韵）` };
	}
	const cur = getPickTokenCount(meta);
	g.resources.lingyun -= PICK_TOKEN_LINGYUN_COST;
	g.resources.pickToken = cur + 1;
	saveMeta(meta);
	return { ok: true, msg: `兑换成功！获得【点将令】×1（当前 ${g.resources.pickToken} 枚）` };
}

export const RESOURCE_META = [
	{ key: "lingyun", label: "灵韵", icon: "✨", color: "#fde68a" },
	{ key: "pickToken", label: "点将令", icon: "🎯", color: "#facc15" },
	{ key: "evoStone", label: "进化灵石", icon: "💠", color: "#7dd3fc" },
	{ key: "soulSeal", label: "觉醒魂印", icon: "🔮", color: "#d8b4fe" },
	{ key: "rebirthPill", label: "转生丹", icon: "💊", color: "#86efac" },
	{ key: "advRebirthPill", label: "高级转生丹", icon: "🌟", color: "#fb923c" },
	{ key: "ore", label: "精铁矿", icon: "⛏", color: "#cbd5e1" },
	{ key: "cloth", label: "天蚕布", icon: "🧵", color: "#93c5fd" },
	{ key: "jade", label: "灵玉石", icon: "🪨", color: "#6ee7b7" },
];
