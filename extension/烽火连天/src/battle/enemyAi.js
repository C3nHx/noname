// 烽火连天敌方与副将智能战斗 AI 增强模块
// 1. PVE 差异化仇恨/保护态度系统（敌方强力集火主将、优先保护首领与核心毒瘤随从；副将智能集火高危目标）
// 2. 敌方出牌顺序与留牌价值调优（先过牌/装马装武器 -> 拆顺破防 -> 乐兵控制 -> 铁索/酒 -> 杀/伤害锦囊）
// 3. 敌方中高难战术补强（首领/高难兵粮距离补正，解决 6 人局对座永远贴不出兵粮的结构性死角）
// 4. 提供智能选目标/智能拆牌/智能弃低价值牌辅助函数，替换各境域与 NPC 技能中的随机 pickOne
import { game, get, _status } from "noname";
import { getBattleHero } from "../core/helpers.js";

/** 敌方核心高价值/毒瘤随从技能集合（副将优先集火、敌方优先救援） */
const HIGH_PRIORITY_ENEMY_SKILLS = new Set(["fh_boss_taoqian", "fh_boss_shibi", "fh_npc_tengjia_guard", "fh_npc_chengkuang_sk", "fh_boss_xingchou", "fh_boss_huitu", "fh_boss_drum_left", "fh_boss_drum_right", "fh_npc_yuji_swap", "fh_npc_assassin_sk", "jijiu"]);

/** 友方副将高辅助威胁技能集合（医师回血 / 解烦卫挡伤） */
const HIGH_VALUE_DEPUTY_SKILLS = new Set(["fh_dep_yishi_sk", "fh_dep_jiefan_sk", "fh_dep_junshi_sk"]);

/** 拆迁/偷牌优先级（敌方拆玩家牌时优先拔掉高威胁装备与核心防命牌） */
const DISCARD_PRIORITY_MAP = {
	zhuge: 100,
	bagua: 96,
	renwang: 95,
	baiyin: 94,
	tengjia: 82,
	qinggang: 88,
	guanshi: 86,
	hanbing: 84,
	guding: 82,
	muniu: 90,
	chitu: 80,
	dilu: 85,
	jueying: 85,
	zhuahuang: 85,
	dayuan: 78,
	dawan: 78,
	zixin: 78,
	tao: 92,
	wuxie: 90,
	wuxiekeji: 90,
	lebu: 88,
	bingliang: 86,
	wuzhong: 85,
	jiu: 76,
	shan: 72,
};

function hasAnySkill(player, skillSet) {
	if (!player || typeof player.hasSkill !== "function") return false;
	for (const sk of skillSet) {
		if (player.hasSkill(sk)) return true;
	}
	return false;
}

/**
 * 烽火连天专属 PVE 态度与仇恨计算（接入 mode.js 的 get.attitude / get.rawAttitude）
 * - 敌方看我方：死锁主将（-10 ~ -14），副将仅次要目标（-4.5 ~ -6.5），杜绝乐/兵/拆/顺全砸在副将身上
 * - 敌方看队友：优先救援保护首领 BOSS（+10 ~ +12）与核心毒瘤随从（+8.5），避免给 1 血炮灰交桃
 * - 副将看敌方：优先集火残血可斩杀单位与高危毒瘤（陶谦、藤甲护卫、女侍从、程旷、战鼓、张宁等）
 */
