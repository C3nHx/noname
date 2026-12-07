// 场景技「兵尽」、12 个副将/骑兵技、以及全部 24 个「境」BOSS 与高低层通用技能（全 Async Content；将灵与装备技位于 spiritSkills.js）
import { lib, game, get, _status } from "noname";
import { BINGJIN_ROUND } from "../constants.js";
import { pickOne, randInt } from "../core/helpers.js";
import { cleanRevivedPlayerState, hasDamageNature, isLinkedDamage, reduceDamage } from "./damageUtils.js";

const TYPE_LABEL = { basic: "本", trick: "囊", equip: "备" };

export const realmSkills = {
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
		popup: false,
		mod: {
			globalTo: (_from, to, dist) => (to.hp <= 2 ? dist + 1 : dist),
		},
		trigger: { source: "damageBegin2", player: "phaseUseBegin" },
		filter(event, player, name) {
			if (name === "phaseUseBegin") return Boolean(player.storage.fh_yc_used);
			return event.num > 0 && event.card?.name === "sha" && !player.storage.fh_yc_used;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseUseBegin") player.storage.fh_yc_used = false;
			else {
				player.logSkill("fh_dep_yicong", trigger.player);
				player.storage.fh_yc_used = true;
				trigger.num++;
			}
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
			const c = pickOne(trigger.player.getCards("he"));
			if (c) await trigger.player.discard({ cards: [c] });
			await player.draw(1);
		},
	},
	fh_dep_xianzhen_sk: {
		forced: true,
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
			} else if (game.me?.isAlive() && game.me !== player && player.countCards("h") > 2) {
				const c = pickOne(player.getCards("h"));
				if (c) await game.me.gain({ cards: [c], source: player, animate: "giveAuto" });
			}
		},
	},
	fh_dep_wudang_sk: {
		forced: true,
		silent: true,
		popup: false,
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
			const t = pickOne(game.filterPlayer(p => p.side !== player.side && p.countCards("he") > 0));
			if (t) {
				const c = pickOne(t.getCards("he"));
				if (c) await t.discard({ cards: [c] });
			}
		},
	},
	fh_dep_yishi_sk: {
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter: () => game.me?.isAlive() && game.me.isDamaged(),
		async content() {
			await game.me.recover(1);
		},
	},
	fh_dep_junshi_sk: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter: () => game.me?.isAlive(),
		async content() {
			await game.me.draw(1);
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
		trigger: { global: "damageBegin4" },
		filter: (e, p) => e.player === game.me && e.num > 0 && p.hp > 1 && p.storage.fh_jf_r !== game.roundNumber,
		async content(_e, trigger, player) {
			player.storage.fh_jf_r = game.roundNumber;
			reduceDamage(trigger, 1);
			await player.loseHp(1);
			game.log(player, "【解烦卫】替主将分担了 1 点伤害");
		},
	},
	fh_dep_tengjia_sk: {
		forced: true,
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
		popup: false,
		trigger: { global: ["damageEnd", "phaseAfter"] },
		filter(event, player, name) {
			if (name === "phaseAfter") return (player.storage.fh_zr_dmg || 0) > 0;
			return event.num > 0 && event.player === player && _status.currentPhase === game.me;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_zr_dmg = 0;
			} else {
				player.storage.fh_zr_dmg = (player.storage.fh_zr_dmg || 0) + trigger.num;
				if (player.storage.fh_zr_dmg > 5 && game.me?.isAlive() && !game.me.hasSkill("fh_zr_lock")) {
					player.logSkill("fh_boss_zhangrang_limit", game.me);
					game.me.addTempSkill("fh_zr_lock", "phaseAfter");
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
			await player.draw(4);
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
			cleanRevivedPlayerState(dead);
			await dead.draw(2);
			game.log(player, "发动【秽土】，将", dead, "复生为【黄天尸魃】！");
		},
	},
	fh_boss_shiba_sk: {
		forced: true,
		silent: true,
		popup: false,
		// 使用 global: phaseAfter 确保任意角色回合结束后都能重置当回合受击状态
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
		filter(event, player) {
			return event.player && event.player.side !== player.side && _status.currentPhase === event.player;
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
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			if (game.me?.isAlive()) {
				const cardName = Math.random() < 0.5 ? "nanman" : "wanjian";
				await player.useCard({ card: { name: cardName, isCard: true }, targets: [game.me] });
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
			const t = pickOne(game.filterPlayer(p => p.side !== player.side));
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
		popup: false,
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
		async content(_e, trigger) {
			if (trigger.source.isAlive() && trigger.source.countCards("he") > 0) {
				await trigger.source.chooseToDiscard({ position: "he", forced: true });
			}
			if (trigger.num > 1 && Math.random() < 0.5) trigger.cancel();
		},
	},

	// 10. 皇后境
	fh_boss_zunhou: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const best = game.filterPlayer(p => p !== player).sort((a, b) => b.countCards("h") - a.countCards("h"))[0];
			if (!best) return;
			const needDraw = Math.min(5, Math.max(0, best.countCards("h") - player.countCards("h")));
			if (needDraw > 0) await player.draw(needDraw);
			const needHp = Math.min(player.maxHp - player.hp, Math.max(0, best.hp - player.hp));
			if (needHp > 0) await player.recover(Math.min(3, needHp));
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
			const need = Math.min(5, Math.max(0, top.hp - player.countCards("h")));
			if (need > 0) await player.draw(need);
		},
	},
	fh_boss_nizhuan: {
		forced: true,
		silent: true,
		popup: false,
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
		popup: false,
		trigger: { player: ["useCardAfter", "phaseEnd", "phaseUseBegin"] },
		filter(_e, player, name) {
			if (name === "phaseUseBegin") return Boolean(player.storage.fh_by_last || player.storage.fh_by_mark);
			if (name === "useCardAfter") return _status.currentPhase === player;
			return (player.storage.fh_by_mark || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseUseBegin") {
				player.storage.fh_by_last = null;
				player.storage.fh_by_mark = 0;
			} else if (event.triggername === "useCardAfter" && _status.currentPhase === player) {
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
				const t = pickOne(game.filterPlayer(p => p.side !== player.side));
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
		filter: (e, p) => e.targets?.length === 1 && e.card?.name !== "wuxie" && (e.card?.name === "sha" || get.type(e.card) === "trick") && e.getParent?.("useCard")?.skill !== "fh_boss_linmo" && p.isAlive() && p.countCards("h") > 0 && e.player && e.player !== p && e.player.isAlive(),
		async content(_e, trigger, player) {
			const c = pickOne(player.getCards("h"));
			if (!c) return;
			await player.discard({ cards: [c] });
			if (player.isAlive() && trigger.player.isAlive() && player.canUse(trigger.card.name, trigger.player, false)) {
				await player.useCard({ card: { name: trigger.card.name, isCard: true }, targets: [trigger.player], skill: "fh_boss_linmo" });
			}
		},
	},

	// 16. 枪王境
	fh_boss_tongxin: {
		trigger: { global: "damageBegin2" },
		filter: (e, p) => e.source && e.source !== p && e.source.hasSkill("fh_boss_tongxin") && !e.player.hasSkill("fh_boss_tongxin") && p.countCards("h") > 0,
		async content(_e, trigger, player) {
			const c = pickOne(player.getCards("h"));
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
		trigger: { player: "phaseUseBefore" },
		filter: (_e, p) => game.hasPlayer(t => t !== p && t.side === p.side && !t.hasSkill("fh_boss_chenshui")),
		async content(_e, trigger, player) {
			trigger.cancel();
			const mom = game.findPlayer(t => t !== player && t.side === player.side && !t.hasSkill("fh_boss_chenshui"));
			if (mom) mom.insertPhase();
		},
	},
	fh_boss_suxing: {
		forced: true,
		trigger: { global: "dieAfter", source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "dieAfter") return !player.storage.fh_sx_awake && event.player !== player;
			return !!player.storage.fh_sx_awake;
		},
		async content(event, trigger, player) {
			if (event.triggername === "dieAfter") {
				player.storage.fh_sx_awake = true;
				await player.draw(Math.min(5, Math.max(1, game.roundNumber || 1)));
				player.insertPhase();
			} else {
				trigger.num += Math.min(5, Math.max(1, game.roundNumber || 1));
			}
		},
	},
	fh_boss_cimu: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter: (_e, p) => p.countCards("h") > 0,
		async content(_e, _t, player) {
			const c = player.getCards("h").sort((a, b) => get.number(b) - get.number(a))[0];
			const ally = game.findPlayer(t => t !== player && t.side === player.side);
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
			if (trigger.source && trigger.source !== player && trigger.source.isAlive() && trigger.source.countCards("he") > 0) {
				await trigger.source.chooseToDiscard({ position: "he", selectCard: Math.min(2, trigger.source.countCards("he")), forced: true });
			}
			await player.draw(2);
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
		popup: false,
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
		filter: () => game.me?.isAlive(),
		async content(_e, _t, player) {
			const res = await game.me
				.chooseCard({
					position: "h",
					filterCard: c => c.name === "sha",
					prompt: "【乱武】弃置 1 张【杀】令贾诩失 1 体力，否则你失 1 体力",
				})
				.forResult();
			if (res?.bool && res.cards?.length) {
				await game.me.discard({ cards: res.cards });
				await player.loseHp(1);
			} else {
				await game.me.loseHp(1);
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
		trigger: { player: "damageBegin4" },
		filter: (_e, p) => !p.isLinked(),
		async content(_e, trigger, player) {
			trigger.cancel();
			game.log(player, "【挣脱】生效（未横置），免疫伤害！");
		},
	},

	// 19. 谋定境
	fh_boss_yinmi: {
		forced: true,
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
		popup: false,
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
			const lost = Math.min(8, player.maxHp - 1);
			await player.loseMaxHp(lost);
			await player.draw(lost);
		},
	},
	fh_boss_lingruo: {
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const t = game.findPlayer(p => p.side !== player.side && p.hp < player.hp);
			if (t) await t.damage({ num: 2, source: player });
		},
	},
};

export const realmTranslate = {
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
	fh_boss_zhangrang_limit_info: "锁定技。主将回合内你累计受到超过 5 点伤害后，主将本回合不能再使用牌。",
	fh_zr_lock: "诏限",
	fh_zr_lock_info: "本回合不能再使用牌。",
	fh_boss_zhangrang_rage: "怨怒",
	fh_boss_zhangrang_rage_info: "锁定技。每受到 1 次伤害便积累 1 层怨怒（上限 4），下次造成伤害时消耗并等量增伤。",
	fh_boss_yingsi: "营私",
	fh_boss_yingsi_info: "锁定技。准备阶段，摸 4 张牌。",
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
	fh_boss_shiba_sk_info: "锁定技。受伤后摸 1 张牌，且本回合后续每次受到的伤害至多为 1。",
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
	fh_boss_drum_info: "锁定技。结束阶段，随机视为对主将使用【南蛮入侵】或【万箭齐发】。",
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
	fh_boss_zunhou_info: "锁定技。准备阶段，将手牌补至与手牌最多者相同（至多摸 5），体力补至与其相同（至多回 3）。",
	fh_boss_shibi: "侍婢",
	fh_boss_shibi_info: "锁定技。每回合限 1 次，你于回合外获得牌后，令所有已受伤友军各回复 1 点体力。",
	fh_boss_nongquan: "弄权",
	fh_boss_nongquan_info: "锁定技。受伤后，若敌方有唯一体力最低者，令其弃至多 2 张手牌并对其造成 2 点伤害。",
	fh_boss_lixun: "利熏",
	fh_boss_lixun_info: "锁定技。回合外防止所受伤害并记录数值；出牌阶段开始时判定，若点数小于累计值则弃等量手牌或失去等量体力。",
	fh_boss_kuizhu: "馈珠",
	fh_boss_kuizhu_info: "锁定技。出牌阶段结束时，将手牌补至与全场体力最高者体力值相等（至多摸 5）。",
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
	fh_boss_chenshui_info: "锁定技。若存在未沉睡的友军，跳过你的出牌阶段并令该友军执行一个额外回合。",
	fh_boss_suxing: "苏醒",
	fh_boss_suxing_info: "锁定技。其他角色首次阵亡后你苏醒：摸当前轮数张牌（上限 5）、执行额外回合，且此后伤害永久增加轮数值（上限 +5）。",
	fh_boss_cimu: "慈母",
	fh_boss_cimu_info: "锁定技。准备阶段，将点数最大手牌交给一名友军，并令其额外摸牌（上限 3）。",
	fh_boss_shenkai: "神铠",
	fh_boss_shenkai_info: "锁定技。受伤后，令伤害来源弃置至多 2 张牌，然后你摸 2 张牌。",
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
	fh_boss_zhengtuo_info: "锁定技。你未处于横置状态时，免疫所有伤害。",
	fh_boss_yinmi: "隐秘",
	fh_boss_yinmi_info: "锁定技。免疫非属性传导伤害；受到传导伤害后额外失去 1 点体力。",
	fh_boss_yinhu: "荫护",
	fh_boss_yinhu_info: "锁定技。手牌数多于你的角色对你造成的伤害无效。",
	fh_boss_zhanyong: "战勇",
	fh_boss_zhanyong_info: "锁定技。你于同一回合内每多使用 1 张【杀】，该【杀】伤害递增 +1。",
	fh_boss_taoqian: "托孤",
	fh_boss_taoqian_info: "锁定技。每局限 1 次，回合外有其他角色濒死时，你失去至多 8 点体力上限并摸等量牌。",
	fh_boss_lingruo: "凌弱",
	fh_boss_lingruo_info: "锁定技。准备阶段，对一名体力值低于你的敌方角色造成 2 点伤害。",
};
