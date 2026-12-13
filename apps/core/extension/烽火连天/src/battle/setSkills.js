// 全部 11 大套装的牌局内技能（严格采用 Async Content 与 Player 对象参数）
import { lib, game, ui, get, _status } from "noname";
import { CAVALRY_DEPUTIES } from "../data/deputy.js";
import { ZHULU_CARD_NAMES } from "../constants.js";
import { getCharInfo, getEligibleGeneralPool, pickOne, randInt, resolveSkillId, sampleUnique } from "../core/helpers.js";
import { cleanRevivedPlayerState } from "./damageUtils.js";

/** 记录玩家发动限定技次数（供【张绣的披风】增伤与【驴】/【甘宁的铃铛】重置使用），并调用原生 awakenSkill 真正禁用该限定技 */
export function markLimitedUsed(player, skillId) {
	player.storage.fh_limited_count = (player.storage.fh_limited_count || 0) + 1;
	if (typeof player.awakenSkill === "function") {
		player.awakenSkill(skillId);
	} else {
		player.awakenedSkills?.add?.(skillId);
		player.storage[skillId] = true;
	}
	player.storage.fh_used_limited ??= [];
	if (!player.storage.fh_used_limited.includes(skillId)) {
		player.storage.fh_used_limited.push(skillId);
	}
}

/** 通用：令目标临时失去所有非 charlotte 技能直到回合结束 */
export function applyTempSeal(target, duration = "phaseAfter") {
	target.addTempSkill("fh_sealed_skills", duration);
	target.markSkill("fh_sealed_skills");
	game.log(target, "本回合失去了所有技能");
}

/** 通用：获取角色可被学习的技能列表 */
function getLearnableSkills(target, learner) {
	return target.getSkills(null, false, false).filter(sk => {
		if (!sk || learner.hasSkill(sk)) return false;
		if (sk.startsWith("fh_private") || sk.startsWith("fh_bingjin") || sk === "fh_sealed_skills" || sk === "fh_perm_sealed" || sk === "fh_sp_fengyin") return false;
		const info = lib.skill[sk];
		if (!info || info.charlotte || info.superCharlotte || info.sub || info.hiddenSkill) return false;
		if (info.zhuSkill && !learner.isZhu2?.()) return false;
		return true;
	});
}

/** 通用：从当前已启用且未被禁用的武将池随机抽取非隐藏技能（供伪装套·密探使用） */
function pickRandomGlobalSkills(count, exclude = []) {
	const ex = new Set(exclude);
	const seen = new Set();
	const pool = [];
	for (const id of getEligibleGeneralPool()) {
		const sks = getCharInfo(id).skills;
		for (const sk of sks) {
			if (!sk || ex.has(sk) || seen.has(sk) || sk.startsWith("fh_")) continue;
			const info = lib.skill[sk];
			if (!info || info.charlotte || info.superCharlotte || info.sub || info.juexingji || info.dutySkill || info.zhuSkill || info.hiddenSkill || info.clanSkill || info.aiOnly) continue;
			if (!lib.translate[sk]) continue;
			seen.add(sk);
			pool.push(sk);
		}
	}
	return sampleUnique(pool, count);
}

