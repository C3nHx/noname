// 场景技「兵尽」、12 个副将/骑兵技、以及全部 24 个「境」BOSS 与高低层通用技能（全 Async Content；将灵与装备技位于 spiritSkills.js）
import { lib, game, get, _status } from "noname";
import { BINGJIN_ROUND, MAX_PUBLIC_SHUFFLES } from "../constants.js";
import { getBattleHero, pickOne, randInt } from "../core/helpers.js";
import { cleanRevivedPlayerState, hasDamageNature, isLinkedDamage, reduceDamage } from "./damageUtils.js";
import { pickLeastValuableCard, pickSmartDiscardCard, pickSmartEnemyTarget } from "./enemyAi.js";

const TYPE_LABEL = { basic: "本", trick: "囊", equip: "备" };

/** 解析技能持有者的首要敌对目标（敌将持有时锁定主将，我方通过【学习套】习得或【军令状】劝降后自动锁定敌方） */
function resolvePrimaryOpponent(player, extraFilter = null) {
	const hero = getBattleHero();
	if (hero && hero !== player && hero.side !== player?.side && hero.isAlive() && (!extraFilter || extraFilter(hero))) {
		return hero;
	}
	const candidates = game.filterPlayer(p => p !== player && p.side !== player?.side && p.isAlive() && (!extraFilter || extraFilter(p)));
	if (!candidates.length) return null;
	return pickSmartEnemyTarget(player, candidates) || candidates[0];
}

function getSleepTarget(player) {
	if (player.storage.fh_sx_awake) return null;
	return game.findPlayer(t => {
		if (t === player || t.side !== player.side) return false;
		// 慈母境的两名子女各有固定对象，其他途径习得【沉睡】时才按友军选取。
		return player._fhSleepTarget ? t._fhDisplayName === player._fhSleepTarget : !t.hasSkill("fh_boss_chenshui");
	});
}

function insertCimuPhase(player) {
	const phase = player.insertPhase();
	// 插入回合默认允许阵亡或离场者继续结算。只在开局前拦截，保留回合中阵亡时的收尾。
	phase.pushHandler("onPhase", (event, { state }) => {
		if (state === "begin" && event.step === 0 && !event.player.isIn()) {
			event.forceDie = false;
			event.includeOut = false;
		}
	});
}

