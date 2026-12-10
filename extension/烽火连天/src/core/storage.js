// 本地持久化：单局存档（断点续玩）与跨局图鉴/成就/通关统计/将灵养成与装备
import { lib } from "noname";
import { STORAGE_VERSION } from "../constants.js";

function prefix() {
	return `${lib?.configprefix || "noname_"}fenghuo_v${STORAGE_VERSION}_`;
}

/** 创建默认将灵养成与家园锻造数据结构（含新手启动资源） */
export function createDefaultGrowth() {
	return {
		resources: {
			lingyun: 2400, // 灵韵（升级经验）
			evoStone: 20, // 进化灵石（品质突破）
			soulSeal: 16, // 觉醒魂印（SA/SS/SSA 升阶与解锁二技能）
			rebirthPill: 2, // 转生丹（满级转生，有概率升评级）
			advRebirthPill: 1, // 高级转生丹（满级转生必升评级）
			ore: 40, // 精铁矿（武器锻造/洗练）
			cloth: 40, // 天蚕布（防具锻造/洗练）
			jade: 40, // 灵玉石（宝物锻造/洗练）
			pickToken: 5, // 点将令（开局或招募台自定义点将，通关/击杀首领/成就/商店/灵韵兑换获取）
			critValue: 0, // 分解累计暴击值（满 200 下次必出传说）
		},
		spirits: {}, // [spiritId]: { unlocked, level, quality, stage, rebirths, attrPoints: { hp, armor, atk, draw, slash }, equipUids: { weapon, armor, treasure } }
		forge: {
			level: 1,
			exp: 0,
			totalForged: 0,
			legendForged: 0,
		},
		equipBag: [], // [{ uid, templateId, slot, quality, affixes: [{ id, tier, value }], createdAt }]
		favoriteSpirits: [], // 收藏的将灵 ID 列表（入口与家园优先置顶展示）
		lastSpiritId: "", // 上次选中的出战将灵 ID（进入开局向导自动回显）
		enableGrowthInBattle: true, // 关闭可进行无属性/无装备的纯净挑战
		sandboxMode: false, // 沙盒自由养成一键开关（免材料满级/全解锁/自由锻造洗练）
	};
}

export function createDefaultMeta() {
	return {
		version: STORAGE_VERSION,
		wins: { easy: 0, normal: 0, hard: 0 },
		noLossWins: { easy: 0, normal: 0, hard: 0 },
		fullHpWins: { easy: 0, normal: 0, hard: 0 },
		runsPlayed: 0,
		stats: {
			roadblocksCleared: 0,
			rareCardsGained: 0,
			activeItemsGained: 0,
			eventsVisited: 0,
			npcRobbed: 0,
			forged: 0,
			deputyUsed: 0,
			silverSpent: 0,
			renyiEnds: 0,
			canbaoEnds: 0,
			battlesWon: 0,
			bossesDefeated: 0,
			isolatedEntered: 0,
			generalsRecruited: 0,
		},
		best: {
			maxGeneralsWin: 0,
			maxSilverEnd: 0,
			maxSilverHardWin: 0,
			maxItemsWin: 0,
			minDeckWin: 999,
			maxDeckWin: 0,
		},
		codex: {
			items: [],
			active: [],
			passive: [],
			consumable: [],
			completedSets: [],
			realms: [],
		},
		flags: {},
		unlocked: [],
		growth: createDefaultGrowth(),
	};
}

export function loadMeta() {
	const base = createDefaultMeta();
	try {
		const raw = localStorage.getItem(`${prefix()}meta`);
		if (!raw) return base;
		const parsed = JSON.parse(raw);
		const defGrowth = createDefaultGrowth();
		const pg = parsed.growth && typeof parsed.growth === "object" ? parsed.growth : {};
		return {
			...base,
			...parsed,
			wins: { ...base.wins, ...(parsed.wins || {}) },
			noLossWins: { ...base.noLossWins, ...(parsed.noLossWins || {}) },
			fullHpWins: { ...base.fullHpWins, ...(parsed.fullHpWins || {}) },
			stats: { ...base.stats, ...(parsed.stats || {}) },
			best: { ...base.best, ...(parsed.best || {}) },
			codex: { ...base.codex, ...(parsed.codex || {}) },
			flags: { ...base.flags, ...(parsed.flags || {}) },
			unlocked: Array.isArray(parsed.unlocked) ? parsed.unlocked : [],
			growth: {
				...defGrowth,
				...pg,
				resources: { ...defGrowth.resources, ...(pg.resources || {}) },
				spirits: pg.spirits && typeof pg.spirits === "object" ? pg.spirits : {},
				forge: { ...defGrowth.forge, ...(pg.forge || {}) },
				equipBag: Array.isArray(pg.equipBag) ? pg.equipBag : [],
				favoriteSpirits: Array.isArray(pg.favoriteSpirits) ? [...new Set(pg.favoriteSpirits.filter(id => typeof id === "string" && id && id !== "none"))] : [],
				lastSpiritId: typeof pg.lastSpiritId === "string" ? pg.lastSpiritId : "",
				enableGrowthInBattle: pg.enableGrowthInBattle !== false,
				sandboxMode: !!pg.sandboxMode,
			},
		};
	} catch (e) {
		console.warn("[烽火连天] 读取图鉴存档失败，使用默认值", e);
		return base;
	}
}

export function saveMeta(meta) {
	try {
		localStorage.setItem(`${prefix()}meta`, JSON.stringify(meta));
	} catch (e) {
		console.warn("[烽火连天] 保存图鉴存档失败", e);
	}
}

export function loadRun() {
	try {
		const raw = localStorage.getItem(`${prefix()}run`);
		if (!raw) return null;
		const parsed = JSON.parse(raw);
		if (!parsed || parsed.version !== STORAGE_VERSION) return null;
		return parsed;
	} catch (e) {
		console.warn("[烽火连天] 读取单局存档失败", e);
		return null;
	}
}

export function saveRun(run) {
	try {
		if (!run) {
			localStorage.removeItem(`${prefix()}run`);
		} else {
			localStorage.setItem(`${prefix()}run`, JSON.stringify(run));
		}
	} catch (e) {
		console.warn("[烽火连天] 保存单局存档失败", e);
	}
}

export function clearRun() {
	saveRun(null);
}

/** 获取扩展配置项 */
export function getExtConfig(key, fallback) {
	const val = lib?.config?.[`extension_烽火连天_${key}`];
	return val === undefined ? fallback : val;
}

/** 触发跳过 splash 的干净重载（仅在切换模式或极端异常兜底时使用） */
export function directReload() {
	localStorage.setItem("show_splash_off", "true");
	localStorage.setItem(`${lib?.configprefix || "noname_"}directstart`, "true");
	window.location.reload();
}