export const setSkills = {
	// 通用封技状态（临时 & 永久）
	fh_sealed_skills: {
		charlotte: true,
		mark: true,
		marktext: "封",
		intro: { name: "残暴封技", content: "本回合所有技能失效" },
		init(player, skill) {
			player.addSkillBlocker(skill);
		},
		onremove(player, skill) {
			player.removeSkillBlocker(skill);
		},
		skillBlocker(skill, player) {
			if (skill === "fh_sealed_skills" || skill === "fh_perm_sealed" || skill === "fh_private_pile" || skill === "fh_bingjin") return false;
			return !lib.skill[skill]?.superCharlotte;
		},
	},
	fh_perm_sealed: {
		charlotte: true,
		mark: true,
		marktext: "绝",
		intro: { name: "残暴绝技", content: "本局游戏所有技能失效" },
		init(player, skill) {
			player.addSkillBlocker(skill);
		},
		onremove(player, skill) {
			player.removeSkillBlocker(skill);
		},
		skillBlocker(skill, player) {
			if (skill === "fh_perm_sealed" || skill === "fh_private_pile" || skill === "fh_bingjin") return false;
			return !lib.skill[skill]?.superCharlotte;
		},
	},

	// === 1. 仁爱套 ===
	fh_set_renai_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard" },
		filter(event) {
			return event.card?.name === "tao";
		},
		async content(event, trigger, player) {
			const bonus = randInt(1, 3);
			trigger.fhRenaiBonus = bonus;
			player.popup(`仁爱+${bonus}`);
			game.log(player, "触发【仁爱套2】，", trigger.card, `回复值 +${bonus}`);
		},
		group: "fh_set_renai_2_rec",
		subSkill: {
			rec: {
				charlotte: true,
				forced: true,
				silent: true,
				trigger: { global: "recoverBegin" },
				filter(event, player) {
					const parent = event.getParent("useCard");
					return parent?.card?.name === "tao" && parent.player === player && parent.fhRenaiBonus > 0;
				},
				async content(event, trigger) {
					const parent = trigger.getParent("useCard");
					if (parent && parent.fhRenaiBonus > 0) {
						trigger.num += parent.fhRenaiBonus;
						parent.fhRenaiBonus = 0;
					}
				},
			},
		},
	},
	fh_set_renai_4: {
		charlotte: true,
		forced: true,
		trigger: { global: "gainAfter", source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "gainAfter") {
				if (event.player === player || !event.cards?.length) return false;
				const hand = event.getl(player).hs;
				return hand.some(card => event.cards.includes(card));
			}
			return (player.storage.fh_renai4_map?.[event.player?.playerid] || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "gainAfter") {
				player.storage.fh_renai4_map ??= {};
				const pid = trigger.player.playerid;
				player.storage.fh_renai4_map[pid] = (player.storage.fh_renai4_map[pid] || 0) + 1;
				game.log(player, "触发【仁爱套4】，本局对", trigger.player, "伤害 +1");
			} else {
				const add = player.storage.fh_renai4_map[trigger.player.playerid] || 0;
				trigger.num += add;
			}
		},
	},
	fh_set_renai_6: {
		charlotte: true,
		priority: 4, // 限伤封顶至 1：先于免费 -1(2/1) 结算，使 4 伤 → 限 1 → 减至 0 取消
		trigger: { player: "damageBegin4" },
		filter(event, player) {
			return event.num > 1 && player.countCards("h") > 0;
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseCard({
					position: "h",
					prompt: `【仁爱套6】是否弃置 1 张手牌，将即将受到的 ${trigger.num} 点伤害减至 1 点？`,
					ai: card => 7 - get.value(card),
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await player.discard({ cards: event.cards });
			trigger.num = 1;
			game.log(player, "触发【仁爱套6】，将伤害减至 1 点");
		},
	},

	// === 2. 残暴套 ===
	fh_set_canbao_2: {
		charlotte: true,
		trigger: { global: "phaseZhunbeiBegin" },
		filter(event, player) {
			if (event.player === player || event.player.isFriendOf(player)) return false;
			const suits = new Set(player.getCards("he").map(c => get.suit(c)));
			return suits.size >= 4;
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseCard({
					position: "he",
					selectCard: 4,
					complexCard: true,
					filterCard(card) {
						const suit = get.suit(card);
						return !ui.selected.cards.some(c => get.suit(c) === suit);
					},
					prompt: `【残暴1】是否弃置 4 张不同花色的牌，令 ${get.translation(trigger.player)} 本回合失去所有技能？`,
					ai: card => 6 - get.value(card),
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await player.discard({ cards: event.cards });
			applyTempSeal(trigger.player, "phaseAfter");
		},
	},
	fh_set_canbao_4: {
		charlotte: true,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			const counts = {};
			for (const c of player.getCards("he")) {
				const s = get.suit(c);
				counts[s] = (counts[s] || 0) + 1;
				if (counts[s] >= 3) return true;
			}
			return false;
		},
		position: "he",
		selectCard: 3,
		complexCard: true,
		filterCard(card) {
			if (!ui.selected.cards.length) return true;
			return get.suit(card) === get.suit(ui.selected.cards[0]);
		},
		filterTarget(_card, player, target) {
			return target !== player;
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			applyTempSeal(target, "phaseAfter");
			// 同步封至下个玩家回合开始以便回合内输出
			target.addTempSkill("fh_sealed_skills", { player: "phaseAfter" });
		},
		ai: {
			order: 9,
			result: {
				target(player, target) {
					return target.isEnemyOf(player) ? -4 : 0;
				},
			},
		},
	},
	fh_set_canbao_6: {
		charlotte: true,
		limited: true,
		skillAnimation: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: "【残暴3（限定技）】选择一名其他角色，令其本局失去所有技能",
					filterTarget: (_c, p, t) => t !== p,
					ai: t => (t.isEnemyOf(player) ? t.maxHp : 0),
				})
				.forResult();
		},
		async content(event, trigger, player) {
			markLimitedUsed(player, "fh_set_canbao_6");
			const target = event.targets[0];
			target.addSkill("fh_perm_sealed");
			game.log(player, "发动【残暴3】，令", target, "本局失去所有技能！");
		},
	},

	// === 3. 桃园套（2件在 runState 战后结算） ===
	fh_set_taoyuan_4: {
		charlotte: true,
		forced: true,
		mark: true,
		marktext: "桃",
		intro: { name: "桃园标记", content: "当前拥有 # 个桃园标记" },
		trigger: { player: ["useCard", "useCardToPlayered"] },
		filter(event, player, name) {
			if (name === "useCard") {
				if (event.card?.name === "taoyuan") return true;
				return event.targets?.length >= 2 && (event.card.name === "sha" || get.type(event.card) === "trick") && (player.storage.fh_taoyuan_mark || 0) > 0;
			}
			return false;
		},
		async content(event, trigger, player) {
			if (trigger.card?.name === "taoyuan") {
				player.storage.fh_taoyuan_mark = (player.storage.fh_taoyuan_mark || 0) + 1;
				player.storage.fh_set_taoyuan_4 = player.storage.fh_taoyuan_mark;
				player.markSkill("fh_set_taoyuan_4");
			} else {
				const n = player.storage.fh_taoyuan_mark || 0;
				if (n > 0) await player.draw(n);
			}
		},
	},
	fh_set_taoyuan_6: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard", source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "useCard") return event.card?.name === "taoyuan" && !player.hasSkill("fh_set_taoyuan_4");
			const parent = event.getParent("useCard");
			return parent && parent.targets?.length >= 2 && (event.card?.name === "sha" || get.type(event.card) === "trick") && (player.storage.fh_taoyuan_mark || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "useCard") {
				if (!player.hasSkill("fh_set_taoyuan_4")) {
					player.storage.fh_taoyuan_mark = (player.storage.fh_taoyuan_mark || 0) + 1;
				}
			} else {
				trigger.num += player.storage.fh_taoyuan_mark || 0;
			}
		},
	},

	// === 5. 发明套（2件天匠，4/6件在 runState 战后结算） ===
	fh_set_faming_2: {
		charlotte: true,
		forced: true,
		trigger: { global: "gameStart", player: "enterGame" },
		filter(_e, player) {
			return !player.storage.fh_faming2_init;
		},
		async content(event, trigger, player) {
			player.storage.fh_faming2_init = true;
			const native = resolveSkillId(["pytianjiang"], null);
			if (native && !player.hasSkill(native)) {
				player.addSkill(native);
				return;
			}
			// 兜底实现：开局获得 2 张随机装备牌
			const eqNames = ["qinggang", "guanshi", "bagua", "renwang", "chitu", "dilu"].filter(n => lib.card[n]);
			const cards = sampleUnique(eqNames, 2).map(n => game.createCard(n, "spade", 5));
			if (cards.length) {
				await player.gain({ cards, animate: "gain2" });
			}
		},
	},

	// === 6. 学习套 ===
	fh_set_xuexi_2: {
		charlotte: true,
		limited: true,
		skillAnimation: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter(_e, player) {
			return game.hasPlayer(t => t !== player && getLearnableSkills(t, player).length > 0);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: "【学习套2（限定技）】选择一名其他角色，随机学习其 1 个技能",
					filterTarget: (_c, p, t) => t !== p && getLearnableSkills(t, p).length > 0,
				})
				.forResult();
		},
		async content(event, trigger, player) {
			markLimitedUsed(player, "fh_set_xuexi_2");
			const target = event.targets[0];
			const sk = pickOne(getLearnableSkills(target, player));
			if (sk) {
				player.addSkill(sk);
				player.popup(sk);
				game.log(player, "通过【学习套2】学会了", target, "的技能【", `#g${get.translation(sk)}`, "】");
			}
		},
	},
	fh_set_xuexi_5: {
		charlotte: true,
		limited: true,
		skillAnimation: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter(_e, player) {
			return game.hasPlayer(t => t !== player && getLearnableSkills(t, player).length > 0);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: "【学习套5（限定技）】选择一名其他角色，学习其所有技能",
					filterTarget: (_c, p, t) => t !== p && getLearnableSkills(t, p).length > 0,
				})
				.forResult();
		},
		async content(event, trigger, player) {
			markLimitedUsed(player, "fh_set_xuexi_5");
			const target = event.targets[0];
			const sks = getLearnableSkills(target, player);
			for (const sk of sks) player.addSkill(sk);
			game.log(player, "通过【学习套5】学会了", target, `的全部 ${sks.length} 个技能！`);
		},
	},

	// === 7. 南蛮套（2件在战后） ===
	fh_set_nanman_4: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { global: ["damageEnd", "useCardAfter"], source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "damageEnd") return event.card?.name === "nanman" && event.num > 0;
			if (name === "useCardAfter") return event.card?.name === "nanman" && (event._fhNanmanTotal || 0) > 4;
			return (player.storage.fh_nanman4_bonus || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageEnd") {
				const p = trigger.getParent("useCard");
				if (p) p._fhNanmanTotal = (p._fhNanmanTotal || 0) + trigger.num;
			} else if (event.triggername === "useCardAfter") {
				player.logSkill("fh_set_nanman_4");
				player.storage.fh_nanman4_bonus = (player.storage.fh_nanman4_bonus || 0) + 1;
				game.log(player, "触发【南蛮套4】，本局所有伤害永久 +1！");
			} else {
				player.logSkill("fh_set_nanman_4", trigger.player);
				trigger.num += player.storage.fh_nanman4_bonus || 0;
			}
		},
	},
	fh_set_nanman_6: {
		charlotte: true,
		forced: true,
		trigger: { global: "useCard" },
		filter(event) {
			return event.card?.name === "nanman" && event.targets?.length > 0;
		},
		async content(event, trigger, player) {
			const res = await player
				.chooseTarget({
					forced: true,
					prompt: "【南蛮套6】选择此【南蛮入侵】的一个目标，对其造成当前体力值的伤害",
					filterTarget: (_c, _p, t) => trigger.targets.includes(t) && t.isAlive(),
					ai: t => (t.isEnemyOf(player) ? t.hp * 2 : -t.hp * 3),
				})
				.forResult();
			const target = res?.targets?.[0] || trigger.targets.find(t => t.isAlive());
			if (target && target.hp > 0) {
				await target.damage({ num: target.hp, source: player });
			}
		},
	},

	// === 8. 墨宝套 ===
	fh_set_mobao_2: {
		charlotte: true,
		enable: "phaseUse",
		usable: 1,
		position: "he",
		selectCard: 2,
		complexCard: true,
		filterCard(card, player) {
			const num = get.number(card);
			if (num > player.maxHp) return false;
			if (!ui.selected.cards.length) return true;
			return num === get.number(ui.selected.cards[0]);
		},
		filterTarget(_c, player, target) {
			return target !== player;
		},
		async content(event, trigger, player) {
			const dmg = get.number(event.cards[0]) || 1;
			await event.targets[0].damage({ num: dmg, source: player });
		},
		ai: {
			order: 8,
			result: {
				target(player, target) {
					return target.isEnemyOf(player) ? -3 : 0;
				},
			},
		},
	},
	fh_set_mobao_4: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageSource" },
		filter(event) {
			return event.num > 0 && event.card && get.color(event.card) === "black";
		},
		async content(event, trigger, player) {
			await player.gainMaxHp(1);
		},
	},
	fh_set_mobao_6: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter(event) {
			return event.num > 0 && event.card && get.color(event.card) === "black";
		},
		async content(event, trigger, player) {
			trigger.num += player.maxHp;
		},
	},

	// === 9. 逐鹿套（3件在战后） ===
	fh_set_zhulu_6: {
		charlotte: true,
		forced: true,
		silent: true,
		trigger: { player: "useCard" },
		async content(event, trigger) {
			trigger._fhIsZhulu = true;
		},
	},
	fh_set_zhulu_9: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard" },
		filter(event, player) {
			return event._fhIsZhulu || player.hasSkill("fh_set_zhulu_6") || ZHULU_CARD_NAMES.includes(event.card?.name);
		},
		async content(event, trigger, player) {
			const res = await player
				.chooseTarget({
					prompt: "【逐鹿套9】选择一名角色，对其造成 2 点伤害",
					filterTarget: (_c, _p, t) => t.isAlive(),
					ai: t => (t.isEnemyOf(player) ? 5 : -5),
				})
				.forResult();
			if (res?.bool && res.targets?.[0]) {
				await res.targets[0].damage({ num: 2, source: player });
			}
		},
	},

	// === 10. 雄骑套 ===
	fh_set_xiongqi_2: {
		charlotte: true,
		trigger: { player: "phaseEnd" },
		filter(_e, player) {
			return game.dead.some(d => !d._fhXiongqiRevived);
		},
		async cost(event, trigger, player) {
			const choices = game.dead.filter(d => !d._fhXiongqiRevived);
			event.result = await player
				.chooseBool({
					prompt: `【雄骑套2】是否令已阵亡的 ${get.translation(choices[0])} 换将为随机骑兵副将重新登场（友方）？`,
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const dead = game.dead.find(d => !d._fhXiongqiRevived);
			if (!dead) return;
			dead._fhXiongqiRevived = true;
			const cav = pickOne(CAVALRY_DEPUTIES);
			dead.revive(cav.hp);
			dead.init(cav.id);
			dead.identity = "zhong";
			dead.side = true;
			dead.setIdentity("副");
			cleanRevivedPlayerState(dead);
			await dead.draw(3);
			game.log(player, "触发【雄骑套2】，召唤骑兵副将", dead, "登场！");
		},
	},
	fh_set_xiongqi_4: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		async content(event, trigger, player) {
			const allies = game.countPlayer(p => p.side === player.side);
			trigger.num += allies;
		},
	},
	fh_set_xiongqi_8: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(event, trigger, player) {
			const allies = game.filterPlayer(p => p.side === player.side);
			for (const p of allies) {
				await p.draw(allies.length);
			}
		},
	},

	// === 11. 伪装套 ===
	fh_set_weizhuang_3: {
		charlotte: true,
		limited: true,
		trigger: { global: "gameStart" },
		async cost(event, trigger, player) {
			event.result = await player
				.chooseBool({
					prompt: "【伪装套3（限定技）】是否将自己替换为「密探」，重随未保留的武将技能？",
				})
				.forResult();
		},
		async content(event, trigger, player) {
			markLimitedUsed(player, "fh_set_weizhuang_3");
			const baseSkills = player.getSkills(null, false, false).filter(sk => !lib.skill[sk]?.charlotte && !sk.startsWith("fh_"));
			let keep = [];
			if (baseSkills.length > 0) {
				const buttons = baseSkills.map(sk => [sk, get.translation(sk)]);
				const res = await player
					.chooseButton({
						createDialog: ["选择要保留的技能（其余将被替换为随机技能；点取消则全部替换）", [buttons, "tdnodes"]],
						selectButton: [1, baseSkills.length],
						forced: false,
					})
					.forResult();
				if (res?.bool && res.links) keep = res.links.slice();
			}
			const lostCount = Math.max(1, baseSkills.length - keep.length);
			for (const sk of baseSkills) {
				if (!keep.includes(sk)) player.removeSkill(sk);
			}
			const gained = pickRandomGlobalSkills(lostCount, [...keep, ...baseSkills]);
			for (const sk of gained) player.addSkill(sk);
			game.log(player, "发动【伪装套3】化身密探，获得随机技能：", gained.map(s => `【${get.translation(s)}】`).join(""));
		},
	},
	fh_set_weizhuang_6: {
		charlotte: true,
		forced: true,
		trigger: { global: "gameStart" },
		async content(event, trigger, player) {
			const opposing = game.filterPlayer(p => p !== player && p.side !== player.side);
			const enemies = opposing.length ? opposing : game.filterPlayer(p => p !== player);
			const target = pickOne(enemies);
			if (!target) return;
			const oldSkills = target.getSkills(null, false, false).filter(sk => !lib.skill[sk]?.superCharlotte && !sk.startsWith("fh_boss_"));
			for (const sk of oldSkills) target.removeSkill(sk);
			const gained = pickRandomGlobalSkills(Math.max(1, Math.min(2, oldSkills.length)));
			for (const sk of gained) target.addSkill(sk);
			game.log("【伪装套6】将", target, "伪装为密探，技能已重随！");
		},
	},
};