export const realmSkills = {
	// ======================== 境域环境总览（仅挂于敌将，展示当前境域词缀与场景规则） ========================
	fh_realm_env: {
		charlotte: true,
		superCharlotte: true,
		unique: true,
	},

	// ======================== 高难与将灵威压通用压制技 ========================
	fh_diff_pressure: {
		charlotte: true,
		superCharlotte: true,
		forced: true,
		silent: true,
		direct: true,
		mod: {
			cardUsable(card, player, num) {
				if (card?.name !== "sha") return num;
				return num + (player._fhPressure?.extraSlash || 0);
			},
			maxHandcard(player, num) {
				return num + (player._fhPressure?.maxHandBonus || 0);
			},
		},
		trigger: { player: "phaseDrawBegin2" },
		filter(_e, player) {
			return (player._fhPressure?.turnDraw || 0) > 0;
		},
		async content(_e, trigger, player) {
			const add = player._fhPressure?.turnDraw || 0;
			if (add > 0) trigger.num += add;
		},
	},

	// ======================== 场景技：兵尽（>10轮每轮结束失1体力） ========================
	fh_bingjin: {
		charlotte: true,
		superCharlotte: true,
		forced: true,
		trigger: { player: "phaseEnd" },
		filter() {
			return game.roundNumber > BINGJIN_ROUND;
		},
		async content(_e, _t, player) {
			game.log(player, `触发场景技【兵尽】（第 ${game.roundNumber} 轮），失去 1 点体力`);
			await player.loseHp(1);
		},
	},

	// ======================== 副将技能（固定 AI 托管） ========================
	fh_dep_yicong: {
		forced: true,
		silent: true,
		direct: true,
		mod: {
			globalTo: (_from, to, dist) => (to.hp <= 2 ? dist + 1 : dist),
		},
		trigger: { player: "useCard" },
		filter(event, player) {
			if (event.card?.name !== "sha") return false;
			const phase = event.getParent("phaseUse", true);
			return phase?.player === player && player.getHistory("useCard", evt => evt.card.name === "sha" && evt.getParent("phaseUse", true) === phase)[0] === event;
		},
		async content(event, trigger, player) {
			player.logSkill("fh_dep_yicong", trigger.targets);
			trigger.baseDamage = (trigger.baseDamage ?? 1) + 1;
		},
	},
	fh_dep_hubao_sk: {
		forced: true,
		mod: { cardUsable: (card, _p, num) => (card?.name === "sha" ? num + 1 : num) },
		trigger: { global: "gameStart" },
		async content(_e, _t, player) {
			if (lib.card.qinggang) await player.equip(game.createCard("qinggang", "spade", 6));
			if (lib.card.chitu) await player.equip(game.createCard("chitu", "heart", 5));
		},
	},
	fh_dep_langqi_sk: {
		forced: true,
		trigger: { source: "damageSource" },
		filter: e => e.num > 0 && e.card?.name === "sha" && e.player?.isAlive(),
		async content(_e, trigger, player) {
			const c = pickSmartDiscardCard(trigger.player, "he");
			if (c) await trigger.player.discard({ cards: [c] });
			await player.draw(1);
		},
	},
	fh_dep_xianzhen_sk: {
		forced: true,
		priority: 1, // 有限次免费 -1
		usable: 1,
		trigger: { player: "damageBegin4" },
		filter: e => e.num > 0,
		async content(_e, trigger) {
			reduceDamage(trigger, 1);
		},
	},
	fh_dep_qingzhou_sk: {
		forced: true,
		trigger: { player: ["phaseDrawBegin2", "phaseJieshuBegin"] },
		async content(event, trigger, player) {
			if (event.triggername === "phaseDrawBegin2") {
				trigger.num++;
				return;
			}
			const hero = getBattleHero();
			if (hero?.isAlive() && hero !== player && player.countCards("h") > 2) {
				const c = pickOne(player.getCards("h"));
				if (c) await hero.gain({ cards: [c], source: player, animate: "giveAuto" });
			}
		},
	},
	fh_dep_wudang_sk: {
		forced: true,
		silent: true,
		direct: true,
		mod: { targetInRange: card => (card?.name === "sha" ? true : undefined) },
		trigger: { source: "damageSource" },
		filter: e => e.num > 0,
		async content(_e, _t, player) {
			if (Math.random() < 0.5) {
				player.logSkill("fh_dep_wudang_sk");
				await player.draw(1);
			}
		},
	},
	fh_dep_danyang_sk: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const t = pickSmartEnemyTarget(
				player,
				game.filterPlayer(p => p.side !== player.side && p.countCards("he") > 0)
			);
			if (t) {
				const c = pickSmartDiscardCard(t, "he");
				if (c) await t.discard({ cards: [c] });
			}
		},
	},
	fh_dep_yishi_sk: {
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter() {
			const hero = getBattleHero();
			return hero?.isAlive() && hero.isDamaged();
		},
		async content(event, trigger, player) {
			await getBattleHero().recover(1);
		},
	},
	fh_dep_junshi_sk: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter: () => getBattleHero()?.isAlive(),
		async content(event, trigger, player) {
			await getBattleHero().draw(1);
		},
	},
	fh_dep_xiandeng_sk: {
		forced: true,
		usable: 1,
		trigger: { player: "useCard" },
		filter: e => e.card?.name === "sha",
		async content(_e, trigger) {
			trigger.directHit ??= [];
			trigger.directHit.addArray(game.players);
		},
	},
	fh_dep_jiefan_sk: {
		forced: true,
		priority: -2, // 副将掉血分担排在免费限伤/减伤之后
		trigger: { global: "damageBegin4" },
		filter: (e, p) => e.player === getBattleHero() && e.num > 0 && p.hp > 1 && p.storage.fh_jf_r !== game.roundNumber,
		async content(_e, trigger, player) {
			player.storage.fh_jf_r = game.roundNumber;
			reduceDamage(trigger, 1);
			await player.loseHp(1);
			game.log(player, "【解烦卫】替主将分担了 1 点伤害");
		},
	},
	fh_dep_tengjia_sk: {
		forced: true,
		priority: 2, // damageBegin3 先于乘伤(-5)加火伤
		// 火伤增伤置入 damageBegin3（与本体 tengjia2 对齐），兼容复合属性
		trigger: { target: "useCardToBefore", player: "damageBegin3" },
		filter(event, _p, name) {
			if (name === "useCardToBefore") return ["nanman", "wanjian"].includes(event.card?.name) || (event.card?.name === "sha" && !hasDamageNature(event.card));
			return hasDamageNature(event, "fire");
		},
		async content(event, trigger) {
			if (event.triggername === "useCardToBefore") trigger.cancel();
			else trigger.num++;
		},
	},

	// ======================== 24 境域 & BOSS 专属技能 ========================
	// 1. 宦官境
	fh_boss_eunuch_immune: {
		forced: true,
		mod: { targetEnabled: card => (card?.name === "juedou" || card?.name === "lebu" ? false : undefined) },
	},
	fh_boss_zhangrang_limit: {
		forced: true,
		silent: true,
		direct: true,
		// 严格还原 BWIKI：敌对角色出牌阶段获得牌后手牌超过 10 张，或本回合对持有者造成伤害超过 5 点，不能再用牌指定目标（兼容【学习套】反向偷技）
		trigger: { global: ["damageEnd", "gainAfter", "phaseAfter"] },
		filter(event, player, name) {
			if (name === "phaseAfter") return (player.storage.fh_zr_dmg || 0) > 0;
			const cur = _status.currentPhase;
			if (!cur || !cur.isAlive() || cur === player || cur.side === player.side) return false;
			if (player.side === false) {
				const hero = getBattleHero();
				if (hero && cur !== hero) return false;
			}
			if (name === "gainAfter") {
				return event.player === cur && !cur.hasSkill("fh_zr_lock") && event.getParent("phaseUse", true)?.player === cur && cur.countCards("h") > 10;
			}
			return event.num > 0 && event.player === player && event.source === cur;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_zr_dmg = 0;
				return;
			}
			const cur = _status.currentPhase;
			if (!cur?.isAlive() || cur.side === player.side) return;
			if (event.triggername === "gainAfter") {
				if (cur.countCards("h") > 10 && !cur.hasSkill("fh_zr_lock")) {
					player.logSkill("fh_boss_zhangrang_limit", cur);
					cur.addTempSkill("fh_zr_lock", "phaseAfter");
					game.log(player, "触发【张让威权】，出牌阶段手牌超过 10 张，本回合不能再用牌！");
				}
			} else {
				player.storage.fh_zr_dmg = (player.storage.fh_zr_dmg || 0) + trigger.num;
				if (player.storage.fh_zr_dmg > 5 && !cur.hasSkill("fh_zr_lock")) {
					player.logSkill("fh_boss_zhangrang_limit", cur);
					cur.addTempSkill("fh_zr_lock", "phaseAfter");
					game.log(player, "触发【张让威权】，本回合伤害超限，限制用牌！");
				}
			}
		},
	},
	fh_zr_lock: {
		charlotte: true,
		mark: true,
		marktext: "诏限",
		intro: { name: "张让限制", content: "本回合不能再用牌指定目标" },
		mod: { cardEnabled: () => false },
	},
	fh_boss_zhangrang_rage: {
		forced: true,
		trigger: { player: "damageEnd", source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "damageEnd") return event.num > 0 && (player.storage.fh_zr_rage || 0) < 4;
			return event.num > 0 && (player.storage.fh_zr_rage || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageEnd") {
				player.storage.fh_zr_rage = Math.min(4, (player.storage.fh_zr_rage || 0) + 1);
			} else if (player.storage.fh_zr_rage > 0) {
				trigger.num += player.storage.fh_zr_rage;
				player.storage.fh_zr_rage = 0;
			}
		},
	},
	fh_boss_yingsi: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const isHardHigh = _status.fhRun?.difficulty === "hard" && (_status.fhRun?.floor || 1) >= 6;
			await player.draw(isHardHigh ? 6 : 4);
		},
	},

	// 2. 西园境 / 帝王境
	fh_boss_baquan: {
		forced: true,
		trigger: { global: "useCard" },
		filter(event, player) {
			if (event.player.side === player.side || event.card?.name !== "sha") return false;
			return event.player.getHistory("useCard", e => e.card?.name === "sha").length >= 3;
		},
		async content(_e, trigger, player) {
			game.log(player, "【霸权】触发，", trigger.player, "失去 1 点体力");
			await trigger.player.loseHp(1);
		},
	},
	fh_boss_fuchou: {
		forced: true,
		trigger: { global: "damageEnd", source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "damageEnd") return event.num > 0 && event.player.side === player.side && event.player.hasSkill("fh_boss_fuchou");
			return event.num > 0 && (player.storage.fh_fuchou || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageEnd") player.storage.fh_fuchou = Math.min(5, (player.storage.fh_fuchou || 0) + 1);
			else trigger.num += player.storage.fh_fuchou || 0;
		},
	},
	fh_boss_tianyou: {
		forced: true,
		trigger: { target: "useCardToBefore" },
		filter: (e, p) => e.player && e.player.side !== p.side,
		async content(_e, trigger, player) {
			const want = get.type(trigger.card, "trick");
			const res = await player.judge().forResult();
			if (res.card && get.type(res.card, "trick") !== want) {
				trigger.cancel();
				game.log(player, "【天佑】生效，", trigger.card, "无效！");
			}
		},
	},

	// 3. 黄巾境
	fh_boss_xingchou: {
		forced: true,
		trigger: { global: "dying", source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "dying") return event.player.side === player.side && event.player !== player;
			return (player.storage.fh_xingchou || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "dying") {
				player.storage.fh_xingchou = (player.storage.fh_xingchou || 0) + 1;
				game.log(player, "触发【兴仇】，本局伤害永久 +1（当前 +", player.storage.fh_xingchou, "）");
			} else {
				trigger.num += player.storage.fh_xingchou || 0;
			}
		},
	},
	fh_boss_huitu: {
		forced: true,
		trigger: { global: "dieAfter" },
		filter(event, player) {
			const floor = _status.fhRun?.floor || 1;
			return floor >= 3 && event.player !== player && event.player.side === player.side && !event.player._fhShibaRevived;
		},
		async content(_e, trigger, player) {
			const dead = trigger.player;
			dead._fhShibaRevived = true;
			dead.revive(4);
			dead.init("fh_npc_shiba");
			dead.side = player.side;
			dead.identity = "fan";
			dead.setIdentity("尸魃");
			dead._fhDisplayName = "黄天尸魃";
			dead._fhBattleEnv = player._fhBattleEnv || _status.fhBattleEnv || null;
			dead._fhEnvSkillIds = ["fh_boss_shiba_sk"];
			if (lib.skill?.fh_realm_env) dead.addSkill("fh_realm_env");
			cleanRevivedPlayerState(dead);
			await dead.draw(2);
			game.log(player, "发动【秽土】，将", dead, "复生为【黄天尸魃】！");
		},
	},
	fh_boss_shiba_sk: {
		forced: true,
		silent: true,
		direct: true,
		priority: 4, // 限伤至 1 优先于免费 -1 减伤
		mod: {
			maxHandcard: (player, num) => num + (player.storage.fh_shiba_maxh || 0),
		},
		// 使用 global: phaseAfter 确保任意角色回合结束后都能重置当回合受击状态；受伤后手牌上限永久 +1
		trigger: { player: ["damageEnd", "damageBegin4"], global: "phaseAfter" },
		filter(event, player, name) {
			if (name === "phaseAfter") return Boolean(player.storage.fh_shiba_hit);
			if (name === "damageBegin4") return player.storage.fh_shiba_hit && event.num > 1;
			return event.num > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_shiba_hit = false;
			} else if (event.triggername === "damageBegin4") {
				player.logSkill("fh_boss_shiba_sk");
				trigger.num = 1;
			} else {
				player.logSkill("fh_boss_shiba_sk");
				player.storage.fh_shiba_hit = true;
				player.storage.fh_shiba_maxh = (player.storage.fh_shiba_maxh || 0) + 1;
				await player.draw(1);
			}
		},
	},
	fh_boss_luocao: {
		forced: true,
		trigger: { target: "useCardToBefore" },
		filter: e => e.card?.name === "sha",
		async content(_e, trigger, player) {
			const res = await player.judge().forResult();
			if (res.color && res.color === get.color(trigger.card)) {
				trigger.cancel();
				game.log(player, "【落草】生效，同色【杀】无效！");
			}
		},
	},
	fh_boss_sanhe: {
		forced: true,
		trigger: { player: "damageEnd" },
		filter: e => e.num > 0,
		async content(_e, _t, player) {
			await player.draw(3);
		},
	},
	fh_boss_baodong: {
		trigger: { player: "phaseDrawEnd" },
		filter: (_e, p) => p.countCards("h", c => c.name === "sha") > 0,
		async content(_e, _t, player) {
			const target = pickOne(game.filterPlayer(p => p.side !== player.side && player.canUse("sha", p, false)));
			const sha = player.getCards("h", c => c.name === "sha")[0];
			if (target && sha) {
				await player.useCard({ card: sha, targets: [target] });
			}
		},
	},
	fh_boss_shouchong: {
		forced: true,
		usable: 1,
		trigger: { global: "damageBegin2" },
		filter: (e, p) => e.source && e.source.side === p.side && _status.currentPhase === e.source,
		async content(_e, trigger) {
			trigger.num++;
		},
	},

	// 4. 墨客境
	fh_boss_mobao: {
		forced: true,
		priority: 6, // 红牌免费免疫优先于普通减伤，黑牌加伤早于皓首(-2)与乘伤(-5)
		// 黑牌受伤增伤置入 damageBegin3，红牌免伤留 damageBegin4；自伤黑牌不重复叠加
		trigger: { source: "damageBegin2", player: ["damageBegin3", "damageBegin4"] },
		filter(e, p, name) {
			if (!e.card || e.num <= 0) return false;
			const color = get.color(e.card);
			if (name === "damageBegin4") return color === "red";
			if (name === "damageBegin3") return color === "black" && e.source !== p;
			return color === "black";
		},
		async content(event, trigger) {
			if (event.triggername === "damageBegin4") {
				trigger.cancel();
			} else {
				trigger.num++;
			}
		},
	},
	fh_boss_yuanbi: {
		forced: true,
		priority: 8, // 免费免伤最高优先级
		trigger: { player: "damageBegin4" },
		filter: e => e.source && e.source.getAttackRange() < 4,
		async content(_e, trigger, player) {
			trigger.cancel();
			game.log(player, "【远避】生效（攻击范围不足 4），伤害无效！");
		},
	},

	// 5. 音律境（嵇康和弦 + 明确 HUD 提示！）
	fh_boss_hexian: {
		forced: true,
		trigger: { global: ["phaseUseBegin", "useCardAfter"] },
		filter(event, player, name) {
			if (!event.player || event.player.side === player.side || _status.currentPhase !== event.player) return false;
			return name === "phaseUseBegin" || event.getParent("phaseUse", true)?.player === event.player;
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			const rollNext = () => {
				const t = pickOne(["basic", "trick", "equip"]);
				target.storage.fh_hexian_type = t;
				target.addTempSkill("fh_hexian_mark", "phaseUseAfter");
				target.markSkill("fh_hexian_mark");
				if (typeof _status.fhUpdateHud === "function") _status.fhUpdateHud();
				return t;
			};
			if (event.triggername === "phaseUseBegin") {
				const next = rollNext();
				game.log(player, "【和弦】为", target, `声明了牌类别：【${TYPE_LABEL[next]}】`);
			} else if (target.storage.fh_hexian_type) {
				const usedType = get.type(trigger.card, "trick");
				const want = target.storage.fh_hexian_type;
				if (usedType !== want) {
					game.log(player, "【和弦】断音！", target, "使用了非声明类别牌，结束出牌阶段！");
					target.storage.fh_hexian_type = null;
					target.removeSkill("fh_hexian_mark");
					target.unmarkSkill("fh_hexian_mark");
					const phaseUse = trigger.getParent("phaseUse");
					if (phaseUse) phaseUse.skipped = true;
					if (typeof _status.fhUpdateHud === "function") _status.fhUpdateHud();
				} else {
					const next = rollNext();
					game.log(player, "【和弦】续奏，下张声明：【", TYPE_LABEL[next], "】");
				}
			}
		},
	},
	fh_hexian_mark: {
		charlotte: true,
		mark: true,
		marktext: "弦",
		intro: {
			name: "嵇康·和弦声明",
			content(storage, player) {
				const map = { basic: "基本牌（本）", trick: "锦囊牌（囊）", equip: "装备牌（备）" };
				return `当前必须使用：${map[player.storage.fh_hexian_type] || "任意"}，否则结算后强行结束出牌阶段！`;
			},
			markcount(_s, player) {
				return TYPE_LABEL[player.storage.fh_hexian_type] || "弦";
			},
		},
	},
	fh_boss_mingxiang: {
		forced: true,
		trigger: { global: "phaseEnd" },
		filter: (_e, p) => p.isDamaged(),
		async content(_e, _t, player) {
			await player.recover(player.maxHp - player.hp);
		},
	},
	fh_boss_drum: {
		forced: true,
		trigger: { player: "phaseJieshuBegin", source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "damageBegin2") return event.num > 0 && event.getParent("phaseUse", true)?.player === player;
			return Boolean(resolvePrimaryOpponent(player));
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageBegin2") {
				trigger.num++;
			} else {
				const opp = resolvePrimaryOpponent(player);
				if (opp) {
					const cardName = Math.random() < 0.5 ? "nanman" : "wanjian";
					await player.useCard({ card: { name: cardName, isCard: true }, targets: [opp] });
				}
			}
		},
	},
	fh_boss_drum_left: {
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseJieshuBegin"], source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "damageBegin2") return event.num > 0 && event.getParent("phaseUse", true)?.player === player;
			return Boolean(resolvePrimaryOpponent(player));
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageBegin2") {
				trigger.num++;
			} else {
				const opp = resolvePrimaryOpponent(player);
				if (opp) {
					const cardName = event.triggername === "phaseZhunbeiBegin" ? "wanjian" : "nanman";
					await player.useCard({ card: { name: cardName, isCard: true }, targets: [opp] });
				}
			}
		},
	},
	fh_boss_drum_right: {
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseJieshuBegin"], source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "damageBegin2") return event.num > 0 && event.getParent("phaseUse", true)?.player === player;
			return Boolean(resolvePrimaryOpponent(player));
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageBegin2") {
				trigger.num++;
			} else {
				const opp = resolvePrimaryOpponent(player);
				if (opp) {
					const cardName = event.triggername === "phaseZhunbeiBegin" ? "nanman" : "wanjian";
					await player.useCard({ card: { name: cardName, isCard: true }, targets: [opp] });
				}
			}
		},
	},

	// 6. 南蛮境
	fh_boss_manchuang: {
		forced: true,
		trigger: { global: ["damageEnd", "phaseJieshuBegin"] },
		filter(event, player, name) {
			if (name === "damageEnd") return event.num > 0 && event.card?.name === "nanman" && event.player?.isAlive() && event.player.side !== player.side;
			return event.player?.isAlive() && event.player.side !== player.side && (event.player.storage.fh_manchuang || 0) >= 7;
		},
		async content(event, trigger) {
			if (event.triggername === "damageEnd") {
				const cnt = (trigger.player.storage.fh_manchuang || 0) + 1;
				trigger.player.storage.fh_manchuang = cnt;
				trigger.player.storage.fh_manchuang_tag = cnt;
				trigger.player.addSkill("fh_manchuang_tag");
				trigger.player.markSkill("fh_manchuang_tag");
			} else {
				game.log(trigger.player, "【蛮创】标记达到 7 个，立即阵亡！");
				await trigger.player.die();
			}
		},
	},
	fh_manchuang_tag: {
		charlotte: true,
		mark: true,
		marktext: "蛮",
		intro: {
			name: "蛮创",
			content: (_s, p) => `当前拥有 ${p.storage.fh_manchuang || 0} 个【蛮创】标记（达到 7 个时回合结束立即阵亡）`,
			markcount: (_s, p) => p.storage.fh_manchuang || 0,
		},
	},
	fh_boss_manxi: {
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => (e.player?.storage?.fh_manchuang || 0) > 0,
		async content(_e, trigger) {
			trigger.num += trigger.player.storage.fh_manchuang || 0;
		},
	},

	// 7. 上将境
	fh_boss_mazhan: {
		forced: true,
		priority: 8,
		trigger: { player: "damageBegin4" },
		filter(event) {
			if (!event.source) return false;
			return !event.source.countCards("e", c => ["equip3", "equip4", "equip6"].includes(get.subtype(c)));
		},
		async content(_e, trigger, player) {
			trigger.cancel();
			game.log(player, "【马战】生效（伤害来源未装备坐骑），伤害无效！");
		},
	},
	fh_boss_wumeng: {
		forced: true,
		usable: 1,
		trigger: { global: "loseAfter" },
		filter: (e, p) => e.player?.isAlive() && e.player.side !== p.side && _status.currentPhase !== e.player && e.player.hp > 1 && e.cards?.length > 0,
		async content(_e, trigger, player) {
			await trigger.player.damage({ num: 1, source: player });
		},
	},
	fh_boss_yuma: {
		forced: true,
		trigger: { global: "useCard" },
		filter: e => e.card && ["equip3", "equip4", "equip6"].includes(get.subtype(e.card)),
		async content(_e, _t, player) {
			const noHorse = game.filterPlayer(p => p.side !== player.side && !p.countCards("e", c => ["equip3", "equip4", "equip6"].includes(get.subtype(c))));
			if (noHorse.length) await noHorse[0].damage({ num: 2, source: player });
			else await player.draw(2);
		},
	},
	fh_boss_jingjue: {
		forced: true,
		trigger: { player: "loseAfter" },
		filter: (e, p) => _status.currentPhase !== p && e.hs?.length > 0,
		async content(_e, _t, player) {
			const t = pickSmartEnemyTarget(player);
			if (t) await t.damage({ num: 1, source: player });
		},
	},

	// 8. 奇人境 / 神医境 / 逐鹿境
	fh_boss_tiebi: {
		forced: true,
		trigger: { target: "useCardToBefore" },
		filter: e => e.card && get.color(e.card) !== "none" && (e.card.name === "sha" || get.tag(e.card, "damage")),
		async content(_e, trigger, player) {
			trigger.cancel();
			game.log(player, "【铁壁】生效，有色伤害牌无效！");
		},
	},
	fh_boss_xianti: {
		forced: true,
		priority: 8,
		trigger: { player: ["damageBegin4", "loseAfter"] },
		filter(event, player, name) {
			if (name === "damageBegin4") return true;
			return player.countCards("h") === 0 && event.hs?.length > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageBegin4") trigger.cancel();
			else if (player.hp > 0) await player.loseHp(player.hp);
		},
	},
	fh_boss_bihu: {
		forced: true,
		silent: true,
		direct: true,
		trigger: { target: "useCardToBefore", player: "gainAfter", global: "phaseAfter" },
		filter(event, player, name) {
			if (name === "phaseAfter") return Boolean(player.storage.fh_bihu_gained);
			if (name === "gainAfter") return !player.storage.fh_bihu_gained;
			return !player.storage.fh_bihu_gained && (event.card?.name === "sha" || (get.tag(event.card, "damage") && !["shuiyanqijunx", "luojing"].includes(event.card?.name)));
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") player.storage.fh_bihu_gained = false;
			else if (event.triggername === "gainAfter") player.storage.fh_bihu_gained = true;
			else {
				player.logSkill("fh_boss_bihu");
				trigger.cancel();
				game.log(player, "【闭户】生效（本回合未获得牌），此牌无效！");
			}
		},
	},
	fh_boss_taiping: {
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			await player.draw(2);
			if (player.isDamaged()) await player.recover(1);
		},
	},

	// 9. 眷侣境
	fh_boss_jiban: {
		forced: true,
		trigger: { player: "damageEnd", source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "damageEnd") return event.num > 0 && event.source && event.source !== player && event.source.isAlive();
			return event.num > 0 && (event.player?.storage?.fh_jiban_mark || 0) > 0;
		},
		async content(event, trigger) {
			if (event.triggername === "damageEnd") {
				const cnt = (trigger.source.storage.fh_jiban_mark || 0) + 1;
				trigger.source.storage.fh_jiban_mark = cnt;
				trigger.source.storage.fh_jiban_tag = cnt;
				trigger.source.addSkill("fh_jiban_tag");
				trigger.source.markSkill("fh_jiban_tag");
			} else {
				trigger.num += trigger.player.storage.fh_jiban_mark || 0;
			}
		},
	},
	fh_jiban_tag: {
		charlotte: true,
		mark: true,
		marktext: "绊",
		intro: {
			name: "羁绊",
			content: (_s, p) => `当前拥有 ${p.storage.fh_jiban_mark || 0} 个【羁绊】标记，受到拥有【羁绊】角色的伤害 +${p.storage.fh_jiban_mark || 0}`,
			markcount: (_s, p) => p.storage.fh_jiban_mark || 0,
		},
	},
	fh_boss_chuchu: {
		forced: true,
		usable: 3,
		trigger: { player: "damageBegin4" },
		filter: (e, p) => e.source && e.source !== p && e.source.isAlive() && e.num > 0,
		async content(_e, trigger, player) {
			if (trigger.source.isAlive() && trigger.source.countCards("he") > 0) {
				await trigger.source.chooseToDiscard({ position: "he", forced: true });
			}
			if (trigger.num > 1 && Math.random() < 0.5) {
				trigger.cancel();
				game.log(player, "触发【楚楚】，令本次大于 1 点的伤害无效！");
			}
		},
	},

	// 10. 皇后境
	fh_boss_zunhou: {
		charlotte: true,
		superCharlotte: true, // BWIKI 原文：尊后不可被残暴封技
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const others = game.filterPlayer(p => p !== player);
			if (!others.length) return;
			const best = others.sort((a, b) => b.countCards("h") - a.countCards("h"))[0];
			const needDraw = Math.min(5, Math.max(0, best.countCards("h") - player.countCards("h")));
			if (needDraw > 0) await player.draw(needDraw);
			const bestHp = Math.max(...others.map(p => p.hp));
			const needHp = Math.min(player.maxHp - player.hp, Math.max(0, bestHp - player.hp));
			if (needHp > 0) await player.recover(Math.min(3, needHp));
			// 同步装备区数量至全场最多者（每回合至多补 2 件安全装备）
			const maxEq = Math.max(...others.map(p => p.countCards("e")));
			let needEq = Math.min(2, Math.max(0, maxEq - player.countCards("e")));
			const eqPool = [
				["equip1", "qinggang", "spade", 6],
				["equip2", "bagua", "spade", 2],
				["equip3", "jueying", "spade", 5],
				["equip4", "chitu", "heart", 5],
			];
			for (const [sub, name, suit, num] of eqPool) {
				if (needEq <= 0 || !player.isAlive()) break;
				if (!lib.card?.[name] || player.countCards("e", c => get.subtype(c) === sub) > 0) continue;
				await player.equip(game.createCard(name, suit, num));
				needEq--;
			}
		},
	},
	fh_boss_shibi: {
		forced: true,
		usable: 1,
		trigger: { player: "gainAfter" },
		filter: (_e, p) => _status.currentPhase !== p,
		async content(_e, _t, player) {
			for (const a of game.filterPlayer(p => p.side === player.side && p.isDamaged())) {
				await a.recover(1);
			}
		},
	},
	fh_boss_nongquan: {
		forced: true,
		trigger: { player: "damageEnd" },
		filter: e => e.num > 0,
		async content(_e, _t, player) {
			const enemies = game.filterPlayer(p => p.side !== player.side);
			if (!enemies.length) return;
			const minHp = Math.min(...enemies.map(p => p.hp));
			const lowest = enemies.filter(p => p.hp === minHp);
			if (lowest.length === 1) {
				const t = lowest[0];
				const hs = t.getCards("h");
				if (hs.length) await t.discard({ cards: hs.slice(0, Math.min(2, hs.length)) });
				if (t.isAlive()) await t.damage({ num: 2, source: player });
			}
		},
	},

	// 11. 说客境
	fh_boss_lixun: {
		forced: true,
		trigger: { player: ["damageBegin4", "phaseUseBegin"] },
		filter(event, player, name) {
			if (name === "damageBegin4") return _status.currentPhase !== player && event.num > 0;
			return (player.storage.fh_zhu || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageBegin4") {
				player.storage.fh_zhu = (player.storage.fh_zhu || 0) + trigger.num;
				trigger.cancel();
			} else {
				const zhu = player.storage.fh_zhu || 0;
				player.storage.fh_zhu = 0;
				const res = await player.judge().forResult();
				if (res.number < zhu) {
					if (player.countCards("h") >= zhu) await player.discard({ cards: player.getCards("h").slice(0, zhu) });
					else await player.loseHp(zhu);
				}
			}
		},
	},
	fh_boss_kuizhu: {
		forced: true,
		trigger: { player: "phaseUseEnd" },
		async content(_e, _t, player) {
			const top = game.filterPlayer().sort((a, b) => b.hp - a.hp)[0];
			if (!top) return;
			const targetHand = Math.min(5, Math.max(0, top.hp));
			const need = Math.min(5, Math.max(0, targetHand - player.countCards("h")));
			if (need > 0) await player.draw(need);
			// BWIKI 原文后半段：若体力最高者为敌方，可弃置 1~5 张手牌换取李肃等量手牌；超 1 张时李肃失 1 珠或打 1 伤
			if (top !== player && top.side !== player.side && top.isAlive() && player.isAlive() && top.countCards("h") > 0 && player.countCards("h") > 0) {
				const maxSwap = Math.min(5, top.countCards("h"), player.countCards("h"));
				const res = await top
					.chooseCard({
						position: "h",
						selectCard: [1, maxSwap],
						prompt: `【馈珠】是否弃置 1–${maxSwap} 张手牌，从${get.translation(player)}处换取等量手牌？（超过 1 张将令其失 1 珠或对你造成 1 伤）`,
					})
					.forResult();
				if (res?.bool && res.cards?.length) {
					const cnt = res.cards.length;
					await top.discard({ cards: res.cards });
					if (player.isAlive() && top.isAlive() && player.countCards("h") > 0) {
						const take = player.getCards("h").slice(0, Math.min(cnt, player.countCards("h")));
						await top.gain({ cards: take, source: player, animate: "gain2" });
					}
					if (cnt > 1 && player.isAlive()) {
						if ((player.storage.fh_zhu || 0) > 0) {
							player.storage.fh_zhu--;
							game.log(player, "【馈珠】减少 1 枚「珠」（剩余 ", player.storage.fh_zhu, "）");
						} else if (top.isAlive()) {
							await top.damage({ num: 1, source: player });
						}
					}
				}
			}
		},
	},
	fh_boss_nizhuan: {
		forced: true,
		silent: true,
		direct: true,
		trigger: { global: "gameStart", target: "useCardToBefore" },
		filter(event, player, name) {
			if (name === "gameStart") return true;
			const suit = event.card ? get.suit(event.card) : "none";
			return event.player !== player && suit !== "none" && player.storage.fh_nz_suit && suit !== player.storage.fh_nz_suit;
		},
		async content(event, trigger, player) {
			if (event.triggername === "gameStart") {
				player.storage.fh_nz_suit = pickOne(["spade", "heart", "club", "diamond"]);
				return;
			}
			const suit = get.suit(trigger.card);
			if (player.storage.fh_nz_suit && suit !== player.storage.fh_nz_suit) {
				player.logSkill("fh_boss_nizhuan");
				player.storage.fh_nz_suit = suit;
				trigger.cancel();
				game.log(player, "【逆转】生效，此牌无效并切换花色！");
			}
		},
	},

	// 12. 皓首境
	fh_boss_haoshou: {
		forced: true,
		priority: -2,
		trigger: { source: "damageBegin3" },
		filter: e => e.num > 1,
		async content(_e, trigger) {
			trigger.num = Math.max(1, trigger.num - (game.roundNumber || 1));
		},
	},
	fh_boss_yizhuang: {
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => e.card && (e.card.name === "sha" || get.tag(e.card, "damage")) && get.number(e.card) > 0,
		async content(_e, trigger) {
			trigger.num += Math.min(13, get.number(trigger.card));
		},
	},

	// 13. 精兵境
	fh_boss_junbei: {
		forced: true,
		trigger: { global: "phaseBegin" },
		filter: (e, p) => e.player.side === p.side && e.player !== p,
		async content(_e, _t, player) {
			const x = game.countPlayer(p => p.side === player.side);
			if (player.countCards("he") >= x) await player.discard({ cards: player.getCards("he").slice(0, x) });
			else await player.loseHp(1);
		},
	},
	fh_boss_bingying: {
		forced: true,
		silent: true,
		direct: true,
		trigger: { player: ["useCardAfter", "phaseEnd", "phaseUseBegin"] },
		filter(event, player, name) {
			if (name === "phaseUseBegin") return Boolean(player.storage.fh_by_last || player.storage.fh_by_mark);
			if (name === "useCardAfter") return event.getParent("phaseUse", true)?.player === player;
			return (player.storage.fh_by_mark || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseUseBegin") {
				player.storage.fh_by_last = null;
				player.storage.fh_by_mark = 0;
			} else if (event.triggername === "useCardAfter") {
				const t = get.type(trigger.card, "trick");
				if (player.storage.fh_by_last && player.storage.fh_by_last === t) {
					player.logSkill("fh_boss_bingying");
					const pu = trigger.getParent("phaseUse");
					if (pu) pu.skipped = true;
				} else {
					player.storage.fh_by_mark = (player.storage.fh_by_mark || 0) + 1;
				}
				player.storage.fh_by_last = t;
			} else if (event.triggername === "phaseEnd" && (player.storage.fh_by_mark || 0) > 0) {
				const m = player.storage.fh_by_mark;
				player.storage.fh_by_mark = 0;
				const t = pickSmartEnemyTarget(player);
				if (t) {
					player.logSkill("fh_boss_bingying", t);
					await t.damage({ num: m, source: player });
				}
			}
		},
	},
	fh_boss_yulin: {
		forced: true,
		usable: 1,
		trigger: { target: "useCardToBefore" },
		filter: (e, p) => e.player.side !== p.side,
		async content(_e, trigger) {
			trigger.cancel();
		},
	},

	// 14. 刺客境
	fh_boss_huixin: {
		forced: true,
		priority: -5, // 增伤后翻倍
		trigger: { source: "damageBegin3" },
		filter: e => e.num > 0,
		async content(_e, trigger) {
			trigger.num *= 2;
		},
	},
	fh_boss_yincang: {
		forced: true,
		trigger: { target: "useCardToBefore" },
		filter: e => e.card?.name === "sha" && !hasDamageNature(e.card),
		async content(_e, trigger) {
			trigger.cancel();
		},
	},
	fh_boss_duandao: {
		forced: true,
		trigger: { global: "phaseJieshuBegin" },
		filter: (e, p) => e.player?.isAlive() && e.player.side !== p.side && e.player.getHistory("useCard", u => u.card?.name === "sha").length >= 2,
		async content(_e, trigger, player) {
			await trigger.player.damage({ num: 2, source: player });
		},
	},

	// 15. 丹青境
	fh_boss_linmo: {
		trigger: { target: "useCardToTargeted" },
		// 禁止对【临摹】自身回敬的牌再次触发，防止双临摹乒乓死循环
		filter: (e, p) => e.targets?.length === 1 && e.card?.name !== "wuxie" && (e.card?.name === "sha" || get.type(e.card) === "trick") && e.getParent?.("useCard")?.skill !== "fh_boss_linmo" && p.isAlive() && p.countCards("h") > 0 && e.player && e.player !== p && e.player.side !== p.side && e.player.isAlive(),
		async content(_e, trigger, player) {
			const cName = trigger.card?.name;
			// 仅临摹对敌方有明确收益的攻击/拆控牌，避免白丢关键保命牌
			if (!["sha", "juedou", "huogong", "guohe", "shunshou"].includes(cName)) return;
			const allowEssential = (trigger.player.hp || 0) + (trigger.player.hujia || 0) <= 2;
			const c = pickLeastValuableCard(player, "h", { allowEssential });
			if (!c) return;
			await player.discard({ cards: [c] });
			if (player.isAlive() && trigger.player.isAlive() && player.canUse(cName, trigger.player, false)) {
				await player.useCard({ card: { name: cName, isCard: true }, targets: [trigger.player], skill: "fh_boss_linmo" });
			}
		},
	},

	// 16. 枪王境
	fh_boss_tongxin: {
		trigger: { global: "damageBegin2" },
		filter: (e, p) => e.num > 0 && e.source && e.source !== p && e.source.side === p.side && e.source.hasSkill("fh_boss_tongxin") && e.player && e.player.side !== p.side && !e.player.hasSkill("fh_boss_tongxin") && p.countCards("h") > 0,
		async content(_e, trigger, player) {
			const lethal = trigger.player === getBattleHero() && (trigger.player.hp || 0) + (trigger.player.hujia || 0) <= (trigger.num || 1) + 2;
			const c = pickLeastValuableCard(player, "h", { allowEssential: lethal });
			if (c) {
				await player.discard({ cards: [c] });
				trigger.num += 2;
				game.log(player, "触发【同心】，令此次伤害 +2！");
			}
		},
	},
	fh_boss_zhanfan: {
		forced: true,
		trigger: { player: "damageEnd" },
		filter: (e, p) => e.source && e.source !== p && e.source.isAlive() && !e.source.getEquip(2) && e.num > 0,
		async content(_e, trigger) {
			await trigger.source.loseHp(Math.min(trigger.num, 3));
		},
	},

	// 17. 慈母境
	fh_boss_chenshui: {
		forced: true,
		priority: 10,
		trigger: { player: "phaseUseBefore" },
		filter: (_e, p) => !!getSleepTarget(p),
		async content(_e, trigger, player) {
			const mom = getSleepTarget(player);
			if (!mom) return;
			trigger.cancel();
			insertCimuPhase(mom);
		},
	},
	fh_boss_suxing: {
		forced: true,
		marktext: "醒",
		intro: { content: "已苏醒，造成的伤害增加当前游戏轮数。" },
		trigger: { global: "dieAfter", source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "dieAfter") return !_status.fhBattleEnded && !event.reserveOut && !player.storage.fh_sx_awake && event.player !== player;
			return !!player.storage.fh_sx_awake;
		},
		async content(event, trigger, player) {
			if (event.triggername === "dieAfter") {
				player.storage.fh_sx_awake = true;
				player.removeSkill("fh_boss_chenshui");
				player.markSkill("fh_boss_suxing");
				// 停止继续出牌并越过剩余阶段，保留 phaseEnd / phaseAfter 的清理与【连破】。
				const phase = trigger.getParent("phase", true);
				if (phase) {
					const phaseUse = trigger.getParent("phaseUse", true);
					if (phaseUse) phaseUse.skipped = true;
					phase.phaseList ??= [];
					phase.num = phase.phaseList.length;
				}
				insertCimuPhase(player);
			} else {
				trigger.num += game.roundNumber;
			}
		},
	},
	fh_boss_cimu: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter: (_e, p) => p.countCards("h") > 0,
		async content(_e, _t, player) {
			const c = player.getCards("h").sort((a, b) => get.number(b) - get.number(a))[0];
			const allies = game.filterPlayer(t => t !== player && t.side === player.side && t.isAlive());
			allies.sort((a, b) => Number(Boolean(b._fhIsBoss)) - Number(Boolean(a._fhIsBoss)) || b.hp - a.hp);
			const ally = allies[0];
			if (c && ally) {
				await ally.gain({ cards: [c], source: player, animate: "giveAuto" });
				await ally.draw(Math.min(3, Math.ceil(get.number(c) / 4)));
			}
		},
	},

	// 18. 乱武境
	fh_boss_shenkai: {
		forced: true,
		trigger: { player: "damageEnd" },
		filter: e => e.num > 0,
		async content(_e, trigger, player) {
			// BWIKI 虎牢神吕布：每受 1 点伤害来源弃 2 牌（单次最多 4 牌），自身摸 1 牌并获 1~2 张【杀】
			const discardNum = Math.min(4, Math.max(2, trigger.num * 2));
			if (trigger.source && trigger.source !== player && trigger.source.isAlive() && trigger.source.countCards("he") > 0) {
				await trigger.source.chooseToDiscard({ position: "he", selectCard: Math.min(discardNum, trigger.source.countCards("he")), forced: true });
			}
			if (!player.isAlive()) return;
			await player.draw(1);
			const shas = [];
			const wantSha = Math.min(2, trigger.num >= 2 ? 2 : 1);
			for (let i = 0; i < wantSha; i++) {
				const found = typeof get.cardPile === "function" ? get.cardPile(c => c.name === "sha" && !shas.includes(c)) : null;
				shas.push(found || game.createCard("sha", pickOne(["spade", "heart", "club", "diamond"]), randInt(5, 11)));
			}
			if (shas.length && player.isAlive()) {
				await player.gain({ cards: shas, animate: "gain2" });
			}
		},
	},
	fh_boss_shenji: {
		forced: true,
		mod: {
			cardUsable: (card, _p, num) => (card?.name === "sha" ? num + 2 : num),
			selectTarget(card, _p, range) {
				if (card?.name === "sha" && range[1] !== -1) range[1] += 2;
			},
		},
	},
	fh_boss_ding: {
		forced: true,
		silent: true,
		direct: true,
		trigger: { target: "useCardToBefore", player: "damageEnd", global: "phaseAfter" },
		filter(event, player, name) {
			if (name === "phaseAfter") return Boolean(player.storage.fh_ding_hurt);
			if (name === "damageEnd") return event.num > 0 && !player.storage.fh_ding_hurt;
			return !player.storage.fh_ding_hurt && event.player !== player;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") player.storage.fh_ding_hurt = false;
			else if (event.triggername === "damageEnd") player.storage.fh_ding_hurt = true;
			else {
				player.logSkill("fh_boss_ding");
				trigger.cancel();
			}
		},
	},
	fh_boss_luanwu_wansha: {
		forced: true,
		trigger: { global: "dying" },
		filter: (e, p) => _status.currentPhase === p && e.player.countCards("h") > 0,
		async content(_e, trigger, player) {
			const c = pickOne(trigger.player.getCards("h"));
			if (c) await player.gain({ cards: [c], source: trigger.player, animate: "gain2" });
		},
	},
	fh_boss_luanwu_sk: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter: (_e, player) => Boolean(resolvePrimaryOpponent(player)),
		async content(_e, _t, player) {
			const opp = resolvePrimaryOpponent(player);
			if (!opp) return;
			const res = await opp
				.chooseCard({
					position: "h",
					filterCard: c => c.name === "sha",
					prompt: `【乱武】弃置 1 张【杀】令 ${get.translation(player)} 失 1 体力，否则你失 1 体力`,
				})
				.forResult();
			if (res?.bool && res.cards?.length) {
				await opp.discard({ cards: res.cards });
				await player.loseHp(1);
			} else {
				await opp.loseHp(1);
			}
		},
	},
	fh_boss_luanwu_weimu: {
		forced: true,
		trigger: { target: "useCardToBefore" },
		filter: e => e.card && get.color(e.card) === "black" && (get.type(e.card) === "trick" || get.type(e.card) === "basic"),
		async content(_e, trigger, player) {
			if (get.type(trigger.card) === "trick") trigger.cancel();
			else if (get.type(trigger.card) === "basic") await player.draw(1);
		},
	},
	fh_boss_zhengtuo: {
		forced: true,
		priority: 8,
		// BWIKI 原文：未横置免疫伤害；被横置时失去 1 点体力
		trigger: { player: ["damageBegin4", "linkAfter"] },
		filter(_e, p, name) {
			if (name === "linkAfter") return p.isLinked() && p.isAlive();
			return !p.isLinked();
		},
		async content(event, trigger, player) {
			if (event.triggername === "linkAfter") {
				game.log(player, "被横置触发【挣脱】，失去 1 点体力！");
				await player.loseHp(1);
			} else {
				trigger.cancel();
				game.log(player, "【挣脱】生效（未横置），免疫伤害！");
			}
		},
	},

	// 19. 谋定境
	fh_boss_yinmi: {
		forced: true,
		priority: 8,
		trigger: { player: ["damageBegin4", "damageEnd"] },
		filter(event, player, name) {
			if (name === "damageBegin4") return !isLinkedDamage(event);
			return event.num > 0 && isLinkedDamage(event) && player.isAlive();
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageBegin4") trigger.cancel();
			else if (player.isAlive()) await player.loseHp(1);
		},
	},

	// 20. 仁义境 / 残暴境
	fh_boss_yinhu: {
		forced: true,
		priority: 8,
		trigger: { player: "damageBegin4" },
		filter: (e, p) => e.source && e.source.countCards("h") > p.countCards("h"),
		async content(_e, trigger, player) {
			trigger.cancel();
			game.log(player, "【荫护】生效（来源手牌多于其），伤害无效！");
		},
	},
	fh_boss_zhanyong: {
		forced: true,
		silent: true,
		direct: true,
		trigger: { player: ["useCard", "phaseAfter"], source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "phaseAfter") return (player.storage.fh_zy_cnt || 0) > 0;
			if (name === "useCard") return event.card?.name === "sha";
			return event.num > 0 && event.card?.name === "sha" && (player.storage.fh_zy_cnt || 0) > 1;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") player.storage.fh_zy_cnt = 0;
			else if (event.triggername === "useCard") player.storage.fh_zy_cnt = (player.storage.fh_zy_cnt || 0) + 1;
			else {
				player.logSkill("fh_boss_zhanyong", trigger.player);
				trigger.num += Math.max(0, (player.storage.fh_zy_cnt || 1) - 1);
			}
		},
	},
	fh_boss_taoqian: {
		forced: true,
		trigger: { global: "dying" },
		filter: (e, p) => e.player !== p && _status.currentPhase !== p && p.maxHp > 1 && !p.storage.fh_tq_done,
		async content(_e, _t, player) {
			player.storage.fh_tq_done = true;
			// 安全上限 14 张避免单次把 160 张公共牌堆直接洗空，同时保留强压迫感
			const lost = Math.min(14, player.maxHp - 1);
			await player.loseMaxHp(lost);
			if (player.isAlive()) await player.draw(lost);
		},
	},
	fh_boss_lingruo: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const t = pickSmartEnemyTarget(
				player,
				game.filterPlayer(p => p.side !== player.side && p.hp < player.hp)
			);
			if (t) await t.damage({ num: 2, source: player });
		},
	},
	fh_boss_canbao_a: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter: (_e, p) => p.hp > 1 && game.hasPlayer(t => t.side !== p.side && t.isAlive()),
		async content(_e, _t, player) {
			const enemies = game.filterPlayer(t => t.side !== player.side && t.isAlive());
			const hero = getBattleHero();
			enemies.sort((a, b) => Number(b === hero) - Number(a === hero) || a.hp - b.hp);
			const targets = enemies.slice(0, 2);
			if (!targets.length) return;
			for (const t of targets) {
				if (t.isAlive()) await t.damage({ num: 1, source: player });
			}
			if (player.isAlive()) {
				await player.draw(targets.length);
				await player.loseHp(1);
			}
		},
	},

	// ======================== 24 境专属魔改 NPC / 随从 / 小 BOSS 技能（同步 BWIKI《百科全书》） ========================
	// 宦官境 · 侯览：受伤封锁伤害来源至多 2 张手牌
	fh_seal_hand_lock: {
		charlotte: true,
		mark: true,
		marktext: "封牌",
		intro: {
			name: "侯览·封诏",
			content: (_s, p) => `本回合有 ${(p.storage.fh_sealed_cards || []).filter(c => p.getCards("h").includes(c)).length} 张手牌被封锁，不能使用或打出`,
		},
		onremove(player) {
			delete player.storage.fh_sealed_cards;
		},
		mod: {
			cardEnabled(card, player) {
				if (player.storage.fh_sealed_cards?.includes(card)) return false;
			},
			cardRespondable(card, player) {
				if (player.storage.fh_sealed_cards?.includes(card)) return false;
			},
		},
	},
	fh_npc_houlan_sk: {
		forced: true,
		usable: 2,
		trigger: { player: "damageEnd" },
		filter: (e, p) => e.num > 0 && e.source && e.source !== p && e.source.isAlive() && e.source.countCards("h") > 0,
		async content(_e, trigger, player) {
			const src = trigger.source;
			const existing = new Set(src.storage.fh_sealed_cards || []);
			const avail = src.getCards("h").filter(c => !existing.has(c));
			if (!avail.length) return;
			const pickCnt = Math.min(2, avail.length);
			const sealed = [];
			for (let i = 0; i < pickCnt; i++) {
				const c = pickOne(avail.filter(x => !sealed.includes(x)));
				if (c) sealed.push(c);
			}
			src.storage.fh_sealed_cards = [...existing, ...sealed];
			src.addTempSkill("fh_seal_hand_lock", "phaseAfter");
			src.markSkill("fh_seal_hand_lock");
			game.log(player, "触发【封诏】，封锁了", src, `的 ${sealed.length} 张手牌直至本回合结束！`);
		},
	},
	// 宦官境 · 程旷：每回合限 1 次，受伤后令伤害来源弃置全部手牌
	fh_npc_chengkuang_sk: {
		forced: true,
		usable: 1,
		trigger: { player: "damageEnd" },
		filter: (e, p) => e.num > 0 && e.source && e.source !== p && e.source.isAlive() && e.source.countCards("h") > 0,
		async content(_e, trigger, player) {
			const hs = trigger.source.getCards("h");
			if (!hs.length) return;
			game.log(player, "触发【抄家】，令", trigger.source, `弃置全部 ${hs.length} 张手牌！`);
			await trigger.source.discard({ cards: hs });
		},
	},
	// 宦官境 · 郭胜：用黑牌弃敌 1 牌，敌用黑牌摸 1 牌（仅挂 global:useCard 防自己用牌双重触发）
	fh_npc_guosheng_sk: {
		forced: true,
		trigger: { global: "useCard" },
		filter(event, player) {
			if (!event.card || get.color(event.card) !== "black" || !event.player) return false;
			if (event.player === player) {
				return game.hasPlayer(t => t.side !== player.side && t.countCards("he") > 0);
			}
			return event.player.side !== player.side;
		},
		async content(_e, trigger, player) {
			if (trigger.player === player) {
				const t = pickSmartEnemyTarget(
					player,
					game.filterPlayer(p => p.side !== player.side && p.countCards("he") > 0)
				);
				if (t) {
					const c = pickSmartDiscardCard(t, "he");
					if (c) await t.discard({ cards: [c] });
				}
			} else {
				await player.draw(1);
			}
		},
	},
	// 宦官境 · 赵忠：敌方回合首张牌弃全部同花色手牌；受伤反伤（失 1 体力）
	fh_npc_zhaozhong_sk: {
		forced: true,
		silent: true,
		direct: true,
		trigger: { global: ["useCard", "phaseAfter"], player: "damageEnd" },
		filter(event, player, name) {
			if (name === "phaseAfter") return (player.storage.fh_zz_ref || 0) > 0;
			if (name === "damageEnd") {
				return event.num > 0 && event.source && event.source !== player && event.source.isAlive() && (player.storage.fh_zz_ref || 0) < 2;
			}
			if (!event.player || event.player.side === player.side || _status.currentPhase !== event.player) return false;
			const suit = event.card ? get.suit(event.card) : "none";
			if (suit === "none") return false;
			return event.player.getHistory("useCard").length === 1 && event.player.countCards("h", c => get.suit(c) === suit) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_zz_ref = 0;
			} else if (event.triggername === "damageEnd") {
				player.storage.fh_zz_ref = (player.storage.fh_zz_ref || 0) + 1;
				player.logSkill("fh_npc_zhaozhong_sk", trigger.source);
				game.log(player, "触发【苛政】反噬，", trigger.source, "失去 1 点体力！");
				await trigger.source.loseHp(1);
			} else {
				const suit = get.suit(trigger.card);
				const same = trigger.player.getCards("h", c => get.suit(c) === suit);
				if (same.length) {
					player.logSkill("fh_npc_zhaozhong_sk", trigger.player);
					game.log(player, "触发【苛政】，", trigger.player, `弃置全部 ${same.length} 张同花色手牌！`);
					await trigger.player.discard({ cards: same });
				}
			}
		},
	},
	// 宦官境 · 岑昏：不弃牌版【清缴】
	fh_npc_cenhun_sk: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const isHardHigh = _status.fhRun?.difficulty === "hard" && (_status.fhRun?.floor || 1) >= 5;
			await player.draw(isHardHigh ? 6 : 4);
		},
	},
	// 黄巾境 · 张梁：失牌（含使用/打出）后优先横置未横置的敌对角色（不再主动横置己方队友送铁索）
	fh_npc_zhangliang_link: {
		forced: true,
		usable: 2,
		trigger: { player: "loseAfter" },
		filter: (e, p) => (e.cards?.length || 0) > 0 && game.hasPlayer(t => t.isAlive() && !t.isLinked() && t.side !== p.side),
		async content(_e, _t, player) {
			const t = pickSmartEnemyTarget(
				player,
				game.filterPlayer(p => p.isAlive() && !p.isLinked() && p.side !== player.side)
			);
			if (t) {
				await t.link(true);
				game.log(player, "触发【雷缚】，横置了", t);
			}
		},
	},
	// 黄巾境 · 张宁：天则（敌方回合内首次使用黑色牌受 1 点伤害，吃【兴仇】加成）
	fh_boss_tianze: {
		forced: true,
		silent: true,
		direct: true,
		trigger: { global: ["useCard", "phaseAfter"] },
		filter(event, player, name) {
			if (name === "phaseAfter") return Boolean(player.storage.fh_tz_used);
			if (player.storage.fh_tz_used) return false;
			if (!event.player || event.player.side === player.side || _status.currentPhase !== event.player) return false;
			return Boolean(event.card && get.color(event.card) === "black" && event.player.isAlive());
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_tz_used = false;
			} else {
				player.storage.fh_tz_used = true;
				player.logSkill("fh_boss_tianze", trigger.player);
				await trigger.player.damage({ num: 1, source: player });
			}
		},
	},
	// 音律境 · 魔改祢衡：出牌无距离/次数限制；手牌无同名牌时此牌伤害 +1（非伤害牌摸 1）
	fh_npc_miheng_kuangcai: {
		forced: true,
		silent: true,
		direct: true,
		mod: {
			cardUsable: () => Infinity,
			targetInRange: () => true,
		},
		trigger: { player: ["useCard", "useCardAfter"], source: "damageBegin2", global: "phaseAfter" },
		filter(event, player, name) {
			if (name === "phaseAfter") return (player.storage.fh_mh_draw || 0) > 0;
			if (name === "useCardAfter") return Boolean(event._fhMhBonus);
			if (name === "damageBegin2") return event.num > 0 && Boolean(event.getParent?.("useCard")?._fhMhBonus);
			if (!event.card || _status.currentPhase !== player) return false;
			return player.countCards("h", c => c.name === event.card.name) === 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_mh_draw = 0;
			} else if (event.triggername === "useCardAfter") {
				delete trigger._fhMhBonus;
			} else if (event.triggername === "damageBegin2") {
				trigger.num++;
			} else {
				const isDmg = trigger.card.name === "sha" || Boolean(get.tag(trigger.card, "damage"));
				if (isDmg) {
					trigger._fhMhBonus = true;
					player.logSkill("fh_npc_miheng_kuangcai");
					game.log(player, "触发【狂辩】，手牌无同名牌，此牌伤害 +1！");
				} else if ((player.storage.fh_mh_draw || 0) < 2) {
					player.storage.fh_mh_draw = (player.storage.fh_mh_draw || 0) + 1;
					player.logSkill("fh_npc_miheng_kuangcai");
					await player.draw(1);
				}
			}
		},
	},
	// 音律境 · 神周瑜：结束阶段对所有敌方造成 1~2 点火焰伤害
	fh_npc_shenzhouyu_burn: {
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter: (_e, p) => game.hasPlayer(t => t.side !== p.side && t.isAlive()),
		async content(_e, _t, player) {
			const dmg = _status.fhRun?.difficulty === "hard" && (_status.fhRun?.floor || 1) >= 6 ? 2 : 1;
			for (const t of game.filterPlayer(p => p.side !== player.side && p.isAlive())) {
				if (t.isAlive()) await t.damage({ num: dmg, source: player, nature: "fire" });
			}
		},
	},
	// 南蛮境 · 阿会喃：出牌阶段造成伤害后手牌摸至体力值（单次最多摸 6 张防抽空牌堆）
	fh_npc_ahuinan_sk: {
		forced: true,
		trigger: { source: "damageSource" },
		filter: (e, p) => e.num > 0 && e.getParent("phaseUse", true)?.player === p && p.countCards("h") < p.hp,
		async content(_e, _t, player) {
			const need = Math.min(6, Math.max(0, player.hp - player.countCards("h")));
			if (need > 0) await player.draw(need);
		},
	},
	// 上将境 · 王植：火焰伤害 +1 + 结束阶段弃红牌放火攻
	fh_npc_wangzhi_sk: {
		forced: true,
		trigger: { source: "damageBegin2", player: "phaseJieshuBegin" },
		filter(event, player, name) {
			if (name === "damageBegin2") return event.num > 0 && hasDamageNature(event, "fire");
			return Boolean(resolvePrimaryOpponent(player, p => p.countCards("h") > 0) && player.countCards("h", c => get.color(c) === "red") > 0 && lib.card?.huogong);
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageBegin2") {
				trigger.num++;
			} else {
				const red = player.getCards("h", c => get.color(c) === "red")[0];
				const opp = resolvePrimaryOpponent(player, p => p.countCards("h") > 0);
				if (red && opp) {
					await player.useCard({ card: { name: "huogong" }, cards: [red], targets: [opp] });
				}
			}
		},
	},
	// 上将境 · 秦琪：每回合首次受伤摸 1 牌且伤害 -1
	fh_npc_qinqi_sk: {
		forced: true,
		priority: 1,
		usable: 1,
		trigger: { player: "damageBegin4" },
		filter: e => e.num > 0,
		async content(_e, trigger, player) {
			reduceDamage(trigger, 1);
			if (player.isAlive()) await player.draw(1);
		},
	},
	// 奇人境 · 于吉（经典魔改）：摸牌阶段放弃摸牌，改为与敌对核心角色交换全部手牌
	fh_npc_yuji_swap: {
		forced: true,
		trigger: { player: "phaseDrawBefore" },
		filter: (_e, p) => Boolean(resolvePrimaryOpponent(p, t => p.countCards("h") > 0 || t.countCards("h") > 0)),
		async content(_e, trigger, player) {
			const hero = getBattleHero();
			let opp = null;
			if (hero && hero !== player && hero.side !== player.side && hero.isAlive() && (player.countCards("h") > 0 || hero.countCards("h") > 0)) {
				opp = hero;
			} else {
				const enemies = game.filterPlayer(p => p !== player && p.side !== player.side && p.isAlive() && (player.countCards("h") > 0 || p.countCards("h") > 0));
				enemies.sort((a, b) => b.countCards("h") - a.countCards("h"));
				opp = enemies[0] || null;
			}
			if (!opp) return;
			trigger.cancel();
			if (typeof player.swapHandcards === "function") {
				game.log(player, "触发【易魂】，放弃摸牌并与", opp, "交换全部手牌！");
				await player.swapHandcards(opp);
			}
		},
	},
	// 奇人境 · 张道陵：火焰伤害 +1（配合原生改判技）
	fh_npc_zhangdaoling_sk: {
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => e.num > 0 && hasDamageNature(e, "fire"),
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	// 帝王境 · 袁术（乞丐版青青袁术）：敌方结束阶段，受伤反 1 伤 / 未受伤弃 2 牌
	fh_npc_yuanshu_diwang: {
		forced: true,
		trigger: { global: "phaseJieshuBegin" },
		filter: (e, p) => e.player && e.player.side !== p.side && e.player.isAlive(),
		async content(_e, trigger, player) {
			const target = trigger.player;
			const hurtMe = target.getHistory("sourceDamage", d => d.player === player && d.num > 0).length > 0;
			if (hurtMe) {
				game.log(player, "触发【伪威】，反噬", target, "1 点伤害！");
				await target.damage({ num: 1, source: player });
			} else if (target.countCards("he") > 0) {
				const cnt = Math.min(2, target.countCards("he"));
				await target.chooseToDiscard({ position: "he", selectCard: cnt, forced: true });
			}
		},
	},
	// 皇后境 · 女兵（凤瑶）：友军【杀】造成伤害后各摸 1 牌
	fh_npc_nvbing_sk: {
		forced: true,
		usable: 2,
		trigger: { global: "damageSource" },
		filter: (e, p) => e.num > 0 && e.card?.name === "sha" && e.source && e.source.side === p.side && e.source.isAlive(),
		async content(_e, trigger, player) {
			await player.draw(1);
			if (trigger.source !== player && trigger.source.isAlive()) await trigger.source.draw(1);
		},
	},
	// 说客境 · 魔改祢衡【舌剑】：成为牌目标后可弃全部手牌打 1 伤
	fh_npc_miheng_shejian: {
		forced: true,
		silent: true,
		direct: true,
		usable: 1,
		trigger: { target: "useCardToTargeted" },
		filter: (e, p) => e.player && e.player !== p && e.player.side !== p.side && e.player.isAlive() && p.countCards("h") >= 1 && p.countCards("h") <= 4,
		async content(_e, trigger, player) {
			const hs = player.getCards("h");
			if (!hs.length) return;
			player.logSkill("fh_npc_miheng_shejian", trigger.player);
			await player.discard({ cards: hs });
			if (trigger.player.isAlive()) await trigger.player.damage({ num: 1, source: player });
		},
	},
	// 皓首境 · 司马徽：免疫属性伤害与锦囊牌伤害
	fh_npc_simahui_sk: {
		forced: true,
		priority: 8,
		trigger: { player: "damageBegin4" },
		filter: e => e.num > 0 && (hasDamageNature(e) || (e.card && ["trick", "delay"].includes(get.type(e.card)))),
		async content(_e, trigger, player) {
			trigger.cancel();
			game.log(player, "【隐逸】生效，免疫属性/锦囊伤害！");
		},
	},
	// 皓首境 · 王朗：小挥泪（阵亡令击杀者弃 2 牌）
	fh_npc_wanglang_sk: {
		forced: true,
		trigger: { player: "die" },
		filter: (e, p) => e.source && e.source !== p && e.source.isAlive() && e.source.countCards("he") > 0,
		async content(_e, trigger) {
			const cnt = Math.min(2, trigger.source.countCards("he"));
			await trigger.source.chooseToDiscard({ position: "he", selectCard: cnt, forced: true });
		},
	},
	// 精兵境 · 凤瑶：单目标黑色牌对体力最少友军无效
	fh_npc_fengyao_sk: {
		forced: true,
		trigger: { global: "useCardToBefore" },
		filter(e, p) {
			const targets = e.targets || e.getParent?.("useCard")?.targets;
			if (!e.card || get.color(e.card) !== "black" || targets?.length !== 1) return false;
			if (!e.target || e.target.side !== p.side || e.player?.side === p.side) return false;
			const minHp = Math.min(...game.filterPlayer(x => x.isAlive()).map(x => x.hp));
			return e.target.hp === minHp;
		},
		async content(_e, trigger, player) {
			trigger.cancel();
			game.log(player, "【轻羽】生效，单目标黑牌对体力最少者无效！");
		},
	},
	// 精兵境 · 豹掠：每回合限 1 次，友方濒死时弃 1 牌令其回 1 血
	fh_npc_baolue_sk: {
		forced: true,
		usable: 1,
		trigger: { global: "dying" },
		filter: (e, p) => e.player && e.player.side === p.side && e.player.hp <= 0 && p.countCards("he") > 0,
		async content(_e, trigger, player) {
			const c = pickLeastValuableCard(player, "he");
			if (!c) return;
			await player.discard({ cards: [c] });
			if (trigger.player.isAlive() || trigger.player.hp <= 0) {
				await trigger.player.recover(1);
			}
		},
	},
	// 精兵境 · 藤甲护卫（旱魃版）：其他友方受伤时失 1 血令伤害 -1 且来源弃 3 牌
	fh_npc_tengjia_guard: {
		forced: true,
		priority: -1,
		trigger: { global: "damageBegin4" },
		filter: (e, p) => e.num > 0 && e.player && e.player !== p && e.player.side === p.side && p.hp > 1,
		async content(_e, trigger, player) {
			reduceDamage(trigger, 1);
			await player.loseHp(1);
			if (trigger.source && trigger.source !== player && trigger.source.isAlive() && trigger.source.countCards("he") > 0) {
				const cnt = Math.min(3, trigger.source.countCards("he"));
				await trigger.source.chooseToDiscard({ position: "he", selectCard: cnt, forced: true });
			}
		},
	},
	// 刺客境 · 女刺客（超级龙吟）：友方出杀不计次且各摸 1 牌
	fh_npc_assassin_sk: {
		forced: true,
		usable: 2,
		trigger: { global: "useCard" },
		filter: (e, p) => e.card?.name === "sha" && e.player && e.player.side === p.side && _status.currentPhase === e.player,
		async content(_e, trigger, player) {
			if (trigger.addCount !== false) {
				trigger.addCount = false;
				const stat = trigger.player.getStat?.("card");
				if (stat && stat.sha > 0) stat.sha--;
			}
			await player.draw(1);
			if (trigger.player !== player && trigger.player.isAlive()) await trigger.player.draw(1);
		},
	},
	// 谋定境 · 青龙：结束阶段放万箭（含队友），造成伤害额外失 1 体力
	fh_npc_qinglong_sk: {
		forced: true,
		trigger: { player: "phaseJieshuBegin", source: "damageSource" },
		filter(event, player, name) {
			if (name === "damageSource") return event.num > 0 && event.player?.isAlive();
			return game.hasPlayer(t => t !== player && t.isAlive());
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageSource") {
				if (trigger.player.isAlive()) await trigger.player.loseHp(1);
			} else {
				const targets = game.filterPlayer(t => t !== player && t.isAlive());
				if (targets.length) {
					await player.useCard({ card: { name: "wanjian", isCard: true }, targets });
				}
			}
		},
	},
	// 谋定境 · 朱雀：涅槃（限定技）
	fh_npc_zhuque_sk: {
		forced: true,
		limited: true,
		trigger: { player: "dying" },
		filter: (_e, p) => !p.storage.fh_zq_done && p.hp <= 0,
		async content(_e, _t, player) {
			player.storage.fh_zq_done = true;
			player.awakenSkill?.("fh_npc_zhuque_sk");
			const all = player.getCards("hej");
			if (all.length) await player.discard({ cards: all });
			if (player.isTurnedOver?.()) await player.turnOver();
			if (player.isLinked?.()) await player.link(false);
			const targetHp = Math.min(player.maxHp, 3);
			if (player.hp < targetHp) await player.recover(targetHp - player.hp);
			if (player.isAlive()) await player.draw(3);
			game.log(player, "触发【涅火】，浴火重生！");
		},
	},
	// 谋定境 · 猎犬：免疫红色【杀】
	fh_npc_dog_sk: {
		forced: true,
		trigger: { target: "useCardToBefore" },
		filter: e => e.card?.name === "sha" && get.color(e.card) === "red",
		async content(_e, trigger, player) {
			trigger.cancel();
			game.log(player, "【避赤】生效，红色【杀】无效！");
		},
	},
	// 谋定境 · 年兽：免疫雷属性伤害
	fh_npc_nianshou_sk: {
		forced: true,
		priority: 8,
		trigger: { player: "damageBegin4" },
		filter: e => e.num > 0 && hasDamageNature(e, "thunder"),
		async content(_e, trigger, player) {
			trigger.cancel();
			game.log(player, "【避雷】生效，雷属性伤害无效！");
		},
	},
};

