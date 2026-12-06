// 全量 57 个将灵技能（57 初始 + 1 张琪瑛点化 + 40 S/A 解锁二技能 = 98 技能）
// + 五维属性加点技能（fh_growth_attrs）+ 24 件将灵装备技能 + 15 种随机附加词条技能（fh_equip_affixes）
// 严格遵循 Async Content 与 Player 具名对象参数规范
import { lib, game, ui, get, _status } from "noname";
import { SPIRITS } from "../data/spirits.js";
import { SPIRIT_EQUIP_TEMPLATES } from "../data/spiritEquips.js";
import { getCharInfo, getEligibleGeneralPool, pickOne, randInt, resolveSkillId, sampleUnique } from "../core/helpers.js";

/** 读取当前牌局将灵快照 */
function snap(player) {
	return player?._fhSpiritSnap || _status.fhRun?.spiritSnapshot || { qualityIndex: 0, stage: 0, enabled: false, attrPoints: {}, affixTotals: {}, probs: { sk1: 50, sk1b: 50, sk2: 50 } };
}

/** 当前品质档位 0(普通) / 1(稀有) / 2(史诗) / 3(传说) */
function qIdx(player) {
	return snap(player).qualityIndex || 0;
}

/** 按当前精确概率掷骰判定将灵技能是否触发 */
function rollSp(player, key = "sk1") {
	const p = snap(player).probs?.[key] ?? 50;
	return Math.random() * 100 < p;
}

/** 当前回合唯一键（用于每回合限次计数） */
function turnKey() {
	return `${game.roundNumber || 0}_${_status.currentPhase?.playerid || "x"}_${_status.currentPhase?.phaseNumber || 0}`;
}

