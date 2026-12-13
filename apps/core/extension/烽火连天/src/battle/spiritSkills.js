// 全量 57 个将灵技能（57 初始 + 1 张琪瑛点化 + 40 S/A 解锁二技能 = 98 技能）
// + 五维属性加点技能（fh_growth_attrs）+ 24 件将灵装备技能 + 15 种随机附加词条技能（fh_equip_affixes）
// 严格遵循 Async Content 与 Player 具名对象参数规范
import { lib, game, ui, get, _status } from "noname";
import { SPIRITS } from "../data/spirits.js";
import { SPIRIT_EQUIP_TEMPLATES } from "../data/spiritEquips.js";
import { getCharInfo, getEligibleGeneralPool, pickOne, randInt, resolveSkillId, sampleUnique } from "../core/helpers.js";
import { findPrivatePileCards, getPrivateDiscardCards, isCardInPrivateDiscard } from "./privatePile.js";
import { claimDiscardedCards, isCardInDiscardArea, reduceDamage } from "./damageUtils.js";

/** 读取当前牌局将灵快照 */
function snap(player) {
	return player?._fhSpiritSnap || _status.fhRun?.spiritSnapshot || { qualityIndex: 0, stage: 0, enabled: false, attrPoints: {}, affixTotals: {}, probs: { sk1: 50, sk1b: 50, sk2: 50 } };
}

/** 当前品质档位 0(普通) / 1(稀有) / 2(史诗) / 3(传说) */
function qIdx(player) {
	return snap(player).qualityIndex || 0;
}

/** 叠加百分比概率换算触发次数（每满 100% 必 +1，余数按概率再 +1；防止多件高档词条叠加超 100% 被截断浪费） */
function rollStackedProbCount(totalPct, maxCount = 3) {
	const p = Math.max(0, Number(totalPct) || 0);
	if (p <= 0) return 0;
	const base = Math.floor(p / 100);
	const rem = p % 100;
	const extra = rem > 0 && Math.random() * 100 < rem ? 1 : 0;
	return Math.min(maxCount, base + extra);
}

/** 按当前精确概率掷骰判定将灵技能是否触发 */
function rollSp(player, key = "sk1") {
	const p = snap(player).probs?.[key] ?? 50;
	return Math.random() * 100 < p;
}

/** 正式播报将灵技能发动特效与战报（配合 silent+popup:false 彻底消除概率未命中时的假发动） */
function logSp(player, skillId, logTargets = null) {
	if (!player || typeof player.logSkill !== "function") return;
	const targets = logTargets ? (Array.isArray(logTargets) ? logTargets.filter(Boolean) : [logTargets]) : null;
	player.logSkill(skillId, targets && targets.length ? targets : false);
}

/** 掷骰判定并在命中时正式播报技能发动（未命中静默返回 false） */
function tryTriggerSp(player, skillId, key = "sk1", logTargets = null) {
	if (!rollSp(player, key)) return false;
	logSp(player, skillId, logTargets);
	return true;
}

/** 安全施加青釭无视防具效果（兜底初始化 storage.qinggang2） */
function addQinggang(target, card) {
	if (!target || !card) return;
	target.addTempSkill("qinggang2");
	target.storage.qinggang2 ??= [];
	target.storage.qinggang2.add(card);
}

/** 引擎在每个回合（含同角色连续额外回合）递增 phaseNumber。 */
function getTurnCnt(player, key) {
	if (player.storage._fhSpTurnKey !== game.phaseNumber || !player.storage._fhSpTurn) {
		player.storage._fhSpTurnKey = game.phaseNumber;
		player.storage._fhSpTurn = {};
	}
	return player.storage._fhSpTurn[key] || 0;
}
function incTurnCnt(player, key) {
	const cur = getTurnCnt(player, key) + 1;
	player.storage._fhSpTurn[key] = cur;
	return cur;
}

/** 读取/递增每轮限次计数 */
function getRoundCnt(player, key) {
	const rk = game.roundNumber || 0;
	player.storage._fhSpRound ??= {};
	if (player.storage._fhSpRoundKey !== rk) {
		player.storage._fhSpRoundKey = rk;
		player.storage._fhSpRound = {};
	}
	return player.storage._fhSpRound[key] || 0;
}
function incRoundCnt(player, key) {
	const cur = getRoundCnt(player, key) + 1;
	player.storage._fhSpRound[key] = cur;
	return cur;
}

/** 安全从某角色区域随机获得至多 n 张牌 */
async function gainRandomCards(player, target, n = 1, pos = "he") {
	if (!target || !target.isAlive()) return [];
	const pool = target.getCards(pos);
	if (!pool.length) return [];
	const chosen = sampleUnique(pool, Math.min(n, pool.length));
	if (chosen.length) {
		await player.gain({ cards: chosen, source: target, animate: "gain2" });
	}
	return chosen;
}

/** 安全令某角色随机弃置至多 n 张牌 */
async function discardRandomCards(target, n = 1, pos = "he") {
	if (!target || !target.isAlive()) return [];
	const pool = target.getCards(pos);
	if (!pool.length) return [];
	const chosen = sampleUnique(pool, Math.min(n, pool.length));
	if (chosen.length) {
		await target.discard({ cards: chosen });
	}
	return chosen;
}

/** 从牌堆按过滤条件抽取至多 n 张牌 */
function findZoneCards(zone, filterFn, n = 1) {
	const nodes = zone ? Array.from(zone.childNodes || []) : [];
	const matched = nodes.filter(c => c && filterFn(c));
	return sampleUnique(matched, Math.min(n, matched.length));
}

/** 检索时保留索引，等 gain 成功后再由场景技同步牌堆，避免获得被取消时丢牌。 */
function findPlayerPileCards(target, filterFn, n = 1) {
	if (n <= 0) return [];
	if (target && target === _status.fhPrivate?.owner) {
		const priv = findPrivatePileCards(filterFn, { start: "random", limit: n });
		if (priv.length >= n) return priv;
		const pub = findZoneCards(ui.cardPile, c => filterFn(c) && !priv.includes(c), n - priv.length);
		return priv.concat(pub);
	}
	return findZoneCards(ui.cardPile, filterFn, n);
}

/** 合并扫描公共弃牌堆与玩家私人弃牌堆中满足条件的卡牌（自动去重） */
function getAllDiscardCards(filterFn = () => true) {
	const seen = new Set();
	const out = [];
	const pub = ui.discardPile ? Array.from(ui.discardPile.childNodes || []) : [];
	for (const c of pub) {
		if (c && !seen.has(c) && filterFn(c)) {
			seen.add(c);
			out.push(c);
		}
	}
	for (const c of getPrivateDiscardCards()) {
		if (c && !seen.has(c) && filterFn(c)) {
			seen.add(c);
			out.push(c);
		}
	}
	return out;
}

/** 统计公共+私人弃牌堆中满足条件的牌数 */
function countDiscardCards(filterFn = () => true) {
	return getAllDiscardCards(filterFn).length;
}

/** 从公共和私人弃牌堆随机选出至多 n 张符合条件的牌。 */
function findDiscardCards(filterFn = () => true, n = 1) {
	const matched = getAllDiscardCards(filterFn);
	if (!matched.length || n <= 0) return [];
	return sampleUnique(matched, Math.min(n, matched.length));
}

/** 只认本次使用或打出后实际从处理区进入弃牌堆的实体牌，排除同时结算的其他牌。 */
function getDiscardedAction(event) {
	const parent = event.getParent();
	if (parent.name !== "orderingDiscard") return null;
	const action = parent.relatedEvent || parent.getParent();
	if (action.name !== "useCard" && action.name !== "respond") return null;
	const cards = event.cards.filter(card => action.cards?.includes(card) && isCardInDiscardArea(card));
	return cards.length ? { action, cards } : null;
}

/** 遗计可分配任意手牌。姝丽只允许分配本次获得的牌，每人一张。 */
async function distributeSpiritCards(player, limit, gained = null) {
	const recipients = new Set();
	const canGive = card => !gained || gained.includes(card);
	const canReceive = target => target !== player && !recipients.has(target);
	while (limit > 0 && player.isIn() && player.countCards("h", canGive) && game.hasPlayer(canReceive)) {
		const result = await player
			.chooseCardTarget({
				prompt: gained ? "【灵·姝丽】可交给其他角色一张本次获得的基本牌，每人限一张（取消结束分配）" : `【灵·遗计】可将至多${limit}张手牌交给其他角色（取消结束分配）`,
				position: "h",
				selectCard: gained ? 1 : [1, limit],
				filterCard: canGive,
				filterTarget: (_card, _player, target) => canReceive(target),
				ai1: card => 5 - get.value(card),
				ai2: target => get.attitude(player, target),
			})
			.forResult();
		if (!result.bool || !result.cards?.length || !result.targets?.length) break;
		limit -= result.cards.length;
		const target = result.targets[0];
		if (gained) recipients.add(target);
		await player.give(result.cards, target);
	}
}

/** 从当前已启用且未被禁用的蜀国武将中随机抽取一个可习得技能（供赵襄【扶汉】使用） */
function pickRandomShuSkill(player) {
	const owned = new Set(player.getSkills(null, false, false));
	const shuIds = getEligibleGeneralPool({ filter: (_id, info) => info.group === "shu" });
	const pool = [];
	for (const id of shuIds) {
		const info = getCharInfo(id);
		for (const sk of info.skills) {
			if (!sk || owned.has(sk) || sk.startsWith("fh_")) continue;
			const def = lib.skill[sk];
			if (!def || def.charlotte || def.superCharlotte || def.sub || def.juexingji || def.dutySkill || def.zhuSkill || def.hiddenSkill || def.clanSkill || def.aiOnly) continue;
			if (!lib.translate[sk]) continue;
			pool.push(sk);
		}
	}
	return pickOne(pool);
}

/** 快捷挑选敌方目标（若玩家可交互则弹窗选择，否则默认敌方第一人） */
async function pickTarget(player, prompt, filterFn, max = 1, forced = false) {
	const alive = game.filterPlayer(t => filterFn(t));
	if (!alive.length) return [];
	const res = await player
		.chooseTarget({
			prompt,
			forced,
			selectTarget: max > 1 ? [1, Math.min(max, alive.length)] : 1,
			filterTarget: (_c, _p, t) => filterFn(t),
		})
		.forResult();
	return res?.bool && res.targets?.length ? res.targets : forced ? [alive.find(t => t.side !== player.side) || alive[0]] : [];
}

/** 生成 24 件将灵装备的基础技能 */
function buildEquipSkills() {
	const skills = {};
	const trans = {};
	for (const eq of SPIRIT_EQUIP_TEMPLATES) {
		trans[eq.skillId] = eq.name;
		trans[`${eq.skillId}_info`] = `【将灵装备·${eq.name}】${eq.desc}`;
		const p = eq.params || {};
		if (eq.route === "bow") {
			skills[eq.skillId] = {
				charlotte: true,
				forced: true,
				mod: {
					attackRange: (_player, num) => num + (p.range || 1),
				},
				...(p.ignoreArmor
					? {
							trigger: { player: "useCardToPlayered" },
							filter: e => e.card?.name === "sha",
							async content(_e, trigger) {
								addQinggang(trigger.target, trigger.card);
							},
						}
					: {}),
			};
		} else if (eq.route === "blade") {
			const limit = p.limit || 1;
			skills[eq.skillId] = {
				charlotte: true,
				forced: true,
				priority: -1, // 晚于常规加法增伤触发，确保先叠到 minDmg 阈值再享刀类加伤
				trigger: { source: "damageBegin2" },
				filter: (e, player) => e.num >= (p.minDmg || 3) && getTurnCnt(player, eq.skillId) < limit,
				async content(_e, trigger, player) {
					incTurnCnt(player, eq.skillId);
					const add = randInt(p.bonusMin || 1, p.bonusMax || 1);
					trigger.num += add;
					game.log(player, `触发将灵武器【${eq.name}】，此伤害 +${add}`);
				},
			};
		} else if (eq.route === "robe") {
			const limit = p.limit || 1;
			skills[eq.skillId] = {
				charlotte: true,
				forced: true,
				trigger: { target: "useCardToTargeted" },
				filter(e, player) {
					if (getTurnCnt(player, eq.skillId) >= limit) return false;
					if (!e.card || get.type(e.card) !== "trick") return false;
					if (p.mode === "juedou") return e.card.name === "juedou";
					if (p.mode === "juedou_huogong") return e.card.name === "juedou" || e.card.name === "huogong";
					if (p.mode === "single_damage_trick") return !!get.tag(e.card, "damage") && (e.targets?.length || 1) === 1;
					return !!get.tag(e.card, "damage");
				},
				async content(_e, trigger, player) {
					incTurnCnt(player, eq.skillId);
					trigger.getParent().excluded.add(player);
					game.log(player, `触发将灵防具【${eq.name}】，`, trigger.card, "对其无效");
				},
			};
		} else if (eq.route === "helm") {
			const limit = p.limit || 1;
			skills[eq.skillId] = {
				charlotte: true,
				forced: true,
				priority: 1, // 有限次免费减伤：排在无限次减伤(2)之后、代价转化(-2)之前
				trigger: { player: "damageBegin4" },
				filter: (e, player) => e.num >= (p.minDmg || 2) && getTurnCnt(player, eq.skillId) < limit,
				async content(_e, trigger, player) {
					incTurnCnt(player, eq.skillId);
					reduceDamage(trigger, p.reduce || 1);
					game.log(player, `触发将灵防具【${eq.name}】，此伤害 -${p.reduce || 1}`);
				},
			};
		} else if (eq.route === "talisman") {
			// 起手手牌由 controller.js 在 gameDraw 中直接累加，同时保留技能标记方便查看
			skills[eq.skillId] = { charlotte: true, forced: true };
		} else if (eq.route === "book") {
			skills[eq.skillId] = {
				charlotte: true,
				forced: true,
				mod: {
					maxHandcard: (_player, num) => num + (p.maxHand || 1),
				},
			};
		}
	}
	return { skills, trans };
}

const { skills: equipSkills, trans: equipTranslate } = buildEquipSkills();