export const realmTranslate = {
	fh_realm_env: "境域环境",
	fh_realm_env_ab: "【境域环境】",
	fh_realm_env_info: "【境域环境】展示当前所在境域规则、敌将生效的环境/魔改技能及战场【兵尽】与洗牌上限。",
	fh_diff_pressure: "烽火威压",
	fh_diff_pressure_ab: "【烽火威压】",
	fh_diff_pressure_info: "【环境威压】锁定技。按当前难度、层数与将灵战力提升敌方摸牌阶段摸牌数、手牌上限或出【杀】次数。",
	fh_bingjin: "兵尽",
	fh_bingjin_info: "场景技。当牌局轮数大于 10 后，每名角色回合结束时失去 1 点体力。",
	fh_dep_yicong: "义从",
	fh_dep_yicong_info: "锁定技。你的体力值不大于 2 时，其他角色计算与你的距离 +1；出牌阶段你使用的首张【杀】伤害 +1。",
	fh_dep_hubao_sk: "虎豹",
	fh_dep_hubao_sk_info: "锁定技。游戏开始时装备【青釭剑】与【赤兔】；出牌阶段【杀】使用次数 +1。",
	fh_dep_langqi_sk: "狼骑",
	fh_dep_langqi_sk_info: "锁定技。你使用【杀】造成伤害后，随机弃置目标 1 张牌并摸 1 张牌。",
	fh_dep_xianzhen_sk: "陷阵",
	fh_dep_xianzhen_sk_info: "锁定技。每回合限 1 次，你受到的伤害 -1。",
	fh_dep_qingzhou_sk: "青州",
	fh_dep_qingzhou_sk_info: "锁定技。摸牌阶段摸牌数 +1；结束阶段若你的手牌数大于 2，随机交给主将 1 张手牌。",
	fh_dep_wudang_sk: "飞军",
	fh_dep_wudang_sk_info: "锁定技。你使用【杀】无距离限制；造成伤害后 50% 概率摸 1 张牌。",
	fh_dep_danyang_sk: "丹阳",
	fh_dep_danyang_sk_info: "锁定技。准备阶段，随机弃置一名敌方角色 1 张牌。",
	fh_dep_yishi_sk: "医护",
	fh_dep_yishi_sk_info: "锁定技。结束阶段，若主将已受伤，令其回复 1 点体力。",
	fh_dep_junshi_sk: "参谋",
	fh_dep_junshi_sk_info: "锁定技。准备阶段，令主将摸 1 张牌。",
	fh_dep_xiandeng_sk: "先登",
	fh_dep_xiandeng_sk_info: "锁定技。每回合限 1 次，你使用的【杀】不可被【闪】响应。",
	fh_dep_jiefan_sk: "解烦",
	fh_dep_jiefan_sk_info: "锁定技。每轮限 1 次，主将即将受伤且你的体力值大于 1 时，你失去 1 点体力令此伤害 -1。",
	fh_dep_tengjia_sk: "藤甲",
	fh_dep_tengjia_sk_info: "锁定技。【南蛮入侵】【万箭齐发】与普通【杀】对你无效；你受到的火焰伤害 +1。",
	fh_boss_eunuch_immune: "宦权",
	fh_boss_eunuch_immune_info: "锁定技。你不能成为【决斗】和【乐不思蜀】的目标。",
	fh_boss_zhangrang_limit: "威权",
	fh_boss_zhangrang_limit_info: "锁定技。主将出牌阶段获得牌后手牌超过 10 张，或本回合对你累计造成超过 5 点伤害后，主将本回合不能再使用牌。",
	fh_zr_lock: "诏限",
	fh_zr_lock_info: "本回合不能再使用牌。",
	fh_boss_zhangrang_rage: "怨怒",
	fh_boss_zhangrang_rage_info: "锁定技。每受到 1 次伤害便积累 1 层怨怒（上限 4），下次造成伤害时消耗并等量增伤。",
	fh_boss_yingsi: "营私",
	fh_boss_yingsi_info: "锁定技。准备阶段，摸 4 张牌（困难 6–7 层摸 6 张）。",
	fh_boss_baquan: "霸权",
	fh_boss_baquan_info: "锁定技。敌方角色一回合内使用第 3 张及以上【杀】时，失去 1 点体力。",
	fh_boss_fuchou: "复仇",
	fh_boss_fuchou_info: "锁定技。拥有【复仇】的友军每受到 1 次伤害，你本局伤害永久 +1（上限 +5）。",
	fh_boss_tianyou: "天佑",
	fh_boss_tianyou_info: "锁定技。成为敌方牌的目标前进行判定，若判定牌类别与此牌不同则此牌无效。",
	fh_boss_xingchou: "兴仇",
	fh_boss_xingchou_info: "锁定技。其他友军进入濒死状态时，你本局造成的伤害永久 +1。",
	fh_boss_huitu: "秽土",
	fh_boss_huitu_info: "锁定技。第 3 层及以上时，其他友军首次阵亡后复生为 4 血【黄天尸魃】并摸 2 张牌。",
	fh_boss_shiba_sk: "尸魃",
	fh_boss_shiba_sk_info: "锁定技。受伤后摸 1 张牌且手牌上限 +1，本回合后续每次受到的伤害至多为 1。",
	fh_boss_luocao: "落草",
	fh_boss_luocao_info: "锁定技。成为【杀】的目标前进行判定，若结果与该【杀】颜色相同则无效。",
	fh_boss_sanhe: "三合",
	fh_boss_sanhe_info: "锁定技。每受到 1 次伤害后，摸 3 张牌。",
	fh_boss_baodong: "暴动",
	fh_boss_baodong_info: "摸牌阶段结束时，若你手牌中有【杀】，随机对一名敌方角色使用之。",
	fh_boss_shouchong: "首冲",
	fh_boss_shouchong_info: "锁定技。每回合限 1 次，友军在其回合内造成的首次伤害 +1。",
	fh_boss_mobao: "墨宝",
	fh_boss_mobao_info: "锁定技。红色牌对你造成的伤害无效；黑色牌造成与受到的伤害均 +1。",
	fh_boss_yuanbi: "远避",
	fh_boss_yuanbi_info: "锁定技。攻击范围小于 4 的角色对你造成的伤害无效。",
	fh_boss_hexian: "和弦",
	fh_boss_hexian_info: "锁定技。敌方出牌阶段动态声明【基本/锦囊/装备】类别，使用非声明类别牌将强行结束其出牌阶段。",
	fh_hexian_mark: "和弦",
	fh_hexian_mark_info: "当前回合必须使用声明类别的牌，否则强行结束出牌阶段。",
	fh_boss_mingxiang: "冥想",
	fh_boss_mingxiang_info: "锁定技。任意角色回合结束时，若你已受伤则回复至体力上限。",
	fh_boss_drum: "战鼓",
	fh_boss_drum_info: "锁定技。出牌阶段造成伤害 +1；结束阶段随机视为对主将使用【南蛮入侵】或【万箭齐发】。",
	fh_boss_drum_left: "震鼓",
	fh_boss_drum_left_info: "锁定技。出牌阶段造成伤害 +1；准备阶段视为对主将使用【万箭齐发】，结束阶段视为对主将使用【南蛮入侵】。",
	fh_boss_drum_right: "擂鼓",
	fh_boss_drum_right_info: "锁定技。出牌阶段造成伤害 +1；准备阶段视为对主将使用【南蛮入侵】，结束阶段视为对主将使用【万箭齐发】。",
	fh_boss_manchuang: "蛮创",
	fh_boss_manchuang_info: "锁定技。敌方受到【南蛮入侵】伤害后获得 1 枚「蛮创」；回合结束时若达到 7 枚则立即阵亡。",
	fh_manchuang_tag: "蛮创",
	fh_manchuang_tag_info: "回合结束时若达到 7 枚将立即阵亡。",
	fh_boss_manxi: "蛮袭",
	fh_boss_manxi_info: "锁定技。你对拥有「蛮创」标记的目标造成伤害时，伤害增加其标记数。",
	fh_boss_mazhan: "马战",
	fh_boss_mazhan_info: "锁定技。未装备坐骑的角色对你造成的伤害无效。",
	fh_boss_wumeng: "武猛",
	fh_boss_wumeng_info: "锁定技。每回合限 1 次，敌方角色于其回合外失去牌且体力大于 1 时，对其造成 1 点伤害。",
	fh_boss_yuma: "御马",
	fh_boss_yuma_info: "锁定技。任意角色使用坐骑牌时，对一名未装备坐骑的敌方造成 2 点伤害；若均已装备则摸 2 张牌。",
	fh_boss_jingjue: "惊觉",
	fh_boss_jingjue_info: "锁定技。你于回合外失去手牌后，随机对一名敌方角色造成 1 点伤害。",
	fh_boss_tiebi: "铁壁",
	fh_boss_tiebi_info: "锁定技。有颜色的伤害牌对你无效。",
	fh_boss_xianti: "仙体",
	fh_boss_xianti_info: "锁定技。你免疫所有伤害；当你失去最后一张手牌后，失去全部体力。",
	fh_boss_bihu: "闭户",
	fh_boss_bihu_info: "锁定技。若你本回合未获得过牌，【杀】与多数伤害锦囊对你无效。",
	fh_boss_taiping: "太平",
	fh_boss_taiping_info: "锁定技。结束阶段，摸 2 张牌并回复 1 点体力。",
	fh_boss_jiban: "羁绊",
	fh_boss_jiban_info: "锁定技。对你造成伤害的角色获得 1 枚「羁绊」，你对其造成伤害时伤害增加其标记数。",
	fh_jiban_tag: "羁绊",
	fh_jiban_tag_info: "受到拥有【羁绊】角色的伤害增加标记数。",
	fh_boss_chuchu: "楚楚",
	fh_boss_chuchu_info: "锁定技。每回合限 3 次，你即将受伤时令伤害来源弃置 1 张牌，若伤害大于 1 则 50% 概率无效。",
	fh_boss_zunhou: "尊后",
	fh_boss_zunhou_info: "锁定技（不可封禁）。准备阶段，手牌补至与最多者相同（至多摸 5）、体力补至与最高者相同（至多回 3）、装备补至与最多者相同（至多补 2 件）。",
	fh_boss_shibi: "侍婢",
	fh_boss_shibi_info: "锁定技。每回合限 1 次，你于回合外获得牌后，令所有已受伤友军各回复 1 点体力。",
	fh_boss_nongquan: "弄权",
	fh_boss_nongquan_info: "锁定技。受伤后，若敌方有唯一体力最低者，令其弃至多 2 张手牌并对其造成 2 点伤害。",
	fh_boss_lixun: "利熏",
	fh_boss_lixun_info: "锁定技。回合外防止所受伤害并记录数值；出牌阶段开始时判定，若点数小于累计值则弃等量手牌或失去等量体力。",
	fh_boss_kuizhu: "馈珠",
	fh_boss_kuizhu_info: "锁定技。出牌阶段结束时，将手牌补至与全场体力最高者相同（至多摸至 5 张）；若其为敌方，可弃置 1–5 张手牌换取你等量手牌，换走超过 1 张时你失去 1 枚「珠」或对其造成 1 点伤害。",
	fh_boss_nizhuan: "逆转",
	fh_boss_nizhuan_info: "锁定技。开局随机记录一种花色；成为其他角色异花色牌目标前，令此牌无效并切换记录花色。",
	fh_boss_haoshou: "皓首",
	fh_boss_haoshou_info: "锁定技。你造成的伤害减少当前轮数（至少为 1）。",
	fh_boss_yizhuang: "益壮",
	fh_boss_yizhuang_info: "锁定技。你使用带点数的伤害牌造成伤害时，伤害增加该牌点数（上限 +13）。",
	fh_boss_junbei: "军备",
	fh_boss_junbei_info: "锁定技。其他友军回合开始时，你须弃置等同存活友军数的牌，否则失去 1 点体力。",
	fh_boss_bingying: "兵营",
	fh_boss_bingying_info: "锁定技。出牌阶段交替使用不同类别牌可累计标记，连用同类则结束阶段；回合结束对敌方造成等量伤害。",
	fh_boss_yulin: "羽林",
	fh_boss_yulin_info: "锁定技。每回合限 1 次，抵消你成为目标的首张敌方牌。",
	fh_boss_huixin: "会心",
	fh_boss_huixin_info: "锁定技。你造成的所有伤害翻倍。",
	fh_boss_yincang: "隐藏",
	fh_boss_yincang_info: "锁定技。普通【杀】对你无效。",
	fh_boss_duandao: "短刀",
	fh_boss_duandao_info: "锁定技。敌方角色结束阶段，若其本回合使用至少 2 张【杀】，对其造成 2 点伤害。",
	fh_boss_linmo: "临摹",
	fh_boss_linmo_info: "当你成为单一目标【杀】或锦囊牌的目标后，可弃置 1 张随机手牌视为对使用者回敬一张同名牌。",
	fh_boss_tongxin: "同心",
	fh_boss_tongxin_info: "其他拥有【同心】的角色造成伤害时，你可弃置 1 张随机手牌令此伤害 +2。",
	fh_boss_zhanfan: "战反",
	fh_boss_zhanfan_info: "锁定技。受伤后，若伤害来源未装备防具，令其失去等量体力（上限 3）。",
	fh_boss_chenshui: "沉睡",
	fh_boss_chenshui_info: "锁定技。苏醒前，若指定友军在场，你跳过出牌阶段，令其执行一个额外回合。刘禅放权给另一名母亲，另一名子女放权给甘夫人。",
	fh_boss_suxing: "苏醒",
	fh_boss_suxing_info: "锁定技。其他角色首次阵亡后（包括副将），你失去【沉睡】，中止当前回合并执行一个额外回合。此后你造成的伤害增加当前游戏轮数。",
	fh_boss_cimu: "慈母",
	fh_boss_cimu_info: "锁定技。准备阶段，将点数最大手牌交给一名友军，并令其额外摸牌（上限 3）。",
	fh_boss_shenkai: "神铠",
	fh_boss_shenkai_info: "锁定技。每受到 1 点伤害，令伤害来源弃置 2 张牌（单次至多 4 张），然后你摸 1 张牌并获得 1–2 张【杀】。",
	fh_boss_shenji: "神戟",
	fh_boss_shenji_info: "锁定技。出牌阶段【杀】使用次数 +2，且可额外指定至多 2 个目标。",
	fh_boss_ding: "镇鼎",
	fh_boss_ding_info: "锁定技。每回合你未受过伤害前，其他角色对你使用的牌无效。",
	fh_boss_luanwu_wansha: "完杀",
	fh_boss_luanwu_wansha_info: "锁定技。你的回合内有角色进入濒死状态时，随机获得其 1 张手牌。",
	fh_boss_luanwu_sk: "乱武",
	fh_boss_luanwu_sk_info: "锁定技。准备阶段，令主将选择弃置 1 张【杀】使你失 1 体力，否则主将失 1 体力。",
	fh_boss_luanwu_weimu: "帷幕",
	fh_boss_luanwu_weimu_info: "锁定技。黑色普通锦囊牌对你无效；成为黑色基本牌目标前摸 1 张牌。",
	fh_boss_zhengtuo: "挣脱",
	fh_boss_zhengtuo_info: "锁定技。你未处于横置状态时免疫所有伤害；当你被横置后失去 1 点体力。",
	fh_boss_yinmi: "隐秘",
	fh_boss_yinmi_info: "锁定技。免疫非属性传导伤害；受到传导伤害后额外失去 1 点体力。",
	fh_boss_yinhu: "荫护",
	fh_boss_yinhu_info: "锁定技。手牌数多于你的角色对你造成的伤害无效。",
	fh_boss_zhanyong: "战勇",
	fh_boss_zhanyong_info: "锁定技。你于同一回合内每多使用 1 张【杀】，该【杀】伤害递增 +1。",
	fh_boss_taoqian: "托孤",
	fh_boss_taoqian_info: "锁定技。每局限 1 次，回合外有其他角色濒死时，你失去至多 14 点体力上限并摸等量牌（建议优先击杀）。",
	fh_boss_lingruo: "凌弱",
	fh_boss_lingruo_info: "锁定技。准备阶段，对一名体力值低于你的敌方角色造成 2 点伤害。",
	fh_boss_canbao_a: "虐戮",
	fh_boss_canbao_a_info: "锁定技。准备阶段若体力值大于 1，对至多 2 名敌方角色各造成 1 点伤害，摸等量牌后失去 1 点体力。",
	fh_seal_hand_lock: "封牌",
	fh_seal_hand_lock_info: "部分手牌被侯览【封诏】封锁，本回合不能使用或打出。",
	fh_npc_houlan_sk: "封诏",
	fh_npc_houlan_sk_info: "锁定技。每回合限 2 次，受伤后随机封锁伤害来源至多 2 张手牌，本回合不能使用或打出。",
	fh_npc_chengkuang_sk: "抄家",
	fh_npc_chengkuang_sk_info: "锁定技。每回合限 1 次，受到伤害后令伤害来源弃置全部手牌！",
	fh_npc_guosheng_sk: "构陷",
	fh_npc_guosheng_sk_info: "锁定技。你使用黑色牌时随机弃置一名敌方 1 张牌；敌方使用黑色牌时你摸 1 张牌。",
	fh_npc_zhaozhong_sk: "苛政",
	fh_npc_zhaozhong_sk_info: "锁定技。敌方于其回合使用首张牌时弃置全部同花色手牌；你受伤后令伤害来源失去 1 点体力（每回合限 2 次）。",
	fh_npc_cenhun_sk: "奢缴",
	fh_npc_cenhun_sk_info: "锁定技（不弃牌版清缴）。准备阶段摸 4 张牌（困难 5–7 层摸 6 张）。",
	fh_npc_zhangliang_link: "雷缚",
	fh_npc_zhangliang_link_info: "锁定技。每回合限 2 次，你失去牌（含使用/打出）后随机横置一名未横置角色。",
	fh_boss_tianze: "天则",
	fh_boss_tianze_info: "锁定技。敌方于其回合内首次使用黑色牌（含装备）时，对其造成 1 点伤害（受【兴仇】加成）。",
	fh_npc_miheng_kuangcai: "狂辩",
	fh_npc_miheng_kuangcai_info: "锁定技。出牌无距离与次数限制；你使用牌时若剩余手牌无同名牌，伤害牌伤害 +1，非伤害牌摸 1 张牌（每回合摸牌限 2 次）。",
	fh_npc_shenzhouyu_burn: "业火弦",
	fh_npc_shenzhouyu_burn_info: "锁定技。结束阶段，对所有敌方角色造成 1 点火焰伤害（困难高层 2 点）。",
	fh_npc_ahuinan_sk: "蛮涌",
	fh_npc_ahuinan_sk_info: "锁定技。出牌阶段造成伤害后，将手牌摸至当前体力值（单次至多摸 6 张）。",
	fh_npc_wangzhi_sk: "炽计",
	fh_npc_wangzhi_sk_info: "锁定技。你造成的火焰伤害 +1；结束阶段可将 1 张红色手牌当【火攻】对主将使用。",
	fh_npc_qinqi_sk: "渡守",
	fh_npc_qinqi_sk_info: "锁定技。每回合限 1 次，受到伤害时摸 1 张牌并令此伤害 -1。",
	fh_npc_yuji_swap: "易魂",
	fh_npc_yuji_swap_info: "锁定技（替换原蛊惑）。摸牌阶段放弃摸牌，改为与主将交换全部手牌！",
	fh_npc_zhangdaoling_sk: "天师",
	fh_npc_zhangdaoling_sk_info: "锁定技。你造成的火焰伤害 +1。",
	fh_npc_yuanshu_diwang: "伪威",
	fh_npc_yuanshu_diwang_info: "锁定技（帝王境魔改）。敌方结束阶段，若其本回合对你造成过伤害则对其造成 1 点伤害，否则令其弃置至多 2 张牌。",
	fh_npc_nvbing_sk: "协射",
	fh_npc_nvbing_sk_info: "锁定技。每回合限 2 次，友军使用【杀】造成伤害后，你与该友军各摸 1 张牌。",
	fh_npc_miheng_shejian: "舌剑",
	fh_npc_miheng_shejian_info: "锁定技（说客境魔改）。每回合限 1 次，成为敌方牌目标后若你的手牌数为 1–4，弃置全部手牌对使用者造成 1 点伤害。",
	fh_npc_simahui_sk: "隐逸",
	fh_npc_simahui_sk_info: "锁定技。你免疫属性伤害与锦囊牌伤害。",
	fh_npc_wanglang_sk: "遗愤",
	fh_npc_wanglang_sk_info: "锁定技（小挥泪）。你阵亡时，令击杀者弃置至多 2 张牌。",
	fh_npc_fengyao_sk: "轻羽",
	fh_npc_fengyao_sk_info: "锁定技。单一目标的黑色牌对全场体力值最少的友军无效。",
	fh_npc_baolue_sk: "救护",
	fh_npc_baolue_sk_info: "锁定技。每回合限 1 次，友方角色濒死时，你弃置 1 张牌令其回复 1 点体力。",
	fh_npc_tengjia_guard: "护主",
	fh_npc_tengjia_guard_info: "锁定技（旱魃护卫）。其他友方受伤时若你体力大于 1，你失去 1 点体力令此伤害 -1，且伤害来源弃置至多 3 张牌。",
	fh_npc_assassin_sk: "暗吟",
	fh_npc_assassin_sk_info: "锁定技（超级龙吟）。每回合限 2 次，友方于出牌阶段使用【杀】时令此【杀】不计入次数，且你与其各摸 1 张牌。",
	fh_npc_qinglong_sk: "苍啸",
	fh_npc_qinglong_sk_info: "锁定技。结束阶段视为使用【万箭齐发】（含队友）；你造成伤害后目标额外失去 1 点体力。",
	fh_npc_zhuque_sk: "涅火",
	fh_npc_zhuque_sk_info: "限定技。你进入濒死状态时，弃置区域内全部牌并复原武将牌，回复体力至 3 并摸 3 张牌。",
	fh_npc_dog_sk: "避赤",
	fh_npc_dog_sk_info: "锁定技。红色【杀】对你无效。",
	fh_npc_nianshou_sk: "避雷",
	fh_npc_nianshou_sk_info: "锁定技。你免疫雷属性伤害。",
};

