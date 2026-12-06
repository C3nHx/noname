// 模式全局常量、三档难度参数、禁将池与价格公式

export const EXTENSION_NAME = "烽火连天";
export const MODE_NAME = "fenghuo";
export const STORAGE_VERSION = 1;

/** 三档难度精确配置（对应原版休闲 3 层 / 普通 5 层 / 困难 7 层） */
export const DIFFICULTIES = {
	easy: {
		id: "easy",
		name: "简单",
		alias: "休闲",
		floors: 3,
		bossFirst: false,
		allowYuewu: false,
		initialSilver: 160,
		initialHp: 3,
		initialRoadClear: 3,
		mapSizes: [
			{ rows: 5, cols: 6 },
			{ rows: 5, cols: 7 },
			{ rows: 6, cols: 7 },
		],
		enemyHpScale: [0.85, 1.05, 1.3],
		bossHpBase: [8, 12, 18],
		minionCount: [1, 2, 2],
		bossAllyCount: [1, 2, 2],
		enemyExtraDraw: [0, 0, 1],
		silverMinion: [30, 50],
		silverElite: [55, 85],
		silverBoss: [100, 145],
		highTierFloor: 99,
		desc: "共 3 层地图，我方 0 号位先手，敌方数值柔和，适合熟悉私人牌堆与套装构筑。",
	},
	normal: {
		id: "normal",
		name: "普通",
		alias: "普通",
		floors: 5,
		bossFirst: false,
		allowYuewu: false,
		initialSilver: 140,
		initialHp: 3,
		initialRoadClear: 3,
		mapSizes: [
			{ rows: 5, cols: 6 },
			{ rows: 5, cols: 7 },
			{ rows: 6, cols: 7 },
			{ rows: 6, cols: 8 },
			{ rows: 6, cols: 8 },
		],
		enemyHpScale: [1.0, 1.25, 1.55, 1.9, 2.3],
		bossHpBase: [10, 16, 24, 34, 48],
		minionCount: [2, 2, 2, 3, 3],
		bossAllyCount: [2, 2, 3, 3, 4],
		enemyExtraDraw: [0, 1, 1, 2, 3],
		silverMinion: [35, 58],
		silverElite: [65, 98],
		silverBoss: [120, 170],
		highTierFloor: 5,
		desc: "共 5 层地图，我方 0 号位先手，第 5 层启用高层境域词缀，需要合理搭配宝物与套装。",
	},
	hard: {
		id: "hard",
		name: "困难",
		alias: "困难",
		floors: 7,
		bossFirst: true,
		allowYuewu: true,
		initialSilver: 120,
		initialHp: 3,
		initialRoadClear: 3,
		mapSizes: [
			{ rows: 5, cols: 6 },
			{ rows: 5, cols: 7 },
			{ rows: 6, cols: 7 },
			{ rows: 6, cols: 8 },
			{ rows: 6, cols: 8 },
			{ rows: 7, cols: 8 },
			{ rows: 7, cols: 9 },
		],
		enemyHpScale: [1.15, 1.45, 1.85, 2.35, 3.0, 3.8, 4.8],
		bossHpBase: [14, 22, 32, 46, 62, 80, 99],
		minionCount: [2, 2, 3, 3, 3, 4, 4],
		bossAllyCount: [2, 3, 3, 4, 4, 4, 4],
		enemyExtraDraw: [1, 2, 2, 3, 4, 5, 6],
		silverMinion: [40, 68],
		silverElite: [75, 115],
		silverBoss: [140, 210],
		highTierFloor: 6,
		desc: "共 7 层地图，首领 BOSS 战敌方率先行动，6–7 层激活高层境域词缀，解锁「乐舞套」与高阶成就。",
	},
};

export const DIFFICULTY_ORDER = ["easy", "normal", "hard"];

/** 官方公告禁将中文名（完全禁止出现在玩家选将/招募中） */
export const BANNED_GENERAL_NAMES = ["灵雎", "步骘", "于吉", "左慈", "神张辽", "神关羽"];

/** 官方公告初始 8 选 1 排除中文名（后续可在招募台/事件中获得） */
export const INITIAL_EXCLUDED_GENERAL_NAMES = ["法正", "吴懿", "许攸", "华佗", "花鬘", "袁绍", "关兴张苞", "刘焉", "王双", "魏延", "吕虔", "周妃", "张飞", "夏侯霸", "满宠", "神赵云", "神司马懿"];

/** 战斗反拖延规则常量 */
export const BINGJIN_ROUND = 10;
export const MAX_PUBLIC_SHUFFLES = 10;

