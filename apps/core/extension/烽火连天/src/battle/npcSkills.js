// 挑战 NPC（隐世铁匠 / 卡牌商人 / 宝物商人）与彩蛋/奇遇战斗专属技能与秘宝词缀（全 Async Content）
import { lib, game, get, _status } from "noname";
import { pickOne, randInt } from "../core/helpers.js";
import { PUYUAN_POOL } from "../data/decks.js";
import { hasDamageNature, reduceDamage } from "./damageUtils.js";
import { pickLeastValuableCard, pickSmartDiscardCard, pickSmartEnemyTarget } from "./enemyAi.js";

/** 宝物商人压箱底秘宝池（适配敌方 AI，避免引用我方私人牌堆造成异常） */
export const MERCHANT_RELIC_SKILLS = ["fh_npc_relic_thunder", "fh_npc_relic_thorns", "fh_npc_relic_mirror", "fh_npc_relic_leech", "fh_npc_relic_haste"];

/** 铁匠私藏装备候选池（按槽位分类） */
const SMITH_EQUIP_POOL = {
	weapon: [...PUYUAN_POOL, ["diamond", 5, "guanshi"], ["spade", 6, "qinggang"], ["diamond", 1, "zhuque"], ["spade", 1, "guding"], ["spade", 5, "qinglong"]],
	armor: [
		["club", 2, "renwang"],
		["spade", 2, "bagua"],
		["club", 1, "baiyin"],
		["spade", 2, "tengjia"],
	],
	horse: [
		["heart", 5, "chitu"],
		["club", 5, "dilu"],
		["heart", 13, "zhuahuang"],
		["spade", 5, "jueying"],
		["diamond", 13, "zixin"],
	],
};

/** 兼容不同版本卡牌 ID（如 dayuan -> dawan） */
export function resolveAvailableCardName(name) {
	if (!name) return null;
	if (lib.card?.[name]) return name;
	if (name === "dayuan" && lib.card?.dawan) return "dawan";
	if (name === "wuxie" && lib.card?.wuxiekeji) return "wuxiekeji";
	return null;
}

/** 从候选中安全创建一张实体牌（仅使用当前 lib.card 已注册的牌名） */
export function createSafeCardFromSpec(spec) {
	if (!spec) return null;
	const suit = Array.isArray(spec) ? spec[0] : spec.suit || "spade";
	const number = Array.isArray(spec) ? spec[1] : spec.number || randInt(2, 12);
	const rawName = Array.isArray(spec) ? spec[2] : spec.name;
	const nature = Array.isArray(spec) ? spec[3] || "" : spec.nature || "";
	const realName = resolveAvailableCardName(rawName);
	if (!realName) return null;
	try {
		if (typeof game.createCard2 === "function") {
			return game.createCard2(realName, suit, number, nature || undefined);
		}
		if (typeof game.createCard === "function") {
			return game.createCard(realName, suit, number, nature || undefined);
		}
	} catch {
		return null;
	}
	return null;
}

/** 安全为角色装备一张指定规格卡牌 */
export async function equipSafeCard(player, spec) {
	if (!player?.isAlive?.() || typeof player.equip !== "function") return false;
	const card = createSafeCardFromSpec(spec);
	if (!card) return false;
	try {
		await player.equip(card);
		return true;
	} catch {
		return false;
	}
}

/** 挑选一件指定槽位可用的铁匠装备 */
export function pickSmithEquipSpec(slot, excludeNames = []) {
	const list = (SMITH_EQUIP_POOL[slot] || []).filter(s => resolveAvailableCardName(s[2]) && !excludeNames.includes(s[2]));
	if (list.length) return pickOne(list);
	const fallback = (SMITH_EQUIP_POOL[slot] || []).filter(s => resolveAvailableCardName(s[2]));
	return fallback.length ? pickOne(fallback) : null;
}

/** 珍稀补货卡牌池（卡牌商货架售空时兜底） */
const MERCHANT_FALLBACK_CARDS = [
	["heart", 7, "wuzhong"],
	["spade", 3, "guohe"],
	["diamond", 4, "shunshou"],
	["spade", 1, "juedou"],
	["heart", 10, "sha", "fire"],
	["spade", 6, "sha", "thunder"],
	["heart", 6, "tao"],
	["club", 9, "jiu"],
	["spade", 13, "nanman"],
	["heart", 1, "wanjian"],
	["heart", 2, "huogong"],
	["club", 11, "tiesuo"],
];

