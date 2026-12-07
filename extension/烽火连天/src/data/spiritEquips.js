// 将灵装备系统数据：3 栏位（武器/防具/宝物）× 2 路线 × 4 品质 = 24 件装备 + 5 档随机附加词条池 + 3 档锻造炉
// 说明：BWIKI《将灵装备》词条标注施工中（仅实录「春秋」），结合官方公告与攻略确认了传说/史诗/核心装备名称与效果：
// 已实录/确认：猎弓、雕弓、霸王惊天弓、钝刀、弯刀、波纹冷焰刀、麻衣、羽衣、羽帔霓裳、锦银狮盔、敕神符、通天法纂、春秋、史记、丹心汗青。
// 其余带 estimated: true 标记的低/中阶过渡命名（宝雕弓、寒铁刀、霓裳袍、藤皮甲、玄铁盔、银狮甲、竹简、虎符、帛书）系按原版路线梯度补齐。

export const EQUIP_SLOTS = [
	{ key: "weapon", label: "武器", icon: "🏹", materialKey: "ore", materialLabel: "精铁矿" },
	{ key: "armor", label: "防具", icon: "🛡", materialKey: "cloth", materialLabel: "天蚕布" },
	{ key: "treasure", label: "宝物", icon: "📜", materialKey: "jade", materialLabel: "灵玉石" },
];

export const EQUIP_SLOT_MAP = Object.fromEntries(EQUIP_SLOTS.map(s => [s.key, s]));

export const EQUIP_QUALITY_ORDER = ["common", "rare", "epic", "legend"];
export const EQUIP_QUALITY_RANK = { common: 0, rare: 1, epic: 2, legend: 3 };

export const EQUIP_QUALITY_META = {
	common: { key: "common", label: "普通", color: "#d6d3d1", bg: "rgba(214,211,209,0.14)", border: "rgba(214,211,209,0.42)", affixCount: 0, dismantleCrit: 4, dismantleMat: 2, reforgeCost: 0 },
	rare: { key: "rare", label: "稀有", color: "#60a5fa", bg: "rgba(96,165,250,0.16)", border: "rgba(96,165,250,0.58)", affixCount: 1, dismantleCrit: 12, dismantleMat: 5, reforgeCost: 4 },
	epic: { key: "epic", label: "史诗", color: "#c084fc", bg: "rgba(192,132,252,0.18)", border: "rgba(192,132,252,0.65)", affixCount: 1, dismantleCrit: 30, dismantleMat: 12, reforgeCost: 8 },
	legend: { key: "legend", label: "传说", color: "#f87171", bg: "rgba(248,113,113,0.18)", border: "rgba(248,113,113,0.78)", affixCount: 2, dismantleCrit: 65, dismantleMat: 25, reforgeCost: 14 },
};

/** 暴击保底阈值：分解装备累计满 200 暴击值，下次锻造必定产出传说装备 */
export const FORGE_CRIT_THRESHOLD = 200;

/** 3 档家园锻造炉（锻造积累熟练度自动升级） */
export const FORGE_FURNACES = [
	{
		level: 1,
		name: "普通锻造炉",
		needExp: 0,
		nextExp: 120,
		matCost: 10,
		expGain: 15,
		weights: { common: 62, rare: 28, epic: 8, legend: 2 },
		affixWeights: { white: 48, green: 32, blue: 14, purple: 5, red: 1 },
		desc: "基础打造炉，消耗 10 对应材料，以普通/稀有为主。",
	},
	{
		level: 2,
		name: "稀有锻造炉",
		needExp: 120,
		nextExp: 360,
		matCost: 18,
		expGain: 25,
		weights: { common: 25, rare: 42, epic: 25, legend: 8 },
		affixWeights: { white: 22, green: 30, blue: 26, purple: 16, red: 6 },
		desc: "进阶打造炉，消耗 18 对应材料，稀有/史诗概率大幅提升。",
	},
	{
		level: 3,
		name: "史诗锻造炉",
		needExp: 360,
		nextExp: null,
		matCost: 28,
		expGain: 40,
		weights: { common: 0, rare: 28, epic: 48, legend: 24 },
		affixWeights: { white: 5, green: 15, blue: 28, purple: 32, red: 20 },
		desc: "顶级打造炉，消耗 28 对应材料，保底稀有以上，传说与红词条概率最高。",
	},
];