/** 境域与环境技能的动态翻译（兼容原版气泡、十周年 UI 全皮肤、千幻聆音与战内 HUD） */
export const realmDynamicTranslate = {
	fh_realm_env(player) {
		const env = player?._fhBattleEnv || _status.fhBattleEnv;
		if (!env) return realmTranslate.fh_realm_env_info;
		const lines = [];
		const plaque = env.plaque ? ` · ${env.plaque}` : "";
		lines.push(`【${env.realmName}${plaque}】第 ${env.floor} 层（${env.tierLabel || (env.isHighTier ? "高层环境" : "常规环境")}）。`);
		if (env.envDesc) {
			lines.push(`境域规则：${env.envDesc}`);
		}
		if (env.teamSkillsNote) {
			lines.push(env.teamSkillsNote);
		}
		if (player?._fhVariantNote) {
			lines.push(`本将魔改：${player._fhVariantNote}。`);
		}
		const envSkillIds = Array.isArray(player?._fhEnvSkillIds) ? player._fhEnvSkillIds.filter(id => id && id !== "fh_realm_env") : [];
		if (envSkillIds.length) {
			const names = [...new Set(envSkillIds.map(id => lib.translate?.[id] || id))];
			lines.push(`本将生效环境技：${names.map(n => `【${n}】`).join("")}。`);
		}
		const removedNames = Array.isArray(player?._fhRemovedSkillNames) ? player._fhRemovedSkillNames.filter(Boolean) : [];
		if (removedNames.length) {
			lines.push(`本境移除/替换原技：${removedNames.map(n => `【${n}】`).join("")}。`);
		}
		const roundNow = typeof game?.roundNumber === "number" ? game.roundNumber : 0;
		const shuffleNow = typeof game?.shuffleNumber === "number" ? game.shuffleNumber : 0;
		lines.push(`场景技【兵尽】：超过 ${BINGJIN_ROUND} 轮后每名角色回合结束失去 1 点体力（当前第 ${roundNow} 轮）；公共牌堆洗牌超过 ${MAX_PUBLIC_SHUFFLES} 次判负（当前 ${shuffleNow}/${MAX_PUBLIC_SHUFFLES} 次）。`);
		return lines.join(" ");
	},
	fh_diff_pressure(player) {
		const p = player?._fhPressure;
		if (!p || (!p.turnDraw && !p.extraSlash && !p.maxHandBonus)) {
			return realmTranslate.fh_diff_pressure_info;
		}
		const parts = [];
		if (p.turnDraw > 0) parts.push(`摸牌阶段摸牌数 +${p.turnDraw}`);
		if (p.extraSlash > 0) parts.push(`出牌阶段【杀】使用次数 +${p.extraSlash}`);
		if (p.maxHandBonus > 0) parts.push(`手牌上限 +${p.maxHandBonus}`);
		const ad = player?._fhAdaptiveInfo;
		const adText = ad?.active ? `（已含将灵威压补强：战力分 ${ad.score}，血量 +${ad.hpBonusPct}%${ad.extraArmor > 0 ? `、+${ad.extraArmor}甲` : ""}）` : "";
		return `【环境威压】锁定技。本将当前生效压制：${parts.join("，")}。${adText}`;
	},
};