export const npcSkills = {
	// ======================== 1. 隐世铁匠（挑战铁匠铺） ========================
	fh_npc_zhubing: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const missing = [];
			if (!player.getEquip(1)) missing.push("weapon");
			if (!player.getEquip(2)) missing.push("armor");
			if (!player.getEquip(3) && !player.getEquip(4) && !player.getEquip(6)) missing.push("horse");
			if (missing.length > 0) {
				const slot = pickOne(missing);
				const owned = player.getCards("e").map(c => c.name);
				const spec = pickSmithEquipSpec(slot, owned);
				if (spec && (await equipSafeCard(player, spec))) {
					game.log(player, "发动【神铸】，当场锻造并装备了一件神兵利器！");
					return;
				}
			}
			if (player.isDamaged()) await player.recover(1);
			await player.draw(2);
			game.log(player, "发动【神铸】（披甲齐全），整备休养并摸 2 张牌！");
		},
	},
	fh_npc_cuihuo: {
		forced: true,
		silent: true,
		direct: true,
		mod: {
			cardUsable: (card, _p, num) => (card?.name === "sha" ? num + 1 : num),
		},
		trigger: { global: "phaseAfter", source: ["damageBegin1", "damageBegin2"] },
		filter(event, player, name) {
			if (name === "phaseAfter") return Boolean(player.storage.fh_smith_bonus_used);
			if (name === "damageBegin1") return event.card?.name === "sha" && !hasDamageNature(event);
			return !player.storage.fh_smith_bonus_used && player.countCards("e") > 0 && event.num > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_smith_bonus_used = false;
				return;
			}
			player.logSkill("fh_npc_cuihuo", trigger.player);
			if (event.triggername === "damageBegin1") {
				trigger.nature = "fire";
				return;
			}
			const bonus = Math.min(2, player.countCards("e"));
			player.storage.fh_smith_bonus_used = true;
			trigger.num += bonus;
			game.log(player, `【淬火】生效（装备 ${player.countCards("e")} 件），本次伤害 +${bonus}！`);
		},
	},
	fh_npc_zhenjia: {
		forced: true,
		silent: true,
		direct: true,
		trigger: { player: "damageEnd", global: "phaseAfter" },
		filter(event, player, name) {
			if (name === "phaseAfter") return Boolean(player.storage.fh_smith_counter_used);
			return event.num > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_smith_counter_used = false;
				return;
			}
			player.logSkill("fh_npc_zhenjia");
			const curRound = game.roundNumber || 1;
			if (player.storage.fh_smith_armor_round !== curRound) {
				player.storage.fh_smith_armor_round = curRound;
				player.storage.fh_smith_armor_cnt = 0;
			}
			if ((player.storage.fh_smith_armor_cnt || 0) < 2 && typeof player.changeHujia === "function" && (player.hujia || 0) < 5) {
				player.storage.fh_smith_armor_cnt++;
				await player.changeHujia(1);
			}
			if (!player.storage.fh_smith_counter_used && trigger.source && trigger.source !== player && trigger.source.isAlive()) {
				player.storage.fh_smith_counter_used = true;
				if (trigger.source.countCards("e") > 0 && trigger.source.countCards("h") > 0) {
					const drop = pickSmartDiscardCard(trigger.source, "h");
					if (drop) {
						await trigger.source.discard({ cards: [drop] });
						game.log(player, "【震甲】余波震落了", trigger.source, "的 1 张手牌！");
						return;
					}
				}
				await player.draw(1);
			}
		},
	},

	// ======================== 2. 卡牌商人（挑战卡牌商铺） ========================
	fh_npc_huojia: {
		forced: true,
		mod: {
			maxHandcard: (_player, num) => num + 3,
		},
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const stock = Array.isArray(player._fhShopCardStock) ? player._fhShopCardStock : [];
			const gained = [];
			for (let i = 0; i < 2; i++) {
				let spec = null;
				if (stock.length > 0) {
					const idx = randInt(0, stock.length - 1);
					spec = stock.splice(idx, 1)[0];
				} else {
					spec = pickOne(MERCHANT_FALLBACK_CARDS);
				}
				const card = createSafeCardFromSpec(spec);
				if (card) gained.push(card);
			}
			if (gained.length > 0) {
				await player.gain({ cards: gained, animate: "draw" });
				game.log(player, `发动【货架】，从店内存货取出 ${gained.length} 张牌加入手牌（余货 ${stock.length} 张）！`);
			} else {
				await player.draw(2);
			}
		},
	},
	fh_npc_huandou: {
		forced: true,
		silent: true,
		direct: true,
		mark: true,
		marktext: "筹",
		intro: {
			name: "移花·筹码",
			content: (_s, player) => `当前积攒 ${player.storage.fh_npc_chou || 0} 枚「筹」，下次造成伤害时消耗并令伤害 +${player.storage.fh_npc_chou || 0}（上限 2）。`,
			markcount: (_s, player) => player.storage.fh_npc_chou || 0,
		},
		trigger: { target: "useCardToTargeted", source: "damageBegin2", global: "phaseAfter" },
		filter(event, player, name) {
			if (name === "phaseAfter") return Boolean(player.storage.fh_npc_hd_used);
			if (name === "damageBegin2") return (player.storage.fh_npc_chou || 0) > 0 && event.num > 0;
			return !player.storage.fh_npc_hd_used && event.player && event.player.side !== player.side && get.type(event.card) === "trick";
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_npc_hd_used = false;
				return;
			}
			if (event.triggername === "damageBegin2") {
				player.logSkill("fh_npc_huandou", trigger.player);
				const add = player.storage.fh_npc_chou || 0;
				player.storage.fh_npc_chou = 0;
				player.markSkill("fh_npc_huandou");
				trigger.num += add;
				game.log(player, `消耗 ${add} 枚「筹」触发【移花】，本次伤害 +${add}！`);
				return;
			}
			player.logSkill("fh_npc_huandou");
			player.storage.fh_npc_hd_used = true;
			await player.draw(1);
			player.storage.fh_npc_chou = Math.min(2, (player.storage.fh_npc_chou || 0) + 1);
			player.markSkill("fh_npc_huandou");
			game.log(player, "发动【移花】，摸 1 张牌并积攒 1 枚「筹」！");
		},
	},
	fh_npc_qihuo: {
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter: (_e, p) => p.countCards("h") > p.hp && game.hasPlayer(t => t !== p && t.side !== p.side && t.isAlive()) && p.storage.fh_npc_qh_round !== (game.roundNumber || 1),
		async content(_e, _t, player) {
			const hs = player.getCards("h");
			const hero = game.me?._trueMe || _status.fhPrivate?.owner || game.zhu || game.me;
			const target = hero && hero !== player && hero.side !== player.side && hero.isAlive() ? hero : pickSmartEnemyTarget(player, game.filterPlayer(t => t !== player && t.side !== player.side && t.isAlive()));
			if (!hs.length || !target?.isAlive()) return;
			player.storage.fh_npc_qh_round = game.roundNumber || 1;
			const cost = pickLeastValuableCard(player, "h") || pickOne(hs);
			await player.discard({ cards: [cost] });
			const preferGuohe = target.countCards("e") > 0 || (target.countCards("h") > 0 && target.countCards("h") <= 3);
			const vName = preferGuohe ? "guohe" : "wanjian";
			if (lib.card?.[vName] && player.canUse(vName, target, false)) {
				game.log(player, `发动【奇货】，抛售 1 张余牌视为使用【${lib.translate?.[vName] || vName}】！`);
				await player.useCard({ card: { name: vName, isCard: true }, targets: [target] });
			}
		},
	},

	// ======================== 3. 宝物商人（挑战宝物商铺） ========================
	fh_npc_jinjia: {
		forced: true,
		mark: true,
		marktext: "金",
		intro: {
			name: "散财·金印",
			content: (_s, player) => `当前持有 ${player.storage.fh_npc_gold || 0} 枚「金」。受伤时移去 1 枚令伤害 -1 且伤害来源摸 1 张牌；每击落 1 枚战后额外赏银 +25（已击落 ${player.storage.fh_npc_gold_dropped || 0} 枚）。`,
			markcount: (_s, player) => player.storage.fh_npc_gold || 0,
		},
		init(player) {
			player.storage.fh_npc_gold = 3;
			player.storage.fh_npc_gold_dropped = 0;
			player.markSkill("fh_npc_jinjia");
		},
		priority: 1, // 有限次「金」印减伤
		trigger: { player: "damageBegin4" },
		filter: (event, player) => event.num > 0 && (player.storage.fh_npc_gold || 0) > 0,
		async content(_e, trigger, player) {
			player.storage.fh_npc_gold = Math.max(0, (player.storage.fh_npc_gold || 0) - 1);
			player.storage.fh_npc_gold_dropped = (player.storage.fh_npc_gold_dropped || 0) + 1;
			_status.fhRobGoldDropped = (_status.fhRobGoldDropped || 0) + 1;
			player.markSkill("fh_npc_jinjia");
			reduceDamage(trigger, 1);
			game.log(player, `触发【散财】，震落 1 枚「金」（伤害 -1，战后赏银 +25）！`);
			if (trigger.source && trigger.source.isAlive() && trigger.source !== player) {
				await trigger.source.draw(1);
			}
		},
	},
	fh_npc_jianbao: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			await player.draw(2);
			if (player.hasSkill("fh_npc_jinjia") && (player.storage.fh_npc_gold || 0) < 3) {
				player.storage.fh_npc_gold = (player.storage.fh_npc_gold || 0) + 1;
				player.markSkill("fh_npc_jinjia");
				game.log(player, "发动【鉴宝】，补充 1 枚「金」印！");
			}
			if (player.hp * 2 <= player.maxHp && player.isDamaged() && (player.storage.fh_npc_heal_cnt || 0) < 2) {
				player.storage.fh_npc_heal_cnt = (player.storage.fh_npc_heal_cnt || 0) + 1;
				await player.recover(1);
				game.log(player, "【鉴宝】服下珍藏灵药，回复 1 点体力！");
			}
		},
	},
	// 宝物商人随机压箱底秘宝（5 选 1~2）
	fh_npc_relic_thunder: {
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter: (_e, p) => game.hasPlayer(t => t !== p && t.side !== p.side && t.isAlive()) && p.storage.fh_relic_th_r !== (game.roundNumber || 1) && (game.roundNumber || 1) % 2 === 0,
		async content(_e, _t, player) {
			const hero = game.me?._trueMe || _status.fhPrivate?.owner || game.zhu || game.me;
			const target = hero && hero !== player && hero.side !== player.side && hero.isAlive() ? hero : pickSmartEnemyTarget(player, game.filterPlayer(t => t !== player && t.side !== player.side && t.isAlive()));
			if (!target?.isAlive()) return;
			player.storage.fh_relic_th_r = game.roundNumber || 1;
			game.log(player, "祭出镇店秘宝【天雷符】，劈落 1 点雷电伤害！");
			await target.damage({ num: 1, nature: "thunder", source: player });
		},
	},
	fh_npc_relic_thorns: {
		forced: true,
		usable: 1,
		trigger: { player: "damageEnd" },
		filter: (e, p) => e.num > 0 && e.card?.name === "sha" && e.source && e.source !== p && e.source.isAlive() && e.source.countCards("h") > 0,
		async content(_e, trigger, player) {
			const c = pickSmartDiscardCard(trigger.source, "h");
			if (c) {
				await trigger.source.discard({ cards: [c] });
				game.log(player, "【荆棘宝甲】反震，弃置了", trigger.source, "的 1 张手牌！");
			}
		},
	},
	fh_npc_relic_mirror: {
		forced: true,
		trigger: { target: "useCardToBefore" },
		filter: (e, p) => e.player && e.player.side !== p.side && get.type(e.card) === "trick" && p.storage.fh_relic_mr_r !== (game.roundNumber || 1),
		async content(_e, trigger, player) {
			player.storage.fh_relic_mr_r = game.roundNumber || 1;
			trigger.cancel();
			game.log(player, "镇店秘宝【护心宝镜】闪烁，抵消了本轮首张敌方锦囊牌！");
		},
	},
	fh_npc_relic_leech: {
		forced: true,
		usable: 1,
		trigger: { source: "damageSource" },
		filter: (e, p) => e.num > 0 && p.isDamaged(),
		async content(_e, _t, player) {
			await player.recover(1);
			game.log(player, "镇店秘宝【赤血宝珠】生效，回复 1 点体力！");
		},
	},
	fh_npc_relic_haste: {
		forced: true,
		mod: {
			cardUsable: (card, _p, num) => (card?.name === "sha" ? num + 1 : num),
			globalFrom: (_from, _to, dist) => dist - 1,
		},
	},

	// ======================== 4. 彩蛋 / 奇遇 / 降伏专属机制 ========================
	/** 华容战·五虎上将羁绊 */
	fh_egg_wuhu: {
		forced: true,
		trigger: { source: "damageSource", player: "dieBegin" },
		filter(event, player, name) {
			if (name === "dieBegin") return true;
			const curRound = game.roundNumber || 1;
			return event.num > 0 && event.card?.name === "sha" && _status.fhWuhuDrawRound !== curRound;
		},
		async content(event, _t, player) {
			if (event.triggername === "dieBegin") {
				const allies = game.filterPlayer(p => p !== player && p.side === player.side && p.isAlive() && p.hasSkill("fh_egg_wuhu"));
				for (const a of allies) {
					if (typeof a.changeHujia === "function" && (a.hujia || 0) < 3) {
						await a.changeHujia(1);
					}
				}
				if (allies.length) game.log(player, "【五虎】义胆相照，其余存活五虎各获得 1 点护甲！");
				return;
			}
			_status.fhWuhuDrawRound = game.roundNumber || 1;
			const allies = game.filterPlayer(p => p.side === player.side && p.isAlive() && p.hasSkill("fh_egg_wuhu"));
			for (const a of allies) {
				await a.draw(1);
			}
			game.log(player, "【五虎】协战，所有存活五虎上将各摸 1 张牌！");
		},
	},
	/** 奇遇·护商剿匪：劫匪头目 */
	fh_egg_jielue: {
		forced: true,
		usable: 1,
		trigger: { source: "damageSource" },
		filter: (e, p) => e.num > 0 && e.player && e.player !== p && e.player.isAlive() && e.player.countCards("he") > 0,
		async content(_e, trigger, player) {
			const c = pickSmartDiscardCard(trigger.player, "he");
			if (c) {
				await trigger.player.discard({ cards: [c] });
				await player.draw(1);
				game.log(player, "发动【劫掠】，弃置", trigger.player, "1 张牌并摸 1 张牌！");
			}
		},
	},
	/** 奇遇·校场演武：演武擂主 */
	fh_egg_jiaoyi: {
		forced: true,
		silent: true,
		direct: true,
		trigger: { player: ["phaseZhunbeiBegin", "damageBegin4"], global: "phaseAfter" },
		filter(event, player, name) {
			if (name === "phaseAfter") return Boolean(player.storage.fh_jy_used);
			if (name === "damageBegin4") return !player.storage.fh_jy_used && event.num > 0;
			const hero = game.me?._trueMe || _status.fhPrivate?.owner || game.zhu || game.me;
			const opp = hero && hero !== player && hero.side !== player.side && hero.isAlive() ? hero : pickSmartEnemyTarget(player, game.filterPlayer(t => t !== player && t.side !== player.side && t.isAlive()));
			return Boolean(opp && player.countCards("h") < opp.countCards("h"));
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_jy_used = false;
				return;
			}
			player.logSkill("fh_egg_jiaoyi");
			if (event.triggername === "damageBegin4") {
				player.storage.fh_jy_used = true;
				reduceDamage(trigger, 1);
				game.log(player, "【较艺】卸力，本回合首次受到伤害 -1！");
				return;
			}
			await player.draw(2);
			game.log(player, "【较艺】观势补牌，摸 2 张牌！");
		},
	},
	/** 招募台·武力降伏：名将试炼 */
	fh_egg_shilian: {
		forced: true,
		silent: true,
		direct: true,
		trigger: { player: "damageBegin4", global: "phaseAfter" },
		filter(event, player, name) {
			if (name === "phaseAfter") return Boolean(player.storage.fh_sl_used);
			return !player.storage.fh_sl_used && event.num >= 2;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_sl_used = false;
				return;
			}
			player.logSkill("fh_egg_shilian");
			player.storage.fh_sl_used = true;
			reduceDamage(trigger, 1);
			await player.draw(1);
			game.log(player, "【试炼】化解重击，本次伤害 -1 并摸 1 张牌！");
		},
	},
};