export const setTranslate = {
	fh_sealed_skills: "封技",
	fh_perm_sealed: "绝技",
	fh_set_renai_2: "仁爱·二",
	fh_set_renai_2_info: "锁定技，你使用【桃】回复值 +1~3。",
	fh_set_renai_4: "仁爱·四",
	fh_set_renai_4_info: "锁定技，其他角色获得你的手牌后，本局你对其造成伤害 +1。",
	fh_set_renai_6: "仁爱·六",
	fh_set_renai_6_info: "当你受到大于 1 点伤害时，可弃置 1 张手牌将伤害减至 1 点。",
	fh_set_canbao_2: "残暴1",
	fh_set_canbao_2_info: "其他角色的准备阶段，可弃置 4 张不同花色的牌，令其本回合失去所有技能。",
	fh_set_canbao_4: "残暴2",
	fh_set_canbao_4_info: "出牌阶段限一次，可弃置 3 张相同花色的牌，令一名其他角色本回合失去所有技能。",
	fh_set_canbao_6: "残暴3",
	fh_set_canbao_6_info: "限定技，准备阶段，令一名其他角色本局失去所有技能。",
	fh_set_taoyuan_4: "桃园·四",
	fh_set_taoyuan_4_info: "锁定技，使用【桃园结义】得 1 标记；使用多目标【杀】或锦囊后摸标记数张牌。",
	fh_set_taoyuan_6: "桃园·六",
	fh_set_taoyuan_6_info: "锁定技，使用多目标【杀】或锦囊造成伤害时，伤害 + 桃园标记数。",
	fh_set_faming_2: "天匠(套)",
	fh_set_faming_2_info: "锁定技，游戏开始获得【天匠】。",
	fh_set_xuexi_2: "学习·二",
	fh_set_xuexi_2_info: "限定技，准备阶段，随机获得一名其他角色的 1 个技能。",
	fh_set_xuexi_5: "学习·五",
	fh_set_xuexi_5_info: "限定技，准备阶段，获得一名其他角色的所有技能。",
	fh_set_nanman_4: "南蛮·四",
	fh_set_nanman_4_info: "锁定技，单张【南蛮入侵】造成总伤害超过 4 后，本局你造成的伤害永久 +1。",
	fh_set_nanman_6: "南蛮·六",
	fh_set_nanman_6_info: "锁定技，有角色使用【南蛮入侵】时，你选 1 个目标对其造成当前体力值的伤害。",
	fh_set_mobao_2: "怒袭",
	fh_set_mobao_2_info: "出牌阶段限一次，弃置两张点数相同且不大于你体力上限的牌，对一名其他角色造成该点数点伤害。",
	fh_set_mobao_4: "墨宝·四",
	fh_set_mobao_4_info: "锁定技，你使用黑色牌造成伤害后，体力上限 +1。",
	fh_set_mobao_6: "墨宝·六",
	fh_set_mobao_6_info: "锁定技，你使用黑色牌造成伤害时，伤害 + 你的体力上限。",
	fh_set_zhulu_6: "逐鹿·六",
	fh_set_zhulu_6_info: "锁定技，你使用的所有牌均视为逐鹿天下牌堆的牌。",
	fh_set_zhulu_9: "逐鹿·九",
	fh_set_zhulu_9_info: "锁定技，你使用逐鹿天下牌时，可对一名角色造成 2 点伤害。",
	fh_set_xiongqi_2: "雄骑·二",
	fh_set_xiongqi_2_info: "回合结束时，若场上有阵亡角色，可令其换将为随机骑兵副将重新登场（每座限一次）。",
	fh_set_xiongqi_4: "雄骑·四",
	fh_set_xiongqi_4_info: "锁定技，你造成的伤害 + 场上友方角色数。",
	fh_set_xiongqi_8: "雄骑·八",
	fh_set_xiongqi_8_info: "锁定技，准备阶段，所有友方摸友方角色数张牌。",
	fh_set_weizhuang_3: "伪装·三",
	fh_set_weizhuang_3_info: "限定技，游戏开始时，可将自己换为密探，保留任意技能并重随其余技能。",
	fh_set_weizhuang_6: "伪装·六",
	fh_set_weizhuang_6_info: "锁定技，游戏开始时，随机将一名其他角色换为密探。",
};