export const spiritSkills = {
	// ======================== 独立封印状态技（避免与武将包同名 fengyin 冲突） ========================
	fh_sp_fengyin: {
		charlotte: true,
		superCharlotte: true,
		mark: true,
		marktext: "封",
		init(player, skill) {
			player.addSkillBlocker(skill);
			player.addTip?.(skill, "非锁定技失效");
		},
		onremove(player, skill) {
			player.removeSkillBlocker(skill);
			player.removeTip?.(skill);
		},
		skillBlocker(skill, player) {
			const info = get.info(skill);
			if (!info || info.persevereSkill || info.charlotte || info.superCharlotte) return false;
			return !get.is.locked(skill, player);
		},
		intro: {
			name: "义绝封印",
			content(_storage, player) {
				const list = player.getSkills(null, false, false).filter(i => lib.skill.fh_sp_fengyin?.skillBlocker(i, player));
				return list.length ? `失效技能：${get.translation(list)}` : "本回合非锁定技失效";
			},
		},
	},

	// ======================== 五维属性加点技能 ========================
	fh_growth_attrs: {
		charlotte: true,
		superCharlotte: true,
		forced: true,
		priority: 4, // 先于阈值型武器加伤(-1)结算
		mod: {
			maxHandcard(player, num) {
				const a = snap(player).attrPoints || {};
				return num + (a.draw || 0);
			},
			cardUsable(card, player, num) {
				if (card.name !== "sha") return num;
				const sl = snap(player).attrPoints?.slash || 0;
				const add = Math.ceil(sl / 2); // 1→+1, 3→+2, 5→+3
				return num + add;
			},
			attackRange(player, num) {
				const sl = snap(player).attrPoints?.slash || 0;
				const add = Math.floor(sl / 2); // 2→+1, 4→+2
				return num + add;
			},
		},
		trigger: { source: "damageBegin2" },
		filter(event, player) {
			const atk = snap(player).attrPoints?.atk || 0;
			if (atk <= 0 || _status.currentPhase !== player) return false;
			const maxTimes = atk >= 4 ? 3 : atk >= 2 ? 2 : 1;
			return getTurnCnt(player, "attr_atk") < maxTimes;
		},
		async content(_e, trigger, player) {
			incTurnCnt(player, "attr_atk");
			const atk = snap(player).attrPoints?.atk || 0;
			const bonus = atk >= 5 && getTurnCnt(player, "attr_atk") === 1 ? 2 : 1;
			trigger.num += bonus;
			game.log(player, `触发将灵属性【强击】，此伤害 +${bonus}`);
		},
	},

	// ======================== 装备附加词条汇总技能 ========================
	fh_equip_affixes: {
		charlotte: true,
		superCharlotte: true,
		forced: true,
		silent: true,
		popup: false,
		priority: 1, // damageBegin2 早于刀类阈值(-1)，damageBegin4 晚于无限次免费减伤(2)早于代价转化(-2)
		mod: {
			maxHandcard(player, num) {
				return num + (snap(player).affixTotals?.max_hand || 0);
			},
			attackRange(player, num) {
				return num + (snap(player).affixTotals?.attack_range || 0);
			},
			cardUsable(card, player, num) {
				if (card.name !== "sha") return num;
				return num + (snap(player).affixTotals?.slash_limit || 0);
			},
		},
		trigger: {
			source: "damageBegin2",
			player: ["damageBegin4", "phaseZhunbeiBegin", "phaseJieshuBegin", "recoverBegin"],
		},
		filter(event, player, name) {
			const af = snap(player).affixTotals || {};
			if (name === "damageBegin2") {
				if (af.first_slash_dmg && event.card?.name === "sha" && getTurnCnt(player, "af_slash") < 1) return true;
				if (af.trick_dmg && event.card && get.type(event.card) === "trick" && getTurnCnt(player, "af_trick") < 1) return true;
				if (af.nature_dmg && event.nature && getTurnCnt(player, "af_nature") < 1) return true;
				return false;
			}
			if (name === "damageBegin4") return !!(af.big_dmg_reduce && event.num > 1 && getRoundCnt(player, "af_reduce") < 1);
			if (name === "phaseZhunbeiBegin") return !!(af.turn_start_draw > 0);
			if (name === "phaseJieshuBegin") return !!(af.turn_end_draw > 0);
			if (name === "recoverBegin") return !!(af.heal_bonus > 0 && getTurnCnt(player, "af_heal") < 1);
			return false;
		},
		async content(event, trigger, player) {
			const af = snap(player).affixTotals || {};
			const tn = event.triggername;
			if (tn === "damageBegin2") {
				let add = 0;
				if (af.first_slash_dmg && trigger.card?.name === "sha" && getTurnCnt(player, "af_slash") < 1) {
					incTurnCnt(player, "af_slash");
					add += af.first_slash_dmg;
				}
				if (af.trick_dmg && trigger.card && get.type(trigger.card) === "trick" && getTurnCnt(player, "af_trick") < 1) {
					incTurnCnt(player, "af_trick");
					add += af.trick_dmg;
				}
				if (af.nature_dmg && trigger.nature && getTurnCnt(player, "af_nature") < 1) {
					incTurnCnt(player, "af_nature");
					add += af.nature_dmg;
				}
				if (add > 0) {
					logSp(player, "fh_equip_affixes");
					trigger.num += add;
					game.log(player, `装备词条生效，此伤害 +${add}`);
				}
			} else if (tn === "damageBegin4") {
				incRoundCnt(player, "af_reduce");
				logSp(player, "fh_equip_affixes");
				trigger.num = Math.max(1, trigger.num - af.big_dmg_reduce);
				game.log(player, `装备词条【坚韧】生效，此伤害 -${af.big_dmg_reduce}`);
			} else if (tn === "phaseZhunbeiBegin") {
				const n = rollStackedProbCount(af.turn_start_draw, 3);
				if (n > 0) {
					logSp(player, "fh_equip_affixes");
					await player.draw(n);
				}
			} else if (tn === "phaseJieshuBegin") {
				const n = rollStackedProbCount(af.turn_end_draw, 3);
				if (n > 0) {
					logSp(player, "fh_equip_affixes");
					await player.draw(n);
				}
			} else if (tn === "recoverBegin") {
				// 命中概率后再消耗每回合次数，避免未触发白白吞掉机会；叠加超 100% 时自动转化为额外回复量
				const n = rollStackedProbCount(af.heal_bonus, 3);
				if (n > 0) {
					incTurnCnt(player, "af_heal");
					logSp(player, "fh_equip_affixes");
					trigger.num += n;
					game.log(player, `装备词条【回血增效】生效，本次回复 +${n}`);
				}
			}
		},
	},

	...equipSkills,

	// ======================== S 级将灵（21 个，含 21 sk1 + 1 点化 + 21 sk2） ========================

	// 1. 曹纯：缮甲 / 骁锐
	fh_sp_caochun_1: {
		charlotte: true,
		forced: true,
		trigger: { global: "phaseUseBegin" },
		filter(e, player) {
			const q = qIdx(player);
			if (q === 0 && e.player !== player) return false;
			const limit = q >= 3 ? 3 : q >= 1 ? 2 : 1;
			return getRoundCnt(player, "cc_1") < limit;
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_caochun_1", "sk1")) return;
			incRoundCnt(player, "cc_1");
			const q = qIdx(player);
			const drawN = q >= 3 ? randInt(2, 4) : q === 2 ? randInt(1, 3) : q === 1 ? randInt(1, 2) : 1;
			await player.draw(drawN);
			if (trigger.player === player) {
				const targets = await pickTarget(player, "【灵·缮甲】可视为使用一张【杀】", t => t !== player && player.canUse({ name: "sha", isCard: true }, t, false));
				if (targets.length) {
					const card = { name: "sha", isCard: true };
					const evt = player.useCard({ card, targets: [targets[0]], addCount: false });
					if (q >= 3) {
						// useCard 返回事件时 directHit 尚未初始化，直接赋数组（content.ts 会保留）
						evt.directHit = Array.isArray(evt.directHit) ? evt.directHit.concat(targets) : targets.slice();
						evt.baseDamage = (evt.baseDamage || 1) + randInt(1, 2);
					} else if (q === 2) {
						evt.baseDamage = (evt.baseDamage || 1) + 1;
					}
					await evt;
				}
			}
		},
	},
	fh_sp_caochun_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter(e, player) {
			const q = qIdx(player);
			return e.num > 0 && e.player !== player && (q >= 3 || e.player.isDamaged()) && getTurnCnt(player, "cc_2") < q + 1;
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_caochun_2", "sk2", trigger.player)) return;
			incTurnCnt(player, "cc_2");
			const q = qIdx(player);
			const n = randInt(1, q + 1);
			await gainRandomCards(player, trigger.player, n, "he");
			const add = randInt(1, q + 1);
			trigger.num += add;
			game.log(player, `的【骁锐】令此伤害 +${add}`);
		},
	},

	// 2. 曹婴：凌人 / 伏间
	fh_sp_caoying_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered", source: "damageBegin2", global: "useCardAfter" },
		filter(e, player, name) {
			if (name === "useCardAfter") {
				return Boolean(player.storage._fhCyLingren?.some(item => item.parent === e));
			}
			if (name === "damageBegin2") {
				if (!player.storage._fhCyLingren?.length) return false;
				if (typeof e.notLink === "function" && !e.notLink()) return false;
				const useEvt = e.getParent?.("useCard", true);
				return player.storage._fhCyLingren.some(item => item.targetId === e.player?.playerid && (useEvt === item.parent || (item.card && e.card === item.card)));
			}
			const q = qIdx(player);
			if (q < 2 && !(typeof player.isPhaseUsing === "function" ? player.isPhaseUsing() : _status.currentPhase === player)) return false;
			if (!e.card || (e.card.name !== "sha" && !get.tag(e.card, "damage"))) return false;
			const cands = (e.targets || (e.target ? [e.target] : [])).filter(Boolean);
			return e.isFirstTarget && cands.length > 0 && getTurnCnt(player, "cy_1") < (q >= 3 ? 2 : 1);
		},
		async content(event, trigger, player) {
			const tn = event.triggername;
			if (tn === "useCardAfter") {
				player.storage._fhCyLingren = (player.storage._fhCyLingren || []).filter(item => item.parent !== trigger);
				return;
			}
			if (tn === "damageBegin2") {
				const list = player.storage._fhCyLingren || [];
				const useEvt = trigger.getParent?.("useCard", true);
				const idx = list.findIndex(item => item.targetId === trigger.player?.playerid && (useEvt === item.parent || (item.card && trigger.card === item.card)));
				if (idx !== -1) {
					const [item] = list.splice(idx, 1);
					trigger.num += item.add;
					game.log(player, "的【凌人】生效，对", trigger.player, `伤害 +${item.add}`);
				}
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_caoying_1", "sk1")) return;
			incTurnCnt(player, "cy_1");
			const q = qIdx(player);
			const cands = (trigger.targets || (trigger.target ? [trigger.target] : [])).filter(t => t && t.isAlive());
			if (!cands.length) return;
			const dmgAdd = q >= 2 ? randInt(1, 2) : 1;
			let target = cands[0];
			if (cands.length > 1) {
				const picked = await pickTarget(player, `【灵·凌人】选择一个目标，使此牌对其伤害 +${dmgAdd}`, t => cands.includes(t), 1, true);
				target = picked[0] || cands.find(t => t.side !== player.side) || cands[0];
			}
			// 改用 damageBegin2 精确加伤，兼容南蛮/万箭/火攻（本体不读取 extraDamage）
			const parent = trigger.getParent();
			player.storage._fhCyLingren ??= [];
			player.storage._fhCyLingren.push({ parent, card: trigger.card, targetId: target.playerid, add: dmgAdd });
			game.log(player, "的【凌人】指定", target, "，此", trigger.card, `对其伤害 +${dmgAdd}`);
			await player.draw(q >= 2 ? randInt(1, 3) : q === 1 ? randInt(1, 2) : 1);
			if (q >= 3) {
				const jx = resolveSkillId(["new_rejianxiong", "rejianxiong", "jianxiong"]);
				const xs = resolveSkillId(["rexingshang", "xingshang"]);
				if (jx) player.addTempSkill(jx, { player: "phaseBegin" });
				if (xs) player.addTempSkill(xs, { player: "phaseBegin" });
			}
		},
	},
	fh_sp_caoying_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseJieshuBegin"] },
		filter(_e, player, name) {
			if (name === "phaseZhunbeiBegin" && qIdx(player) < 1) return false;
			return game.hasPlayer(t => t !== player && t.countCards("h") > 0);
		},
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_caoying_2", "sk2")) return;
			const q = qIdx(player);
			const ts = await pickTarget(player, "【灵·伏间】选择一名其他角色观看其手牌", t => t !== player && t.countCards("h") > 0);
			if (!ts.length) return;
			const target = ts[0];
			const hsCount = target.countCards("h");
			if (hsCount <= 0) return;
			const maxPick = Math.min(2, hsCount);
			// 必须使用单对象具名参数，否则 choosePlayerCard 会将第 4 参数对象误作卡牌 filter 导致背面且全灰禁选
			const res = await player
				.choosePlayerCard({
					target,
					position: "h",
					selectButton: [1, maxPick],
					visible: true,
					forced: false,
					prompt: q >= 2 ? `【灵·伏间】观看手牌，可获得其中至多 ${maxPick} 张牌` : `【灵·伏间】观看手牌，可弃置其中至多 ${maxPick} 张牌`,
				})
				.forResult();
			const cards = res?.bool && Array.isArray(res.links) ? res.links : [];
			if (!cards.length) return;
			if (q >= 2) {
				await player.gain({ cards, source: target, animate: "gain2" });
				if (q >= 3 && cards.length === 2 && get.color(cards[0]) === get.color(cards[1]) && target.isAlive()) {
					await target.damage({ num: 1, source: player });
				}
			} else {
				await target.discard({ cards });
			}
		},
	},

	// 3. 关索：撷芳 / 征南
	fh_sp_guansuo_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd"], source: "damageBegin2" },
		filter(e, player, name) {
			if (name === "phaseUseBegin") return true;
			if (name === "phaseUseEnd") return Boolean(player.storage.fh_gs_x || player.storage.fh_gs_dmgLeft);
			return e.card?.name === "sha" && (player.storage.fh_gs_dmgLeft || 0) > 0 && (player.storage.fh_gs_x || 0) > 0;
		},
		mod: {
			globalFrom: (from, _to, dist) => dist - (from.storage.fh_gs_x || 0),
			cardUsable: (card, player, num) => (card.name === "sha" ? num + (player.storage.fh_gs_x || 0) : num),
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_gs_x = 0;
				player.storage.fh_gs_dmgLeft = 0;
				return;
			}
			if (event.triggername === "damageBegin2") {
				player.storage.fh_gs_dmgLeft--;
				const add = player.storage.fh_gs_x || 0;
				trigger.num += add;
				logSp(player, "fh_sp_guansuo_1", trigger.player);
				game.log(player, `的【撷芳】令此【杀】伤害 +${add}`);
				return;
			}
			const q = qIdx(player);
			const females = game.countPlayer(p => p.hasSex("female"));
			const x = q >= 2 ? females + 1 : females;
			if (x <= 0) return;
			if (!tryTriggerSp(player, "fh_sp_guansuo_1", "sk1")) return;
			player.storage.fh_gs_x = x;
			player.storage.fh_gs_dmgLeft = q >= 3 ? 2 : q === 2 ? 1 : 0;
			game.log(player, `本阶段距离 -${x}、出【杀】次数 +${x}`);
			if (q >= 2 && x > 0) await player.draw(x);
		},
	},
	fh_sp_guansuo_2: {
		charlotte: true,
		forced: true,
		trigger: { global: ["dying", "damageEnd"] },
		filter(e, player, name) {
			const q = qIdx(player);
			if (q >= 3) {
				if (name !== "damageEnd") return false;
				return e.player.hp <= player.hp && getTurnCnt(player, `gs2_${e.player.playerid}`) < 1;
			}
			if (name !== "dying") return false;
			return getTurnCnt(player, q >= 2 ? `gs2_${e.player.playerid}` : "gs2") < 1;
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_guansuo_2", "sk2")) return;
			const q = qIdx(player);
			incTurnCnt(player, q >= 2 ? `gs2_${trigger.player.playerid}` : "gs2");
			await player.draw(randInt(1, q >= 2 ? 3 : 2));
			if (q >= 2) {
				const opts = ["武圣", "当先", "制蛮", "回复1点体力"];
				const res = await player.chooseControl(opts).set("prompt", "【灵·征南】选择一个技能获得直到回合结束，或回复 1 点体力").forResult();
				const map = {
					武圣: resolveSkillId(["rewusheng", "wusheng"]),
					当先: resolveSkillId(["dangxian"]),
					制蛮: resolveSkillId(["zhiman"]),
				};
				const sk = map[res?.control];
				if (sk && !player.hasSkill(sk)) player.addTempSkill(sk, { player: "phaseEnd" });
				else if (player.isDamaged()) await player.recover(1);
			}
		},
	},

	// 4. 花鬘：蛮嗣 / 系力
	fh_sp_huaman_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd", "useCard2"], source: "damageBegin2" },
		filter(e, player, name) {
			if (name === "phaseUseBegin") return game.hasPlayer(t => t !== player);
			const marks = player.storage.fh_hm_marks || [];
			if (!marks.length) return false;
			if (name === "phaseUseEnd") return true;
			if (name === "damageBegin2") return marks.includes(e.player.playerid);
			return qIdx(player) >= 3 && ["sha", "juedou", "huogong"].includes(e.card?.name) && getTurnCnt(player, "hm_add") < 2;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_hm_marks = [];
				return;
			}
			if (event.triggername === "damageBegin2") {
				trigger.num += 1;
				logSp(player, "fh_sp_huaman_1", trigger.player);
				game.log(player, "的【蛮嗣】令此伤害 +1");
				return;
			}
			if (event.triggername === "useCard2") {
				const marks = player.storage.fh_hm_marks || [];
				const cands = game.filterPlayer(t => marks.includes(t.playerid) && !trigger.targets.includes(t) && player.canUse(trigger.card, t, false));
				if (!cands.length) return;
				const ts = await pickTarget(player, "【灵·蛮嗣】可额外指定一名标记角色为目标", t => cands.includes(t));
				if (ts.length) {
					incTurnCnt(player, "hm_add");
					logSp(player, "fh_sp_huaman_1", ts[0]);
					trigger.targets.add(ts[0]);
				}
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_huaman_1", "sk1")) return;
			const q = qIdx(player);
			const maxT = q >= 3 ? 3 : q >= 2 ? 2 : 1;
			const ts = await pickTarget(player, `【灵·蛮嗣】选择至多 ${maxT} 名其他角色（本阶段对其伤害+1）`, t => t !== player, maxT);
			player.storage.fh_hm_marks = ts.map(t => t.playerid);
		},
	},
	fh_sp_huaman_2: {
		charlotte: true,
		forced: true,
		trigger: { global: "damageBegin2" },
		filter(e, player) {
			return e.num > 0 && e.source && e.source !== player && _status.currentPhase === e.source && getTurnCnt(player, "hm_2") < (qIdx(player) >= 2 ? 2 : 1);
		},
		async content(_e, trigger, player) {
			// 限制的是前几次伤害，未命中也占一次判定机会。
			incTurnCnt(player, "hm_2");
			if (!tryTriggerSp(player, "fh_sp_huaman_2", "sk2", trigger.source)) return;
			const q = qIdx(player);
			const n = q >= 3 ? randInt(1, 2) : 1;
			await player.draw(n);
			if (trigger.source.isAlive()) await trigger.source.draw(n);
			if (q >= 1) trigger.num += 1;
		},
	},

	// 5. 灵雎：竭缘 / 焚心
	fh_sp_lingju_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2", player: "damageBegin4" },
		filter(e, player, name) {
			if (e.num <= 0) return false;
			const q = qIdx(player);
			if (q < 2) {
				return player.countCards("he") > 0 && getTurnCnt(player, "lj_any") < 1;
			}
			if (name === "damageBegin2") return getTurnCnt(player, "lj_atk") < 1;
			return getTurnCnt(player, "lj_def") < 1;
		},
		async content(event, trigger, player) {
			const q = qIdx(player);
			if (!rollSp(player, "sk1")) return;
			if (q < 2) {
				const isAtk = event.triggername === "damageBegin2";
				const res = await player
					.chooseCard({
						prompt: isAtk ? "【灵·竭缘】可弃置一张牌令此伤害 +1" : "【灵·竭缘】可弃置一张牌令此伤害 -1",
						position: "he",
						selectCard: 1,
						forced: false,
					})
					.forResult();
				if (!res?.bool || !res.cards?.length) return;
				logSp(player, "fh_sp_lingju_1");
				incTurnCnt(player, "lj_any");
				await player.discard({ cards: res.cards });
				if (isAtk) trigger.num += 1;
				else reduceDamage(trigger, 1);
				return;
			}
			logSp(player, "fh_sp_lingju_1");
			if (event.triggername === "damageBegin2") {
				incTurnCnt(player, "lj_atk");
				trigger.num += q >= 3 ? randInt(1, 2) : 1;
			} else {
				incTurnCnt(player, "lj_def");
				reduceDamage(trigger, q >= 3 ? randInt(1, 2) : 1);
			}
		},
	},
	fh_sp_lingju_2: {
		charlotte: true,
		forced: true,
		trigger: { global: ["dieAfter", "dying"] },
		filter(_e, player, name) {
			const q = qIdx(player);
			if (q < 2) return name === "dieAfter";
			return name === "dying" && getTurnCnt(player, "lj_2") < 1;
		},
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_lingju_2", "sk2")) return;
			const q = qIdx(player);
			if (q >= 2) incTurnCnt(player, "lj_2");
			await player.draw(q >= 3 ? randInt(3, 5) : 3);
			if (player.isDamaged()) await player.recover(q >= 1 ? randInt(1, 2) : 1);
		},
	},

	// 6. 年兽：反戈 / 寻猎
	fh_sp_nianshou_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_nianshou_1", "sk1")) return;
			const q = qIdx(player);
			await player.draw(q >= 2 ? 2 : randInt(1, 2));
			if (q >= 1 && trigger.source && trigger.source !== player && trigger.source.isAlive()) {
				await gainRandomCards(player, trigger.source, q >= 2 ? randInt(1, 2) : 1, "he");
				if (q >= 3 && trigger.source.isAlive()) await trigger.source.damage({ num: randInt(1, 2), source: player });
			}
		},
	},
	fh_sp_nianshou_2: {
		charlotte: true,
		forced: true,
		trigger: { global: "phaseEnd" },
		filter(e, player) {
			if (!e.player || !e.player.isAlive()) return false;
			if (getRoundCnt(player, "ns_2") >= 2) return false;
			const q = qIdx(player);
			if (q < 2 && e.player === player) return false;
			if (q < 3 && !e.player.isDamaged()) return false;
			return true;
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_nianshou_2", "sk2", trigger.player)) return;
			incRoundCnt(player, "ns_2");
			const t = trigger.player;
			const q = qIdx(player);
			const opts = q >= 3 ? ["回复1血并摸2牌", "造成1伤并弃2牌"] : q === 2 ? ["回复1血并摸1牌", "造成1伤并弃1牌"] : q === 1 ? ["回复1点体力", "造成1点伤害"] : ["摸1张牌", "随机弃1张牌"];
			const res = await player
				.chooseControl(opts)
				.set("prompt", `【灵·寻猎】对 ${get.translation(t)} 选择一项`)
				.forResult();
			const isHelp = res?.control === opts[0];
			if (isHelp) {
				if (q >= 1 && t.isDamaged()) await t.recover(1);
				if (q === 0 || q === 2) await t.draw(1);
				else if (q >= 3) await t.draw(2);
			} else {
				if (q >= 1) await t.damage({ num: 1, source: player });
				if (t.isAlive()) {
					if (q === 0 || q === 2) await discardRandomCards(t, 1, "he");
					else if (q >= 3) await discardRandomCards(t, 2, "he");
				}
			}
		},
	},

	// 7. 神曹操：飞影 / 归心
	fh_sp_shen_caocao_1: {
		charlotte: true,
		forced: true,
		trigger: { global: ["phaseZhunbeiBegin", "phaseEnd"] },
		filter(e, player, name) {
			if (name === "phaseEnd") return e.player === player.storage.fh_scc_from;
			return e.player !== player && getRoundCnt(player, "scc_1") < (qIdx(player) >= 2 ? 2 : 1);
		},
		mod: {
			globalTo: (from, to, dist) => (to.storage.fh_scc_from === from ? dist + (qIdx(to) >= 2 ? 2 : 1) : dist),
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseEnd") {
				player.storage.fh_scc_from = null;
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_shen_caocao_1", "sk1", trigger.player)) return;
			incRoundCnt(player, "scc_1");
			player.storage.fh_scc_from = trigger.player;
			const q = qIdx(player);
			await player.draw(q >= 1 ? randInt(1, 2) : 1);
			if (q >= 2 && player.isDamaged()) await player.recover(1);
		},
	},
	fh_sp_shen_caocao_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter: (_e, player) => game.hasPlayer(t => t !== player && (t.countCards("h") > 0 || (qIdx(player) >= 2 && t.countCards("e") > 0))),
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_shen_caocao_2", "sk2")) return;
			const q = qIdx(player);
			const others = game.filterPlayer(t => t !== player);
			if (!others.length) return;
			const targets = q >= 1 ? await pickTarget(player, "【灵·归心】选择任意名其他角色各随机获得一张手牌", t => t !== player, others.length) : others;
			for (const t of targets) {
				if (!t.isAlive()) continue;
				const hadH = t.countCards("h");
				const hadE = t.countCards("e");
				if (hadH > 0) await gainRandomCards(player, t, 1, "h");
				if (q >= 2 && t.isAlive() && hadE > 0) await discardRandomCards(t, 1, "e");
				if (q >= 3 && t.isAlive() && ((hadH > 0 && t.countCards("h") === 0) || (hadE > 0 && t.countCards("e") === 0))) {
					await t.loseHp(1);
				}
			}
		},
	},

	// 8. 神关羽：武神 / 武魂
	fh_sp_shen_guanyu_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_shen_guanyu_1", "sk1")) return;
			const q = qIdx(player);
			const maxT = q >= 3 ? 3 : 2;
			const targets = await pickTarget(player, `【灵·武神】视为对至多 ${maxT} 名角色各使用一张【杀】`, t => t !== player, maxT);
			for (const t of targets) {
				if (!t.isAlive()) continue;
				const evt = player.useCard({ card: { name: "sha", isCard: true }, targets: [t], addCount: false });
				await evt;
				if (q >= 2 && player.isAlive()) {
					const dmgs = player.getHistory?.("sourceDamage", h => h.getParent?.("useCard", true) === evt) || [];
					if (dmgs.length) await player.draw(dmgs.length);
				}
			}
		},
	},
	fh_sp_shen_guanyu_2: {
		charlotte: true,
		forced: true,
		marktext: "魇",
		intro: {
			name: "梦魇",
			content: "当前拥有 # 个梦魇标记",
			markcount: (_s, p) => p.storage.fh_sp_shen_guanyu_2 || 0,
		},
		trigger: { global: ["damageEnd", "phaseEnd"] },
		filter(e, player, name) {
			if (name === "phaseEnd") return (player.storage.fh_sp_shen_guanyu_2 || 0) > 0 && e.player && e.player !== player && e.player.isAlive();
			return _status.currentPhase !== player && get.distance(e.player, player) <= 1;
		},
		async content(event, trigger, player) {
			const q = qIdx(player);
			const cap = q >= 3 ? 5 : q === 2 ? 4 : q === 1 ? 3 : 1;
			if (event.triggername === "damageEnd") {
				if (!tryTriggerSp(player, "fh_sp_shen_guanyu_2", "sk2")) return;
				player.storage.fh_sp_shen_guanyu_2 = Math.min(cap, (player.storage.fh_sp_shen_guanyu_2 || 0) + 1);
				player.markSkill("fh_sp_shen_guanyu_2");
			} else {
				const raw = player.storage.fh_sp_shen_guanyu_2 || 0;
				const x = Math.min(cap, raw);
				player.storage.fh_sp_shen_guanyu_2 = 0;
				player.unmarkSkill("fh_sp_shen_guanyu_2");
				if (x > 0) {
					logSp(player, "fh_sp_shen_guanyu_2", trigger.player);
					const lose = q === 1 ? randInt(1, x) : q === 0 ? 1 : x;
					await trigger.player.loseHp(lose);
				}
			}
		},
	},

	// 9. 神陆逊：军略 / 绽火
	fh_sp_shen_luxun_1: {
		charlotte: true,
		forced: true,
		marktext: "略",
		intro: {
			name: "军略",
			content: "当前拥有 # 个军略标记",
			markcount: (_s, p) => p.storage.fh_sp_shen_luxun_1 || 0,
		},
		trigger: { source: "damageEnd", player: "damageEnd" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_shen_luxun_1", "sk1")) return;
			const q = qIdx(player);
			const cap = Math.min(5, q + 2);
			const add = q >= 3 ? randInt(1, 2) : 1;
			player.storage.fh_sp_shen_luxun_1 = Math.min(cap, (player.storage.fh_sp_shen_luxun_1 || 0) + add);
			player.markSkill("fh_sp_shen_luxun_1");
			if (q >= 1) await player.draw(q >= 2 ? randInt(1, 2) : 1);
		},
	},
	fh_sp_shen_luxun_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseEnd" },
		filter: (_e, player) => (player.storage.fh_sp_shen_luxun_1 || 0) > 0,
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_shen_luxun_2", "sk2")) return;
			const ts = await pickTarget(player, "【灵·绽火】移去全部军略标记，选择一名其他角色", t => t !== player);
			if (!ts.length) return;
			const target = ts[0];
			const q = qIdx(player);
			const n = player.storage.fh_sp_shen_luxun_1 || 0;
			player.storage.fh_sp_shen_luxun_1 = 0;
			player.unmarkSkill("fh_sp_shen_luxun_1");
			if (q >= 3) {
				await target.link(true);
				const equips = target.getCards("e");
				if (equips.length) await target.discard({ cards: equips });
				if (target.isAlive()) await discardRandomCards(target, n, "h");
				if (target.isAlive() && n > 0) await target.damage({ num: n, source: player, nature: "fire" });
			} else {
				await discardRandomCards(target, n, "he");
				if (target.isAlive() && q >= 1) {
					await target.damage({ num: q === 2 ? randInt(1, 2) : 1, source: player, nature: "fire" });
				}
			}
		},
	},

	// 10. 神吕蒙：涉猎 / 攻心
	fh_sp_shen_lvmeng_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseDrawBegin", "phaseEnd"] },
		filter: (_e, player, name) => (name === "phaseEnd" ? Boolean(player.storage.fh_slm_cards?.length) : true),
		mod: {
			ignoredHandcard: (card, player) => (player.storage.fh_slm_cards || []).includes(card),
			cardDiscardable: (card, player, name) => (name === "phaseDiscard" && (player.storage.fh_slm_cards || []).includes(card) ? false : undefined),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseEnd") {
				player.storage.fh_slm_cards = [];
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_shen_lvmeng_1", "sk1")) return;
			const q = qIdx(player);
			const maxSuits = q >= 3 ? 4 : q === 2 ? 3 : 2;
			const gained = [];
			for (const s of sampleUnique(["spade", "heart", "club", "diamond"], 4)) {
				if (gained.length >= maxSuits) break;
				const found = findDiscardCards(c => get.suit(c) === s && !gained.includes(c), 1);
				if (found.length) gained.push(found[0]);
			}
			if (gained.length) {
				await player.gain({ cards: gained, animate: "gain2" });
				if (q >= 1) player.storage.fh_slm_cards = gained;
			}
		},
	},
	fh_sp_shen_lvmeng_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered" },
		filter(e, player) {
			if (_status.currentPhase !== player || !e.isFirstTarget) return false;
			if (getTurnCnt(player, "slm_2") >= (qIdx(player) >= 3 ? 3 : qIdx(player) >= 1 ? 2 : 1)) return false;
			const cands = (e.targets || (e.target ? [e.target] : [])).filter(t => t && t !== player && t.countCards("h") > 0);
			return cands.length > 0;
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_shen_lvmeng_2", "sk2")) return;
			incTurnCnt(player, "slm_2");
			const q = qIdx(player);
			const cands = (trigger.targets || (trigger.target ? [trigger.target] : [])).filter(t => t && t !== player && t.isAlive() && t.countCards("h") > 0);
			if (!cands.length) return;
			let target = cands[0];
			if (cands.length > 1) {
				const picked = await pickTarget(player, "【灵·攻心】选择一名目标观看其手牌", t => cands.includes(t), 1, true);
				target = picked[0] || cands[0];
			}
			const hasRed = target.countCards("h", c => get.color(c) === "red") > 0;
			if (q < 2 && !hasRed) {
				// 普通/稀有仅可获得红色牌；若目标无红牌，仍弹出明牌观牌框
				await player.viewHandcards(target);
				game.log(player, "观看了", target, "的手牌（无红色牌可获得）");
				return;
			}
			// 必须使用单对象具名参数，确保 visible: true 生效且不误作卡牌过滤器
			const opts = {
				target,
				position: "h",
				selectButton: 1,
				visible: true,
				forced: false,
				prompt: q < 2 ? "【灵·攻心】观看手牌并可获得其中一张红色牌" : "【灵·攻心】观看手牌并可获得其中一张手牌",
			};
			if (q < 2) {
				opts.filterButton = button => get.color(button.link) === "red";
			}
			const res = await player.choosePlayerCard(opts).forResult();
			if (res?.bool && res.links?.length) {
				await player.gain({ cards: res.links, source: target, animate: "gain2" });
			}
		},
	},

	// 11. 神赵云：绝境 / 龙魂
	fh_sp_shen_zhaoyun_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseJieshuBegin", "dying", "dyingAfter"] },
		filter(_e, player, name) {
			const q = qIdx(player);
			if (name === "phaseZhunbeiBegin" && q < 2) return false;
			if (name === "phaseJieshuBegin" && q < 3) return false;
			return getTurnCnt(player, "szy_1") < 3;
		},
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_shen_zhaoyun_1", "sk1")) return;
			incTurnCnt(player, "szy_1");
			const q = qIdx(player);
			const drawN = q >= 3 ? randInt(2, 4) : q === 2 ? randInt(2, 3) : q === 1 ? randInt(1, 3) : randInt(1, 2);
			await player.draw(drawN);
			if (player.isDamaged()) await player.recover(1);
		},
	},
	fh_sp_shen_zhaoyun_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["useCard", "respond"] },
		filter(e, player, name) {
			const n = e.card?.name;
			if (name === "respond") return n === "shan" && qIdx(player) >= 2 && Boolean(_status.currentPhase && _status.currentPhase !== player && _status.currentPhase.isAlive());
			if (n === "sha" || n === "tao") return true;
			if (n === "shan" || n === "wuxie") return qIdx(player) >= 2 && Boolean(_status.currentPhase && _status.currentPhase !== player && _status.currentPhase.isAlive());
			return false;
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_shen_zhaoyun_2", "sk2")) return;
			const q = qIdx(player);
			const n = trigger.card.name;
			if (n === "sha" || n === "tao") {
				const add = q >= 3 ? randInt(1, 3) : q >= 1 ? randInt(1, 2) : 1;
				if (n === "sha") {
					trigger.baseDamage = (trigger.baseDamage || 1) + add;
					game.log(player, `的【龙魂】令此【杀】伤害 +${add}`);
				} else {
					// 使用【桃】救队友时应为【桃】的目标回血而非自己
					const recTarget = trigger.targets?.[0] || player;
					if (recTarget.isAlive() && recTarget.isDamaged()) await recTarget.recover(add);
				}
			} else if (_status.currentPhase && _status.currentPhase !== player && _status.currentPhase.isAlive()) {
				await gainRandomCards(player, _status.currentPhase, q >= 3 ? 2 : 1, "he");
			}
		},
	},

	// 12. 神周瑜：琴音 / 业炎
	fh_sp_shen_zhouyu_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_shen_zhouyu_1", "sk1")) return;
			const q = qIdx(player);
			if (q === 0) {
				const ts = await pickTarget(player, "【灵·琴音】选择一名角色失去 1 点体力", () => true, 1);
				if (ts.length) await ts[0].loseHp(1);
				return;
			}
			const maxT = q >= 2 ? 2 : 1;
			const ts = await pickTarget(player, `【灵·琴音】选择至多 ${maxT} 名角色令其失去或回复 1 点体力`, () => true, maxT);
			for (const t of ts) {
				if (!t.isAlive()) continue;
				if (t.side === player.side && t.isDamaged()) await t.recover(1);
				else await t.loseHp(1);
			}
		},
	},
	fh_sp_shen_zhouyu_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_shen_zhouyu_2", "sk2")) return;
			const q = qIdx(player);
			const dmgDesc = q >= 3 ? "2" : q === 2 ? "1~2" : "1";
			const ts = await pickTarget(player, `【灵·业炎】选择至多 2 名角色各造成 ${dmgDesc} 点火焰伤害`, t => t !== player, 2);
			for (const t of ts) {
				if (!t.isAlive()) continue;
				await t.damage({ num: q >= 3 ? 2 : q === 2 ? randInt(1, 2) : 1, source: player, nature: "fire" });
			}
		},
	},

	// 13. 司马一一：懿佐 / 拯危
	fh_sp_sima_yiyi_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_sima_yiyi_1", "sk1")) return;
			const ts = await pickTarget(player, "【灵·懿佐】选择一名其他角色（造成伤害并获得牌）", t => t !== player);
			if (!ts.length) return;
			const q = qIdx(player);
			let dmg;
			let steal;
			if (q === 0) {
				dmg = 1;
				steal = 1;
			} else if (q === 1) {
				dmg = 2;
				steal = 2;
			} else {
				const total = q >= 3 ? 6 : 5;
				dmg = randInt(1, total - 1);
				steal = total - dmg;
			}
			await ts[0].damage({ num: dmg, source: player });
			if (ts[0].isAlive() && steal > 0) await gainRandomCards(player, ts[0], steal, "he");
		},
	},
	fh_sp_sima_yiyi_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "gainEnd" },
		filter: (e, player) => e.cards?.length > 0 && getTurnCnt(player, "smyy_2") < 1,
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_sima_yiyi_2", "sk2")) return;
			incTurnCnt(player, "smyy_2");
			const q = qIdx(player);
			const n = q >= 3 ? Math.min(5, trigger.cards.length) : q >= 1 ? 2 : 1;
			const maxT = q >= 2 ? 2 : 1;
			const ts = await pickTarget(player, `【灵·拯危】令至多 ${maxT} 名角色各摸 ${n} 张牌`, () => true, maxT);
			for (const t of ts) {
				if (t.isAlive()) await t.draw(n);
			}
		},
	},

	// 14. 伍六七：飞剪 / 削发
	fh_sp_wuliuqi_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseEnd" },
		filter: (_e, player) => qIdx(player) >= 1 || player.countCards("he", c => get.type(c) === "equip") > 0,
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_wuliuqi_1", "sk1")) return;
			const q = qIdx(player);
			const equips = player.getCards("he", c => get.type(c) === "equip");
			let discarded = 0;
			if (equips.length) {
				// 使用 [1, n] + forced:false 允许玩家点取消不弃牌，避免 [0, n] 在部分 UI 下异常
				const res = await player
					.chooseCard({
						prompt: "【灵·飞剪】可弃置任意张装备牌以增加伤害点数（取消则不弃）",
						position: "he",
						selectCard: [1, equips.length],
						forced: false,
						filterCard: c => get.type(c) === "equip",
					})
					.forResult();
				if (res?.bool && res.cards?.length) {
					discarded = res.cards.length;
					await player.discard({ cards: res.cards });
				}
			}
			const base = q >= 3 ? 2 : q >= 1 ? 1 : 0;
			let rem = Math.min(10, discarded + base);
			if (rem <= 0) return;
			const perCap = q + 2; // 普通2 / 稀有3 / 史诗4 / 传说5
			const aliveEnemies = game.countPlayer(t => t !== player);
			if (!aliveEnemies) return;
			const ts = await pickTarget(player, `【灵·飞剪】选择目标承受共计至多 ${rem} 点伤害（每人至多 ${perCap} 点）`, t => t !== player, Math.min(aliveEnemies, rem));
			if (!ts.length) return;
			const per = Math.max(1, Math.floor(rem / ts.length));
			for (let i = 0; i < ts.length && rem > 0; i++) {
				if (!ts[i].isAlive()) continue;
				const d = i === ts.length - 1 ? Math.min(perCap, rem) : Math.min(perCap, per);
				rem -= d;
				if (d > 0) await ts[i].damage({ num: d, source: player });
			}
		},
	},
	fh_sp_wuliuqi_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd" },
		filter: (e, player) => e.player !== player && e.player.isAlive() && getTurnCnt(player, "wlq_2") < (qIdx(player) >= 2 ? 2 : 1),
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_wuliuqi_2", "sk2", trigger.player)) return;
			incTurnCnt(player, "wlq_2");
			const q = qIdx(player);
			const n = q >= 3 ? randInt(2, 3) : q === 2 ? randInt(1, 3) : randInt(1, 2);
			await discardRandomCards(trigger.player, n, "he");
		},
	},

	// 15. 小杀：瑰杀 / 姝丽
	fh_sp_xiaosha_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd", "useCard"] },
		mod: {
			cardUsable: (card, player, num) => (card.name === "sha" ? num + (player.storage.fh_xs_add || 0) : num),
		},
		filter(e, player, name) {
			if (name === "phaseUseBegin") return true;
			if (name === "phaseUseEnd") return Boolean(player.storage.fh_xs_add || player.storage.fh_xs_active || player.storage.fh_xs_cnt);
			const maxDrawTimes = qIdx(player) >= 3 ? 3 : 2;
			return e.card?.name === "sha" && Boolean(player.storage.fh_xs_active) && (player.storage.fh_xs_cnt || 0) < maxDrawTimes;
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_xs_add = 0;
				player.storage.fh_xs_active = false;
				player.storage.fh_xs_cnt = 0;
				return;
			}
			if (event.triggername === "useCard") {
				player.storage.fh_xs_cnt = (player.storage.fh_xs_cnt || 0) + 1;
				logSp(player, "fh_sp_xiaosha_1");
				await player.draw(player.storage.fh_xs_cnt);
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_xiaosha_1", "sk1")) return;
			const q = qIdx(player);
			player.storage.fh_xs_add = q >= 3 ? randInt(2, 4) : q >= 1 ? randInt(1, 2) : 1;
			player.storage.fh_xs_active = true;
			player.storage.fh_xs_cnt = 0;
			game.log(player, `本阶段出【杀】次数 +${player.storage.fh_xs_add}，前 ${q >= 3 ? 3 : 2} 张【杀】摸牌`);
		},
	},
	fh_sp_xiaosha_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(event, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			const dmg = player.getHistory("sourceDamage").reduce((sum, damage) => sum + damage.num, 0);
			const q = qIdx(player);
			const minY = q >= 3 ? 3 : q === 2 ? 2 : 1;
			const maxY = (q + 1) * 2; // 2/4/6/8
			const y = Math.max(minY, Math.min(maxY, dmg));
			const cards = findDiscardCards(c => get.type(c) === "basic", y);
			if (!cards.length) return;
			logSp(player, "fh_sp_xiaosha_2");
			await player.gain({ cards, animate: "gain2" });
			await distributeSpiritCards(player, cards.length, cards);
		},
	},

	// 16. 小闪：闪魄 / 昙花
	fh_sp_xiaoshan_1: {
		charlotte: true,
		forced: true,
		trigger: { global: ["useCardAfter", "respondAfter"] },
		filter: (e, player) => e.card?.name === "shan" && getTurnCnt(player, "xsh_1") < 1,
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_xiaoshan_1", "sk1", trigger.player !== player ? trigger.player : null)) return;
			incTurnCnt(player, "xsh_1");
			const q = qIdx(player);
			const n = q >= 1 ? randInt(1, Math.min(3, q)) : 0;
			if (trigger.player === player) {
				if (q === 0) {
					const live = claimDiscardedCards(trigger.cards, { allowOrdering: true });
					if (live.length) await player.gain({ cards: live, animate: "gain2" });
				} else {
					await player.draw(n);
				}
			} else {
				if (q >= 1 && trigger.player?.isAlive()) {
					await discardRandomCards(trigger.player, n, "he");
				}
				const live = claimDiscardedCards(trigger.cards, { allowOrdering: true });
				if (live.length) await player.gain({ cards: live, animate: "gain2" });
			}
		},
	},
	fh_sp_xiaoshan_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_xiaoshan_2", "sk2")) return;
			const q = qIdx(player);
			const maxDisc = q + 1;
			const shans = player.getCards("h", c => c.name === "shan");
			if (shans.length) {
				// 使用 [1, max] + forced:false 允许玩家取消不弃牌
				const res = await player
					.chooseCard({
						prompt: q === 0 ? "【灵·昙花】可弃置 1 张【闪】（取消则不弃）" : `【灵·昙花】可弃置至多 ${maxDisc} 张【闪】并摸等量牌（取消则不弃）`,
						position: "h",
						selectCard: [1, Math.min(maxDisc, shans.length)],
						forced: false,
						filterCard: c => c.name === "shan",
					})
					.forResult();
				if (res?.bool && res.cards?.length) {
					await player.discard({ cards: res.cards });
					if (q >= 1) await player.draw(res.cards.length);
				} else if (q === 0) {
					return;
				}
			} else if (q === 0) {
				return;
			}
			// 同步统计公共弃牌堆与玩家私人弃牌堆中的【闪】
			const cap = (q + 1) * 2; // 2/4/6/8
			const x = Math.min(
				cap,
				countDiscardCards(c => c.name === "shan")
			);
			if (x > 0) {
				const ts = await pickTarget(player, `【灵·昙花】对一名角色造成 ${x} 点伤害`, t => t !== player);
				if (ts.length) await ts[0].damage({ num: x, source: player });
			}
		},
	},

	// 17. 张琪瑛：法箓 + 点化 / 真仪
	fh_sp_zhangqiying_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_zhangqiying_1", "sk1")) return;
			const q = qIdx(player);
			const needSuits = q >= 3 ? 4 : q === 2 ? 3 : 2;
			const gained = [];
			for (const s of sampleUnique(["spade", "heart", "club", "diamond"], 4)) {
				if (gained.length >= needSuits) break;
				const cs = findPlayerPileCards(player, c => get.suit(c) === s && !gained.includes(c), 1);
				if (cs.length) gained.push(cs[0]);
			}
			if (gained.length) {
				await player.gain({ cards: gained, animate: "gain2" });
				game.updateRoundNumber?.();
			}
			const nums = gained.map(c => get.number(c));
			if (new Set(nums).size < nums.length && q >= 3) {
				if (player.isDamaged()) await player.recover(1);
				const ts = await pickTarget(player, "【灵·法箓】获得相同点数牌，对至多 2 名其他角色各造成 1 点伤害", t => t !== player, 2);
				for (const t of ts) {
					if (t.isAlive()) await t.damage({ num: 1, source: player });
				}
			}
		},
	},
	fh_sp_zhangqiying_1b: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_zhangqiying_1b", "sk1b")) return;
			const q = qIdx(player);
			const n = q >= 3 ? 4 : q >= 1 ? 3 : 2;
			await player.chooseToGuanxing(n);
		},
	},
	fh_sp_zhangqiying_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2", player: "damageBegin4" },
		filter(e, player, name) {
			const lim = qIdx(player) >= 2 ? 2 : 1;
			if (name === "damageBegin2") return e.player !== player && getTurnCnt(player, "zqy_atk") < lim;
			return e.source && e.source !== player && e.num > 0 && getTurnCnt(player, "zqy_def") < lim;
		},
		async content(event, trigger, player) {
			const q = qIdx(player);
			if (event.triggername === "damageBegin2") {
				if (!tryTriggerSp(player, "fh_sp_zhangqiying_2", "sk2", trigger.player)) return;
				incTurnCnt(player, "zqy_atk");
				trigger.num += 1;
				if (q >= 2) await gainRandomCards(player, trigger.player, 1, "he");
			} else {
				if (!tryTriggerSp(player, "fh_sp_zhangqiying_2", "sk2", trigger.source)) return;
				incTurnCnt(player, "zqy_def");
				if (q >= 3) {
					trigger.cancel();
				} else {
					reduceDamage(trigger, q === 2 ? 2 : 1);
				}
				if (q >= 2 && trigger.source?.isAlive()) {
					await discardRandomCards(trigger.source, 2, "he");
				}
			}
		},
	},

	// 18. 赵襄：芳魂 / 扶汉
	fh_sp_zhaoxiang_1: {
		charlotte: true,
		forced: true,
		trigger: { global: "cardsDiscardAfter" },
		filter(event, player) {
			const action = getDiscardedAction(event)?.action;
			if (action?.player !== player || !["sha", "shan"].includes(action.card?.name)) return false;
			return getTurnCnt(player, "zx_1") < (qIdx(player) >= 3 ? 3 : qIdx(player) >= 1 ? 2 : 1);
		},
		async content(event, trigger, player) {
			const discarded = getDiscardedAction(trigger);
			if (!discarded || !tryTriggerSp(player, "fh_sp_zhaoxiang_1", "sk1")) return;
			incTurnCnt(player, "zx_1");
			const q = qIdx(player);
			await player.gain({ cards: claimDiscardedCards(discarded.cards), animate: "gain2" });
			if (q >= 2) {
				const maxDisc = q >= 3 ? 3 : 2;
				const ts = await pickTarget(player, q >= 3 ? `【灵·芳魂】可弃置一名其他角色至多 ${maxDisc} 牌、摸牌并造成 1 点伤害` : `【灵·芳魂】可弃置一名其他角色至多 ${maxDisc} 牌并摸牌`, t => t !== player);
				if (ts.length) {
					await discardRandomCards(ts[0], maxDisc, "he");
					await player.draw(randInt(1, maxDisc));
					if (q >= 3 && ts[0].isAlive()) await ts[0].damage({ num: 1, source: player });
				}
			}
		},
	},
	fh_sp_zhaoxiang_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd", player: ["damageEnd", "phaseEnd"] },
		filter(_e, player, name) {
			if (name === "phaseEnd") return Boolean(player.storage.fh_zx_sks?.length);
			const lim = qIdx(player) >= 3 ? 3 : qIdx(player) >= 2 ? 2 : 1;
			return getTurnCnt(player, "zx_2") < lim;
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseEnd") {
				// 临时蜀将技能随回合结束移除，同步清空计数避免整局卡死
				player.storage.fh_zx_sks = [];
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_zhaoxiang_2", "sk2")) return;
			incTurnCnt(player, "zx_2");
			const q = qIdx(player);
			player.storage.fh_zx_sks = (player.storage.fh_zx_sks || []).filter(s => player.hasSkill(s));
			if (player.storage.fh_zx_sks.length >= 3) {
				if (q >= 3 && player.isDamaged()) await player.recover(1);
				await player.draw(q >= 1 ? 2 : 1);
				return;
			}
			const sk = pickRandomShuSkill(player);
			if (sk) {
				player.storage.fh_zx_sks.push(sk);
				player.addTempSkill(sk, { player: "phaseEnd" });
				game.log(player, `触发【灵·扶汉】，临时获得蜀将技能【${lib.translate[sk] || sk}】`);
			} else {
				await player.draw(q >= 1 ? 2 : 1);
			}
		},
	},

	// 19. 周夷：逐寇 / 氓情
	fh_sp_zhouyi_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd" },
		filter: (_e, player) => Boolean(_status.currentPhase?.isPhaseUsing?.()) && getTurnCnt(player, "zy_1") < 1,
		async content(_e, _t, player) {
			const used = player.getHistory?.("useCard")?.length || 0;
			if (used <= 0 && qIdx(player) < 2) return;
			if (!tryTriggerSp(player, "fh_sp_zhouyi_1", "sk1")) return;
			incTurnCnt(player, "zy_1");
			const q = qIdx(player);
			const cap = q >= 3 ? 12 : q === 2 ? 5 : q === 1 ? 4 : 3;
			const drawN = Math.min(cap, Math.max(0, used));
			if (drawN > 0) await player.draw(drawN);
			if (q >= 2 && player.isDamaged()) await player.recover(1);
		},
	},
	fh_sp_zhouyi_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseEnd"] },
		filter: (_e, player, name) => (name === "phaseEnd" ? Boolean(player.storage.fh_zy_sha || player.storage.fh_zy_mh) : true),
		mod: {
			cardUsable: (card, player, num) => (card.name === "sha" ? num + (player.storage.fh_zy_sha || 0) : num),
			maxHandcard: (player, num) => num + (player.storage.fh_zy_mh || 0),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseEnd") {
				player.storage.fh_zy_sha = 0;
				player.storage.fh_zy_mh = 0;
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_zhouyi_2", "sk2")) return;
			const q = qIdx(player);
			const dmgOpt = q >= 3 ? "造成2点伤害" : q === 2 ? "造成1~2点伤害" : "造成1点伤害";
			const drawOpt = q >= 2 ? "摸2~3张牌" : "摸1~2张牌";
			const shaOpt = q >= 3 ? "出杀次数+3" : q === 2 ? "出杀次数+2" : "出杀次数+1";
			const left = [dmgOpt, drawOpt];
			if (q >= 1) left.push(shaOpt);
			if (q >= 3) left.push("手牌上限+4");
			const picks = Math.min(left.length, 1 + game.countPlayer(p => p.isDamaged()));
			for (let i = 0; i < picks && left.length; i++) {
				const res = await player
					.chooseControl(left)
					.set("prompt", `【灵·氓情】选择第 ${i + 1}/${picks} 项`)
					.forResult();
				const c = res?.control && left.includes(res.control) ? res.control : left[0];
				left.splice(left.indexOf(c), 1);
				if (c === dmgOpt) {
					const dmgVal = q >= 3 ? 2 : q === 2 ? randInt(1, 2) : 1;
					const ts = await pickTarget(player, `选择一名角色造成 ${dmgVal} 点伤害`, t => t !== player);
					if (ts.length) await ts[0].damage({ num: dmgVal, source: player });
				} else if (c === drawOpt) {
					await player.draw(q >= 2 ? randInt(2, 3) : randInt(1, 2));
				} else if (c === shaOpt) {
					player.storage.fh_zy_sha = q >= 3 ? 3 : q === 2 ? 2 : 1;
				} else {
					player.storage.fh_zy_mh = 4;
				}
			}
		},
	},

	// 20. 诸葛果：祈禳 / 羽化
	fh_sp_zhugeguo_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard" },
		filter(e, player) {
			const q = qIdx(player);
			const isEquip = get.type(e.card) === "equip";
			const isFirstBasic = q >= 2 && get.type(e.card) === "basic" && getTurnCnt(player, "zgg_basic") < 1;
			if (!isEquip && !isFirstBasic) return false;
			const lim = _status.currentPhase === player ? 2 : 1;
			return getTurnCnt(player, "zgg_1") < lim;
		},
		async content(_e, trigger, player) {
			if (get.type(trigger.card) === "basic") incTurnCnt(player, "zgg_basic");
			if (!tryTriggerSp(player, "fh_sp_zhugeguo_1", "sk1")) return;
			incTurnCnt(player, "zgg_1");
			const q = qIdx(player);
			const n = q >= 3 ? randInt(2, 4) : q === 2 ? randInt(2, 3) : 1;
			let tricks = findPlayerPileCards(player, c => get.type2(c) === "trick", n);
			if (tricks.length < n) {
				const extra = findDiscardCards(c => get.type2(c) === "trick" && !tricks.includes(c), n - tricks.length);
				tricks = tricks.concat(extra);
			}
			if (tricks.length) {
				await player.gain({ cards: tricks, animate: "gain2" });
				game.updateRoundNumber?.();
			}
		},
	},
	fh_sp_zhugeguo_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_zhugeguo_2", "sk2")) return;
			const q = qIdx(player);
			const trickCnt = (player.getHistory?.("useCard") || []).filter(h => get.type(h.card) === "trick").length;
			const x = Math.max(q + 1, trickCnt);
			const top = get.cards(x);
			if (!top.length) return;
			const maxPick = Math.min(top.length, q >= 2 ? 3 : 2);
			// 明牌观看并自选至多 maxPick 张，剩余牌安全放回牌堆
			const res = await player
				.chooseCardButton({
					cards: top,
					select: [1, maxPick],
					forced: false,
					prompt: `【灵·羽化】观看牌堆顶 ${top.length} 张牌，可获得其中至多 ${maxPick} 张`,
				})
				.forResult();
			const chosen = res?.bool && Array.isArray(res.links) ? res.links : [];
			if (chosen.length) await player.gain({ cards: chosen, animate: "gain2" });
			const rest = top.filter(c => !chosen.includes(c));
			if (rest.length) {
				if (typeof game.cardsGotoPile === "function") {
					await game.cardsGotoPile(rest.slice().reverse(), "insert");
				} else {
					for (const c of rest) ui.cardPile?.appendChild(c);
				}
			}
			game.updateRoundNumber?.();
			const suits = new Set(chosen.map(c => get.suit(c)));
			if (chosen.length >= 3 && suits.size >= 3 && q >= 2) {
				const enemy = pickOne(game.filterPlayer(p => p.side !== player.side));
				if (enemy) await enemy.damage({ num: randInt(1, 2), source: player });
			}
		},
	},

	// 21. 猪猪侠：糖果 / 亢掌
	fh_sp_zhuzhuxia_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToTargeted" },
		filter: (e, player) => e.player === player && e.target === player && getTurnCnt(player, "zzx_1") < (qIdx(player) >= 2 ? 2 : 1),
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_zhuzhuxia_1", "sk1")) return;
			incTurnCnt(player, "zzx_1");
			const q = qIdx(player);
			await player.draw(q >= 3 ? randInt(2, 4) : q >= 1 ? randInt(2, 3) : 2);
		},
	},
	fh_sp_zhuzhuxia_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (e, player) => e.player !== player && get.distance(player, e.player) <= (qIdx(player) >= 1 ? 2 : 1) && getTurnCnt(player, "zzx_2") < (qIdx(player) >= 2 ? 2 : 1),
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_zhuzhuxia_2", "sk2", trigger.player)) return;
			incTurnCnt(player, "zzx_2");
			trigger.num += 1;
			const q = qIdx(player);
			const disc = q >= 3 ? randInt(1, 3) : q >= 1 ? randInt(1, 2) : 1;
			await discardRandomCards(trigger.player, disc, "h");
		},
	},

	// ======================== A 级将灵（19 个，含 19 sk1 + 19 sk2） ========================

	// 22. 超人强：健体 / 猛突
	fh_sp_chaorenqiang_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		filter: (_e, player) => getTurnCnt(player, "crq_1") < 1,
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_chaorenqiang_1", "sk1")) return;
			incTurnCnt(player, "crq_1");
			const q = qIdx(player);
			if (player.isDamaged()) await player.recover(q >= 3 ? randInt(1, 2) : 1);
			if (q >= 1) await player.draw(q >= 3 ? randInt(1, 3) : q === 2 ? randInt(1, 2) : 1);
		},
	},
	fh_sp_chaorenqiang_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered" },
		filter(e, player) {
			if (qIdx(player) < 2 && _status.currentPhase !== player) return false;
			return e.targets?.length === 1 && e.target !== player && getTurnCnt(player, "crq_2") < 1;
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_chaorenqiang_2", "sk2", trigger.target)) return;
			incTurnCnt(player, "crq_2");
			const prev = trigger.target.previous;
			const next = trigger.target.next;
			for (const t of new Set([prev, next])) {
				if (t && t.isAlive() && t !== trigger.target && t !== player) {
					await t.damage({ num: 1, source: player });
				}
			}
		},
	},

	// 23. 大乔：国色 / 流离
	fh_sp_daqiao_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		filter(_e, player) {
			if (qIdx(player) >= 2) return true;
			return player.countCards("h", c => get.suit(c) === "diamond") > 0;
		},
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_daqiao_1", "sk1")) return;
			const q = qIdx(player);
			if (q < 2) {
				const res = await player
					.chooseCardTarget({
						prompt: "【灵·国色】可将一张方块手牌当【乐不思蜀】使用",
						position: "h",
						forced: false,
						filterCard: c => get.suit(c) === "diamond",
						filterTarget: (_c, p, t) => t !== p && p.canUse({ name: "lebu" }, t),
					})
					.forResult();
				if (res?.bool && res.cards?.length && res.targets?.length) {
					await player.useCard({ card: { name: "lebu" }, cards: res.cards, targets: [res.targets[0]] });
				}
				return;
			}
			const cs = findPlayerPileCards(player, c => get.suit(c) === "diamond", 1);
			if (cs.length) {
				await player.gain({ cards: cs, animate: "gain2" });
				game.updateRoundNumber?.();
				const ts = await pickTarget(player, "【灵·国色】可将此方块牌当【乐不思蜀】使用", t => t !== player && player.canUse({ name: "lebu" }, t));
				if (ts.length && player.getCards("h").includes(cs[0])) {
					await player.useCard({ card: { name: "lebu" }, cards: cs, targets: [ts[0]] });
				}
			}
			if (q >= 3) {
				const lebuHolder = game.findPlayer(p => p.side === player.side && p.countCards("j", c => c.name === "lebu" || c.viewAs === "lebu"));
				if (lebuHolder) {
					const j = lebuHolder.getCards("j", c => c.name === "lebu" || c.viewAs === "lebu")[0];
					if (j) await lebuHolder.discard({ cards: [j] });
				}
			}
		},
	},
	fh_sp_daqiao_2: {
		charlotte: true,
		silent: true,
		trigger: { target: "useCardToTarget" },
		filter(e, player) {
			if (e.card?.name !== "sha" || player.countCards("he") <= 0) return false;
			if (getTurnCnt(player, "dq_2") >= 2) return false;
			return game.hasPlayer(t => t !== player && t !== e.player && player.inRange(t) && !!lib.filter.targetEnabled(e.card, e.player, t));
		},
		async cost(event, trigger, player) {
			// 先掷骰判定，未命中直接静默跳过，避免让玩家白选牌
			if (!rollSp(player, "sk2")) {
				event.result = { bool: false };
				return;
			}
			event.result = await player
				.chooseCardTarget({
					prompt: "【灵·流离】概率命中！可弃置一张牌将此【杀】转移给攻击范围内的一名其他角色",
					position: "he",
					filterCard: lib.filter.cardDiscardable,
					filterTarget: (_c, p, t) => t !== p && t !== trigger.player && p.inRange(t) && !!lib.filter.targetEnabled(trigger.card, trigger.player, t),
				})
				.forResult();
		},
		async content(event, trigger, player) {
			incTurnCnt(player, "dq_2");
			const t = event.targets[0];
			logSp(player, "fh_sp_daqiao_2", t);
			const evt = trigger.getParent();
			if (evt) {
				evt.triggeredTargets2?.remove(player);
				evt.targets.remove(player);
				evt.targets.push(t);
			}
			await player.discard({ cards: event.cards });
			if (qIdx(player) >= 2 && player.isAlive()) await player.draw(1);
		},
	},

	// 24. 貂蝉：闭月 / 离间
	fh_sp_diaochan_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_diaochan_1", "sk1")) return;
			const q = qIdx(player);
			await player.draw(q >= 3 ? randInt(2, 3) : q >= 1 ? randInt(1, 2) : 1);
		},
	},
	fh_sp_diaochan_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		filter: (_e, player) => game.hasPlayer(t => t !== player && t.hasSex("male")),
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_diaochan_2", "sk2")) return;
			const q = qIdx(player);
			const ts = await pickTarget(player, "【灵·离间】选择一名其他男性角色失去体力", t => t !== player && t.hasSex("male"));
			if (ts.length) await ts[0].loseHp(q >= 3 ? 2 : q === 2 ? randInt(1, 2) : 1);
		},
	},

	// 25. 关羽：武圣 / 义绝
	fh_sp_guanyu_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter(e, player) {
			if (_status.currentPhase !== player || e.card?.name !== "sha") return false;
			if (qIdx(player) === 0 && get.color(e.card) !== "red") return false;
			return true;
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_guanyu_1", "sk1", trigger.player)) return;
			const add = qIdx(player) >= 3 ? randInt(1, 2) : 1;
			trigger.num += add;
			game.log(player, `的【武圣】令此【杀】伤害 +${add}`);
		},
	},
	fh_sp_guanyu_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "useCardToPlayered", "phaseUseEnd"] },
		filter(e, player, name) {
			if (name === "phaseUseBegin") return true;
			if (name === "phaseUseEnd") return Boolean(player.storage.fh_gy_yj);
			return e.card?.name === "sha" && Boolean(player.storage.fh_gy_yj);
		},
		mod: {
			attackRange: (player, num) => (player.storage.fh_gy_yj && qIdx(player) === 0 ? num + 1 : num),
			targetInRange: (card, player) => (card.name === "sha" && player.storage.fh_gy_yj && qIdx(player) >= 1 ? true : undefined),
			cardUsable: (card, player, num) => (card.name === "sha" && player.storage.fh_gy_yj && qIdx(player) >= 2 ? num + 1 : num),
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_gy_yj = false;
				return;
			}
			if (event.triggername === "useCardToPlayered") {
				if (trigger.card?.name === "sha" && player.storage.fh_gy_yj) {
					player.storage.fh_gy_yj = false;
					const q = qIdx(player);
					addQinggang(trigger.target, trigger.card);
					if (q >= 3) {
						// 使用独立封印技 fh_sp_fengyin，避免与武将包同名 fengyin 冲突
						trigger.target.addTempSkill("fh_sp_fengyin");
					}
					logSp(player, "fh_sp_guanyu_2", trigger.target);
				}
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_guanyu_2", "sk2")) return;
			const q = qIdx(player);
			player.storage.fh_gy_yj = true;
			const desc = q >= 3 ? "无距离次数限制、无视防具且非锁定技失效" : q === 2 ? "无距离次数限制且无视防具" : q === 1 ? "无距离限制且无视防具" : "攻击范围+1且无视防具";
			game.log(player, `触发【灵·义绝】，下一张【杀】${desc}`);
		},
	},

	// 26. 郭嘉：遗计 / 天妒
	fh_sp_guojia_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		async content(event, trigger, player) {
			const q = qIdx(player);
			const drawN = q >= 3 ? 3 : q >= 1 ? 2 : 1;
			for (let i = 0; i < trigger.num && player.isIn(); i++) {
				if (!tryTriggerSp(player, "fh_sp_guojia_1", "sk1")) continue;
				await player.draw(drawN);
				await distributeSpiritCards(player, drawN);
			}
		},
	},
	fh_sp_guojia_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "judgeEnd" },
		filter(e, player) {
			const card = e.result?.card;
			if (!card || get.itemtype(card) !== "card") return false;
			if (qIdx(player) === 0 && get.color(card) !== "black") return false;
			const pos = get.position(card, true);
			return pos === "o" || pos === "d" || isCardInPrivateDiscard(card);
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_guojia_2", "sk2")) return;
			const live = claimDiscardedCards([trigger.result?.card], { allowOrdering: true });
			if (live.length) await player.gain({ cards: live, animate: "gain2" });
			const q = qIdx(player);
			if (q >= 2) await player.draw(q >= 3 ? 2 : 1);
		},
	},

	// 27. 郭小野：冷锋 / 嘉翼
	fh_sp_guoxiaoye_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd" },
		filter: (_e, player) => getTurnCnt(player, "gxy_1") < (qIdx(player) >= 3 ? 3 : qIdx(player) >= 2 ? 2 : 1),
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_guoxiaoye_1", "sk1")) return;
			incTurnCnt(player, "gxy_1");
			if (player.isDamaged()) await player.recover(1);
			if (qIdx(player) >= 1) await player.draw(1);
		},
	},
	fh_sp_guoxiaoye_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseEnd"] },
		filter: (_e, player, name) => (name === "phaseEnd" ? (player.storage.fh_gxy_sha || 0) > 0 : true),
		mod: {
			cardUsable: (card, player, num) => (card.name === "sha" ? num + (player.storage.fh_gxy_sha || 0) : num),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseEnd") {
				player.storage.fh_gxy_sha = 0;
				return;
			}
			const q = qIdx(player);
			if (!tryTriggerSp(player, "fh_sp_guoxiaoye_2", "sk2")) {
				player.storage.fh_gxy_miss = Math.min(4, (player.storage.fh_gxy_miss || 0) + 1);
				return;
			}
			const miss = player.storage.fh_gxy_miss || 0;
			player.storage.fh_gxy_miss = 0;
			const times = q >= 3 ? Math.min(5, 2 + miss) : q === 2 ? Math.min(5, 1 + miss) : 1;
			await player.draw(times * 2);
			if (q >= 1) player.storage.fh_gxy_sha = times;
		},
	},

	// 28. 鸡大保：气霸 / 坚韧
	fh_sp_jidabao_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd", player: "damageEnd" },
		filter: (_e, player) => getTurnCnt(player, "jdb_1") < (qIdx(player) >= 3 ? 3 : qIdx(player) >= 1 ? 2 : 1),
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_jidabao_1", "sk1")) return;
			incTurnCnt(player, "jdb_1");
			const maxT = qIdx(player) >= 2 ? 2 : 1;
			const ts = await pickTarget(player, `【灵·气霸】令至多 ${maxT} 名角色各摸 1 张牌`, () => true, maxT);
			for (const t of ts) {
				if (t.isAlive()) await t.draw(1);
			}
		},
	},
	fh_sp_jidabao_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "dying" },
		filter: (_e, player) => !player.storage.fh_jdb_used,
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_jidabao_2", "sk2")) return;
			player.storage.fh_jdb_used = true;
			const q = qIdx(player);
			const targetHp = Math.min(player.maxHp, q + 1); // 1/2/3/4
			if (player.hp < targetHp) await player.recover(targetHp - player.hp);
			await player.draw(q >= 3 ? 3 : q === 2 ? 2 : 1);
		},
	},

	// 29. 姜维：挑衅 / 观星
	fh_sp_jiangwei_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd"] },
		filter(_e, player, name) {
			const q = qIdx(player);
			if (name === "phaseUseEnd" && q < 3) return false;
			if (q === 0) return game.hasPlayer(t => t !== player && t.countCards("h", c => c.name === "sha") > 0);
			return game.hasPlayer(t => t !== player && t.countCards("he") > 0);
		},
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_jiangwei_1", "sk1")) return;
			const q = qIdx(player);
			if (q === 0) {
				const ts = await pickTarget(player, "【灵·挑衅】令一名其他角色随机弃置一张【杀】", t => t !== player && t.countCards("h", c => c.name === "sha") > 0, 1);
				if (ts.length) {
					const sha = pickOne(ts[0].getCards("h", c => c.name === "sha"));
					if (sha) await ts[0].discard({ cards: [sha] });
				}
				return;
			}
			const maxT = q >= 2 ? 2 : 1;
			const ts = await pickTarget(player, `【灵·挑衅】弃置至多 ${maxT} 名其他角色各一张牌`, t => t !== player && t.countCards("he") > 0, maxT);
			for (const t of ts) await discardRandomCards(t, 1, "he");
		},
	},
	fh_sp_jiangwei_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_jiangwei_2", "sk2")) return;
			const n = [3, 3, 4, 5][qIdx(player)] || 3;
			await player.chooseToGuanxing(n);
		},
	},

	// 30. 陆逊：连营 / 谦逊
	fh_sp_luxun_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "loseAfter" },
		filter: (e, player) => e.hs?.length > 0 && player.countCards("h") === 0,
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_luxun_1", "sk1")) return;
			const q = qIdx(player);
			const maxT = q === 0 ? 1 : Math.max(1, trigger.hs.length);
			const ts = await pickTarget(player, q >= 2 ? `【灵·连营】令至多 ${maxT} 名角色摸牌并获得【杀】` : `【灵·连营】令至多 ${maxT} 名角色各摸 1 张牌`, () => true, maxT);
			for (const t of ts) {
				if (!t.isAlive()) continue;
				await t.draw(1);
				if (q >= 2) {
					const shas = findPlayerPileCards(t, c => c.name === "sha", q >= 3 ? randInt(1, 2) : 1);
					if (shas.length) {
						await t.gain({ cards: shas, animate: "gain2" });
						game.updateRoundNumber?.();
					}
				}
			}
		},
	},
	fh_sp_luxun_2: {
		charlotte: true,
		forced: true,
		trigger: { target: "useCardToTargeted" },
		filter(e, player) {
			if (e.player === player || !e.card) return false;
			if (get.type(e.card) === "trick") return true;
			return qIdx(player) >= 2 && e.card.name === "sha";
		},
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_luxun_2", "sk2")) return;
			const q = qIdx(player);
			await player.draw(q >= 2 ? 2 : q === 1 ? randInt(1, 2) : 1);
		},
	},

	// 31. 吕布：无双 / 利驭
	fh_sp_lvbu_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["useCard", "useCardAfter"] },
		filter(e, player, name) {
			if (name === "useCardAfter") {
				return Boolean(player.storage._fhLbRecover && player.storage._fhLbRecover.includes(e));
			}
			const q = qIdx(player);
			const lim = q >= 2 ? 2 : 99;
			return e.card?.name === "sha" && getTurnCnt(player, "lb_1") < lim;
		},
		async content(event, trigger, player) {
			if (event.triggername === "useCardAfter") {
				player.storage._fhLbRecover = (player.storage._fhLbRecover || []).filter(evt => evt !== trigger);
				const live = claimDiscardedCards(trigger.cards, { allowOrdering: true });
				if (live.length && player.isAlive()) {
					await player.gain({ cards: live, animate: "gain2" });
					game.log(player, "的【无双】收回了", live);
				}
				if (qIdx(player) >= 3 && player.isAlive()) {
					const juedou = findDiscardCards(c => c.name === "juedou", 1);
					if (juedou.length) await player.gain({ cards: juedou, animate: "gain2" });
				}
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_lvbu_1", "sk1")) return;
			const q = qIdx(player);
			if (q >= 2) incTurnCnt(player, "lb_1");
			const targets = trigger.targets || [];
			if (q < 2) {
				// 普通/稀有：需两张【闪】才能抵消（对照本体 wushuang1）
				trigger.customArgs ??= { default: {} };
				for (const t of targets) {
					if (!t?.playerid) continue;
					trigger.customArgs[t.playerid] ??= {};
					trigger.customArgs[t.playerid].shanRequired = Math.max(2, (trigger.customArgs[t.playerid].shanRequired || 1) + 1);
					if (q === 1) addQinggang(t, trigger.card);
				}
				game.log(player, q === 1 ? "的【无双】令此【杀】需两张【闪】且无视防具" : "的【无双】令此【杀】需两张【闪】抵消");
				return;
			}
			// 史诗/传说：不可抵消 + 无视防具 + 结算后收回此【杀】
			trigger.directHit ??= [];
			trigger.directHit.addArray(targets);
			for (const t of targets) addQinggang(t, trigger.card);
			player.storage._fhLbRecover ??= [];
			player.storage._fhLbRecover.push(trigger);
		},
	},
	fh_sp_lvbu_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd" },
		filter(e, player) {
			if (!e.card || e.num <= 0) return false;
			const use = e.getParent("useCard", true);
			if (use?.player !== player || use.card !== e.card) return false;
			const q = qIdx(player);
			const lim = q >= 3 ? 3 : q === 2 ? 2 : 1;
			return e.player !== player && e.player.isAlive() && getTurnCnt(player, "lb_2") < lim;
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_lvbu_2", "sk2", trigger.player)) return;
			incTurnCnt(player, "lb_2");
			const q = qIdx(player);
			await gainRandomCards(player, trigger.player, 1, "hej");
			if (q === 1) await player.draw(1);
			if (q >= 2 && trigger.player.isAlive()) await trigger.player.damage({ num: 1, source: player, nocard: true });
		},
	},

	// 32. 孟获：再起 / 祸首
	fh_sp_menghuo_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseDrawBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_menghuo_1", "sk1")) return;
			const q = qIdx(player);
			const cs = get.cards(1);
			if (!cs.length) return;
			await game.cardsGotoOrdering(cs);
			await player.showCards(cs, "【灵·再起】亮出牌堆顶");
			const suit = get.suit(cs[0]);
			const isMatch = q >= 3 ? suit !== "spade" : q >= 1 ? get.color(cs[0]) === "red" : suit === "heart";
			if (isMatch) {
				if (player.isDamaged()) await player.recover(1);
				if (q >= 2) await player.gain({ cards: cs, animate: "gain2" });
				else await game.cardsDiscard(cs);
			} else {
				await game.cardsDiscard(cs);
			}
			game.updateRoundNumber?.();
		},
	},
	fh_sp_menghuo_2: {
		charlotte: true,
		forced: true,
		trigger: { target: "useCardToTargeted" },
		filter(e, player) {
			if (!e.card || getTurnCnt(player, "mh_2") >= 2) return false;
			if (qIdx(player) < 2) return e.card.name === "nanman" || e.card.name === "wanjian";
			return get.type(e.card) === "trick" && !!get.tag(e.card, "damage");
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_menghuo_2", "sk2")) return;
			incTurnCnt(player, "mh_2");
			trigger.getParent().excluded.add(player);
			const q = qIdx(player);
			if (q >= 1) await player.draw(q >= 3 ? 2 : 1);
		},
	},

	// 33. 孙策：制霸 / 激昂
	fh_sp_sunce_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter: (_e, player) => player.countCards("h") > 0 && game.hasPlayer(t => t !== player && player.canCompare(t)),
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_sunce_1", "sk1")) return;
			const ts = await pickTarget(player, "【灵·制霸】选择一名其他角色拼点", t => t !== player && player.canCompare(t));
			if (!ts.length) return;
			const q = qIdx(player);
			const res = await player.chooseToCompare(ts[0]).forResult();
			if (res?.bool) {
				if (q >= 2) await gainRandomCards(player, ts[0], 1, "h");
				if (ts[0].isAlive()) await player.useCard({ card: { name: "juedou", isCard: true }, targets: [ts[0]], addCount: false });
			} else {
				// 兼容私人弃牌堆回收，仅收回仍在弃牌堆/处理区的双方拼点牌
				const backs = claimDiscardedCards([res?.player, res?.target], { allowOrdering: true });
				if (backs.length) await player.gain({ cards: backs, animate: "gain2" });
				if (q >= 2) await player.draw(1);
			}
		},
	},
	fh_sp_sunce_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered", target: "useCardToTargeted" },
		filter(e, player) {
			if (!e.card) return false;
			const q = qIdx(player);
			if (getTurnCnt(player, "sc_2") >= (q >= 3 ? 2 : 1)) return false;
			if (e.card.name === "sha" && get.color(e.card) === "red") return true;
			if (q < 2) return e.card.name === "juedou";
			return get.type(e.card) === "trick" && !!get.tag(e.card, "damage");
		},
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_sunce_2", "sk2")) return;
			incTurnCnt(player, "sc_2");
			await player.draw(qIdx(player) >= 1 ? randInt(1, 2) : 1);
		},
	},

	// 34. 孙尚香：结姻 / 枭姬
	fh_sp_sunshangxiang_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_sunshangxiang_1", "sk1")) return;
			const q = qIdx(player);
			if (q >= 3) {
				const ts = await pickTarget(player, "【灵·结姻】选择一名其他角色与你共同回复 1 体力并摸牌", t => t !== player);
				const n = randInt(1, 2);
				if (player.isDamaged()) await player.recover(1);
				await player.draw(n);
				if (ts.length && ts[0].isAlive()) {
					if (ts[0].isDamaged()) await ts[0].recover(1);
					await ts[0].draw(n);
				}
				return;
			}
			const filterFn = q < 2 ? t => t.hp <= player.hp : () => true;
			const prompt = q === 2 ? "【灵·结姻】选择一名角色回复 1 体力并摸 1~2 张牌" : q === 1 ? "【灵·结姻】选择一名体力值≤你的角色回复 1 体力并摸 1 张牌" : "【灵·结姻】选择一名体力值≤你的角色回复 1 体力";
			const ts = await pickTarget(player, prompt, filterFn);
			if (ts.length && ts[0].isAlive()) {
				if (ts[0].isDamaged()) await ts[0].recover(1);
				if (q >= 1) await ts[0].draw(q === 2 ? randInt(1, 2) : 1);
			}
		},
	},
	fh_sp_sunshangxiang_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "loseAfter" },
		filter(e, player) {
			const q = qIdx(player);
			const lim = q >= 3 ? 4 : q === 2 ? 3 : 2;
			return e.es?.length > 0 && getRoundCnt(player, "ssx_2") < lim;
		},
		async content(_e, trigger, player) {
			const q = qIdx(player);
			const lim = q >= 3 ? 4 : q === 2 ? 3 : 2;
			for (let i = 0; i < trigger.es.length && getRoundCnt(player, "ssx_2") < lim; i++) {
				if (!tryTriggerSp(player, "fh_sp_sunshangxiang_2", "sk2")) continue;
				incRoundCnt(player, "ssx_2");
				await player.draw(q >= 1 ? randInt(1, 2) : 1);
			}
		},
	},

	// 35. 戏志才：筹策 / 先辅
	fh_sp_xizhicai_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_xizhicai_1", "sk1")) return;
			const q = qIdx(player);
			if (q < 2) {
				const jres = await player.judge().forResult();
				if (jres?.color === "red") {
					const drawT = await pickTarget(player, "【灵·筹策】判定红色：令一名角色摸 1 张牌", () => true);
					if (drawT.length) await drawT[0].draw(1);
				} else if (jres?.color === "black") {
					const discT = await pickTarget(player, "【灵·筹策】判定黑色：弃置一名角色 1 张牌", t => t.countCards("he") > 0);
					if (discT.length) await discardRandomCards(discT[0], 1, "he");
				}
				if (q === 1 && jres?.card) {
					const live = claimDiscardedCards([jres.card], { allowOrdering: true });
					if (live.length) await player.gain({ cards: live, animate: "gain2" });
				}
				return;
			}
			const drawT = await pickTarget(player, "【灵·筹策】令一名角色摸 2 张牌", () => true);
			if (drawT.length) await drawT[0].draw(2);
			const discN = q >= 3 ? 2 : 1;
			const discT = await pickTarget(player, `【灵·筹策】弃置一名角色至多 ${discN} 张牌`, t => t.countCards("he") > 0);
			if (discT.length) await discardRandomCards(discT[0], discN, "he");
		},
	},
	fh_sp_xizhicai_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseJieshuBegin", "phaseBegin"], global: "damageEnd" },
		filter(e, player, name) {
			if (name === "phaseJieshuBegin") return true;
			if (name === "phaseBegin") return Boolean(player.storage.fh_xzc_link);
			const link = player.storage.fh_xzc_link;
			if (!link) return false;
			const q = qIdx(player);
			if (q >= 3) {
				return (e.player.playerid === link || e.source?.playerid === link) && getTurnCnt(player, "xzc_2") < 1;
			}
			const hurtOk = e.player.playerid === link && getTurnCnt(player, "xzc_hurt") < 1;
			const dealOk = e.source?.playerid === link && getTurnCnt(player, "xzc_deal") < 1;
			return hurtOk || dealOk;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseBegin") {
				player.storage.fh_xzc_link = null;
				return;
			}
			const q = qIdx(player);
			if (event.triggername === "damageEnd") {
				const link = player.storage.fh_xzc_link;
				logSp(player, "fh_sp_xizhicai_2");
				if (q >= 3) {
					incTurnCnt(player, "xzc_2");
					if (player.isDamaged()) await player.recover(1);
					await player.draw(2);
					return;
				}
				if (trigger.player.playerid === link && getTurnCnt(player, "xzc_hurt") < 1) {
					incTurnCnt(player, "xzc_hurt");
					if (player.isDamaged()) await player.recover(1);
				}
				if (trigger.source?.playerid === link && getTurnCnt(player, "xzc_deal") < 1) {
					incTurnCnt(player, "xzc_deal");
					await player.draw(q === 2 ? 2 : 1);
				}
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_xizhicai_2", "sk2")) return;
			const ts = await pickTarget(player, "【灵·先辅】选择一名角色绑定（其造成或受伤害后你摸牌/回血）", () => true);
			if (ts.length) player.storage.fh_xzc_link = ts[0].playerid;
		},
	},

	// 36. 小乔：天香 / 红颜
	fh_sp_xiaoqiao_1: {
		charlotte: true,
		silent: true,
		trigger: { player: "damageBegin4" },
		filter(e, player) {
			const q = qIdx(player);
			if (e.num <= 0 || getTurnCnt(player, "xq_1") >= (q >= 2 ? 2 : 1)) return false;
			const cardOk = c => (q >= 3 ? true : q >= 1 ? get.suit(c) === "heart" || get.suit(c) === "spade" : get.suit(c) === "heart");
			const targetOk = t => t !== player && (q >= 2 || t.hasSex("male"));
			return player.countCards("h", cardOk) > 0 && game.hasPlayer(targetOk);
		},
		async cost(event, _t, player) {
			// 先掷骰判定，未命中直接静默跳过，避免让玩家白选牌
			if (!rollSp(player, "sk1")) {
				event.result = { bool: false };
				return;
			}
			const q = qIdx(player);
			const cardHint = q >= 3 ? "一张手牌" : q >= 1 ? "一张红桃或黑桃手牌" : "一张红桃手牌";
			const targetHint = q >= 2 ? "一名其他角色" : "一名其他男性角色";
			event.result = await player
				.chooseCardTarget({
					prompt: `【灵·天香】概率命中！可弃置${cardHint}防止此伤害，令${targetHint}失去 1 点体力并获得此牌`,
					position: "h",
					filterCard: c => (q >= 3 ? true : q >= 1 ? get.suit(c) === "heart" || get.suit(c) === "spade" : get.suit(c) === "heart"),
					filterTarget: (_c, p, t) => t !== p && (q >= 2 || t.hasSex("male")),
				})
				.forResult();
		},
		async content(event, trigger, player) {
			incTurnCnt(player, "xq_1");
			const t = event.targets[0];
			logSp(player, "fh_sp_xiaoqiao_1", t);
			await player.discard({ cards: event.cards });
			trigger.cancel();
			await t.loseHp(1);
			if (t.isAlive() && event.cards?.length) {
				// 只交给目标仍可回收的牌。
				const give = claimDiscardedCards(event.cards, { allowOrdering: true });
				if (give.length) await t.gain({ cards: give, animate: "gain2" });
			}
		},
	},
	fh_sp_xiaoqiao_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "discardAfter" },
		filter(e, player) {
			const q = qIdx(player);
			if (getTurnCnt(player, "xq_2") >= (q >= 2 ? 3 : 2)) return false;
			const handCards = e.hs?.length ? e.hs : e.cards || [];
			if (!handCards.length) return false;
			if (q >= 3) return true;
			return handCards.some(c => get.suit(c) === "heart" || get.suit(c) === "spade");
		},
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_xiaoqiao_2", "sk2")) return;
			incTurnCnt(player, "xq_2");
			await player.draw(qIdx(player) >= 2 ? 2 : 1);
		},
	},

	// 37. 张飞：咆哮 / 替身
	fh_sp_zhangfei_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd"] },
		filter: (_e, player, name) => (name === "phaseUseEnd" ? (player.storage.fh_zf_sha || 0) > 0 : true),
		mod: {
			cardUsable: (card, player, num) => (card.name === "sha" ? num + (player.storage.fh_zf_sha || 0) : num),
			targetInRange: (card, player) => (card.name === "sha" && (player.storage.fh_zf_sha || 0) > 0 && qIdx(player) >= 2 ? true : undefined),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_zf_sha = 0;
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_zhangfei_1", "sk1")) return;
			const q = qIdx(player);
			player.storage.fh_zf_sha = randInt(1, q + 2); // 1~2 / 1~3 / 1~4 / 1~5
			game.log(player, `本阶段出【杀】次数 +${player.storage.fh_zf_sha}${q >= 2 ? "且无距离限制" : ""}`);
		},
	},
	fh_sp_zhangfei_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		filter: (_e, player) => getRoundCnt(player, "zf_2") < (qIdx(player) >= 3 ? 3 : qIdx(player) >= 1 ? 2 : 1),
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_zhangfei_2", "sk2")) return;
			incRoundCnt(player, "zf_2");
			const q = qIdx(player);
			if (player.isDamaged()) await player.recover(1);
			if (q >= 2) await player.draw(randInt(1, q >= 3 ? 3 : 2));
		},
	},

	// 38. 周妃：良姻 / 箜声
	fh_sp_zhoufei_1: {
		charlotte: true,
		forced: true,
		trigger: { global: ["addToExpansionAfter", "gainAfter", "loseToDiscardpileAfter"] },
		filter(e, player, name) {
			if (getTurnCnt(player, "zf1_cnt") >= 2) return false;
			if (name === "addToExpansionAfter") return Boolean(e.cards?.length);
			if (name === "gainAfter") {
				if (qIdx(player) < 1) return false;
				// 稀有+：从游戏外（武将牌上 x）加入手牌（排除私人牌堆正常摸牌）
				const parent = e.getParent?.();
				if (parent?.name === "draw") return false;
				return Boolean(e.cards?.length && typeof e.getl === "function" && game.hasPlayer(p => (e.getl(p)?.xs?.length || 0) > 0));
			}
			return e.cards?.length >= 2;
		},
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_zhoufei_1", "sk1")) return;
			incTurnCnt(player, "zf1_cnt");
			const q = qIdx(player);
			const n = q >= 3 ? randInt(1, 3) : q === 2 ? randInt(1, 2) : 1;
			const ts = await pickTarget(player, `【灵·良姻】令一名角色摸 ${n} 张牌`, () => true);
			if (ts.length) await ts[0].draw(n);
		},
	},
	fh_sp_zhoufei_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseJieshuBegin"] },
		filter: (_e, player, name) => (name === "phaseJieshuBegin" ? Boolean(player.storage.fh_zf_ks?.length) : true),
		async content(event, _t, player) {
			if (event.triggername === "phaseJieshuBegin") {
				const keep = (player.storage.fh_zf_ks || []).filter(c => player.getCards("h").includes(c));
				player.storage.fh_zf_ks = [];
				if (keep.length) {
					logSp(player, "fh_sp_zhoufei_2");
					await player.discard({ cards: keep });
				}
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_zhoufei_2", "sk2")) return;
			const targetCnt = [2, 2, 3, 4][qIdx(player)] || 2;
			const discard = getAllDiscardCards();
			const pool = sampleUnique(discard, discard.length);
			const seen = new Set();
			const picked = [];
			for (const c of pool) {
				if (!c || seen.has(c.name)) continue;
				seen.add(c.name);
				picked.push(c);
				if (picked.length >= targetCnt) break;
			}
			if (picked.length) {
				await player.gain({ cards: picked, animate: "gain2" });
				player.storage.fh_zf_ks = picked;
			}
		},
	},

	// 39. 诸葛亮：火计 / 看破
	fh_sp_zhugeliang_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		filter(_e, player) {
			if (qIdx(player) >= 1) return true;
			return player.countCards("h", c => get.color(c) === "red") > 0 && game.hasPlayer(t => t !== player && t.countCards("h") > 0);
		},
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_zhugeliang_1", "sk1")) return;
			const q = qIdx(player);
			if (q >= 1) await player.draw(1);
			if (q < 2) {
				if (!player.countCards("h", c => get.color(c) === "red")) return;
				const res = await player
					.chooseCardTarget({
						prompt: "【灵·火计】可将一张红色手牌当【火攻】使用",
						position: "h",
						forced: false,
						filterCard: c => get.color(c) === "red",
						filterTarget: (_c, p, t) => t !== p && t.countCards("h") > 0,
					})
					.forResult();
				if (res?.bool && res.cards?.length && res.targets?.length) {
					await player.useCard({ card: { name: "huogong" }, cards: res.cards, targets: [res.targets[0]] });
				}
				return;
			}
			const ts = await pickTarget(player, "【灵·火计】可视为对一名有手牌的角色使用【火攻】", t => t !== player && t.countCards("h") > 0);
			if (ts.length) {
				const evt = player.useCard({ card: { name: "huogong", isCard: true }, targets: [ts[0]], addCount: false });
				await evt;
				if (q >= 3 && player.isAlive()) {
					const discarded = [];
					for (const h of player.getHistory?.("lose", l => l.type === "discard" && l.getParent?.("useCard", true) === evt) || []) {
						if (h.cards?.length) discarded.addArray(h.cards);
					}
					const back = claimDiscardedCards(discarded);
					if (back.length) await player.gain({ cards: back, animate: "gain2" });
				}
			}
		},
	},
	fh_sp_zhugeliang_2: {
		charlotte: true,
		forced: true,
		trigger: { target: "useCardToTargeted" },
		filter(e, player) {
			if (e.player === player || !e.card || get.type(e.card) !== "trick") return false;
			if (getTurnCnt(player, "zgl_2") >= 2) return false;
			return qIdx(player) >= 3 || player.countCards("he") > 0;
		},
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			const q = qIdx(player);
			if (q < 3) {
				const res = await player
					.chooseCard({
						prompt: `【灵·看破】概率命中！可弃置一张牌令 ${get.translation(trigger.card)} 对你无效`,
						position: "he",
						selectCard: 1,
						forced: false,
						filterCard: lib.filter.cardDiscardable,
					})
					.forResult();
				if (!res?.bool || !res.cards?.length) return;
				logSp(player, "fh_sp_zhugeliang_2");
				incTurnCnt(player, "zgl_2");
				await player.discard({ cards: res.cards });
			} else {
				logSp(player, "fh_sp_zhugeliang_2");
				incTurnCnt(player, "zgl_2");
			}
			trigger.getParent().excluded.add(player);
			if (q >= 2 && player.isAlive()) await player.draw(1);
		},
	},

	// 40. 祝融：烈刃 / 巨象
	fh_sp_zhurong_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd", player: "useCardToPlayered" },
		filter(e, player, name) {
			const q = qIdx(player);
			if (q >= 3) {
				if (name !== "useCardToPlayered") return false;
				return (e.card?.name === "sha" || e.card?.name === "juedou") && e.target !== player && e.target?.isAlive() && getTurnCnt(player, "zr_1") < 3;
			}
			if (name !== "damageEnd") return false;
			const lim = q >= 1 ? 2 : 1;
			const cardOk = q >= 2 ? e.card?.name === "sha" || e.card?.name === "juedou" : e.card?.name === "sha";
			return cardOk && e.player !== player && e.player?.isAlive() && getTurnCnt(player, "zr_1") < lim;
		},
		async content(event, trigger, player) {
			const target = event.triggername === "useCardToPlayered" ? trigger.target : trigger.player;
			if (!target || !target.isAlive()) return;
			if (!tryTriggerSp(player, "fh_sp_zhurong_1", "sk1", target)) return;
			incTurnCnt(player, "zr_1");
			const q = qIdx(player);
			if (q === 0) {
				await discardRandomCards(target, 1, "he");
			} else {
				await gainRandomCards(player, target, 1, "he");
				if (q >= 2) await player.draw(1);
			}
		},
	},
	fh_sp_zhurong_2: {
		charlotte: true,
		forced: true,
		trigger: { global: "cardsDiscardAfter" },
		filter(event, player) {
			const e = getDiscardedAction(event)?.action;
			if (e?.name !== "useCard" || e.player === player || !e.card) return false;
			const q = qIdx(player);
			if (getTurnCnt(player, "zr_2") >= (q >= 3 ? 3 : 2)) return false;
			if (q === 0) return e.card.name === "nanman" || e.card.name === "wanjian";
			return get.type(e.card) === "trick" && !!get.tag(e.card, "damage");
		},
		async content(event, trigger, player) {
			const discarded = getDiscardedAction(trigger);
			if (!discarded || !tryTriggerSp(player, "fh_sp_zhurong_2", "sk2")) return;
			incTurnCnt(player, "zr_2");
			await player.gain({ cards: claimDiscardedCards(discarded.cards), animate: "gain2" });
			const q = qIdx(player);
			if (q >= 2) await player.draw(q >= 3 ? randInt(1, 2) : 1);
		},
	},

	// ======================== B 级将灵（7 个） ========================

	// 41. 曹叡：恢拓
	fh_sp_caorui_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_caorui_1", "sk1")) return;
			const q = qIdx(player);
			if (q === 0 || q >= 2) await player.draw(1);
			if (q >= 1 && player.isDamaged()) await player.recover(1);
		},
	},
	// 42. 关银屏：雪恨
	fh_sp_guanyinping_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (e, player) => e.card && get.color(e.card) === "red" && getTurnCnt(player, "gyp_1") < 1,
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_guanyinping_1", "sk1", trigger.player)) return;
			incTurnCnt(player, "gyp_1");
			const q = qIdx(player);
			if (q >= 1) trigger.num += 1;
			if (q === 0 || q >= 2) await player.draw(1);
		},
	},
	// 43. 郭皇后：矫诏
	fh_sp_guohuanghou_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_guohuanghou_1", "sk1")) return;
			const needType = qIdx(player) === 0 ? "basic" : "trick";
			const cs = findPlayerPileCards(player, c => get.type2(c) === needType, 1);
			if (cs.length) {
				await player.gain({ cards: cs, animate: "gain2" });
				game.updateRoundNumber?.();
			}
		},
	},
	// 44. 华雄：耀武
	fh_sp_huaxiong_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageBegin4" },
		filter: e => e.card?.name === "sha" || e.card?.name === "juedou",
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_huaxiong_1", "sk1")) return;
			const q = qIdx(player);
			await player.draw(q >= 2 ? 2 : q === 1 ? randInt(1, 2) : 1);
		},
	},
	// 45. 孙登：匡弼
	fh_sp_sundeng_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseBegin" },
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_sundeng_1", "sk1")) return;
			const n = randInt(1, Math.min(3, qIdx(player) + 1));
			const cs = findDiscardCards(() => true, n);
			if (cs.length) await player.gain({ cards: cs, animate: "gain2" });
		},
	},
	// 46. 荀攸：智愚
	fh_sp_xunyou_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		async content(_e, trigger, player) {
			const q = qIdx(player);
			const times = q >= 2 ? trigger.num || 1 : 1;
			for (let i = 0; i < times; i++) {
				if (!tryTriggerSp(player, "fh_sp_xunyou_1", "sk1")) continue;
				await player.draw(1);
				if (q >= 1 && trigger.source && trigger.source.isAlive()) {
					await discardRandomCards(trigger.source, 1, "h");
				}
			}
		},
	},
	// 47. 袁绍：血裔
	fh_sp_yuanshao_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseEnd"] },
		filter: (_e, player, name) => (name === "phaseEnd" ? Boolean(player.storage.fh_ys_active) : true),
		mod: {
			maxHandcard: (player, num) => num + (player.storage.fh_ys_active ? (qIdx(player) >= 1 ? 3 : 2) : 0),
			cardUsable: (card, player, num) => (card.name === "sha" && player.storage.fh_ys_active && qIdx(player) >= 2 ? num + 1 : num),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseEnd") {
				player.storage.fh_ys_active = false;
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_yuanshao_1", "sk1")) return;
			player.storage.fh_ys_active = true;
		},
	},

	// ======================== C 级将灵（6 个） ========================

	// 48. 郭淮：精策
	fh_sp_guohuai_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter: (_e, player) => player.countCards("h") < player.hp,
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_guohuai_1", "sk1")) return;
			await player.draw(qIdx(player) >= 1 ? 2 : 1);
		},
	},
	// 49. 马忠：抚蛮
	fh_sp_mazhong_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd"] },
		filter: (_e, player, name) => (name === "phaseUseEnd" ? Boolean(player.storage.fh_mz_sha) : true),
		mod: {
			cardUsable: (card, player, num) => (card.name === "sha" && player.storage.fh_mz_sha ? num + 1 : num),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_mz_sha = false;
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_mazhong_1", "sk1")) return;
			const cs = findPlayerPileCards(player, c => c.name === "sha", 1);
			if (cs.length) {
				await player.gain({ cards: cs, animate: "gain2" });
				game.updateRoundNumber?.();
			}
			if (qIdx(player) >= 1) player.storage.fh_mz_sha = true;
		},
	},
	// 50. 孙鲁班：骄矜
	fh_sp_sunluban_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageBegin4" },
		filter(e, player) {
			if (!e.source || e.source === player || e.num <= 0) return false;
			if (qIdx(player) === 0 && !e.source.hasSex("male")) return false;
			return true;
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_sunluban_1", "sk1", trigger.source)) return;
			reduceDamage(trigger, 1);
		},
	},
	// 51. 蹋顿：乱战
	fh_sp_tadun_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard2" },
		filter(e, player) {
			if (!e.card || (e.card.name !== "sha" && !(get.type(e.card) === "trick" && get.color(e.card) === "black"))) return false;
			return game.hasPlayer(t => t !== player && !e.targets?.includes(t) && player.canUse(e.card, t, false));
		},
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_tadun_1", "sk1")) return;
			const cands = game.filterPlayer(t => t !== player && !trigger.targets.includes(t) && player.canUse(trigger.card, t, false));
			if (!cands.length) return;
			const maxAdd = qIdx(player) >= 1 ? 2 : 1;
			const ts = await pickTarget(player, `【灵·乱战】可多选择至多 ${maxAdd} 个目标`, t => cands.includes(t), maxAdd);
			for (const t of ts) trigger.targets.add(t);
		},
	},
	// 52. 徐盛：破军
	fh_sp_xusheng_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered" },
		filter: (e, player) => e.card?.name === "sha" && e.target && e.target !== player && e.target.countCards("he") > 0,
		async content(_e, trigger, player) {
			if (!tryTriggerSp(player, "fh_sp_xusheng_1", "sk1", trigger.target)) return;
			await discardRandomCards(trigger.target, qIdx(player) >= 1 ? 2 : 1, "he");
		},
	},
	// 53. 张嶷：矢志
	fh_sp_zhangyi_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd"] },
		filter: (_e, player, name) => (name === "phaseUseEnd" ? (player.storage.fh_zyi_sha || 0) > 0 : true),
		mod: {
			cardUsable: (card, player, num) => (card.name === "sha" ? num + (player.storage.fh_zyi_sha || 0) : num),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_zyi_sha = 0;
				return;
			}
			if (!tryTriggerSp(player, "fh_sp_zhangyi_1", "sk1")) return;
			player.storage.fh_zyi_sha = qIdx(player) >= 1 ? 2 : 1;
		},
	},

	// ======================== D 级将灵（3 个） ========================

	// 54. 文聘：镇卫
	fh_sp_wenpin_1: {
		charlotte: true,
		forced: true,
		trigger: { global: "phaseEnd" },
		filter: (_e, player) => (player.getHistory("damage") || []).length > 0,
		async content(event, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			const cs = findPlayerPileCards(player, c => get.color(c) === "red", 1);
			if (cs.length) {
				logSp(player, "fh_sp_wenpin_1");
				await player.gain({ cards: cs, animate: "gain2" });
				game.updateRoundNumber?.();
			}
		},
	},
	// 55. 张梁：集军
	fh_sp_zhangliang_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard" },
		filter: (e, player) => get.type(e.card) === "equip" && getTurnCnt(player, "zl_1") < 1,
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_zhangliang_1", "sk1")) return;
			incTurnCnt(player, "zl_1");
			await player.draw(1);
		},
	},
	// 56. 祖茂：绝地
	fh_sp_zumao_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter: (_e, player) => player.isDamaged(),
		async content(_e, _t, player) {
			if (!tryTriggerSp(player, "fh_sp_zumao_1", "sk1")) return;
			await player.recover(1);
		},
	},

	// ======================== E 级将灵（1 个 · 官方彩蛋） ========================

	// 57. 公孙瓒：水溅跃
	fh_sp_gongsunzan_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		async content(_e, _t, player) {
			game.log(player, "的将灵【公孙瓒】使用了【水溅跃】，然而什么都没有发生。");
			if (typeof player.say === "function") player.say("水溅跃！然而什么都没有发生~");
		},
	},
};