export const npcTranslate = {
	fh_npc_zhubing: "神铸",
	fh_npc_zhubing_info: "锁定技。准备阶段，若你的武器、防具或坐骑槽有空缺，现场锻造并装备 1 件铁匠私藏装备（含蒲元神兵）；若均已齐全，改为回复 1 点体力并摸 2 张牌。",
	fh_npc_cuihuo: "淬火",
	fh_npc_cuihuo_info: "锁定技。出牌阶段【杀】使用次数 +1；你的普通【杀】造成的伤害视为火焰伤害；每回合首次造成伤害时，装备区每有 1 件牌令伤害 +1（上限 +2）。",
	fh_npc_zhenjia: "震甲",
	fh_npc_zhenjia_info: "锁定技。当你受到伤害后，获得 1 点护甲（每轮限 2 次，上限 5 甲）；每回合首次受伤时，若伤害来源有装备，随机震落其 1 张手牌，否则你摸 1 张牌。",

	fh_npc_huojia: "货架",
	fh_npc_huojia_info: "锁定技。你的手牌上限 +3。准备阶段，直接从本店未售出的卡牌存货（若已售空则从珍稀牌库）中随机取出 2 张加入手牌。",
	fh_npc_huandou: "移花",
	fh_npc_huandou_info: "锁定技。每回合限 1 次，当你成为敌方普通锦囊牌的目标后，摸 1 张牌并获得 1 枚「筹」（上限 2）；下次造成伤害时消耗全部「筹」令伤害等量增加。",
	fh_npc_qihuo: "奇货",
	fh_npc_qihuo_info: "锁定技。每轮限 1 次，结束阶段若你的手牌数大于体力值，弃置 1 张随机手牌并视为对主将使用【过河拆桥】或【万箭齐发】。",

	fh_npc_jinjia: "散财",
	fh_npc_jinjia_info: "锁定技。游戏开始时获得 3 枚「金」。当你即将受到伤害时，移去 1 枚「金」令此伤害 -1 且伤害来源摸 1 张牌；每击落 1 枚「金」，战后额外掉落 25 碎银！",
	fh_npc_jianbao: "鉴宝",
	fh_npc_jianbao_info: "锁定技。准备阶段，摸 2 张牌并补充 1 枚「金」（上限 3）；若体力值不大于上限一半，额外回复 1 点体力（每局限 2 次）。",

	fh_npc_relic_thunder: "天雷符",
	fh_npc_relic_thunder_info: "【镇店秘宝】锁定技。偶数轮的结束阶段，对主将造成 1 点雷电伤害。",
	fh_npc_relic_thorns: "荆棘甲",
	fh_npc_relic_thorns_info: "【镇店秘宝】锁定技。每回合限 1 次，当你受到【杀】的伤害后，随机弃置伤害来源 1 张手牌。",
	fh_npc_relic_mirror: "护心镜",
	fh_npc_relic_mirror_info: "【镇店秘宝】锁定技。每轮限 1 次，抵消你成为目标的首张敌方普通锦囊牌。",
	fh_npc_relic_leech: "赤血珠",
	fh_npc_relic_leech_info: "【镇店秘宝】锁定技。每回合限 1 次，当你造成伤害后，回复 1 点体力。",
	fh_npc_relic_haste: "疾风靴",
	fh_npc_relic_haste_info: "【镇店秘宝】锁定技。你计算与其他角色的距离 -1，出牌阶段【杀】使用次数 +1。",

	fh_egg_wuhu: "五虎",
	fh_egg_wuhu_info: "【彩蛋羁绊】锁定技。每轮首次有五虎将使用【杀】造成伤害后，所有存活五虎各摸 1 张牌；一名五虎阵亡时，其余存活五虎各获得 1 点护甲（上限 3 甲）。",
	fh_egg_jielue: "劫掠",
	fh_egg_jielue_info: "【事件词缀】锁定技。每回合限 1 次，造成伤害后随机弃置目标 1 张牌并摸 1 张牌。",
	fh_egg_jiaoyi: "较艺",
	fh_egg_jiaoyi_info: "【演武词缀】锁定技。每回合首次受到伤害 -1；准备阶段若你的手牌数少于主将，摸 2 张牌。",
	fh_egg_shilian: "试炼",
	fh_egg_shilian_info: "【降伏词缀】锁定技。每回合首次受到不小于 2 点的伤害时，令此伤害 -1 并摸 1 张牌。",
};
