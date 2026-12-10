// 烽火连天专属敌方公共牌堆构造器
// 还原三国杀十周年《烽火连天》高对抗敌方牌库体验：
// 1. 屏蔽无关拓展杂牌稀释，保留精炼紧凑的军争对抗骨架
// 2. 按难度与层数梯度提升【乐不思蜀】【兵粮寸断】【过河拆桥】【顺手牵羊】【无懈可击】【属性杀】【进攻马】等控场/压制牌密度
// 3. 结合 24 境主题做轻微特色补强（如南蛮境加南蛮、音律境加万箭、上将境加坐骑），并自动校验 lib.card 存在性
import { lib } from "noname";
import { resolveAvailableCardName } from "../battle/npcSkills.js";

/** 基础军争对抗核心骨架（约 108 张，剔除过多容易帮玩家白嫖的五谷/桃园/借刀与低效杂牌） */
const ENEMY_CORE_CARDS = [
	// === 杀（普通/火/雷，共 32 张） ===
	["spade", 7, "sha"],
	["spade", 8, "sha"],
	["spade", 9, "sha"],
	["spade", 10, "sha"],
	["club", 3, "sha"],
	["club", 5, "sha"],
	["club", 7, "sha"],
	["club", 9, "sha"],
	["club", 11, "sha"],
	["heart", 10, "sha"],
	["heart", 11, "sha"],
	["diamond", 6, "sha"],
	["diamond", 8, "sha"],
	["diamond", 10, "sha"],
	["diamond", 13, "sha"],
	["spade", 4, "sha", "thunder"],
	["spade", 5, "sha", "thunder"],
	["spade", 6, "sha", "thunder"],
	["spade", 8, "sha", "thunder"],
	["club", 5, "sha", "thunder"],
	["club", 6, "sha", "thunder"],
	["club", 7, "sha", "thunder"],
	["club", 8, "sha", "thunder"],
	["heart", 4, "sha", "fire"],
	["heart", 7, "sha", "fire"],
	["heart", 10, "sha", "fire"],
	["diamond", 4, "sha", "fire"],
	["diamond", 5, "sha", "fire"],
	["spade", 9, "sha", "thunder"],
	["club", 10, "sha", "thunder"],
	["heart", 8, "sha", "fire"],
	["diamond", 9, "sha", "fire"],

	// === 闪（16 张） ===
	["heart", 2, "shan"],
	["heart", 8, "shan"],
	["heart", 11, "shan"],
	["heart", 13, "shan"],
	["diamond", 2, "shan"],
	["diamond", 3, "shan"],
	["diamond", 4, "shan"],
	["diamond", 5, "shan"],
	["diamond", 6, "shan"],
	["diamond", 7, "shan"],
	["diamond", 8, "shan"],
	["diamond", 9, "shan"],
	["diamond", 10, "shan"],
	["diamond", 11, "shan"],
	["diamond", 2, "shan"],
	["heart", 9, "shan"],

	// === 桃与酒（13 张） ===
	["heart", 3, "tao"],
	["heart", 4, "tao"],
	["heart", 6, "tao"],
	["heart", 7, "tao"],
	["heart", 9, "tao"],
	["heart", 12, "tao"],
	["diamond", 12, "tao"],
	["diamond", 2, "tao"],
	["spade", 3, "jiu"],
	["spade", 9, "jiu"],
	["club", 3, "jiu"],
	["club", 9, "jiu"],
	["diamond", 9, "jiu"],

	// === 核心即时锦囊（29 张：拆/顺/决斗/无中/无懈/群攻/铁索/火攻） ===
	["spade", 3, "guohe"],
	["spade", 4, "guohe"],
	["spade", 12, "guohe"],
	["club", 3, "guohe"],
	["club", 4, "guohe"],
	["heart", 12, "guohe"],
	["spade", 3, "shunshou"],
	["spade", 4, "shunshou"],
	["spade", 11, "shunshou"],
	["diamond", 3, "shunshou"],
	["diamond", 4, "shunshou"],
	["heart", 7, "wuzhong"],
	["heart", 8, "wuzhong"],
	["heart", 9, "wuzhong"],
	["heart", 11, "wuzhong"],
	["spade", 1, "juedou"],
	["club", 1, "juedou"],
	["diamond", 1, "juedou"],
	["spade", 7, "nanman"],
	["spade", 13, "nanman"],
	["club", 7, "nanman"],
	["heart", 1, "wanjian"],
	["spade", 11, "wuxie"],
	["club", 12, "wuxie"],
	["club", 13, "wuxie"],
	["diamond", 12, "wuxie"],
	["heart", 1, "wuxie"],
	["spade", 11, "tiesuo"],
	["club", 10, "tiesuo"],
	["club", 12, "tiesuo"],
	["heart", 2, "huogong"],
	["heart", 3, "huogong"],

	// === 实用装备（18 张：优先进攻 -1 马、强力武器与防具，便于敌方拉近距离贴兵/顺/杀） ===
	["diamond", 1, "zhuge"],
	["club", 1, "zhuge"],
	["spade", 6, "qinggang"],
	["spade", 1, "guding"],
	["diamond", 5, "guanshi"],
	["spade", 5, "qinglong"],
	["diamond", 1, "zhuque"],
	["spade", 2, "hanbing"],
	["spade", 12, "zhangba"],
	["heart", 5, "qilin"],
	["spade", 2, "bagua"],
	["club", 2, "renwang"],
	["club", 1, "baiyin"],
	["heart", 5, "chitu"],
	["spade", 13, "dayuan"],
	["diamond", 13, "zixin"],
	["spade", 5, "jueying"],
	["club", 5, "dilu"],
];