/** 读取/递增每回合限次计数 */
function getTurnCnt(player, key) {
	const tk = turnKey();
	player.storage._fhSpTurn ??= {};
	if (player.storage._fhSpTurnKey !== tk) {
		player.storage._fhSpTurnKey = tk;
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

/** 从弃牌堆/牌堆按过滤条件抽取至多 n 张牌 */
function findZoneCards(zone, filterFn, n = 1) {
	const nodes = zone ? Array.from(zone.childNodes || []) : [];
	const matched = nodes.filter(c => c && filterFn(c));
	return sampleUnique(matched, Math.min(n, matched.length));
}

/** 从当前已启用且未被禁用的蜀国武将中随机抽取一个可习得技能（供赵襄【扶汉】使用） */
function pickRandomShuSkill(player) {
	const owned = new Set(player.getSkills(null, false, false));
	const shuIds = getEligibleGeneralPool({ filter: (_id, info) => info.group === "shu" });
	const pool = [];
	for (const id of shuIds) {
		const info = getCharInfo(id);
		for (const sk of info.skills) {
			if (owned.has(sk)) continue;
			const def = lib.skill[sk];
			if (!def || def.charlotte || def.sub || def.juexingji || def.dutySkill || def.zhuSkill) continue;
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
	return res?.bool && res.targets?.length ? res.targets : forced ? [alive[0]] : [];
}

/** 生成 24 件将灵装备的基础技能 */
function buildEquipSkills() {
	const skills = {};
	const trans = {};
	for (const eq of SPIRIT_EQUIP_TEMPLATES) {
		trans[eq.skillId] = `装·${eq.name}`;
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
								trigger.target.addTempSkill("qinggang2");
								trigger.target.storage.qinggang2.add(trigger.card);
							},
						}
					: {}),
			};
		} else if (eq.route === "blade") {
			const limit = p.limit || 1;
			skills[eq.skillId] = {
				charlotte: true,
				forced: true,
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
				trigger: { player: "damageBegin4" },
				filter: (e, player) => e.num >= (p.minDmg || 2) && getTurnCnt(player, eq.skillId) < limit,
				async content(_e, trigger, player) {
					incTurnCnt(player, eq.skillId);
					trigger.num = Math.max(0, trigger.num - (p.reduce || 1));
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
	// ======================== 五维属性加点技能 ========================
	fh_growth_attrs: {
		charlotte: true,
		superCharlotte: true,
		forced: true,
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
					trigger.num += add;
					game.log(player, `装备词条生效，此伤害 +${add}`);
				}
			} else if (tn === "damageBegin4") {
				incRoundCnt(player, "af_reduce");
				trigger.num = Math.max(1, trigger.num - af.big_dmg_reduce);
				game.log(player, `装备词条【坚韧】生效，此伤害 -${af.big_dmg_reduce}`);
			} else if (tn === "phaseZhunbeiBegin") {
				if (Math.random() * 100 < Math.min(100, af.turn_start_draw)) await player.draw(1);
			} else if (tn === "phaseJieshuBegin") {
				if (Math.random() * 100 < Math.min(100, af.turn_end_draw)) await player.draw(1);
			} else if (tn === "recoverBegin") {
				incTurnCnt(player, "af_heal");
				if (Math.random() * 100 < Math.min(100, af.heal_bonus)) trigger.num += 1;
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
			if (!rollSp(player, "sk1")) return;
			incRoundCnt(player, "cc_1");
			const q = qIdx(player);
			const drawN = q >= 3 ? randInt(2, 4) : q === 2 ? randInt(1, 3) : q === 1 ? randInt(1, 2) : 1;
			await player.draw(drawN);
			if (trigger.player === player) {
				const targets = await pickTarget(player, "【灵·缮甲】可视为使用一张【杀】", t => t !== player && player.canUse({ name: "sha", isCard: true }, t, false));
				if (targets.length) {
					const card = { name: "sha", isCard: true };
					const evt = player.useCard(card, targets[0], false);
					if (q >= 3) {
						evt.directHit.addArray(targets);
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
			return e.player !== player && e.player.isDamaged() && getTurnCnt(player, "cc_2") < qIdx(player) + 1;
		},
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "cc_2");
			const q = qIdx(player);
			const n = randInt(1, q + 1);
			await gainRandomCards(player, trigger.player, n, "he");
			trigger.num += randInt(1, q + 1);
		},
	},

	// 2. 曹婴：凌人 / 伏间
	fh_sp_caoying_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered" },
		filter(e, player) {
			const q = qIdx(player);
			if (q < 2 && _status.currentPhase !== player) return false;
			if (!e.card || (e.card.name !== "sha" && !get.tag(e.card, "damage"))) return false;
			return e.isFirstTarget && getTurnCnt(player, "cy_1") < (q >= 3 ? 2 : 1);
		},
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "cy_1");
			const q = qIdx(player);
			const t = trigger.targets?.[0] || trigger.target;
			const parent = trigger.getParent();
			const dmgAdd = q >= 2 ? randInt(1, 2) : 1;
			parent.customArgs ??= {};
			parent.customArgs[t.playerid] ??= {};
			parent.customArgs[t.playerid].extraDamage = (parent.customArgs[t.playerid].extraDamage || 0) + dmgAdd;
			await player.draw(q >= 2 ? randInt(1, 3) : q === 1 ? randInt(1, 2) : 1);
			if (q >= 3) {
				const jx = resolveSkillId(["rejianxiong", "jianxiong"]);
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
			if (!rollSp(player, "sk2")) return;
			const q = qIdx(player);
			const ts = await pickTarget(player, "【灵·伏间】选择一名其他角色观看其手牌", t => t !== player && t.countCards("h") > 0);
			if (!ts.length) return;
			const target = ts[0];
			const res = await player.choosePlayerCard(target, "h", [1, 2], { prompt: q >= 2 ? "获得其中至多 2 张牌" : "弃置其中至多 2 张牌", visible: true }).forResult();
			const cards = res?.links || [];
			if (!cards.length) return;
			if (q >= 2) {
				await player.gain({ cards, source: target, animate: "gain2" });
				if (q >= 3 && cards.length === 2 && get.color(cards[0]) === get.color(cards[1])) {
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
			if (name === "phaseUseBegin" || name === "phaseUseEnd") return true;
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
				trigger.num += player.storage.fh_gs_x || 0;
				return;
			}
			if (!rollSp(player, "sk1")) return;
			const q = qIdx(player);
			const females = game.countPlayer(p => p.hasSex("female"));
			const x = q >= 2 ? females + 1 : females;
			player.storage.fh_gs_x = x;
			player.storage.fh_gs_dmgLeft = q >= 3 ? 2 : q === 2 ? 1 : 0;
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
			if (!rollSp(player, "sk2")) return;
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
			if (name === "phaseUseBegin" || name === "phaseUseEnd") return true;
			const marks = player.storage.fh_hm_marks || [];
			if (!marks.length) return false;
			if (name === "damageBegin2") return marks.includes(e.player.playerid);
			return ["sha", "juedou", "huogong"].includes(e.card?.name) && getTurnCnt(player, "hm_add") < (qIdx(player) >= 3 ? 2 : 1);
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_hm_marks = [];
				return;
			}
			if (event.triggername === "damageBegin2") {
				trigger.num += 1;
				return;
			}
			if (event.triggername === "useCard2") {
				const marks = player.storage.fh_hm_marks || [];
				const cands = game.filterPlayer(t => marks.includes(t.playerid) && !trigger.targets.includes(t) && player.canUse(trigger.card, t, false));
				if (!cands.length) return;
				const ts = await pickTarget(player, "【灵·蛮嗣】可额外指定一名标记角色为目标", t => cands.includes(t));
				if (ts.length) {
					incTurnCnt(player, "hm_add");
					trigger.targets.add(ts[0]);
				}
				return;
			}
			if (!rollSp(player, "sk1")) return;
			const maxT = qIdx(player) >= 3 ? 3 : qIdx(player) >= 1 ? 2 : 1;
			const ts = await pickTarget(player, `【灵·蛮嗣】选择至多 ${maxT} 名其他角色（本阶段对其伤害+1）`, t => t !== player, maxT);
			player.storage.fh_hm_marks = ts.map(t => t.playerid);
		},
	},
	fh_sp_huaman_2: {
		charlotte: true,
		forced: true,
		trigger: { global: "damageBegin2" },
		filter(e, player) {
			return e.source && e.source !== player && _status.currentPhase === e.source && getTurnCnt(player, "hm_2") < (qIdx(player) >= 2 ? 2 : 1);
		},
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "hm_2");
			const n = randInt(1, qIdx(player) >= 2 ? 2 : 1);
			await player.draw(n);
			await trigger.source.draw(n);
			trigger.num += 1;
		},
	},

	// 5. 灵雎：竭缘 / 焚心
	fh_sp_lingju_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2", player: "damageBegin4" },
		filter(e, player, name) {
			if (name === "damageBegin2") return e.num > 0 && getTurnCnt(player, "lj_atk") < 1;
			return e.num > 0 && getTurnCnt(player, "lj_def") < 1;
		},
		async content(event, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			const q = qIdx(player);
			if (event.triggername === "damageBegin2") {
				incTurnCnt(player, "lj_atk");
				trigger.num += q >= 3 ? randInt(1, 2) : 1;
			} else {
				incTurnCnt(player, "lj_def");
				trigger.num = Math.max(0, trigger.num - (q >= 3 ? randInt(1, 2) : 1));
			}
		},
	},
	fh_sp_lingju_2: {
		charlotte: true,
		forced: true,
		trigger: { global: "dying" },
		filter: (_e, player) => getTurnCnt(player, "lj_2") < 1,
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "lj_2");
			const q = qIdx(player);
			await player.draw(q >= 3 ? randInt(3, 5) : q === 2 ? randInt(2, 4) : randInt(1, 2));
			if (player.isDamaged()) await player.recover(q >= 3 ? randInt(1, 2) : 1);
		},
	},

	// 6. 年兽：反戈 / 寻猎
	fh_sp_nianshou_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			const q = qIdx(player);
			await player.draw(q >= 2 ? 2 : 1);
			if (trigger.source && trigger.source !== player && trigger.source.isAlive()) {
				await gainRandomCards(player, trigger.source, q >= 3 ? randInt(1, 2) : 1, "he");
				if (q >= 1) await trigger.source.damage({ num: q >= 3 ? randInt(1, 2) : 1, source: player });
			}
		},
	},
	fh_sp_nianshou_2: {
		charlotte: true,
		forced: true,
		trigger: { global: "phaseEnd" },
		filter: (_e, player) => getRoundCnt(player, "ns_2") < (qIdx(player) >= 2 ? 2 : 1),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			incRoundCnt(player, "ns_2");
			const t = trigger.player;
			if (!t || !t.isAlive()) return;
			const res = await player
				.chooseControl(["回复1血并摸2牌", "造成1伤并弃2牌"])
				.set("prompt", `【灵·寻猎】对 ${get.translation(t)} 选择一项`)
				.forResult();
			if (res?.control === "回复1血并摸2牌") {
				if (t.isDamaged()) await t.recover(1);
				await t.draw(2);
			} else {
				await t.damage({ num: 1, source: player });
				await discardRandomCards(t, 2, "he");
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
			if (!rollSp(player, "sk1")) return;
			incRoundCnt(player, "scc_1");
			player.storage.fh_scc_from = trigger.player;
			const q = qIdx(player);
			await player.draw(q >= 3 ? randInt(1, 2) : 1);
			if (q >= 2 && player.isDamaged()) await player.recover(1);
		},
	},
	fh_sp_shen_caocao_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			const q = qIdx(player);
			const others = game.filterPlayer(t => t !== player);
			const targets = q >= 2 ? others : sampleUnique(others, Math.min(2, others.length));
			for (const t of targets) {
				const hadH = t.countCards("h");
				const hadE = t.countCards("e");
				if (hadH > 0) await gainRandomCards(player, t, 1, "h");
				if (q >= 2 && hadE > 0) await discardRandomCards(t, 1, "e");
				if (q >= 3 && ((hadH > 0 && t.countCards("h") === 0) || (hadE > 0 && t.countCards("e") === 0))) {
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
			if (!rollSp(player, "sk1")) return;
			const maxT = qIdx(player) >= 3 ? 3 : qIdx(player) >= 1 ? 2 : 1;
			const targets = await pickTarget(player, `【灵·武神】视为对至多 ${maxT} 名角色各使用一张【杀】`, t => t !== player, maxT);
			for (const t of targets) {
				if (!t.isAlive()) continue;
				const before = t.hp;
				await player.useCard({ name: "sha", isCard: true }, t, false);
				if (t.hp < before && qIdx(player) >= 1) await player.draw(1);
			}
		},
	},
	fh_sp_shen_guanyu_2: {
		charlotte: true,
		forced: true,
		marktext: "魇",
		intro: { name: "梦魇", content: "当前拥有 # 个梦魇标记" },
		trigger: { global: ["damageEnd", "phaseEnd"] },
		filter(e, player, name) {
			if (name === "phaseEnd") return (player.storage.fh_sgy_my || 0) > 0 && e.player && e.player !== player && e.player.isAlive();
			return _status.currentPhase !== player && get.distance(e.player, player) <= 1;
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageEnd") {
				if (!rollSp(player, "sk2")) return;
				player.storage.fh_sgy_my = Math.min(5, (player.storage.fh_sgy_my || 0) + 1);
				player.markSkill("fh_sp_shen_guanyu_2");
			} else {
				const x = Math.min(qIdx(player) >= 3 ? 5 : 3, player.storage.fh_sgy_my || 0);
				player.storage.fh_sgy_my = 0;
				player.unmarkSkill("fh_sp_shen_guanyu_2");
				if (x > 0) await trigger.player.loseHp(x);
			}
		},
	},

	// 9. 神陆逊：军略 / 绽火
	fh_sp_shen_luxun_1: {
		charlotte: true,
		forced: true,
		marktext: "略",
		intro: { name: "军略", content: "当前拥有 # 个军略标记（上限 5）" },
		trigger: { source: "damageEnd", player: "damageEnd" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const q = qIdx(player);
			const add = q >= 3 ? randInt(1, 2) : 1;
			player.storage.fh_slx_jl = Math.min(5, (player.storage.fh_slx_jl || 0) + add);
			player.markSkill("fh_sp_shen_luxun_1");
			if (q >= 1) await player.draw(q >= 3 ? randInt(1, 2) : 1);
		},
	},
	fh_sp_shen_luxun_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseEnd" },
		filter: (_e, player) => (player.storage.fh_slx_jl || 0) > 0,
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			const ts = await pickTarget(player, "【灵·绽火】移去全部军略标记，对一名角色发动火焰灼烧", t => t !== player);
			if (!ts.length) return;
			const target = ts[0];
			const n = player.storage.fh_slx_jl || 0;
			player.storage.fh_slx_jl = 0;
			player.unmarkSkill("fh_sp_shen_luxun_1");
			await target.link(true);
			const equips = target.getCards("e");
			if (equips.length) await target.discard({ cards: equips });
			await discardRandomCards(target, n, "h");
			await target.damage({ num: Math.min(n, qIdx(player) >= 3 ? 5 : 3), source: player, nature: "fire" });
		},
	},

	// 10. 神吕蒙：涉猎 / 攻心
	fh_sp_shen_lvmeng_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseDrawBegin", "phaseEnd"] },
		mod: {
			ignoredHandcard: (card, player) => (player.storage.fh_slm_cards || []).includes(card),
			cardDiscardable: (card, player, name) => (name === "phaseDiscard" && (player.storage.fh_slm_cards || []).includes(card) ? false : undefined),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseEnd") {
				player.storage.fh_slm_cards = [];
				return;
			}
			if (!rollSp(player, "sk1")) return;
			const maxSuits = Math.min(4, qIdx(player) + 1);
			const gained = [];
			for (const s of sampleUnique(["spade", "heart", "club", "diamond"], maxSuits)) {
				const found = findZoneCards(ui.discardPile, c => get.suit(c) === s, 1);
				if (found.length) gained.push(found[0]);
			}
			if (gained.length) {
				await player.gain({ cards: gained, animate: "gain2" });
				if (qIdx(player) >= 2) player.storage.fh_slm_cards = gained;
			} else {
				await player.draw(Math.min(2, maxSuits));
			}
		},
	},
	fh_sp_shen_lvmeng_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered" },
		filter(e, player) {
			return _status.currentPhase === player && e.target !== player && e.target.countCards("h") > 0 && getTurnCnt(player, "slm_2") < (qIdx(player) >= 3 ? 3 : qIdx(player) >= 1 ? 2 : 1);
		},
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "slm_2");
			const res = await player.choosePlayerCard(trigger.target, "h", 1, { prompt: "【灵·攻心】观看并获得其一张手牌", visible: true }).forResult();
			if (res?.links?.length) await player.gain({ cards: res.links, source: trigger.target, animate: "gain2" });
		},
	},

	// 11. 神赵云：绝境 / 龙魂
	fh_sp_shen_zhaoyun_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseJieshuBegin", "dying", "dyingAfter"] },
		filter: (_e, player) => getTurnCnt(player, "szy_1") < (qIdx(player) >= 3 ? 3 : qIdx(player) >= 1 ? 2 : 1),
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "szy_1");
			const q = qIdx(player);
			await player.draw(q >= 3 ? randInt(2, 4) : q >= 1 ? randInt(1, 2) : 1);
			if (player.isDamaged() && q >= 1) await player.recover(1);
		},
	},
	fh_sp_shen_zhaoyun_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard" },
		filter: e => ["sha", "tao", "shan", "wuxie"].includes(e.card?.name),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			const q = qIdx(player);
			const n = trigger.card.name;
			if (n === "sha" || n === "tao") {
				const add = q >= 3 ? randInt(1, 3) : q === 2 ? randInt(1, 2) : 1;
				trigger.baseDamage = (trigger.baseDamage || 1) + (n === "sha" ? add : 0);
				if (n === "tao") await player.recover(add);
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
			if (!rollSp(player, "sk1")) return;
			const maxT = qIdx(player) >= 2 ? 2 : 1;
			const ts = await pickTarget(player, `【灵·琴音】选择至多 ${maxT} 名角色令其失去或回复 1 点体力`, () => true, maxT);
			for (const t of ts) {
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
			if (!rollSp(player, "sk2")) return;
			const q = qIdx(player);
			const maxT = q >= 2 ? 2 : 1;
			const ts = await pickTarget(player, `【灵·业炎】选择至多 ${maxT} 名角色各造成 ${q >= 3 ? 2 : 1} 点火焰伤害`, t => t !== player, maxT);
			for (const t of ts) {
				await t.damage({ num: q >= 3 ? 2 : 1, source: player, nature: "fire" });
			}
		},
	},

	// 13. 司马一一：懿佐 / 拯危
	fh_sp_sima_yiyi_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const ts = await pickTarget(player, "【灵·懿佐】选择一名其他角色（随机分配伤害与获牌）", t => t !== player);
			if (!ts.length) return;
			const total = [3, 4, 5, 6][qIdx(player)];
			const dmg = randInt(1, Math.max(1, total - 1));
			const steal = total - dmg;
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
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "smyy_2");
			const n = Math.min([2, 3, 4, 5][qIdx(player)], trigger.cards.length);
			const ts = await pickTarget(player, `【灵·拯危】令至多 2 名角色各摸 ${n} 张牌`, () => true, 2);
			for (const t of ts) await t.draw(n);
		},
	},

	// 14. 伍六七：飞剪 / 削发
	fh_sp_wuliuqi_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseEnd" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const equips = player.getCards("he", c => get.type(c) === "equip");
			let discarded = 0;
			if (equips.length) {
				const res = await player.chooseCard({ prompt: "【灵·飞剪】可弃置任意张装备牌以增加伤害点数", position: "he", selectCard: [0, equips.length], filterCard: c => get.type(c) === "equip" }).forResult();
				if (res?.bool && res.cards?.length) {
					discarded = res.cards.length;
					await player.discard({ cards: res.cards });
				}
			}
			const base = qIdx(player) >= 3 ? 2 : 1;
			let rem = Math.min(8, discarded + base);
			const ts = await pickTarget(player, `【灵·飞剪】选择目标承受共计 ${rem} 点伤害`, t => t !== player, Math.min(3, rem));
			if (!ts.length) return;
			const per = Math.max(1, Math.floor(rem / ts.length));
			for (let i = 0; i < ts.length && rem > 0; i++) {
				const d = i === ts.length - 1 ? Math.min(5, rem) : Math.min(5, per);
				rem -= d;
				await ts[i].damage({ num: d, source: player });
			}
		},
	},
	fh_sp_wuliuqi_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd" },
		filter: (e, player) => e.player !== player && e.player.isAlive() && getTurnCnt(player, "wlq_2") < (qIdx(player) >= 2 ? 2 : 1),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "wlq_2");
			const n = qIdx(player) >= 3 ? randInt(2, 3) : randInt(1, 2);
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
			if (name === "phaseUseBegin" || name === "phaseUseEnd") return true;
			return e.card?.name === "sha" && (player.storage.fh_xs_active || false) && (player.storage.fh_xs_cnt || 0) < 3;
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
				await player.draw(player.storage.fh_xs_cnt);
				return;
			}
			if (!rollSp(player, "sk1")) return;
			const q = qIdx(player);
			player.storage.fh_xs_add = q >= 3 ? randInt(2, 4) : q >= 1 ? randInt(1, 3) : 1;
			player.storage.fh_xs_active = q >= 2;
			player.storage.fh_xs_cnt = 0;
		},
	},
	fh_sp_xiaosha_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin", source: "damageEnd" },
		filter(e, player, name) {
			if (name === "damageEnd") return _status.currentPhase === player;
			return true;
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageEnd") {
				player.storage.fh_xs_dmg = (player.storage.fh_xs_dmg || 0) + (trigger.num || 1);
				return;
			}
			const dmg = player.storage.fh_xs_dmg || 0;
			player.storage.fh_xs_dmg = 0;
			if (!rollSp(player, "sk2")) return;
			const q = qIdx(player);
			const y = Math.max(q >= 3 ? 3 : 1, Math.min(q >= 3 ? 8 : 4, dmg));
			const cards = findZoneCards(ui.discardPile, c => get.type(c) === "basic", y);
			if (cards.length) await player.gain({ cards, animate: "gain2" });
			else await player.draw(Math.min(3, y));
		},
	},

	// 16. 小闪：闪魄 / 昙花
	fh_sp_xiaoshan_1: {
		charlotte: true,
		forced: true,
		trigger: { global: ["useCard", "respond"] },
		filter: (e, player) => e.card?.name === "shan" && getTurnCnt(player, "xsh_1") < 1,
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "xsh_1");
			const n = randInt(1, Math.min(3, qIdx(player) + 1));
			if (trigger.player === player) {
				await player.draw(n);
			} else {
				await discardRandomCards(trigger.player, n, "he");
				if (trigger.cards?.length) await player.gain({ cards: trigger.cards, animate: "gain2" });
			}
		},
	},
	fh_sp_xiaoshan_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			const shans = player.getCards("h", c => c.name === "shan");
			if (shans.length) {
				const res = await player.chooseCard({ prompt: "【灵·昙花】可弃置至多 4 张【闪】并摸等量牌", selectCard: [0, Math.min(4, shans.length)], filterCard: c => c.name === "shan" }).forResult();
				if (res?.bool && res.cards?.length) {
					await player.discard({ cards: res.cards });
					await player.draw(res.cards.length);
				}
			}
			const x = Math.min(qIdx(player) >= 3 ? 8 : 4, findZoneCards(ui.discardPile, c => c.name === "shan", 12).length);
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
			if (!rollSp(player, "sk1")) return;
			const q = qIdx(player);
			const gained = [];
			for (const s of sampleUnique(["spade", "heart", "club", "diamond"], Math.min(4, q + 1))) {
				const cs = findZoneCards(ui.cardPile, c => get.suit(c) === s, 1);
				if (cs.length) gained.push(cs[0]);
			}
			if (gained.length) await player.gain({ cards: gained, animate: "gain2" });
			else await player.draw(Math.min(2, q + 1));
			const nums = gained.map(c => get.number(c));
			if (new Set(nums).size < nums.length && q >= 2) {
				if (player.isDamaged()) await player.recover(1);
				const ts = await pickTarget(player, "【灵·法箓】获得相同点数牌，对至多 2 名其他角色各造成 1 点伤害", t => t !== player, q >= 3 ? 2 : 1);
				for (const t of ts) await t.damage({ num: 1, source: player });
			}
		},
	},
	fh_sp_zhangqiying_1b: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1b")) return;
			const n = Math.min(4, qIdx(player) + 1);
			await player.chooseToGuanxing(n);
		},
	},
	fh_sp_zhangqiying_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2", player: "damageBegin4" },
		filter(e, player, name) {
			const lim = qIdx(player) >= 3 ? 2 : 1;
			if (name === "damageBegin2") return e.player !== player && getTurnCnt(player, "zqy_atk") < lim;
			return e.source && e.source !== player && getTurnCnt(player, "zqy_def") < lim;
		},
		async content(event, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			if (event.triggername === "damageBegin2") {
				incTurnCnt(player, "zqy_atk");
				trigger.num += 1;
				await gainRandomCards(player, trigger.player, 1, "he");
			} else {
				incTurnCnt(player, "zqy_def");
				trigger.cancel();
				await discardRandomCards(trigger.source, qIdx(player) >= 2 ? 2 : 1, "he");
			}
		},
	},

	// 18. 赵襄：芳魂 / 扶汉
	fh_sp_zhaoxiang_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["useCardAfter", "respondAfter"] },
		filter: (e, player) => (e.card?.name === "sha" || e.card?.name === "shan") && getTurnCnt(player, "zx_1") < (qIdx(player) >= 3 ? 3 : qIdx(player) >= 1 ? 2 : 1),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "zx_1");
			const q = qIdx(player);
			if (trigger.cards?.length) {
				const inDisc = trigger.cards.filter(c => get.position(c, true) === "d");
				if (inDisc.length) await player.gain({ cards: inDisc, animate: "gain2" });
			}
			const ts = await pickTarget(player, "【灵·芳魂】弃置一名其他角色牌并对其造成 1 点伤害", t => t !== player);
			if (ts.length) {
				await discardRandomCards(ts[0], Math.min(3, q + 1), "he");
				await player.draw(randInt(1, Math.min(3, q + 1)));
				if (q >= 2 && ts[0].isAlive()) await ts[0].damage({ num: 1, source: player });
			}
		},
	},
	fh_sp_zhaoxiang_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd", player: "damageEnd" },
		filter: (_e, player) => getTurnCnt(player, "zx_2") < (qIdx(player) >= 3 ? 3 : qIdx(player) >= 1 ? 2 : 1),
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "zx_2");
			player.storage.fh_zx_sks ??= [];
			if (player.storage.fh_zx_sks.length >= 3) {
				if (player.isDamaged()) await player.recover(1);
				await player.draw(2);
				return;
			}
			const sk = pickRandomShuSkill(player);
			if (sk) {
				player.storage.fh_zx_sks.push(sk);
				player.addTempSkill(sk, { player: "phaseEnd" });
				game.log(player, `触发【灵·扶汉】，临时获得蜀将技能【${lib.translate[sk] || sk}】`);
			} else {
				await player.draw(2);
			}
		},
	},

	// 19. 周夷：逐寇 / 氓情
	fh_sp_zhouyi_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd" },
		filter: (_e, player) => _status.currentPhase?.isPhaseUsing?.() !== false && getTurnCnt(player, "zy_1") < 1,
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "zy_1");
			const used = Math.max(1, Math.min(6, player.getHistory("useCard")?.length || 1));
			await player.draw(Math.min(used, qIdx(player) >= 2 ? 6 : 3));
			if (qIdx(player) >= 2 && player.isDamaged()) await player.recover(1);
		},
	},
	fh_sp_zhouyi_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseEnd"] },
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
			if (!rollSp(player, "sk2")) return;
			const picks = Math.min(4, 1 + game.countPlayer(p => p.isDamaged()));
			const left = ["造成2点伤害", "摸2~3张牌", "出杀次数+3", "手牌上限+4"];
			for (let i = 0; i < picks && left.length; i++) {
				const res = await player
					.chooseControl(left)
					.set("prompt", `【灵·氓情】选择第 ${i + 1}/${picks} 项`)
					.forResult();
				const c = res?.control || left[0];
				left.splice(left.indexOf(c), 1);
				if (c === "造成2点伤害") {
					const ts = await pickTarget(player, "选择一名角色造成 2 点伤害", t => t !== player);
					if (ts.length) await ts[0].damage({ num: qIdx(player) >= 3 ? 2 : 1, source: player });
				} else if (c === "摸2~3张牌") {
					await player.draw(randInt(2, 3));
				} else if (c === "出杀次数+3") {
					player.storage.fh_zy_sha = 3;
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
			const isEquip = get.type(e.card) === "equip";
			const isFirstBasic = get.type(e.card) === "basic" && getTurnCnt(player, "zgg_basic") < 1;
			if (!isEquip && !isFirstBasic) return false;
			const lim = _status.currentPhase === player ? (qIdx(player) >= 2 ? 2 : 1) : 1;
			return getTurnCnt(player, "zgg_1") < lim;
		},
		async content(_e, trigger, player) {
			if (get.type(trigger.card) === "basic") incTurnCnt(player, "zgg_basic");
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "zgg_1");
			const n = qIdx(player) >= 3 ? randInt(2, 4) : qIdx(player) >= 1 ? randInt(1, 2) : 1;
			const tricks = findZoneCards(ui.cardPile, c => get.type(c) === "trick", n);
			if (tricks.length) await player.gain({ cards: tricks, animate: "gain2" });
			else await player.draw(n);
		},
	},
	fh_sp_zhugeguo_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			const trickCnt = (player.getHistory("useCard") || []).filter(h => get.type(h.card) === "trick").length;
			const x = Math.max(4, trickCnt);
			const top = get.cards(x);
			if (!top.length) return;
			const maxPick = Math.min(top.length, qIdx(player) >= 3 ? 3 : 2);
			const chosen = sampleUnique(top, maxPick);
			await player.gain({ cards: chosen, animate: "gain2" });
			const rest = top.filter(c => !chosen.includes(c));
			for (const c of rest) ui.cardPile.appendChild(c);
			const suits = new Set(chosen.map(c => get.suit(c)));
			if (suits.size >= 3 && qIdx(player) >= 2) {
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
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "zzx_1");
			const q = qIdx(player);
			await player.draw(q >= 3 ? randInt(2, 4) : q >= 1 ? randInt(1, 2) : 1);
		},
	},
	fh_sp_zhuzhuxia_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (e, player) => e.player !== player && get.distance(player, e.player) <= 2 && getTurnCnt(player, "zzx_2") < (qIdx(player) >= 2 ? 2 : 1),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "zzx_2");
			trigger.num += 1;
			await discardRandomCards(trigger.player, randInt(1, Math.min(3, qIdx(player) + 1)), "h");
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
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "crq_1");
			if (player.isDamaged()) await player.recover(qIdx(player) >= 3 ? randInt(1, 2) : 1);
			await player.draw(randInt(1, Math.min(3, qIdx(player) + 1)));
		},
	},
	fh_sp_chaorenqiang_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered" },
		filter: (e, player) => e.targets?.length === 1 && e.target !== player && getTurnCnt(player, "crq_2") < 1,
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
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
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const cs = findZoneCards(ui.cardPile, c => get.suit(c) === "diamond", 1);
			if (cs.length) {
				await player.gain({ cards: cs, animate: "gain2" });
				const ts = await pickTarget(player, "【灵·国色】可将此方块牌当【乐不思蜀】使用", t => t !== player && player.canUse({ name: "lebu" }, t));
				if (ts.length) await player.useCard({ name: "lebu" }, cs, ts[0]);
			} else {
				await player.draw(1);
			}
			const lebuHolder = game.findPlayer(p => p.side === player.side && p.countCards("j", c => c.name === "lebu" || c.viewAs === "lebu"));
			if (lebuHolder) {
				const j = lebuHolder.getCards("j", c => c.name === "lebu" || c.viewAs === "lebu")[0];
				if (j) await lebuHolder.discard({ cards: [j] });
			}
		},
	},
	fh_sp_daqiao_2: {
		charlotte: true,
		trigger: { target: "useCardToTarget" },
		filter: (e, player) => e.card?.name === "sha" && player.countCards("he") > 0 && game.hasPlayer(t => t !== player && t !== e.player && player.inRange(t)) && getTurnCnt(player, "dq_2") < (qIdx(player) >= 2 ? 2 : 1),
		async cost(event, trigger, player) {
			event.result = await player.chooseCardTarget({ prompt: "【灵·流离】可弃置一张牌尝试转移此【杀】", position: "he", filterTarget: (_c, p, t) => t !== p && t !== trigger.player && p.inRange(t) }).forResult();
		},
		async content(event, trigger, player) {
			if (!rollSp(player, "sk2")) {
				game.log(player, "【灵·流离】未触发概率");
				return;
			}
			incTurnCnt(player, "dq_2");
			await player.discard({ cards: event.cards });
			const t = event.targets[0];
			trigger.getParent().targets.remove(player);
			trigger.getParent().targets.add(t);
			await player.draw(1);
		},
	},

	// 24. 貂蝉：闭月 / 离间
	fh_sp_diaochan_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const q = qIdx(player);
			await player.draw(q >= 3 ? randInt(2, 3) : q >= 1 ? 2 : 1);
		},
	},
	fh_sp_diaochan_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		filter: () => game.hasPlayer(t => t.hasSex("male")),
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			const ts = await pickTarget(player, "【灵·离间】选择一名男性角色失去体力", t => t !== player && t.hasSex("male"));
			if (ts.length) await ts[0].loseHp(qIdx(player) >= 2 ? 2 : 1);
		},
	},

	// 25. 关羽：武圣 / 义绝
	fh_sp_guanyu_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (e, player) => _status.currentPhase === player && e.card?.name === "sha",
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			trigger.num += qIdx(player) >= 2 ? randInt(1, 2) : 1;
		},
	},
	fh_sp_guanyu_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "useCardToPlayered", "phaseUseEnd"] },
		mod: {
			targetInRange: (card, player) => (card.name === "sha" && player.storage.fh_gy_yj ? true : undefined),
			cardUsable: (card, player, num) => (card.name === "sha" && player.storage.fh_gy_yj ? num + 1 : num),
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_gy_yj = false;
				return;
			}
			if (event.triggername === "useCardToPlayered") {
				if (trigger.card?.name === "sha" && player.storage.fh_gy_yj) {
					player.storage.fh_gy_yj = false;
					trigger.target.addTempSkill("qinggang2");
					trigger.target.storage.qinggang2.add(trigger.card);
					trigger.target.addTempSkill("fengyin");
				}
				return;
			}
			if (!rollSp(player, "sk2")) return;
			player.storage.fh_gy_yj = true;
			game.log(player, "触发【灵·义绝】，下一张【杀】无距离次数限制且无视防具与非锁定技");
		},
	},

	// 26. 郭嘉：遗计 / 天妒
	fh_sp_guojia_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		async content(_e, trigger, player) {
			const cnt = trigger.num || 1;
			for (let i = 0; i < cnt; i++) {
				if (!rollSp(player, "sk1")) continue;
				await player.draw(qIdx(player) >= 2 ? 3 : 2);
			}
		},
	},
	fh_sp_guojia_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "judgeAfter" },
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			if (trigger.result?.card) await player.gain({ cards: [trigger.result.card], animate: "gain2" });
			await player.draw(qIdx(player) >= 2 ? 2 : 1);
		},
	},

	// 27. 郭小野：冷锋 / 嘉翼
	fh_sp_guoxiaoye_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd" },
		filter: (_e, player) => getTurnCnt(player, "gxy_1") < (qIdx(player) >= 2 ? 3 : 2),
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "gxy_1");
			if (player.isDamaged()) await player.recover(1);
			await player.draw(1);
		},
	},
	fh_sp_guoxiaoye_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseEnd"] },
		mod: {
			cardUsable: (card, player, num) => (card.name === "sha" ? num + (player.storage.fh_gxy_sha || 0) : num),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseEnd") {
				player.storage.fh_gxy_sha = 0;
				return;
			}
			if (!rollSp(player, "sk2")) {
				player.storage.fh_gxy_miss = Math.min(4, (player.storage.fh_gxy_miss || 0) + 1);
				return;
			}
			const times = 1 + (player.storage.fh_gxy_miss || 0);
			player.storage.fh_gxy_miss = 0;
			await player.draw(times * 2);
			player.storage.fh_gxy_sha = times;
		},
	},

	// 28. 鸡大保：气霸 / 坚韧
	fh_sp_jidabao_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd", player: "damageEnd" },
		filter: (_e, player) => getTurnCnt(player, "jdb_1") < (qIdx(player) >= 2 ? 3 : 2),
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "jdb_1");
			const ts = await pickTarget(player, "【灵·气霸】令至多 2 名角色各摸 1 张牌", () => true, 2);
			for (const t of ts) await t.draw(1);
		},
	},
	fh_sp_jidabao_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "dying" },
		filter: (_e, player) => !player.storage.fh_jdb_used,
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			player.storage.fh_jdb_used = true;
			const targetHp = Math.min(player.maxHp, qIdx(player) >= 2 ? 4 : 2);
			if (player.hp < targetHp) await player.recover(targetHp - player.hp);
			await player.draw(qIdx(player) >= 2 ? 3 : 2);
		},
	},

	// 29. 姜维：挑衅 / 观星
	fh_sp_jiangwei_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd"] },
		filter: (_e, player, name) => (name === "phaseUseEnd" ? qIdx(player) >= 2 : true) && game.hasPlayer(t => t !== player && t.countCards("he") > 0),
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const ts = await pickTarget(player, "【灵·挑衅】弃置至多 2 名其他角色各一张牌", t => t !== player && t.countCards("he") > 0, qIdx(player) >= 2 ? 2 : 1);
			for (const t of ts) await discardRandomCards(t, 1, "he");
		},
	},
	fh_sp_jiangwei_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			await player.chooseToGuanxing(Math.min(5, qIdx(player) + 2));
		},
	},

	// 30. 陆逊：连营 / 谦逊
	fh_sp_luxun_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "loseAfter" },
		filter: (e, player) => e.hs?.length > 0 && player.countCards("h") === 0,
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			const maxT = Math.max(1, trigger.hs.length);
			const ts = await pickTarget(player, `【灵·连营】令至多 ${maxT} 名角色摸牌并获得【杀】`, () => true, maxT);
			for (const t of ts) {
				await t.draw(1);
				if (qIdx(player) >= 2) {
					const shas = findZoneCards(ui.cardPile, c => c.name === "sha", randInt(1, 2));
					if (shas.length) await t.gain({ cards: shas, animate: "gain2" });
				}
			}
		},
	},
	fh_sp_luxun_2: {
		charlotte: true,
		forced: true,
		trigger: { target: "useCardToTargeted" },
		filter: (e, player) => e.player !== player && (e.card?.name === "sha" || get.type(e.card) === "trick"),
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			await player.draw(qIdx(player) >= 2 ? 2 : 1);
		},
	},

	// 31. 吕布：无双 / 利驭
	fh_sp_lvbu_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard" },
		filter: (e, player) => e.card?.name === "sha" && getTurnCnt(player, "lb_1") < (qIdx(player) >= 2 ? 2 : 1),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "lb_1");
			trigger.directHit.addArray(trigger.targets || []);
			for (const t of trigger.targets || []) {
				t.addTempSkill("qinggang2");
				t.storage.qinggang2.add(trigger.card);
			}
			if (qIdx(player) >= 2) {
				const juedou = findZoneCards(ui.discardPile, c => c.name === "juedou", 1);
				if (juedou.length) await player.gain({ cards: juedou, animate: "gain2" });
			}
		},
	},
	fh_sp_lvbu_2: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageEnd" },
		filter: (e, player) => e.player !== player && e.player.isAlive() && getTurnCnt(player, "lb_2") < (qIdx(player) >= 2 ? 3 : 1),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "lb_2");
			await gainRandomCards(player, trigger.player, 1, "hej");
			if (qIdx(player) >= 2 && trigger.player.isAlive()) await trigger.player.damage({ num: 1, source: player });
		},
	},

	// 32. 孟获：再起 / 祸首
	fh_sp_menghuo_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseDrawBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const cs = get.cards(1);
			if (!cs.length) return;
			await player.showCards(cs, "【灵·再起】亮出牌堆顶");
			if (get.suit(cs[0]) !== "spade") {
				if (player.isDamaged()) await player.recover(1);
				await player.gain({ cards: cs, animate: "gain2" });
			} else {
				await game.cardsDiscard(cs);
			}
		},
	},
	fh_sp_menghuo_2: {
		charlotte: true,
		forced: true,
		trigger: { target: "useCardToTargeted" },
		filter: (e, player) => e.card && get.type(e.card) === "trick" && !!get.tag(e.card, "damage") && getTurnCnt(player, "mh_2") < (qIdx(player) >= 2 ? 2 : 1),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "mh_2");
			trigger.getParent().excluded.add(player);
			await player.draw(qIdx(player) >= 2 ? 2 : 1);
		},
	},

	// 33. 孙策：制霸 / 激昂
	fh_sp_sunce_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter: (_e, player) => player.countCards("h") > 0 && game.hasPlayer(t => t !== player && player.canCompare(t)),
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const ts = await pickTarget(player, "【灵·制霸】选择一名其他角色拼点", t => t !== player && player.canCompare(t));
			if (!ts.length) return;
			const res = await player.chooseToCompare(ts[0]).forResult();
			if (res?.bool) {
				await gainRandomCards(player, ts[0], 1, "h");
				if (ts[0].isAlive()) await player.useCard({ name: "juedou", isCard: true }, ts[0], false);
			} else {
				const backs = [res?.player, res?.target].filter(Boolean);
				if (backs.length) await player.gain({ cards: backs, animate: "gain2" });
				await player.draw(1);
			}
		},
	},
	fh_sp_sunce_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered", target: "useCardToTargeted" },
		filter: (e, player) => e.card && ((e.card.name === "sha" && get.color(e.card) === "red") || (get.type(e.card) === "trick" && !!get.tag(e.card, "damage"))) && getTurnCnt(player, "sc_2") < 2,
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "sc_2");
			await player.draw(qIdx(player) >= 2 ? randInt(1, 2) : 1);
		},
	},

	// 34. 孙尚香：结姻 / 枭姬
	fh_sp_sunshangxiang_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const ts = await pickTarget(player, "【灵·结姻】选择一名其他角色与你共同回复 1 体力并摸牌", t => t !== player);
			const n = qIdx(player) >= 2 ? randInt(1, 2) : 1;
			if (player.isDamaged()) await player.recover(1);
			await player.draw(n);
			if (ts.length) {
				if (ts[0].isDamaged()) await ts[0].recover(1);
				await ts[0].draw(n);
			}
		},
	},
	fh_sp_sunshangxiang_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "loseAfter" },
		filter: (e, player) => e.es?.length > 0 && getRoundCnt(player, "ssx_2") < 4,
		async content(_e, trigger, player) {
			for (let i = 0; i < trigger.es.length && getRoundCnt(player, "ssx_2") < 4; i++) {
				if (!rollSp(player, "sk2")) continue;
				incRoundCnt(player, "ssx_2");
				await player.draw(qIdx(player) >= 2 ? randInt(1, 2) : 1);
			}
		},
	},

	// 35. 戏志才：筹策 / 先辅
	fh_sp_xizhicai_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const drawT = await pickTarget(player, "【灵·筹策】令一名角色摸 2 张牌", () => true);
			if (drawT.length) await drawT[0].draw(qIdx(player) >= 2 ? 2 : 1);
			const discT = await pickTarget(player, "【灵·筹策】弃置一名角色至多 2 张牌", t => t.countCards("he") > 0);
			if (discT.length) await discardRandomCards(discT[0], qIdx(player) >= 2 ? 2 : 1, "he");
		},
	},
	fh_sp_xizhicai_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseJieshuBegin", "phaseBegin"], global: "damageEnd" },
		filter(e, player, name) {
			if (name === "phaseJieshuBegin" || name === "phaseBegin") return true;
			const link = player.storage.fh_xzc_link;
			return link && (e.player.playerid === link || e.source?.playerid === link) && getTurnCnt(player, "xzc_2") < 1;
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseBegin") {
				player.storage.fh_xzc_link = null;
				return;
			}
			if (event.triggername === "damageEnd") {
				incTurnCnt(player, "xzc_2");
				if (player.isDamaged()) await player.recover(1);
				await player.draw(qIdx(player) >= 2 ? 2 : 1);
				return;
			}
			if (!rollSp(player, "sk2")) return;
			const ts = await pickTarget(player, "【灵·先辅】选择一名角色绑定（其造成或受伤害后你回血摸牌）", () => true);
			if (ts.length) player.storage.fh_xzc_link = ts[0].playerid;
		},
	},

	// 36. 小乔：天香 / 红颜
	fh_sp_xiaoqiao_1: {
		charlotte: true,
		trigger: { player: "damageBegin4" },
		filter: (e, player) => e.num > 0 && player.countCards("h") > 0 && getTurnCnt(player, "xq_1") < (qIdx(player) >= 2 ? 2 : 1),
		async cost(event, _t, player) {
			event.result = await player.chooseCardTarget({ prompt: "【灵·天香】可弃置一张手牌，尝试转移此伤害并令目标失 1 体力", position: "h", filterTarget: (_c, p, t) => t !== p }).forResult();
		},
		async content(event, trigger, player) {
			if (!rollSp(player, "sk1")) {
				game.log(player, "【灵·天香】未触发概率");
				return;
			}
			incTurnCnt(player, "xq_1");
			await player.discard({ cards: event.cards });
			trigger.cancel();
			const t = event.targets[0];
			await t.loseHp(1);
			if (t.isAlive() && event.cards?.length) await t.gain({ cards: event.cards, animate: "gain2" });
		},
	},
	fh_sp_xiaoqiao_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "discardAfter" },
		filter: (e, player) => e.cards?.length > 0 && getTurnCnt(player, "xq_2") < (qIdx(player) >= 2 ? 3 : 2),
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "xq_2");
			await player.draw(qIdx(player) >= 2 ? 2 : 1);
		},
	},

	// 37. 张飞：咆哮 / 替身
	fh_sp_zhangfei_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd"] },
		mod: {
			cardUsable: (card, player, num) => (card.name === "sha" ? num + (player.storage.fh_zf_sha || 0) : num),
			targetInRange: (card, player) => (card.name === "sha" && (player.storage.fh_zf_sha || 0) > 0 && qIdx(player) >= 2 ? true : undefined),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_zf_sha = 0;
				return;
			}
			if (!rollSp(player, "sk1")) return;
			player.storage.fh_zf_sha = randInt(1, qIdx(player) >= 3 ? 5 : qIdx(player) >= 1 ? 3 : 2);
		},
	},
	fh_sp_zhangfei_2: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		filter: (_e, player) => getRoundCnt(player, "zf_2") < (qIdx(player) >= 2 ? 3 : 1),
		async content(_e, _t, player) {
			if (!rollSp(player, "sk2")) return;
			incRoundCnt(player, "zf_2");
			if (player.isDamaged()) await player.recover(1);
			await player.draw(randInt(1, Math.min(3, qIdx(player) + 1)));
		},
	},

	// 38. 周妃：良姻 / 箜声
	fh_sp_zhoufei_1: {
		charlotte: true,
		forced: true,
		trigger: { global: "loseToDiscardpileAfter" },
		filter: (e, player) => e.cards?.length >= 2 && getTurnCnt(player, "zf1_cnt") < 2,
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "zf1_cnt");
			const ts = await pickTarget(player, "【灵·良姻】令一名角色摸牌", () => true);
			if (ts.length) await ts[0].draw(randInt(1, Math.min(3, qIdx(player) + 1)));
		},
	},
	fh_sp_zhoufei_2: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseJieshuBegin"] },
		async content(event, _t, player) {
			if (event.triggername === "phaseJieshuBegin") {
				const keep = (player.storage.fh_zf_ks || []).filter(c => player.getCards("h").includes(c));
				player.storage.fh_zf_ks = [];
				if (keep.length) await player.discard({ cards: keep });
				return;
			}
			if (!rollSp(player, "sk2")) return;
			const seen = new Set();
			const picked = [];
			for (const c of Array.from(ui.discardPile?.childNodes || [])) {
				if (!c || seen.has(c.name)) continue;
				seen.add(c.name);
				picked.push(c);
				if (picked.length >= Math.min(4, qIdx(player) + 1)) break;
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
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			await player.draw(1);
			const ts = await pickTarget(player, "【灵·火计】可视为对一名有手牌的角色使用【火攻】", t => t !== player && t.countCards("h") > 0);
			if (ts.length) await player.useCard({ name: "huogong", isCard: true }, ts[0], false);
		},
	},
	fh_sp_zhugeliang_2: {
		charlotte: true,
		forced: true,
		trigger: { target: "useCardToTargeted" },
		filter: (e, player) => e.player !== player && e.card && get.type(e.card) === "trick" && getTurnCnt(player, "zgl_2") < (qIdx(player) >= 2 ? 2 : 1),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "zgl_2");
			trigger.getParent().excluded.add(player);
			await player.draw(1);
		},
	},

	// 40. 祝融：烈刃 / 巨象
	fh_sp_zhurong_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered" },
		filter: (e, player) => (e.card?.name === "sha" || e.card?.name === "juedou") && e.target !== player && getTurnCnt(player, "zr_1") < (qIdx(player) >= 2 ? 3 : 1),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "zr_1");
			await gainRandomCards(player, trigger.target, 1, "he");
			await player.draw(1);
		},
	},
	fh_sp_zhurong_2: {
		charlotte: true,
		forced: true,
		trigger: { global: "useCardAfter" },
		filter: (e, player) => e.player !== player && e.card && get.type(e.card) === "trick" && !!get.tag(e.card, "damage") && getTurnCnt(player, "zr_2") < (qIdx(player) >= 2 ? 3 : 1),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk2")) return;
			incTurnCnt(player, "zr_2");
			if (trigger.cards?.length) {
				const cs = trigger.cards.filter(c => get.position(c, true) === "d");
				if (cs.length) await player.gain({ cards: cs, animate: "gain2" });
			}
			await player.draw(qIdx(player) >= 2 ? randInt(1, 2) : 1);
		},
	},

	// ======================== B 级将灵（7 个） ========================

	// 41. 曹叡：恢拓
	fh_sp_caorui_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			await player.draw(1);
			if (player.isDamaged()) await player.recover(1);
		},
	},
	// 42. 关银屏：雪恨
	fh_sp_guanyinping_1: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (e, player) => e.card && get.color(e.card) === "red" && getTurnCnt(player, "gyp_1") < 1,
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			incTurnCnt(player, "gyp_1");
			trigger.num += 1;
			await player.draw(1);
		},
	},
	// 43. 郭皇后：矫诏
	fh_sp_guohuanghou_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const cs = findZoneCards(ui.cardPile, c => get.type(c) === "trick", 1);
			if (cs.length) await player.gain({ cards: cs, animate: "gain2" });
			else await player.draw(1);
		},
	},
	// 44. 华雄：耀武
	fh_sp_huaxiong_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageBegin4" },
		filter: e => e.card?.name === "sha" || e.card?.name === "juedou",
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			await player.draw(qIdx(player) >= 2 ? 2 : 1);
		},
	},
	// 45. 孙登：匡弼
	fh_sp_sundeng_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseBegin" },
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const n = randInt(1, Math.min(3, qIdx(player) + 1));
			const cs = findZoneCards(ui.discardPile, () => true, n);
			if (cs.length) await player.gain({ cards: cs, animate: "gain2" });
			else await player.draw(1);
		},
	},
	// 46. 荀攸：智愚
	fh_sp_xunyou_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		async content(_e, trigger, player) {
			for (let i = 0; i < (trigger.num || 1); i++) {
				if (!rollSp(player, "sk1")) continue;
				await player.draw(1);
				if (trigger.source && trigger.source.isAlive()) await discardRandomCards(trigger.source, 1, "h");
			}
		},
	},
	// 47. 袁绍：血裔
	fh_sp_yuanshao_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseEnd"] },
		mod: {
			maxHandcard: (player, num) => num + (player.storage.fh_ys_active ? 3 : 0),
			cardUsable: (card, player, num) => (card.name === "sha" && player.storage.fh_ys_active ? num + 1 : num),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseEnd") {
				player.storage.fh_ys_active = false;
				return;
			}
			if (!rollSp(player, "sk1")) return;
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
			if (!rollSp(player, "sk1")) return;
			await player.draw(2);
		},
	},
	// 49. 马忠：抚蛮
	fh_sp_mazhong_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd"] },
		mod: {
			cardUsable: (card, player, num) => (card.name === "sha" && player.storage.fh_mz_sha ? num + 1 : num),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_mz_sha = false;
				return;
			}
			if (!rollSp(player, "sk1")) return;
			const cs = findZoneCards(ui.cardPile, c => c.name === "sha", 1);
			if (cs.length) await player.gain({ cards: cs, animate: "gain2" });
			player.storage.fh_mz_sha = true;
		},
	},
	// 50. 孙鲁班：骄矜
	fh_sp_sunluban_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageBegin4" },
		filter: (e, player) => e.source && e.source !== player && e.num > 0,
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			trigger.num = Math.max(0, trigger.num - 1);
		},
	},
	// 51. 蹋顿：乱战
	fh_sp_tadun_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard2" },
		filter: e => e.card && (e.card.name === "sha" || (get.type(e.card) === "trick" && get.color(e.card) === "black")),
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			const cands = game.filterPlayer(t => t !== player && !trigger.targets.includes(t) && player.canUse(trigger.card, t, false));
			if (!cands.length) return;
			const ts = await pickTarget(player, "【灵·乱战】可多选择至多 2 个目标", t => cands.includes(t), 2);
			for (const t of ts) trigger.targets.add(t);
		},
	},
	// 52. 徐盛：破军
	fh_sp_xusheng_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered" },
		filter: (e, player) => e.card?.name === "sha" && e.target !== player && e.target.countCards("he") > 0,
		async content(_e, trigger, player) {
			if (!rollSp(player, "sk1")) return;
			await discardRandomCards(trigger.target, qIdx(player) >= 1 ? 2 : 1, "he");
		},
	},
	// 53. 张嶷：矢志
	fh_sp_zhangyi_1: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseUseEnd"] },
		mod: {
			cardUsable: (card, player, num) => (card.name === "sha" && player.storage.fh_zyi_sha ? num + 2 : num),
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseUseEnd") {
				player.storage.fh_zyi_sha = false;
				return;
			}
			if (!rollSp(player, "sk1")) return;
			player.storage.fh_zyi_sha = true;
		},
	},

	// ======================== D 级将灵（3 个） ========================

	// 54. 文聘：镇卫
	fh_sp_wenpin_1: {
		charlotte: true,
		forced: true,
		trigger: { global: "phaseEnd" },
		filter: (_e, player) => (player.getHistory("damage") || []).length > 0,
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
			const cs = findZoneCards(ui.cardPile, c => get.color(c) === "red", 1);
			if (cs.length) await player.gain({ cards: cs, animate: "gain2" });
			else await player.draw(1);
		},
	},
	// 55. 张梁：集军
	fh_sp_zhangliang_1: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard" },
		filter: (e, player) => get.type(e.card) === "equip" && getTurnCnt(player, "zl_1") < 1,
		async content(_e, _t, player) {
			if (!rollSp(player, "sk1")) return;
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
			if (!rollSp(player, "sk1")) return;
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

/** 汇总所有将灵技能、属性技与装备技的中文名称与 BWIKI 技能说明 */
export const spiritTranslate = {
	fh_growth_attrs: "灵·属性",
	fh_growth_attrs_info: "将灵五维属性加点效果（体魄加体力上限、护甲加开局护甲、强击加首伤、谋略加手牌上限与起手牌、迅捷加出杀次数与攻击范围）。",
	fh_equip_affixes: "装·词条",
	fh_equip_affixes_info: "穿戴的将灵装备所附带的随机附加属性词条汇总效果。",
	...equipTranslate,
};

for (const sp of SPIRITS) {
	if (sp.id === "none") continue;
	if (sp.skillId) {
		spiritTranslate[sp.skillId] = `灵·${sp.sk1Name}`;
		spiritTranslate[`${sp.skillId}_info`] = `【${sp.name}·${sp.grade}级】${sp.sk1?.tiers?.max || ""}`;
	}
	if (sp.skill1bId) {
		spiritTranslate[sp.skill1bId] = `灵·${sp.sk1bName}`;
		spiritTranslate[`${sp.skill1bId}_info`] = `【${sp.name}·双初始技】${sp.sk1b?.tiers?.max || ""}`;
	}
	if (sp.skill2Id) {
		spiritTranslate[sp.skill2Id] = `灵·${sp.sk2Name}`;
		spiritTranslate[`${sp.skill2Id}_info`] = `【${sp.name}·二技能】${sp.sk2?.tiers?.max || ""}`;
	}
}