/** 24 件将灵装备模板（3 部位 × 2 路线 × 4 品质） */
export const SPIRIT_EQUIP_TEMPLATES = [
	// === 武器 · 弓路线（攻击范围 & 无视防具） ===
	{ id: "wp_bow_common", name: "猎弓", slot: "weapon", route: "bow", quality: "common", skillId: "fh_eq_bow_1", desc: "攻击范围 +1。", params: { range: 1, ignoreArmor: false } },
	{ id: "wp_bow_rare", name: "雕弓", slot: "weapon", route: "bow", quality: "rare", skillId: "fh_eq_bow_2", desc: "攻击范围 +2，附带 1 条随机属性。", params: { range: 2, ignoreArmor: false } },
	{ id: "wp_bow_epic", name: "宝雕弓", slot: "weapon", route: "bow", quality: "epic", estimated: true, skillId: "fh_eq_bow_3", desc: "攻击范围 +3，附带 1 条随机属性。", params: { range: 3, ignoreArmor: false } },
	{ id: "wp_bow_legend", name: "霸王惊天弓", slot: "weapon", route: "bow", quality: "legend", skillId: "fh_eq_bow_4", desc: "攻击范围 +3 且【杀】无视目标防具，附带 2 条随机属性。", params: { range: 3, ignoreArmor: true } },

	// === 武器 · 刀路线（高伤追加） ===
	{ id: "wp_blade_common", name: "钝刀", slot: "weapon", route: "blade", quality: "common", skillId: "fh_eq_blade_1", desc: "每回合限 1 次，你造成大于 2 点伤害时，此伤害 +1。", params: { minDmg: 3, bonusMin: 1, bonusMax: 1, limit: 1 } },
	{ id: "wp_blade_rare", name: "弯刀", slot: "weapon", route: "blade", quality: "rare", skillId: "fh_eq_blade_2", desc: "每回合限 2 次，你造成大于 2 点伤害时，此伤害 +1，附带 1 条随机属性。", params: { minDmg: 3, bonusMin: 1, bonusMax: 1, limit: 2 } },
	{ id: "wp_blade_epic", name: "寒铁刀", slot: "weapon", route: "blade", quality: "epic", estimated: true, skillId: "fh_eq_blade_3", desc: "每回合限 2 次，你造成大于 1 点伤害时，此伤害 +1，附带 1 条随机属性。", params: { minDmg: 2, bonusMin: 1, bonusMax: 1, limit: 2 } },
	{ id: "wp_blade_legend", name: "波纹冷焰刀", slot: "weapon", route: "blade", quality: "legend", skillId: "fh_eq_blade_4", desc: "每回合限 2 次，你造成大于 1 点伤害时，此伤害 +1~2，附带 2 条随机属性。", params: { minDmg: 2, bonusMin: 1, bonusMax: 2, limit: 2 } },

	// === 防具 · 衣路线（锦囊免疫） ===
	{ id: "ar_robe_common", name: "麻衣", slot: "armor", route: "robe", quality: "common", skillId: "fh_eq_robe_1", desc: "每回合限 1 次，【决斗】对你无效。", params: { mode: "juedou", limit: 1 } },
	{ id: "ar_robe_rare", name: "羽衣", slot: "armor", route: "robe", quality: "rare", skillId: "fh_eq_robe_2", desc: "每回合限 1 次，【决斗】和【火攻】对你无效，附带 1 条随机属性。", params: { mode: "juedou_huogong", limit: 1 } },
	{ id: "ar_robe_epic", name: "霓裳袍", slot: "armor", route: "robe", quality: "epic", estimated: true, skillId: "fh_eq_robe_3", desc: "每回合限 1 次，单体伤害类锦囊牌对你无效，附带 1 条随机属性。", params: { mode: "single_damage_trick", limit: 1 } },
	{ id: "ar_robe_legend", name: "羽帔霓裳", slot: "armor", route: "robe", quality: "legend", skillId: "fh_eq_robe_4", desc: "每回合限 1 次，所有伤害类锦囊牌对你无效，附带 2 条随机属性。", params: { mode: "all_damage_trick", limit: 1 } },

	// === 防具 · 盔甲路线（大伤减免） ===
	{ id: "ar_helm_common", name: "藤皮甲", slot: "armor", route: "helm", quality: "common", estimated: true, skillId: "fh_eq_helm_1", desc: "每回合限 1 次，你受到大于 2 点伤害时，此伤害 -1。", params: { minDmg: 3, reduce: 1, limit: 1 } },
	{ id: "ar_helm_rare", name: "玄铁盔", slot: "armor", route: "helm", quality: "rare", estimated: true, skillId: "fh_eq_helm_2", desc: "每回合限 1 次，你受到大于 1 点伤害时，此伤害 -1，附带 1 条随机属性。", params: { minDmg: 2, reduce: 1, limit: 1 } },
	{ id: "ar_helm_epic", name: "银狮甲", slot: "armor", route: "helm", quality: "epic", estimated: true, skillId: "fh_eq_helm_3", desc: "每回合限 2 次，你受到大于 1 点伤害时，此伤害 -1，附带 1 条随机属性。", params: { minDmg: 2, reduce: 1, limit: 2 } },
	{ id: "ar_helm_legend", name: "锦银狮盔", slot: "armor", route: "helm", quality: "legend", skillId: "fh_eq_helm_4", desc: "每回合限 3 次，你受到大于 1 点伤害时，此伤害 -1，附带 2 条随机属性。", params: { minDmg: 2, reduce: 1, limit: 3 } },

	// === 宝物 · 起手路线（初始手牌） ===
	{ id: "tr_talisman_common", name: "竹简", slot: "treasure", route: "talisman", quality: "common", estimated: true, skillId: "fh_eq_start_1", desc: "战斗初始手牌 +1。", params: { startDraw: 1 } },
	{ id: "tr_talisman_rare", name: "虎符", slot: "treasure", route: "talisman", quality: "rare", estimated: true, skillId: "fh_eq_start_2", desc: "战斗初始手牌 +2，附带 1 条随机属性。", params: { startDraw: 2 } },
	{ id: "tr_talisman_epic", name: "敕神符", slot: "treasure", route: "talisman", quality: "epic", skillId: "fh_eq_start_3", desc: "战斗初始手牌 +3，附带 1 条随机属性。", params: { startDraw: 3 } },
	{ id: "tr_talisman_legend", name: "通天法纂", slot: "treasure", route: "talisman", quality: "legend", skillId: "fh_eq_start_4", desc: "战斗初始手牌 +4，附带 2 条随机属性。", params: { startDraw: 4 } },

	// === 宝物 · 上限路线（手牌上限） ===
	{ id: "tr_book_common", name: "帛书", slot: "treasure", route: "book", quality: "common", estimated: true, skillId: "fh_eq_limit_1", desc: "手牌上限 +1。", params: { maxHand: 1 } },
	{ id: "tr_book_rare", name: "春秋", slot: "treasure", route: "book", quality: "rare", skillId: "fh_eq_limit_2", desc: "手牌上限 +2，附带 1 条随机属性。", params: { maxHand: 2 } },
	{ id: "tr_book_epic", name: "史记", slot: "treasure", route: "book", quality: "epic", skillId: "fh_eq_limit_3", desc: "手牌上限 +3，附带 1 条随机属性。", params: { maxHand: 3 } },
	{ id: "tr_book_legend", name: "丹心汗青", slot: "treasure", route: "book", quality: "legend", skillId: "fh_eq_limit_4", desc: "手牌上限 +4，附带 2 条随机属性。", params: { maxHand: 4 } },
];