// 统一将所有概率/多分支 forced 将灵触发技设为 silent + popup:false（彩蛋水溅跃除外），
// 配合 tryTriggerSp / logSp 仅在概率真正命中时播报特效与战报，彻底消除假发动与多技空选框。
for (const [skillId, def] of Object.entries(spiritSkills)) {
	if (!skillId.startsWith("fh_sp_") || skillId === "fh_sp_gongsunzan_1" || skillId === "fh_sp_fengyin") continue;
	if (def && def.forced && def.trigger) {
		def.silent = true;
		def.popup = false;
	}
}

/** 汇总所有将灵技能、属性技与装备技的中文名称与 BWIKI 技能说明 */
export const spiritTranslate = {
	fh_sp_fengyin: "封印",
	fh_sp_fengyin_info: "本回合你的非锁定技失效（来自将灵【义绝】）。",
	fh_growth_attrs: "灵韵",
	fh_growth_attrs_info: "【将灵五维】将灵五维属性加点效果（体魄加体力上限、护甲加开局护甲、强击加首伤、谋略加手牌上限与起手牌、迅捷加出杀次数与攻击范围）。",
	fh_equip_affixes: "词条",
	fh_equip_affixes_info: "【将灵装备词条】穿戴的将灵装备所附带的随机附加属性词条汇总效果。",
	...equipTranslate,
};

for (const sp of SPIRITS) {
	if (sp.id === "none") continue;
	if (sp.skillId) {
		spiritTranslate[sp.skillId] = sp.sk1Name;
		spiritTranslate[`${sp.skillId}_info`] = `【${sp.name}·${sp.grade}级】${sp.sk1?.tiers?.max || ""}`;
	}
	if (sp.skill1bId) {
		spiritTranslate[sp.skill1bId] = sp.sk1bName;
		spiritTranslate[`${sp.skill1bId}_info`] = `【${sp.name}·双初始技】${sp.sk1b?.tiers?.max || ""}`;
	}
	if (sp.skill2Id) {
		spiritTranslate[sp.skill2Id] = sp.sk2Name;
		spiritTranslate[`${sp.skill2Id}_info`] = `【${sp.name}·二技能】${sp.sk2?.tiers?.max || ""}`;
	}
}