/** 品质元数据 */
export const QUALITY_META = {
	普通: { key: "common", label: "普通", color: "#c9c4b8", bg: "rgba(168,162,150,0.16)", border: "rgba(201,196,184,0.38)", weight: 62 },
	稀有: { key: "rare", label: "稀有", color: "#58b4ff", bg: "rgba(56,149,235,0.18)", border: "rgba(88,180,255,0.52)", weight: 28 },
	传说: { key: "legend", label: "传说", color: "#ffbd4a", bg: "rgba(235,162,42,0.2)", border: "rgba(255,189,74,0.68)", weight: 10 },
};

/** 道具基础商店价格（按类型与品质） */
export const ITEM_BASE_PRICE = {
	主动: { 普通: 110, 稀有: 180, 传说: 280 },
	被动: { 普通: 95, 稀有: 170, 传说: 270 },
	消耗: { 普通: 45, 稀有: 95, 传说: 160 },
};

/** 逐鹿天下卡牌名称集合 */
export const ZHULU_CARD_NAMES = ["zhulu_card", "caochuan", "jiejia", "kaihua", "yajiaoqiang", "yinfengjia", "zheji", "jinhe", "numa", "nvzhuang", "wufengjian", "yexingyi"];

/** 蒲元专属武器牌 ID 集合 */
export const PUYUAN_WEAPON_NAMES = ["pyzhuren_heart", "pyzhuren_diamond", "pyzhuren_club", "pyzhuren_spade", "pyzhuren_shandian"];

/** 高级/稀有卡牌名集合（用于商人高级栏位、铁匠锻造与「积水成渊」成就） */
export const RARE_CARD_NAMES = ["tao", "jiu", "wuzhong", "nanman", "wanjian", "taoyuan", "wugu", "wuxie", "lebu", "bingliang", "shandian", "juedou", "tiesuo", "huogong", "shunshou", "guohe", "jiedao", "zhuge", "guanshi", "qinggang", "hanbing", "bagua", "renwang", "baiyin", "tengjia", "muniu", "chitu", "dilu", "jueying", "zhuahuang", "dayuan", "zixin", "hualiu", "zhuque", "guding", "qilin", "fangtian", "cixiong", "qinglong", "zhangba", "caochuan", "zhulu_card", "kaihua", "jiejia", "yajiaoqiang", "jinhe", "shuiyanqijunx", "shuiyanqijuny", "luojing", "mb_luojingxiashi", ...PUYUAN_WEAPON_NAMES];

/** 丹药类消耗品 ID（供华佗的药箱、华容道奖励使用） */
export const PILL_ITEM_IDS = ["putong_jiudingdan", "putong_taiqingdan", "putong_yuyedan", "putong_hanshisan", "putong_wushisan", "putong_yaocai", "mafeisan", "guojia_zhikeyao", "qingmeijiu", "jinglian_jiudingdan", "jinglian_taiqingdan", "jinglian_yuyedan", "gaochundu_hanshisan", "gaochundu_wushisan", "ganlu", "tiancaidibao"];

/** 地图节点类型 */
export const NODE_TYPES = {
	START: "start",
	EMPTY: "empty",
	WALL: "wall",
	ROADBLOCK: "roadblock",
	MINION: "minion",
	ELITE: "elite",
	BOSS: "boss",
	BLACKSMITH: "blacksmith",
	CARD_SHOP: "card_shop",
	ITEM_SHOP: "item_shop",
	RECRUIT: "recruit",
	TREASURE: "treasure",
	EVENT: "event",
	CHEST: "chest",
	PORTAL: "portal",
};

/**
 * 计算商店/铁匠/招募台的动态价格倍率（仁义降价、残暴涨价，含糜竺的账本 8 折）
 * @param {object} run
 * @param {{ isShopItem?: boolean, isEquipCard?: boolean }} [opts]
 */
export function getPriceFactor(run, opts = {}) {
	if (opts.isEquipCard && run.passives.includes("hucheer_mianzhao")) {
		return 0;
	}
	const ren = Math.max(0, Math.min(100, run.renyi || 0));
	const can = Math.max(0, Math.min(100, run.canbao || 0));
	// 仁义最高降价 25%，残暴最高涨价 30%
	let factor = 1 - ren * 0.0025 + can * 0.003;
	if (opts.isShopItem && run.passives.includes("mizhu_zhangben")) {
		factor *= 0.8;
	}
	return Math.max(0.5, Math.min(1.5, factor));
}

export function calcPrice(base, run, opts = {}) {
	const factor = getPriceFactor(run, opts);
	if (factor === 0) return 0;
	return Math.max(10, Math.round(base * factor));
}