export const SPIRIT_EQUIP_MAP = Object.fromEntries(SPIRIT_EQUIP_TEMPLATES.map(e => [e.id, e]));

/** 附加词条品质色（白/绿/蓝/紫/红，红为顶级毕业词条） */
export const AFFIX_TIER_META = {
	white: { key: "white", label: "白", color: "#e5e5e5" },
	green: { key: "green", label: "绿", color: "#4ade80" },
	blue: { key: "blue", label: "蓝", color: "#60a5fa" },
	purple: { key: "purple", label: "紫", color: "#c084fc" },
	red: { key: "red", label: "红", color: "#f87171" },
};

/** 随机附加属性词条池（支持洗练与锁 1 条刷双红） */
export const EQUIP_AFFIX_POOL = [
	{ id: "max_hp", label: "体力上限", unit: "", values: { white: 1, green: 1, blue: 2, purple: 2, red: 3 }, format: v => `初始体力上限 +${v}` },
	{ id: "start_armor", label: "开局护甲", unit: "", values: { white: 1, green: 1, blue: 2, purple: 2, red: 3 }, format: v => `战斗开局护甲 +${v}` },
	{ id: "start_draw", label: "初始手牌", unit: "", values: { white: 1, green: 1, blue: 2, purple: 3, red: 4 }, format: v => `战斗初始手牌 +${v}` },
	{ id: "max_hand", label: "手牌上限", unit: "", values: { white: 1, green: 2, blue: 2, purple: 3, red: 4 }, format: v => `手牌上限 +${v}` },
	{ id: "attack_range", label: "攻击范围", unit: "", values: { white: 1, green: 1, blue: 2, purple: 2, red: 3 }, format: v => `攻击范围 +${v}` },
	{ id: "slash_limit", label: "出杀次数", unit: "", values: { white: 1, green: 1, blue: 1, purple: 2, red: 2 }, format: v => `出牌阶段出【杀】次数 +${v}` },
	{ id: "first_slash_dmg", label: "首杀增伤", unit: "", values: { white: 1, green: 1, blue: 1, purple: 2, red: 2 }, format: v => `每回合首张【杀】伤害 +${v}` },
	{ id: "trick_dmg", label: "锦囊增伤", unit: "", values: { white: 1, green: 1, blue: 1, purple: 2, red: 2 }, format: v => `每回合首次伤害锦囊伤害 +${v}` },
	{ id: "nature_dmg", label: "属性增伤", unit: "", values: { white: 1, green: 1, blue: 1, purple: 2, red: 2 }, format: v => `每回合首次属性伤害 +${v}` },
	{ id: "big_dmg_reduce", label: "坚韧减伤", unit: "", values: { white: 1, green: 1, blue: 1, purple: 2, red: 2 }, format: v => `每轮首次受 >1 伤害时 -${v}` },
	{ id: "turn_start_draw", label: "准备摸牌", unit: "%", values: { white: 20, green: 35, blue: 55, purple: 75, red: 100 }, format: v => `准备阶段 ${v}% 概率摸 1 牌` },
	{ id: "turn_end_draw", label: "结束摸牌", unit: "%", values: { white: 20, green: 35, blue: 55, purple: 75, red: 100 }, format: v => `结束阶段 ${v}% 概率摸 1 牌` },
	{ id: "heal_bonus", label: "回血增效", unit: "%", values: { white: 20, green: 35, blue: 55, purple: 75, red: 100 }, format: v => `每回合首次回复时 ${v}% 概率额外 +1` },
	{ id: "spirit_prob", label: "灵技概率", unit: "%", values: { white: 2, green: 4, blue: 6, purple: 9, red: 12 }, format: v => `将灵技能触发概率 +${v}%` },
	{ id: "start_silver", label: "开局碎银", unit: "", values: { white: 20, green: 40, blue: 65, purple: 95, red: 140 }, format: v => `开局额外携带 +${v} 碎银` },
];

export const EQUIP_AFFIX_MAP = Object.fromEntries(EQUIP_AFFIX_POOL.map(a => [a.id, a]));

/** 格式化单条附加词条文本 */
export function formatEquipAffix(affix) {
	const def = EQUIP_AFFIX_MAP[affix?.id];
	if (!def) return "";
	return def.format(affix.value);
}