/** 乐不思蜀候选池（多花色错开点数，供不同难度梯度取用） */
const LEBU_POOL = [
	["heart", 6, "lebu"],
	["spade", 6, "lebu"],
	["club", 6, "lebu"],
	["diamond", 6, "lebu"],
	["spade", 8, "lebu"],
	["club", 8, "lebu"],
	["heart", 5, "lebu"],
	["diamond", 8, "lebu"],
	["spade", 10, "lebu"],
];

/** 兵粮寸断候选池 */
const BINGLIANG_POOL = [
	["spade", 10, "bingliang"],
	["club", 4, "bingliang"],
	["club", 10, "bingliang"],
	["spade", 4, "bingliang"],
	["diamond", 10, "bingliang"],
	["club", 7, "bingliang"],
	["spade", 7, "bingliang"],
];

/** 困难/高层追加压制锦囊与进攻马 */
const HIGH_PRESSURE_EXTRAS = [
	["spade", 1, "shandian"],
	["heart", 1, "wanjian"],
	["spade", 13, "nanman"],
	["heart", 5, "chitu"],
	["spade", 13, "dayuan"],
	["spade", 13, "wuxie"],
	["heart", 13, "wuxie"],
	["spade", 12, "tiesuo"],
	["diamond", 12, "huogong"],
	["spade", 12, "shunshou"],
];

/** 境域主题微调加牌（贴合各境特色） */
const REALM_DECK_FLAVOR = {
	nanman_realm: [
		["spade", 7, "nanman"],
		["club", 7, "nanman"],
		["heart", 10, "sha", "fire"],
	],
	yinlv: [
		["heart", 1, "wanjian"],
		["spade", 13, "nanman"],
		["heart", 6, "lebu"],
	],
	luanwu: [
		["spade", 11, "tiesuo"],
		["club", 13, "tiesuo"],
		["spade", 1, "juedou"],
	],
	mouding: [
		["spade", 11, "tiesuo"],
		["club", 11, "tiesuo"],
		["heart", 13, "wuxie"],
	],
	shangjiang: [
		["heart", 5, "chitu"],
		["diamond", 13, "zixin"],
		["heart", 13, "zhuahuang"],
	],
	cike: [
		["spade", 1, "guding"],
		["spade", 9, "jiu"],
		["heart", 7, "sha", "fire"],
	],
	haoshou: [
		["spade", 13, "sha"],
		["club", 13, "sha"],
		["diamond", 13, "sha"],
	],
	huanguan: [
		["spade", 3, "guohe"],
		["spade", 11, "shunshou"],
		["club", 12, "wuxie"],
	],
};

function sanitizeCardTuple(tuple) {
	if (!Array.isArray(tuple) || tuple.length < 3) return null;
	const realName = resolveAvailableCardName(tuple[2]);
	if (!realName || !lib.card?.[realName]) return null;
	const out = [tuple[0] || "spade", tuple[1] || 7, realName];
	if (realName === "sha" && tuple[3]) out.push(tuple[3]);
	return out;
}

/**
 * 构建当前战斗的烽火专属敌方公共牌堆
 * - 简单：4 乐 + 3 兵（约 116 张）
 * - 普通：6 乐 + 4 兵（4–5 层 7 乐 + 5 兵，约 124 张）
 * - 困难：8 乐 + 6 兵（5–7 层/首领战 9 乐 + 7 兵，约 134 张）
 */
export function buildEnemyPublicCardList(run, battle) {
	const diff = run?.difficulty || "easy";
	const floor = Math.max(1, Number(run?.floor) || 1);
	const isBossOrElite = battle?.kind === "boss" || battle?.kind === "elite" || battle?.kind === "rob";
	const realmId = run?.currentRealmId || "";

	let lebuCount = 4;
	let bingCount = 3;
	let extraPressureCount = 2;

	if (diff === "normal") {
		lebuCount = floor >= 4 || isBossOrElite ? 7 : 6;
		bingCount = floor >= 4 || isBossOrElite ? 5 : 4;
		extraPressureCount = floor >= 4 ? 6 : 4;
	} else if (diff === "hard") {
		lebuCount = floor >= 5 || isBossOrElite ? 9 : 8;
		bingCount = floor >= 5 || isBossOrElite ? 7 : 6;
		extraPressureCount = floor >= 5 ? HIGH_PRESSURE_EXTRAS.length : 7;
	} else if (isBossOrElite) {
		lebuCount = 5;
		bingCount = 3;
		extraPressureCount = 3;
	}

	const raw = [
		...ENEMY_CORE_CARDS,
		...LEBU_POOL.slice(0, lebuCount),
		...BINGLIANG_POOL.slice(0, bingCount),
		...HIGH_PRESSURE_EXTRAS.slice(0, extraPressureCount),
		...(REALM_DECK_FLAVOR[realmId] || []),
	];

	const list = [];
	for (const entry of raw) {
		const clean = sanitizeCardTuple(entry);
		if (clean) list.push(clean);
	}
	return list;
}

/** 汇总牌堆关键统计（用于战前备战面板与战斗 HUD 展示） */
export function summarizeEnemyDeck(cardList = []) {
	let lebu = 0;
	let bingliang = 0;
	let control = 0;
	let aoe = 0;
	for (const entry of cardList || []) {
		const name = Array.isArray(entry) ? entry[2] : entry?.name;
		if (name === "lebu") lebu++;
		else if (name === "bingliang") bingliang++;
		if (name === "guohe" || name === "shunshou" || name === "lebu" || name === "bingliang") control++;
		if (name === "nanman" || name === "wanjian") aoe++;
	}
	return {
		total: (cardList || []).length,
		lebu,
		bingliang,
		control,
		aoe,
	};
}