export function calcFenghuoAttitude(from, to) {
	if (!from || !to) return 0;
	if (from === to) return 10;

	const hero = getBattleHero();
	const sameSide = from.side === to.side;
	if (sameSide) {
		// 友方阵营（主将与副将互保，副将高度保护主将）
		if (from.side === true) {
			if (to === hero) {
				const effHp = (to.hp || 0) + (to.hujia || 0);
				return effHp <= 2 ? 12 : 10;
			}
			return 6;
		}
		// 敌方阵营内互保优先级：首领 BOSS > 核心毒瘤/奶妈随从 > 普通随从
		if (to._fhIsBoss) {
			const lowHp = to.hp <= Math.max(3, Math.ceil((to.maxHp || 4) * 0.35));
			return lowHp ? 12 : 10;
		}
		if (hasAnySkill(to, HIGH_PRIORITY_ENEMY_SKILLS)) {
			return 8.5;
		}
		return 6;
	}

	// 敌方 -> 我方：强力集火我方主将（击杀主将即获胜）
	if (from.side === false) {
		if (to === hero) {
			let hate = -10.5;
			const effHp = (to.hp || 0) + (to.hujia || 0);
			if (effHp <= 2) hate -= 3.5;
			else if (effHp <= 3) hate -= 2;
			if (to.countCards("h") <= 2) hate -= 1.2;
			return hate;
		}
		// 对我方副将：仅在医师/解烦卫等强辅助且主将血量尚充裕时适度施压，否则明显低于主将
		const meEffHp = hero?.isAlive?.() ? (hero.hp || 0) + (hero.hujia || 0) : 99;
		if (meEffHp > 3 && hasAnySkill(to, HIGH_VALUE_DEPUTY_SKILLS)) {
			return -6.5;
		}
		return -4.5;
	}

	// 我方（主要给 AI 副将用）-> 敌方：优先斩杀残血与拆核心毒瘤
	let targetHate = -6.5;
	if (hasAnySkill(to, HIGH_PRIORITY_ENEMY_SKILLS)) targetHate -= 3;
	if ((to.hp || 0) + (to.hujia || 0) <= 2) targetHate -= 2.5;
	if (to._fhIsBoss) targetHate -= 1.2;
	return targetHate;
}

/** 智能选择敌方攻击/技能目标（优先我方主将，若同为多目标优先低血/高危单位） */
export function pickSmartEnemyTarget(actor, candidates = null) {
	const pool = Array.isArray(candidates) ? candidates.filter(p => p && p.isAlive()) : game.filterPlayer(p => p.isAlive() && p.side !== actor?.side);
	if (!pool.length) return null;
	if (actor?.side === false) {
		const hero = getBattleHero();
		if (pool.includes(hero)) return hero;
	}
	return pool.slice().sort((a, b) => {
		const sa = (a.hp || 0) + (a.hujia || 0) + a.countCards("h") * 0.35;
		const sb = (b.hp || 0) + (b.hujia || 0) + b.countCards("h") * 0.35;
		return sa - sb;
	})[0];
}

/** 智能选择要弃置/顺手的目标卡牌（优先扒防具/武器/坐骑或关键手牌） */
export function pickSmartDiscardCard(target, pos = "he") {
	if (!target || typeof target.getCards !== "function") return null;
	const cards = target.getCards(pos);
	if (!cards.length) return null;
	const scored = cards.map(card => {
		let score = DISCARD_PRIORITY_MAP[card.name] || 40;
		const cardPos = get.position(card);
		if (cardPos === "e") {
			score += 18;
			const sub = get.subtype(card);
			if (sub === "equip2") score += 14; // 优先拆防具破防
			else if (sub === "equip1" || sub === "equip3") score += 8;
		} else if (cardPos === "j") {
			score = 10; // 不拆敌方判定区的负面延时牌
		} else if (typeof get.value === "function") {
			try {
				score += (Number(get.value(card, target)) || 0) * 3;
			} catch {
				// 忽略 value 异常
			}
		}
		return { card, score };
	});
	scored.sort((a, b) => b.score - a.score);
	return scored[0]?.card || cards[0];
}

/** 智能选择自身最不值钱的一张牌用于弃置/代价支付（绝不轻易弃桃、无懈、乐、兵） */
export function pickLeastValuableCard(player, pos = "h", { allowEssential = true } = {}) {
	if (!player || typeof player.getCards !== "function") return null;
	const cards = player.getCards(pos);
	if (!cards.length) return null;
	const scored = cards.map(card => {
		let val = 5;
		if (typeof get.useful === "function") {
			try {
				val = Number(get.useful(card, player));
				if (!Number.isFinite(val)) val = 5;
			} catch {
				val = 5;
			}
		}
		// 对核心保命/控场牌给予额外保护权重
		if (card.name === "tao") val += player.hp <= 2 ? 12 : 6;
		else if (card.name === "wuxie" || card.name === "wuxiekeji") val += 5.5;
		else if (card.name === "lebu" || card.name === "bingliang") val += 5;
		else if (card.name === "jiu" && player.hp <= 2) val += 5;
		else if (card.name === "shan" && player.countCards("h", "shan") === 1 && player.hp <= 3) val += 4;
		return { card, val };
	});
	scored.sort((a, b) => a.val - b.val);
	if (!allowEssential && scored[0].val >= 11) return null;
	return scored[0]?.card || cards[0];
}

/** 判断目标是否已经拥有对应延时锦囊或免疫它 */
function targetNeedsDelay(target, cardName) {
	if (!target || !target.isAlive()) return false;
	if (cardName === "lebu" && target.hasSkill?.("fh_pas_zhaoling")) return false;
	return !target.hasJudge(cardName);
}

/** 判断角色本阶段手里是否有可对敌方主将使用的有效【杀】 */
function hasUsableShaForEnemy(player) {
	const me = getBattleHero();
	if (!me?.isAlive()) return false;
	return player.getCards("h", c => c.name === "sha").some(c => player.canUse(c, me, true));
}

export const enemyAiSkills = {
	/** 烽火敌方通用战术 AI 优化技（零侵入引擎原生 mod：出牌顺序 / 留牌价值 / 中高难兵粮射程补正） */
	fh_enemy_tactics: {
		charlotte: true,
		superCharlotte: true,
		forced: true,
		silent: true,
		popup: false,
		nopop: true,
		mod: {
			// 1. 中高难兵粮寸断射程补正：避免 6 人局对座 BOSS 距离 3 永远捏着兵粮打不出去
			targetInRange(card, player, target) {
				if (card?.name !== "bingliang" || !player || player.side !== false || !target || target.side === false) return;
				const run = _status.fhRun;
				if (!run) return;
				const diff = run.difficulty || "easy";
				const floor = run.floor || 1;
				if (diff === "hard" && (player._fhIsBoss || floor >= 4)) {
					return true;
				}
				if (diff === "normal" && player._fhIsBoss && floor >= 4) {
					return true;
				}
			},
			// 2. 出牌顺序精密调优：过牌 -> 进攻马/强装备 -> 拆顺破防 -> 乐兵控制 -> 铁索 -> 酒 -> 杀与伤害锦囊
			aiOrder(player, item, num) {
				if (!player || player.side !== false || !item || typeof item !== "object") return num;
				const name = item.name;
				if (!name) return num;
				const me = getBattleHero();
				const meAlive = Boolean(me?.isAlive());

				// 先过牌扩充手牌选择空间
				if (name === "wuzhong") return Math.max(num, 11.2);

				// 先穿关键装备（-1 进攻马、连弩、破防武器、防具），再执行顺手/兵粮/出杀
				const type = get.type(item);
				if (type === "equip") {
					const sub = get.subtype(item);
					if (sub === "equip4") return Math.max(num, 10.6); // -1 马最先装，立刻打开兵粮/顺手/杀距离
					if (name === "zhuge" || name === "qinggang" || name === "guding" || name === "guanshi") return Math.max(num, 10.2);
					if (sub === "equip1") return Math.max(num, 9.8);
					if (sub === "equip2" && name !== "tengjia") return Math.max(num, 9.4);
					return Math.max(num, 8.8);
				}

				// 先拆后打：玩家有防具或手牌时，过河拆桥/顺手牵羊排在一切伤害牌之前
				if (name === "shunshou") return Math.max(num, 9.6);
				if (name === "guohe") return Math.max(num, 9.3);

				// 高优先贴出延时控制锦囊（乐不思蜀 / 兵粮寸断）
				if (name === "lebu" && meAlive && targetNeedsDelay(me, "lebu")) {
					return Math.max(num, 9.0);
				}
				if (name === "bingliang" && meAlive && targetNeedsDelay(me, "bingliang")) {
					return Math.max(num, 8.9);
				}

				// 铁索连环在持有属性杀/火攻时先挂再打
				if (name === "tiesuo") {
					const hasAttrDmg = player.getCards("h").some(c => c.name === "huogong" || (c.name === "sha" && get.nature(c)));
					if (hasAttrDmg) return Math.max(num, 8.4);
				}

				// 有可打出的杀时，确保【酒】稳定先于【杀】发动
				if (name === "jiu" && hasUsableShaForEnemy(player)) {
					return Math.max(num, 7.6);
				}

				// 群攻/决斗/火攻在拆防具与贴控之后精准释放
				if (name === "nanman" || name === "wanjian") {
					// 若己方存在多名残血队友且玩家血量充裕，压低 AOE 优先级防坑队友
					const lowAllies = game.countPlayer(p => p !== player && p.side === false && p.hp <= 1);
					if (lowAllies >= 2 && meAlive && me.hp > 2) return Math.min(num, 1.5);
					return Math.max(num, 7.8);
				}
				if (name === "juedou" || name === "huogong") {
					return Math.max(num, 7.5);
				}
				return num;
			},
			// 3. 手牌留存与弃牌阶段价值调优（珍视无懈、乐、兵、桃、闪，避坑送火杀藤甲）
			aiUseful(player, card, num) {
				if (!player || player.side !== false || !card) return num;
				const name = card.name;
				if (name === "lebu" || name === "bingliang") return Math.max(num, 8.2);
				if (name === "wuxie" || name === "wuxiekeji") {
					// 主将挂着乐/兵，或己方首领在场时极高评价无懈可击
					const hero = getBattleHero();
					const meControlled = hero?.isAlive() && (hero.hasJudge("lebu") || hero.hasJudge("bingliang"));
					return Math.max(num, meControlled ? 9.5 : 8.4);
				}
				if (name === "tao") return Math.max(num, player.hp <= 2 || player._fhIsBoss ? 10 : 8.5);
				if (name === "shunshou" || name === "guohe") return Math.max(num, 7.6);
				if (name === "tengjia") {
					// 若玩家持有火杀/火攻倾向（例如翼火蛇或火攻套），降低穿藤甲自杀意愿
					const hero = getBattleHero();
					if (hero?.hasSkill("fh_act_yihuoshe") || hero?.hasSkill("fh_pas_longyin")) {
						return Math.min(num, 1.5);
					}
				}
				return num;
			},
			aiValue(player, card, num) {
				if (!player || player.side !== false || !card) return num;
				const name = card.name;
				if (name === "lebu" || name === "bingliang") return Math.max(num, 8.5);
				if (name === "wuxie" || name === "wuxiekeji") return Math.max(num, 8.6);
				if (name === "tao") return Math.max(num, 9.2);
				if (name === "shunshou" || name === "guohe") return Math.max(num, 7.8);
				const hero = getBattleHero();
				if (name === "tengjia" && (hero?.hasSkill("fh_act_yihuoshe") || hero?.hasSkill("fh_pas_longyin"))) {
					return Math.min(num, 1.5);
				}
				return num;
			},
		},
		ai: {
			// 通过引擎原生 get.effect 钩子强化敌方对主将的控场、拆装与集火斩杀决策
			effect: {
				player(card, player, target) {
					if (!player || player.side !== false || !target || target.side !== true || !card) return;
					const name = card.name;
					if (!name) return;
					const isMain = target === getBattleHero();
					// 1. 强力果断对主将贴【乐不思蜀】与【兵粮寸断】
					if ((name === "lebu" || name === "bingliang") && isMain && targetNeedsDelay(target, name)) {
						return [1, 0.4, 1.45, -1.2];
					}
					// 2. 主将持有关键装备（防具/连弩/坐骑）时提高拆顺优先级
					if ((name === "guohe" || name === "shunshou") && isMain && target.countCards("e") > 0) {
						return [1, 0.3, 1.35, -0.6];
					}
					// 3. 主将进入低血斩杀线时全力集火输出
					if (isMain && (name === "sha" || name === "juedou" || name === "huogong")) {
						const effHp = (target.hp || 0) + (target.hujia || 0);
						if (effHp <= 3) return [1, 0.35, 1.35, -0.8];
					}
				},
			},
		},
	},
};

export const enemyAiTranslate = {
	fh_enemy_tactics: "军略",
	fh_enemy_tactics_info: "敌方战术协同（自动优化集火、出牌顺序、控场保牌与高难兵粮射程）。",
};
