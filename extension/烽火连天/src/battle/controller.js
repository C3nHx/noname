// 战斗控制器：构建战场、座位与困难 BOSS 先手、挂载私人牌堆/道具/套装/将灵/副将、洗牌10次判负、胜负结算
import { lib, game, ui, get, _status } from "noname";
import { BINGJIN_ROUND, DIFFICULTIES, MAX_PUBLIC_SHUFFLES, MAX_TOTAL_ENEMY_START_CARDS } from "../constants.js";
import { REALM_MAP } from "../data/realms.js";
import { SPIRIT_MAP } from "../data/spirits.js";
import { SPIRIT_EQUIP_MAP } from "../data/spiritEquips.js";
import { DEPUTY_MAP } from "../data/deputy.js";
import { getBattleHero, getSetStatus, pickOne, resolveCharacterId, rollProb, sampleUnique } from "../core/helpers.js";
import { addLog, buildBattleReward, changeSilver, loseLife } from "../core/runState.js";
import { recordRunEnd, recordStat } from "../core/achievements.js";
import { buildSpiritSnapshot, calcAdaptiveEnemyBonus, calcGrowthPowerScore, getSpiritSkillText, isAdaptiveGrowthScaleEnabled } from "../core/spiritGrowth.js";
import { directReload, getExtConfig, loadMeta, saveRun } from "../core/storage.js";
import { buildEnemyPublicCardList, summarizeEnemyDeck } from "../data/enemyDeck.js";
import { applyPrivatePileEnginePatches, clearPrivatePile, initPrivatePile, pullFromPrivatePile, reclaimPrivateDiscards, restorePrivatePileEnginePatches, returnCardToPrivatePile } from "./privatePile.js";
import { resolveBattleSkillForItem } from "./itemSkills.js";
import { MERCHANT_RELIC_SKILLS, equipSafeCard, pickSmithEquipSpec, resolveAvailableCardName } from "./npcSkills.js";
import { applyFenghuoBattleComfortPatches, attachHorizontalWheelSupport, isAutoTriggerPassiveSkillsEnabled, isCompactPassiveSkillsEnabled, isDisableCountdownEnabled, purgeCountdownUi, refreshHandLayout, registerCompactPassiveCandidate, registerSkillSource, resetBattleSkillCompactRegistry, restoreFenghuoBattleComfortPatches, syncAutoTriggerPassiveSkills, syncCompactPassiveSkills } from "./comfort.js";
import { enterFenghuoViewportMode, leaveFenghuoViewportMode } from "../ui/components.js";
import { mountBattleHud, showBattleEndBanner, unmountBattleHud } from "../ui/battleHud.js";

/** 判断指定难度下首领 BOSS 战是否由敌方首领先手（支持扩展配置 boss_turn_order：hard / normal_hard / all） */
export function isDifficultyBossFirst(difficulty) {
	const mode = getExtConfig("boss_turn_order", "hard");
	if (mode === "all") return true;
	if (mode === "normal_hard") return difficulty === "normal" || difficulty === "hard";
	return Boolean((DIFFICULTIES[difficulty] || DIFFICULTIES.easy).bossFirst);
}

/** 判断某场战斗是否启用首领先手（玩家居中间顺位） */
export function shouldBossActFirst(run, battle) {
	return Boolean(battle?.kind === "boss" && isDifficultyBossFirst(run?.difficulty));
}

/**
 * 规划战场物理座位（dataset.position = 0..totalSeats-1，逆时针递增）与行动顺位（seatNum = 1..totalSeats）
 * - pos 0 固定为主将 game.me（屏幕正下方），携带副将时 pos 1 为副将（紧随主将之后行动）
 * - 常规/精英/打劫/招募/华容道：玩家 1 号位先手，敌人顺序落座
 * - 首领 BOSS 战：首领落座正对面 C 位，随从分列先动（左侧弧线）与后动（右侧弧线）两侧；
 *   首领先手时玩家居中间顺位（常规 6 人局 4 号位；眷侣境还原 5 号位；慈母境刘禅 1 号先手放权、玩家 2 号位）
 */
export function planBattleSeating(run, battle, enemySpecs = [], { hasDeputy = false, deputyLabel = "副将", meLabel = "我方主将" } = {}) {
	const slotStart = hasDeputy ? 2 : 1;
	const totalSeats = slotStart + enemySpecs.length;
	const bossFirst = shouldBossActFirst(run, battle);
	const realmId = run?.currentRealmId || "";
	const indexed = enemySpecs.map((spec, specIndex) => ({ spec, specIndex }));

	const orderedByPosition = [];
	let leaderPos = 0;

	if (battle?.kind === "boss" && indexed.length > 0) {
		const isCimuSpecial = bossFirst && realmId === "cimu" && indexed.some(x => x.spec.label === "刘禅");
		let leaderEntry;
		if (isCimuSpecial) {
			leaderEntry = indexed.find(x => x.spec.label === "刘禅");
		} else {
			leaderEntry = indexed.find(x => x.spec.isBoss) || indexed[0];
		}
		const others = indexed.filter(x => x !== leaderEntry);
		const m = others.length;
		let beforeList = [];
		let afterList = [];

		if (isCimuSpecial) {
			// 慈母境（BWIKI《百科全书》）：刘禅 1 号先手放权 → 玩家 2 号 → 母亲/子女 → 甘夫人末位（5 号）
			const gan = others.find(x => x.spec.isBoss || x.spec.label === "甘夫人");
			const rest = others.filter(x => x !== gan);
			afterList = gan ? [...rest, gan] : rest;
			beforeList = [];
		} else if (bossFirst && realmId === "juanlv" && m >= 2) {
			// 眷侣境（BWIKI《百科全书》）：首领先手时貂蝉(1) → 吕布(2) → 情侣(3/4) → 玩家(5) → 新娘子/大小乔/吴国太(6)
			const tailPref = ["大小乔", "新娘子", "吴国太"];
			let tail = null;
			for (const name of tailPref) {
				tail = others.find(x => x.spec.label === name);
				if (tail) break;
			}
			if (!tail) tail = others[others.length - 1];
			afterList = [tail];
			const rest = others.filter(x => x !== tail);
			const lvbu = rest.find(x => x.spec.label === "吕布");
			beforeList = lvbu ? [lvbu, ...rest.filter(x => x !== lvbu)] : rest;
		} else {
			// 常规 22 境：先动随从 floor(M/2) 名 + 后动随从 ceil(M/2) 名，BOSS 居正对面 C 位
			const beforeCap = Math.floor(m / 2);
			const afterCap = m - beforeCap;
			const remaining = [...others];

			// 音律境左右双鼓：左鼓落先动侧紧贴嵇康左翼（leaderPos+1），右鼓落后动侧紧贴嵇康右翼（leaderPos-1）
			let pinnedRightDrum = null;
			if (realmId === "yinlv") {
				const lDrumIdx = remaining.findIndex(x => x.spec.label === "左鼓");
				if (lDrumIdx >= 0 && beforeList.length < beforeCap) {
					beforeList.push(remaining.splice(lDrumIdx, 1)[0]);
				}
				const rDrumIdx = remaining.findIndex(x => x.spec.label === "右鼓");
				if (rDrumIdx >= 0 && afterCap > 0) {
					pinnedRightDrum = remaining.splice(rDrumIdx, 1)[0];
				}
			}

			// 其余随从交错分配至先动/后动两侧，避免强力特化随从全堆在玩家之前
			const freeAfterCap = afterCap - (pinnedRightDrum ? 1 : 0);
			let turnBefore = beforeList.length <= afterList.length + (pinnedRightDrum ? 1 : 0);
			for (const entry of remaining) {
				if (turnBefore && beforeList.length < beforeCap) {
					beforeList.push(entry);
				} else if (!turnBefore && afterList.length < freeAfterCap) {
					afterList.push(entry);
				} else if (beforeList.length < beforeCap) {
					beforeList.push(entry);
				} else {
					afterList.push(entry);
				}
				turnBefore = !turnBefore;
			}
			if (pinnedRightDrum) afterList.push(pinnedRightDrum);
		}

		// 物理座位沿逆时针填充：afterList(玩家下家/右侧) -> leader(正上方C位) -> beforeList(首领下家/左侧)
		for (const e of afterList) orderedByPosition.push(e);
		leaderPos = slotStart + afterList.length;
		orderedByPosition.push(leaderEntry);
		for (const e of beforeList) orderedByPosition.push(e);
	} else {
		for (const e of indexed) orderedByPosition.push(e);
		leaderPos = slotStart;
	}

	const firstPos = bossFirst && enemySpecs.length > 0 ? leaderPos : 0;
	const calcSeatNum = pos => ((pos - firstPos + totalSeats) % totalSeats) + 1;
	const meSeatNum = calcSeatNum(0);
	const deputySeatNum = hasDeputy ? calcSeatNum(1) : null;

	const enemyAssignments = [];
	const specIndexToInfo = new Map();
	for (let i = 0; i < orderedByPosition.length; i++) {
		const { spec, specIndex } = orderedByPosition[i];
		const position = slotStart + i;
		const seatNum = calcSeatNum(position);
		const isFirstActor = position === firstPos;
		const actsBeforeMe = seatNum < meSeatNum;
		const item = { spec, specIndex, position, seatNum, isFirstActor, actsBeforeMe };
		enemyAssignments.push(item);
		specIndexToInfo.set(specIndex, item);
	}

	const turnOrder = [{ kind: "me", seatNum: meSeatNum, position: 0, label: meLabel, isBoss: false, isFirstActor: firstPos === 0, actsBeforeMe: false, specIndex: -1 }];
	if (hasDeputy) {
		turnOrder.push({ kind: "deputy", seatNum: deputySeatNum, position: 1, label: deputyLabel, isBoss: false, isFirstActor: false, actsBeforeMe: false, specIndex: -1 });
	}
	for (const a of enemyAssignments) {
		turnOrder.push({
			kind: "enemy",
			seatNum: a.seatNum,
			position: a.position,
			label: a.spec.label,
			isBoss: Boolean(a.spec.isBoss),
			isFirstActor: a.isFirstActor,
			actsBeforeMe: a.actsBeforeMe,
			specIndex: a.specIndex,
		});
	}
	turnOrder.sort((a, b) => a.seatNum - b.seatNum);

	return {
		totalSeats,
		bossFirst,
		firstPos,
		leaderPos,
		meSeatNum,
		deputySeatNum,
		enemiesBeforeMe: enemyAssignments.filter(a => a.actsBeforeMe).length,
		enemiesAfterMe: enemyAssignments.filter(a => !a.actsBeforeMe).length,
		enemyAssignments,
		specIndexToInfo,
		turnOrder,
	};
}

/** 从可选技能候选组 [["repojun","pojun"], ...] 中解析当前 lib.skill 实际存在的技能 ID */
function resolveOptionalSkills(groups = []) {
	const out = [];
	for (const grp of groups || []) {
		const list = Array.isArray(grp) ? grp : [grp];
		const hit = list.find(id => id && lib.skill?.[id]);
		if (hit) out.push(hit);
	}
	return out;
}

/** 安全读取武将固有技能数组 */
function getCharacterInnateSkills(charId) {
	const charDef = lib.character?.[charId];
	if (!charDef) return [];
	if (Array.isArray(charDef.skills)) return charDef.skills.filter(Boolean);
	if (Array.isArray(charDef[3])) return charDef[3].filter(Boolean);
	return [];
}

/** 计算敌方角色应用 replaceSkills / removeSkills / removeSkillNames / skipSkillIfHasName 后的实际技能列表 */
export function resolveEffectiveEnemySkills(charId, spec = {}) {
	const innate = getCharacterInnateSkills(charId);
	const removeIds = new Set(spec.removeSkills || []);
	const removeNames = new Set(spec.removeSkillNames || []);
	let keptInnate = [];
	if (!spec.replaceSkills) {
		keptInnate = innate.filter(id => {
			if (removeIds.has(id)) return false;
			const cn = lib.translate?.[id];
			if (cn && removeNames.has(cn)) return false;
			return true;
		});
	}
	const keptNames = new Set(keptInnate.map(id => lib.translate?.[id]).filter(Boolean));
	const skipMap = spec.skipSkillIfHasName || {};
	const extra = [];
	for (const id of spec.extraSkills || []) {
		if (!id || !lib.skill?.[id]) continue;
		const conflictName = skipMap[id];
		if (conflictName && keptNames.has(conflictName)) continue;
		if (!keptInnate.includes(id) && !extra.includes(id)) extra.push(id);
	}
	return { keptInnate, extra };
}

/** 合并境域 npcOverrides 与特化随从定义，保证普通/精英/BOSS 战均可触发本境专属魔改 NPC */
function resolveRealmNpcProfile(realm, cn, spDef = null) {
	const ov = realm?.npcOverrides?.[cn] || null;
	const merged = ov || spDef ? { ...(ov || {}), ...(spDef || {}) } : null;
	if (!merged) {
		return {
			charId: resolveCharacterId([], cn),
			replaceSkills: false,
			removeSkills: [],
			removeSkillNames: [],
			skipSkillIfHasName: null,
			extraSkills: [],
			noTeamSkills: false,
			isVariant: false,
			variantNote: "",
		};
	}
	const charId = merged.isCustom ? merged.isCustom : resolveCharacterId(merged.candidates || [], cn);
	const rawExtra = [...(ov?.skills || []), ...(ov?.extraSkills || []), ...(spDef?.skills || []), ...(spDef?.extraSkills || []), ...resolveOptionalSkills(ov?.optionalSkills), ...resolveOptionalSkills(spDef?.optionalSkills)];
	const removeSkills = [...new Set([...(ov?.removeSkills || []), ...(spDef?.removeSkills || [])])];
	const removeSkillNames = [...new Set([...(ov?.removeSkillNames || []), ...(spDef?.removeSkillNames || [])])];
	const replaceSkills = Boolean(merged.replaceSkills);
	const variantNote = spDef?.note || ov?.note || "";
	const isVariant = Boolean(replaceSkills || removeSkills.length || removeSkillNames.length || rawExtra.length || merged.noTeamSkills || variantNote);
	return {
		charId,
		replaceSkills,
		removeSkills,
		removeSkillNames,
		skipSkillIfHasName: merged.skipSkillIfHasName || null,
		extraSkills: [...new Set(rawExtra)],
		noTeamSkills: Boolean(merged.noTeamSkills),
		isVariant,
		variantNote,
	};
}

/** 限制单场敌方总起手牌 ≤ MAX_TOTAL_ENEMY_START_CARDS（防止首回合摸空公共牌堆误判洗牌负） */
function clampEnemyTotalStartCards(specs, maxTotal = MAX_TOTAL_ENEMY_START_CARDS) {
	if (!Array.isArray(specs) || !specs.length) return specs;
	const baseTotal = specs.length * 4;
	const budget = Math.max(0, maxTotal - baseTotal);
	let sumExtra = specs.reduce((s, x) => s + Math.max(0, Math.round(x.extraDraw || 0)), 0);
	if (sumExtra <= budget) return specs;

	// 优先等比压缩非首领随从的额外摸牌，尽量保留首领压迫感
	const bossExtra = specs.filter(x => x.isBoss).reduce((s, x) => s + Math.max(0, Math.round(x.extraDraw || 0)), 0);
	const minionExtra = sumExtra - bossExtra;
	const minionBudget = Math.max(0, budget - Math.min(bossExtra, Math.ceil(budget * 0.48)));
	if (minionExtra > 0 && minionExtra > minionBudget) {
		const ratio = minionBudget / minionExtra;
		for (const x of specs) {
			if (!x.isBoss) x.extraDraw = Math.floor(Math.max(0, x.extraDraw || 0) * ratio);
		}
	}
	// 若仍超出，从最高 extraDraw 逐张削减至精确命中 budget
	sumExtra = specs.reduce((s, x) => s + Math.max(0, Math.round(x.extraDraw || 0)), 0);
	while (sumExtra > budget) {
		const target = specs.filter(x => (x.extraDraw || 0) > 0).sort((a, b) => (b.isBoss === a.isBoss ? (b.extraDraw || 0) - (a.extraDraw || 0) : a.isBoss ? 1 : -1))[0];
		if (!target) break;
		target.extraDraw--;
		sumExtra--;
	}
	return specs;
}

/** 统一应用「将灵威压」动态补偿、高难压制技 fh_diff_pressure 与总起手牌安全上限 */
function finalizeEnemySpecs(specs, run, battle, diffCfg, floorIdx, spSnap, meta) {
	const isEliteBattle = battle.kind === "elite" || battle.kind === "rob" || battle.elite;
	let representativeAdaptive = null;
	for (const spec of specs) {
		spec.extraDraw = Math.max(0, Math.round(spec.extraDraw || 0));
		spec.startArmor = Math.max(0, Math.round(spec.startArmor || 0));
		spec.extraSkills = [...new Set(spec.extraSkills || [])];
		if (battle.kind === "huarong") continue;

		const ad = calcAdaptiveEnemyBonus(run, spSnap, {
			isBoss: Boolean(spec.isBoss && battle.kind === "boss"),
			isElite: Boolean(isEliteBattle || spec.isBoss),
			kind: battle.kind,
			floorIdx,
			meta,
		});
		if (ad.active) {
			const hpCap = spec.isBoss && battle.kind === "boss" ? 140 : 99;
			const scaledHp = Math.min(hpCap, Math.max(spec.hp + (ad.hpBonusPct >= 15 ? 1 : 0), Math.round(spec.hp * ad.hpMult)));
			spec.hp = scaledHp;
			spec.maxHp = scaledHp;
			spec.startArmor += ad.extraArmor;
			spec.extraDraw += ad.extraStartDraw;
			spec.baseTurnDraw = (spec.baseTurnDraw || 0) + ad.extraTurnDraw;
			if (!representativeAdaptive || spec.isBoss) {
				representativeAdaptive = ad;
			}
			if (ad.rewardBonusPct > (run.adaptiveRewardBonusPct || 0)) {
				run.adaptiveRewardBonusPct = ad.rewardBonusPct;
			}
		}
	}

	clampEnemyTotalStartCards(specs, MAX_TOTAL_ENEMY_START_CARDS);

	for (const spec of specs) {
		const turnDraw = Math.max(0, Math.round(spec.baseTurnDraw || 0));
		const extraSlash = Math.max(0, Math.round(spec.extraSlash || 0));
		const maxHandBonus = battle.kind === "huarong" ? 0 : Math.max(0, Math.floor((spec.extraDraw || 0) * 0.6));
		if (turnDraw > 0 || extraSlash > 0 || maxHandBonus > 0) {
			spec.pressure = { turnDraw, extraSlash, maxHandBonus };
			if (!spec.extraSkills.includes("fh_diff_pressure")) {
				spec.extraSkills.push("fh_diff_pressure");
			}
		}
		if (representativeAdaptive?.active) {
			spec.adaptiveInfo = representativeAdaptive;
		}
		delete spec.baseTurnDraw;
		delete spec.extraSlash;
	}
	return specs;
}

/** 计算当前将灵威压缓存签名（切换开关或换装后自动刷新未开战的敌方数值） */
function getAdaptiveCacheSig(run, meta = null) {
	const m = meta || loadMeta();
	const snap = buildSpiritSnapshot(m, run.spiritId || "none");
	const enabled = isAdaptiveGrowthScaleEnabled(m) ? 1 : 0;
	const score = calcGrowthPowerScore(snap);
	return { sig: `${run.difficulty}:${run.floor}:${enabled}:${score}`, snap, meta: m };
}

/** 根据当前境域与战斗类型构建敌方角色列表（含全难度起手牌成长、将灵威压动态补偿与 24 境专属魔改 NPC） */
export function buildEnemySpecs(run, battle, { spiritSnapshot = null, meta = null } = {}) {
	const diffCfg = DIFFICULTIES[run.difficulty] || DIFFICULTIES.easy;
	const floorIdx = Math.min(run.floor - 1, diffCfg.enemyHpScale.length - 1);
	const hpScale = diffCfg.enemyHpScale[floorIdx];
	const extraDraw = diffCfg.enemyExtraDraw[floorIdx];
	const minionStartDraw = diffCfg.enemyMinionStartDraw?.[floorIdx] ?? 0;
	const baseArmor = diffCfg.enemyBaseArmor?.[floorIdx] ?? 0;
	const baseTurnDraw = diffCfg.enemyTurnDraw?.[floorIdx] ?? 0;
	const isHighTier = run.floor >= diffCfg.highTierFloor;
	const realm = REALM_MAP[run.currentRealmId] || REALM_MAP.huangjin;
	const activeMeta = meta || loadMeta();
	const spSnap = spiritSnapshot || buildSpiritSnapshot(activeMeta, run.spiritId || "none");

	// 1. 华容道：严格还原固定 4 血五虎将，配齐各自标志性神兵坐骑与【五虎】羁绊（不吃血量/护甲膨胀）
	if (battle.kind === "huarong") {
		const tigers = [
			[
				"关羽",
				["guanyu", "re_guanyu"],
				[
					["spade", 5, "qinglong"],
					["heart", 5, "chitu"],
				],
			],
			["张飞", ["zhangfei", "re_zhangfei"], [["spade", 12, "zhangba"]]],
			["赵云", ["zhaoyun", "re_zhaoyun"], [["spade", 6, "qinggang"]]],
			["马超", ["machao", "re_machao"], [["spade", 5, "jueying"]]],
			["黄忠", ["re_huangzhong", "huangzhong"], [["heart", 5, "qilin"]]],
		];
		return tigers.map(([cn, cands, eqs], idx) => ({
			charId: resolveCharacterId(cands, cn),
			label: cn,
			hp: 4,
			maxHp: 4,
			extraDraw: 0,
			isBoss: idx === 0,
			extraSkills: ["fh_egg_wuhu"],
			startEquips: eqs.filter(s => resolveAvailableCardName(s[2])),
			startArmor: 0,
		}));
	}

	// 2. 招募台武力降伏（名将披甲试炼）
	if (battle.kind === "recruit" && battle.recruitCharId) {
		const mainHp = Math.max(5, Math.round(5.4 * hpScale));
		const guardCn = pickOne(realm.allies);
		const guardProf = resolveRealmNpcProfile(realm, guardCn);
		const trialEq = pickSmithEquipSpec(Math.random() < 0.55 ? "weapon" : "armor");
		const specs = [
			{
				charId: battle.recruitCharId,
				label: lib.translate[battle.recruitCharId] || "名将",
				hp: mainHp,
				maxHp: mainHp,
				extraDraw: Math.min(4, extraDraw),
				baseTurnDraw: run.difficulty === "hard" && run.floor >= 3 ? 1 : 0,
				isBoss: true,
				extraSkills: ["fh_egg_shilian"],
				startEquips: trialEq ? [trialEq] : [],
				startArmor: (run.floor >= 3 ? 2 : 1) + Math.floor(baseArmor / 2),
			},
		];
		if (run.floor >= 2) {
			specs.push({
				charId: guardProf.charId,
				label: guardCn,
				hp: Math.max(3, Math.round(3.8 * hpScale)),
				maxHp: Math.max(3, Math.round(3.8 * hpScale)),
				extraDraw: Math.min(3, minionStartDraw),
				isBoss: false,
				replaceSkills: guardProf.replaceSkills,
				removeSkills: guardProf.removeSkills,
				removeSkillNames: guardProf.removeSkillNames,
				skipSkillIfHasName: guardProf.skipSkillIfHasName,
				extraSkills: guardProf.extraSkills,
				isVariant: guardProf.isVariant,
				variantNote: guardProf.variantNote,
				startEquips: [],
				startArmor: 0,
			});
		}
		return finalizeEnemySpecs(specs, run, battle, diffCfg, floorIdx, spSnap, activeMeta);
	}

	// 3. 挑战（打劫）铁匠 / 卡牌商人 / 宝物商人（差异化技能、初始装备、护甲与货架实时联动）
	if (battle.kind === "rob") {
		const npcType = battle.npcType || "item_shop";
		const bHp = Math.max(7, Math.round(diffCfg.bossHpBase[floorIdx] * 0.72));
		const diffArmor = run.difficulty === "hard" ? 2 : run.difficulty === "normal" ? 1 : 0;
		const guardHp = Math.max(4, Math.round(4.2 * hpScale));
		const extraGuard = diffCfg.minionCount[floorIdx] >= 2 ? sampleUnique(realm.allies, 1) : [];
		const cell = battle.r != null && battle.c != null ? run.map?.grid?.[battle.r]?.[battle.c] : null;
		const safeEq = list => list.filter(s => s && resolveAvailableCardName(s[2]));
		const mapExtraGuard = (cn, equips = []) => {
			const prof = resolveRealmNpcProfile(realm, cn);
			return {
				charId: prof.charId,
				label: cn,
				hp: Math.max(3, Math.round(3.8 * hpScale)),
				maxHp: Math.max(3, Math.round(3.8 * hpScale)),
				extraDraw: Math.min(3, minionStartDraw),
				isBoss: false,
				replaceSkills: prof.replaceSkills,
				removeSkills: prof.removeSkills,
				removeSkillNames: prof.removeSkillNames,
				skipSkillIfHasName: prof.skipSkillIfHasName,
				extraSkills: prof.extraSkills,
				isVariant: prof.isVariant,
				variantNote: prof.variantNote,
				startEquips: safeEq(equips),
				startArmor: 0,
			};
		};

		let robSpecs;
		if (npcType === "blacksmith") {
			const wep = pickSmithEquipSpec("weapon");
			const arm = pickSmithEquipSpec("armor");
			const hrs = run.floor >= 3 ? pickSmithEquipSpec("horse") : null;
			const guardArm = pickOne([
				["spade", 2, "bagua"],
				["club", 2, "renwang"],
			]);
			robSpecs = [
				{
					charId: "fh_npc_smith",
					label: "隐世铁匠",
					hp: bHp,
					maxHp: bHp,
					extraDraw: Math.min(4, extraDraw),
					baseTurnDraw,
					isBoss: true,
					extraSkills: [],
					startEquips: safeEq([wep, arm, hrs]),
					startArmor: 2 + diffArmor,
				},
				{
					charId: "fh_npc_guard",
					label: "锻炉重卫",
					hp: guardHp,
					maxHp: guardHp,
					extraDraw: Math.min(3, minionStartDraw),
					isBoss: false,
					extraSkills: [],
					startEquips: safeEq([guardArm]),
					startArmor: 1,
				},
				...extraGuard.map(cn => mapExtraGuard(cn, [["spade", 6, "qinggang"]])),
			];
		} else if (npcType === "card_shop") {
			const unsold = [...(cell?.data?.high || []), ...(cell?.data?.low || [])].filter(s => s && !s.sold && s.card).map(s => [s.card.suit || "spade", s.card.number || 7, s.card.name, s.card.nature || ""]);
			const subEq = resolveAvailableCardName("muniu") ? ["diamond", 5, "muniu"] : ["spade", 5, "jueying"];
			robSpecs = [
				{
					charId: "fh_npc_merchant",
					label: "卡牌商人·黑市大商",
					hp: bHp,
					maxHp: bHp,
					extraDraw: Math.min(4, extraDraw),
					baseTurnDraw,
					isBoss: true,
					extraSkills: ["fh_npc_huojia", "fh_npc_huandou", "fh_npc_qihuo"],
					startEquips: safeEq([["spade", 2, "bagua"], subEq]),
					startArmor: 1 + (run.difficulty === "easy" ? 0 : 1),
					shopCardStock: unsold,
				},
				{
					charId: "fh_npc_guard",
					label: "黑市镖师",
					hp: guardHp,
					maxHp: guardHp,
					extraDraw: Math.min(3, minionStartDraw),
					isBoss: false,
					extraSkills: [],
					startEquips: safeEq([["club", 2, "renwang"]]),
					startArmor: 1,
				},
				...extraGuard.map(cn => mapExtraGuard(cn)),
			];
		} else {
			// item_shop：宝物商人（散财金印 + 鉴宝 + 1~2 件随机压箱底镇店秘宝）
			const relicCount = run.difficulty === "easy" && run.floor <= 2 ? 1 : 2;
			const relics = sampleUnique(MERCHANT_RELIC_SKILLS, relicCount);
			const mountEq = resolveAvailableCardName("zhuahuang") ? ["heart", 13, "zhuahuang"] : ["diamond", 13, "zixin"];
			robSpecs = [
				{
					charId: "fh_npc_merchant",
					label: "宝物商人·黑市大商",
					hp: bHp,
					maxHp: bHp,
					extraDraw: Math.min(4, extraDraw),
					baseTurnDraw,
					isBoss: true,
					extraSkills: ["fh_npc_jinjia", "fh_npc_jianbao", ...relics],
					startEquips: safeEq([["club", 1, "baiyin"], mountEq]),
					startArmor: 2 + diffArmor,
				},
				{
					charId: "fh_npc_guard",
					label: "秘宝护卫",
					hp: guardHp,
					maxHp: guardHp,
					extraDraw: Math.min(3, minionStartDraw),
					isBoss: false,
					extraSkills: [],
					startEquips: safeEq([["spade", 2, "bagua"]]),
					startArmor: 1,
				},
				...extraGuard.map(cn => mapExtraGuard(cn)),
			];
		}
		return finalizeEnemySpecs(robSpecs, run, battle, diffCfg, floorIdx, spSnap, activeMeta);
	}

	const teamSkills = [];
	if (isHighTier) teamSkills.push(...(realm.highTeamSkills || []));
	else if (realm.midFloor && run.floor >= realm.midFloor) teamSkills.push(...(realm.midTeamSkills || []));
	else teamSkills.push(...(realm.lowTeamSkills || []));

	// 4. 首领 BOSS 战
	if (battle.kind === "boss") {
		const bossHp = diffCfg.bossHpBase[floorIdx];
		let bossSkills = [...(realm.boss.skills || []), ...resolveOptionalSkills(realm.boss.optionalSkills), ...teamSkills];
		if (isHighTier && realm.highBossSkills) bossSkills.push(...realm.highBossSkills);
		if (isHighTier && realm.highBossRemoveSkills) {
			bossSkills = bossSkills.filter(sk => !realm.highBossRemoveSkills.includes(sk));
		}
		const bossIsVariant = Boolean(realm.boss.replaceSkills || realm.boss.removeSkills?.length || realm.boss.removeSkillNames?.length || realm.boss.note);
		const specs = [
			{
				charId: resolveCharacterId(realm.boss.candidates, realm.boss.name),
				label: realm.boss.name,
				hp: bossHp,
				maxHp: bossHp,
				extraDraw: extraDraw + (run.difficulty === "hard" ? 2 : 1),
				baseTurnDraw,
				extraSlash: run.difficulty === "hard" && run.floor >= 4 ? 1 : 0,
				startArmor: baseArmor,
				isBoss: true,
				replaceSkills: Boolean(realm.boss.replaceSkills),
				removeSkills: realm.boss.removeSkills || [],
				removeSkillNames: realm.boss.removeSkillNames || [],
				skipSkillIfHasName: realm.boss.skipSkillIfHasName || null,
				extraSkills: [...new Set(bossSkills)],
				isVariant: bossIsVariant,
				variantNote: realm.boss.note || "",
			},
		];

		let specialAllies = realm.specialAllies || [];
		let allyCount = Math.min(4, diffCfg.bossAllyCount[floorIdx]);
		if (realm.id === "cimu") {
			// 两对母子交叉放权。把对象随阵容冻结，避免携带副将或调整先手时错位。
			const [mother, child] = pickOne(realm.familyPairs);
			const [liushan] = specialAllies;
			specialAllies = [
				{ ...liushan, sleepTarget: mother },
				{ name: mother, skills: isHighTier ? realm.highBossSkills : [] },
				{ name: child, skills: liushan.skills, sleepTarget: realm.boss.name },
			];
			allyCount = specialAllies.length;
		}
		const usedNames = new Set([realm.boss.name]);
		const allyStartDraw = Math.max(minionStartDraw, Math.floor(extraDraw * 0.55));
		const allyArmor = run.difficulty === "hard" && run.floor >= 4 ? 1 : 0;
		for (const sp of specialAllies) {
			if (specs.length - 1 >= allyCount) break;
			const prof = resolveRealmNpcProfile(realm, sp.name, sp);
			const aHp = Math.max(4, Math.round(bossHp * 0.44));
			const skills = prof.noTeamSkills ? prof.extraSkills : [...new Set([...prof.extraSkills, ...teamSkills])];
			specs.push({
				charId: prof.charId,
				label: sp.name,
				...(sp.sleepTarget ? { sleepTarget: sp.sleepTarget } : {}),
				hp: aHp,
				maxHp: aHp,
				extraDraw: allyStartDraw,
				startArmor: allyArmor,
				isBoss: false,
				replaceSkills: prof.replaceSkills,
				removeSkills: prof.removeSkills,
				removeSkillNames: prof.removeSkillNames,
				skipSkillIfHasName: prof.skipSkillIfHasName,
				extraSkills: skills,
				isVariant: prof.isVariant,
				variantNote: prof.variantNote,
			});
			usedNames.add(sp.name);
		}
		const restNames = sampleUnique(
			realm.allies.filter(n => !usedNames.has(n)),
			Math.max(0, allyCount - (specs.length - 1))
		);
		for (const cn of restNames) {
			const prof = resolveRealmNpcProfile(realm, cn);
			const aHp = Math.max(3, Math.round(bossHp * 0.38));
			const skills = prof.noTeamSkills ? prof.extraSkills : [...new Set([...prof.extraSkills, ...teamSkills])];
			specs.push({
				charId: prof.charId,
				label: cn,
				hp: aHp,
				maxHp: aHp,
				extraDraw: allyStartDraw,
				startArmor: allyArmor,
				isBoss: false,
				replaceSkills: prof.replaceSkills,
				removeSkills: prof.removeSkills,
				removeSkillNames: prof.removeSkillNames,
				skipSkillIfHasName: prof.skipSkillIfHasName,
				extraSkills: skills,
				isVariant: prof.isVariant,
				variantNote: prof.variantNote,
			});
		}
		// 枪王境彩蛋：张绣 50% 随机在先动/后动侧之间轮换（冻结后战前侦察与实战一致）
		if (realm.id === "qiangwang" && specs.length >= 3 && Math.random() < 0.5) {
			const tmp = specs[1];
			specs[1] = specs[2];
			specs[2] = tmp;
		}
		return finalizeEnemySpecs(specs, run, battle, diffCfg, floorIdx, spSnap, activeMeta);
	}

	// 5. 普通敌人 / 精英敌人（全员起手牌随难度与层数增长，且自动生效本境 npcOverrides 专属魔改！）
	const isElite = battle.kind === "elite" || battle.elite;
	const count = Math.min(4, diffCfg.minionCount[floorIdx] + (isElite ? 1 : 0));
	const chosen = sampleUnique(realm.allies, count);
	const evKind = battle.eventBattleKind || "";
	const safeEq = list => list.filter(s => s && resolveAvailableCardName(s[2]));
	const specs = chosen.map((cn, idx) => {
		const prof = resolveRealmNpcProfile(realm, cn);
		const base = isElite ? 5.4 : 3.8;
		const hp = Math.max(3, Math.round(base * hpScale * (idx === 0 && isElite ? 1.35 : 1)));
		const isLeader = idx === 0 && (isElite || Boolean(evKind));
		const skills = [...prof.extraSkills];
		if (isElite && !prof.noTeamSkills) skills.push(...teamSkills);
		let startEquips = [];
		let startArmor = isLeader ? Math.max(0, baseArmor - (run.floor <= 2 ? 0 : 1)) : 0;
		let label = cn;
		if (idx === 0 && evKind === "bandit") {
			label = `${cn}（匪首）`;
			skills.push("fh_egg_jielue");
			startEquips = safeEq([
				["spade", 1, "guding"],
				["heart", 5, "chitu"],
			]);
			startArmor = Math.max(1, startArmor + 1);
		} else if (idx === 0 && evKind === "arena") {
			label = `${cn}（擂主）`;
			skills.push("fh_egg_jiaoyi");
			startEquips = safeEq([
				["diamond", 12, "fangtian"],
				["club", 2, "renwang"],
			]);
			startArmor = Math.max(2, startArmor + 1);
		}
		return {
			charId: prof.charId,
			label,
			hp,
			maxHp: hp,
			extraDraw: isLeader ? extraDraw + (evKind === "arena" ? 1 : 0) : minionStartDraw,
			baseTurnDraw: isLeader && isElite ? baseTurnDraw : 0,
			isBoss: isLeader,
			replaceSkills: prof.replaceSkills,
			removeSkills: prof.removeSkills,
			removeSkillNames: prof.removeSkillNames,
			skipSkillIfHasName: prof.skipSkillIfHasName,
			extraSkills: [...new Set(skills)],
			isVariant: prof.isVariant,
			variantNote: prof.variantNote,
			startEquips,
			startArmor,
		};
	});
	return finalizeEnemySpecs(specs, run, battle, diffCfg, floorIdx, spSnap, activeMeta);
}

const CHALLENGE_NPC_SKILL_SET = new Set(["fh_npc_zhubing", "fh_npc_cuihuo", "fh_npc_zhenjia", "fh_npc_huojia", "fh_npc_huandou", "fh_npc_qihuo", "fh_npc_jinjia", "fh_npc_jianbao"]);

/** 将敌将技能按来源归类（境域环境 / 境域魔改 / 挑战专属 / 环境威压 / 固有技） */
export function classifyEnemySkill(skillId, { teamSkillSet = null, extraSet = null } = {}) {
	if (!skillId) return { category: "innate", label: "固有技", isEnv: false, priority: 5 };
	if (skillId === "fh_realm_env") return { category: "env_overview", label: "境域环境", isEnv: true, priority: 0 };
	if (skillId === "fh_diff_pressure") return { category: "pressure", label: "环境威压", isEnv: true, priority: 3 };
	if (skillId === "fh_bingjin") return { category: "scene", label: "场景技", isEnv: true, priority: 4 };
	if (teamSkillSet?.has(skillId)) return { category: "realm_team", label: "境域环境", isEnv: true, priority: 1 };
	if (skillId.startsWith("fh_boss_")) return { category: "realm_boss", label: "境域环境", isEnv: true, priority: 1 };
	if (skillId.startsWith("fh_egg_")) return { category: "challenge", label: "事件词缀", isEnv: true, priority: 2 };
	if (skillId.startsWith("fh_npc_relic_")) return { category: "challenge", label: "镇店秘宝", isEnv: true, priority: 2 };
	if (CHALLENGE_NPC_SKILL_SET.has(skillId)) return { category: "challenge", label: "挑战专属", isEnv: true, priority: 2 };
	if (skillId.startsWith("fh_npc_")) return { category: "variant", label: "境域魔改", isEnv: true, priority: 2 };
	if (extraSet?.has(skillId)) return { category: "variant", label: "境域附加", isEnv: true, priority: 2 };
	return { category: "innate", label: "固有技", isEnv: false, priority: 5 };
}

/** 格式化烽火威压的具体生效数值描述（供战前侦察与敌将详情使用） */
export function formatPressureDesc(pressure, adaptiveInfo = null) {
	if (!pressure || (!pressure.turnDraw && !pressure.extraSlash && !pressure.maxHandBonus)) {
		return lib.translate?.fh_diff_pressure_info || "";
	}
	const parts = [];
	if (pressure.turnDraw > 0) parts.push(`摸牌阶段摸牌数 +${pressure.turnDraw}`);
	if (pressure.extraSlash > 0) parts.push(`出牌阶段【杀】次数 +${pressure.extraSlash}`);
	if (pressure.maxHandBonus > 0) parts.push(`手牌上限 +${pressure.maxHandBonus}`);
	const adText = adaptiveInfo?.active ? `（含将灵威压补强：战力分 ${adaptiveInfo.score}，血量 +${adaptiveInfo.hpBonusPct}%${adaptiveInfo.extraArmor > 0 ? `、+${adaptiveInfo.extraArmor}甲` : ""}）` : "";
	return `【环境威压】锁定技。本将生效压制：${parts.join("，")}。${adText}`;
}

/** 构建当前战斗的境域与环境总览数据（战前侦察、战内敌将挂载与 HUD 敌方情报共用） */
export function buildBattleEnvSummary(run, battle) {
	const diffCfg = DIFFICULTIES[run?.difficulty] || DIFFICULTIES.easy;
	const floor = run?.floor || 1;
	const isHighTier = floor >= diffCfg.highTierFloor;
	const realm = REALM_MAP[run?.currentRealmId] || REALM_MAP.huangjin;
	const kind = battle?.kind || "normal";

	const realmTeamSkillIds = [];
	if (isHighTier) realmTeamSkillIds.push(...(realm.highTeamSkills || []));
	else if (realm.midFloor && floor >= realm.midFloor) realmTeamSkillIds.push(...(realm.midTeamSkills || []));
	else realmTeamSkillIds.push(...(realm.lowTeamSkills || []));
	const uniqueRealmTeam = [...new Set(realmTeamSkillIds.filter(Boolean))];

	const isEliteOrBoss = kind === "boss" || kind === "elite" || Boolean(battle?.elite);
	let tierLabel = isHighTier ? "高层境域环境" : realm.midFloor && floor >= realm.midFloor ? "中层境域环境" : "常规境域环境";
	let envDesc = isHighTier ? realm.highDesc || realm.lowDesc || "" : realm.lowDesc || "";
	let teamSkillsActive = isEliteOrBoss && uniqueRealmTeam.length > 0;
	let activeTeamSkillIds = teamSkillsActive ? uniqueRealmTeam : [];
	let teamSkillsNote = "";

	if (kind === "huarong") {
		tierLabel = "特殊彩蛋战";
		envDesc = "华容道特殊战：固定 4 血五虎将齐聚，全员共享【五虎】羁绊并携带专属神兵坐骑（不吃常规境域词缀与血量膨胀）。";
		teamSkillsActive = true;
		activeTeamSkillIds = ["fh_egg_wuhu"];
		teamSkillsNote = "本战全员共享彩蛋羁绊【五虎】。";
	} else if (kind === "rob") {
		tierLabel = "商铺挑战战";
		envDesc = "黑市挑战战：不触发本境全队词缀，但商铺掌柜持有专属挑战技能与压箱底秘宝，随行护卫可触发本境魔改。";
		teamSkillsActive = false;
		activeTeamSkillIds = [];
		teamSkillsNote = "商铺挑战不附加本境全队词缀，重点留意掌柜专属技能与镇店秘宝。";
	} else if (kind === "recruit") {
		tierLabel = "名将降伏试炼";
		envDesc = "招募台试炼战：不触发本境全队词缀，试炼名将持有【试炼】减伤并披甲上阵，护卫可触发本境魔改。";
		teamSkillsActive = false;
		activeTeamSkillIds = [];
		teamSkillsNote = "降伏试炼不附加本境全队词缀，主目标持有【试炼】减伤。";
	} else if (isEliteOrBoss) {
		if (activeTeamSkillIds.length) {
			teamSkillsNote = `本战已激活全队境域环境技能：${activeTeamSkillIds.map(id => `【${lib.translate?.[id] || id}】`).join("")}（标明免词缀的特殊单位除外）。`;
		} else {
			teamSkillsNote = kind === "boss" ? "本层本境无全队共享词缀，重点留意首领专属与魔改随从技能。" : "本层本境无全队共享词缀，注意敌将魔改与威压加成。";
		}
	} else {
		if (uniqueRealmTeam.length) {
			teamSkillsNote = `普通战不触发全队境域词缀（${uniqueRealmTeam.map(id => `【${lib.translate?.[id] || id}】`).join("")} 仅在精英/首领战激活），但本境魔改敌将与场景规则仍生效。`;
		} else {
			teamSkillsNote = "普通战不触发首领词缀，本境魔改敌将与战场场景规则仍生效。";
		}
	}

	const teamSkillDetails = activeTeamSkillIds.map(id => ({
		id,
		name: lib.translate?.[id] || id,
		desc: lib.translate?.[`${id}_info`] || "",
	}));

	return {
		realmId: realm.id,
		realmName: realm.name,
		plaque: realm.plaque || "",
		accent: realm.accent || "#d4aa60",
		floor,
		difficulty: run?.difficulty || "easy",
		difficultyName: diffCfg.name || "",
		isHighTier,
		battleKind: kind,
		tierLabel,
		envDesc,
		realmTeamSkillIds: uniqueRealmTeam,
		teamSkillIds: activeTeamSkillIds,
		teamSkillDetails,
		teamSkillsActive,
		teamSkillsNote,
		bingjinRound: BINGJIN_ROUND,
		maxPublicShuffles: MAX_PUBLIC_SHUFFLES,
	};
}

/** 旧存档中的慈母境首领阵容没有两名子女各自的放权对象。 */
function canReuseEnemySpecs(run, battle, specs) {
	if (!specs?.length) return false;
	if (run.currentRealmId !== "cimu" || battle.kind !== "boss") return true;
	return specs.length === 4 && specs.filter(s => s.sleepTarget).length === 2;
}

/** 预览某场战斗敌方简报（供战前备战面板显示），并冻结阵容确保侦察与开战一致 */
export function previewEnemySummary(run, battle) {
	const cell = battle.r != null && battle.c != null ? run.map?.grid?.[battle.r]?.[battle.c] : null;
	const { sig, snap, meta } = getAdaptiveCacheSig(run);
	const canCache = battle.kind !== "rob" && battle.kind !== "recruit";
	if (!canReuseEnemySpecs(run, battle, battle._frozenSpecs) || battle._adaptiveSig !== sig) {
		if (canCache && canReuseEnemySpecs(run, battle, cell?.data?.frozenSpecs) && cell.data.frozenAdaptiveSig === sig) {
			battle._frozenSpecs = cell.data.frozenSpecs;
			battle._adaptiveSig = sig;
		} else {
			battle._frozenSpecs = buildEnemySpecs(run, battle, { spiritSnapshot: snap, meta });
			battle._adaptiveSig = sig;
			if (cell && canCache) {
				cell.data = cell.data || {};
				cell.data.frozenSpecs = battle._frozenSpecs;
				cell.data.frozenAdaptiveSig = sig;
				saveRun(run);
			}
		}
	}
	const depInst = run.selectedDeputyUid ? (run.deputies || []).find(d => d.uid === run.selectedDeputyUid && d.usesLeft > 0) : null;
	const seating = planBattleSeating(run, battle, battle._frozenSpecs, {
		hasDeputy: Boolean(depInst),
		deputyLabel: depInst?.name || "副将",
		meLabel: lib.translate?.[run.selectedGeneral] || "我方主将",
	});
	battle._seatingPlan = seating;
	const envSummary = buildBattleEnvSummary(run, battle);
	battle._envSummary = envSummary;
	const teamSkillSet = new Set(envSummary.teamSkillIds || []);

	return battle._frozenSpecs.map((s, idx) => {
		const rawInnate = getCharacterInnateSkills(s.charId);
		const { keptInnate, extra } = resolveEffectiveEnemySkills(s.charId, s);
		const keptSet = new Set(keptInnate);
		const removedInnateNames = rawInnate
			.filter(id => !keptSet.has(id))
			.map(id => lib.translate?.[id] || id)
			.filter(Boolean);
		const extraSet = new Set(extra);

		const makeSkillDetail = id => {
			const cls = classifyEnemySkill(id, { teamSkillSet, extraSet });
			const desc = id === "fh_diff_pressure" ? formatPressureDesc(s.pressure, s.adaptiveInfo) : lib.translate?.[`${id}_info`] || "";
			return {
				id,
				name: lib.translate?.[id] || id,
				desc,
				isCustom: id.startsWith("fh_") || extraSet.has(id),
				isEnv: cls.isEnv,
				isTeamEnv: cls.category === "realm_team",
				category: cls.category,
				tagLabel: cls.label,
				priority: cls.priority,
			};
		};

		// 完整分类：环境/境域/魔改/挑战/威压技能（用于卡片高亮与详情弹窗） + 保留的武将固有技能
		const envSkillIds = [...new Set([...(s.charId?.startsWith("fh_npc_") ? keptInnate : []), ...extra])];
		const envSkillDetails = envSkillIds
			.map(makeSkillDetail)
			.sort((a, b) => a.priority - b.priority);
		const innateSkillDetails = keptInnate
			.filter(id => !envSkillIds.includes(id))
			.map(makeSkillDetail);

		// 卡片快捷标签列表：展示全部环境技能（含威压之外的全部境域/魔改/挑战技，若需看威压与固有技可点开详情）
		const showInnate = s.charId?.startsWith("fh_npc_") || s.isVariant ? keptInnate : [];
		const visibleIds = [...new Set([...extra, ...showInnate])].filter(id => id !== "fh_diff_pressure");
		const skillDetails = visibleIds.map(makeSkillDetail).sort((a, b) => a.priority - b.priority);
		const startEquips = (s.startEquips || [])
			.map(eq => {
				const rn = resolveAvailableCardName(Array.isArray(eq) ? eq[2] : eq?.name);
				return rn ? lib.translate?.[rn] || rn : null;
			})
			.filter(Boolean);
		const seatInfo = seating.specIndexToInfo.get(idx);
		return {
			charId: s.charId,
			name: s.label,
			hp: s.hp,
			startArmor: s.startArmor || 0,
			startHand: 4 + (s.extraDraw || 0),
			turnDraw: s.pressure?.turnDraw || 0,
			extraSlash: s.pressure?.extraSlash || 0,
			maxHandBonus: s.pressure?.maxHandBonus || 0,
			pressure: s.pressure ? { ...s.pressure } : null,
			seatNum: seatInfo?.seatNum ?? idx + 2,
			position: seatInfo?.position ?? idx + 1,
			isFirstActor: Boolean(seatInfo?.isFirstActor),
			actsBeforeMe: Boolean(seatInfo?.actsBeforeMe),
			startEquips,
			isBoss: s.isBoss,
			isVariant: Boolean(s.isVariant),
			variantNote: s.variantNote || "",
			adaptiveInfo: s.adaptiveInfo || null,
			skills: skillDetails.map(d => d.name),
			skillDetails,
			envSkillDetails,
			innateSkillDetails,
			removedInnateNames,
			shopStockCount: Array.isArray(s.shopCardStock) ? s.shopCardStock.length : null,
		};
	});
}

/** 首战前记录全局牌堆、全局技能与阶段/轮次/洗牌钩子干净快照，便于原地无刷新重置下一场战斗 */
function captureEngineBaseSnapshot() {
	if (!_status.fhBaseCardList && Array.isArray(lib.card?.list)) {
		_status.fhBaseCardList = lib.card.list.map(entry => (Array.isArray(entry) ? entry.slice() : entry));
	}
	if (!_status.fhBaseGlobalSkills && Array.isArray(lib.skill?.global)) {
		_status.fhBaseGlobalSkills = lib.skill.global.slice();
	}
	if (!_status.fhBaseOnphase && Array.isArray(lib.onphase)) {
		_status.fhBaseOnphase = lib.onphase.slice();
	}
	if (!_status.fhBaseOnround && Array.isArray(lib.onround)) {
		_status.fhBaseOnround = lib.onround.slice();
	}
	if (!_status.fhBaseOnwash && Array.isArray(lib.onwash)) {
		_status.fhBaseOnwash = lib.onwash.slice();
	}
	if (_status.fhBaseBodySensorLen == null && Array.isArray(window?.decadeUI?.bodySensor?.callbacks)) {
		_status.fhBaseBodySensorLen = window.decadeUI.bodySensor.callbacks.length;
	}
}

/** 补全本局 lib.inpile 与 lib.inpile_nature（在保持敌方精炼物理摸牌堆的同时，保留完整军争/扩展/私人卡组印牌名录与杀属性） */
function supplementBattleInpileMetadata(run) {
	if (!Array.isArray(lib.inpile) || !Array.isArray(lib.inpile_nature)) return;
	const banned = new Set([
		...(Array.isArray(lib.config?.bannedcards) ? lib.config.bannedcards : []),
		...(Array.isArray(game.bannedcards) ? game.bannedcards : []),
	]);
	if (Array.isArray(_status.fhBaseCardList)) {
		for (const entry of _status.fhBaseCardList) {
			if (!Array.isArray(entry) || entry.length < 3) continue;
			const name = entry[2];
			if (!name || !lib.card?.[name]) continue;
			if (!entry._replaced && banned.has(name)) continue;
			lib.inpile.add(name);
			if (name === "sha" && entry[3]) {
				lib.inpile_nature.add(entry[3]);
			}
		}
	}
	if (Array.isArray(run?.deck)) {
		for (const entry of run.deck) {
			const name = entry?.name;
			if (!name || !lib.card?.[name]) continue;
			lib.inpile.add(name);
			if (name === "sha" && entry.nature) {
				lib.inpile_nature.add(entry.nature);
			}
		}
	}
	if (typeof lib.sort?.card === "function") {
		lib.inpile.sort(lib.sort.card);
	}
	if (lib.nature && typeof lib.nature.keys === "function") {
		const natures = Array.from(lib.nature.keys());
		lib.inpile_nature.sort((a, b) => natures.indexOf(a) - natures.indexOf(b));
	}
}

/** 卸载本场洗牌监听，避免跨战重复堆积闭包 */
function detachWashListener() {
	if (_status.fhOnWashHandler && Array.isArray(lib.onwash)) {
		lib.onwash.remove(_status.fhOnWashHandler);
	}
	_status.fhOnWashHandler = null;
}

/** 中止当前战斗中 phaseLoop 及其所有子事件，使可中断循环快速自然退出 */
function abortActiveBattleEvents(loopEv) {
	const targetLoop = loopEv || _status.fhLoopEvent;
	try {
		const seen = new Set();
		let cur = _status.event;
		while (cur && !seen.has(cur)) {
			seen.add(cur);
			if (cur === _status.fhStartEvent) break;
			try {
				if (typeof cur.untrigger === "function") cur.untrigger();
			} catch {
				// 忽略个别自定义事件 untrigger 异常
			}
			if (cur.result == null) cur.result = { bool: false };
			// 直接将 _triggered 置为 4，避免战后退栈时误触发残留角色的 End / After 技能
			cur._triggered = 4;
			if (typeof cur.finish === "function") cur.finish();
			else cur.finished = true;
			if (Array.isArray(cur.next)) cur.next.length = 0;
			if (Array.isArray(cur.after)) cur.after.length = 0;
			if (cur.dialog && typeof cur.dialog.close === "function") {
				try {
					cur.dialog.close();
				} catch {
					// 忽略弹窗关闭异常
				}
			}
			if (cur === targetLoop) break;
			cur = typeof cur.getParent === "function" ? cur.getParent() : cur.parent;
		}
		if (targetLoop) {
			targetLoop._triggered = 4;
			if (typeof targetLoop.finish === "function") targetLoop.finish();
			else targetLoop.finished = true;
			if (Array.isArray(targetLoop.next)) targetLoop.next.length = 0;
			if (Array.isArray(targetLoop.after)) targetLoop.after.length = 0;
		}
		const startEv = _status.fhStartEvent;
		if (startEv?.manager && targetLoop) {
			startEv.manager.tempEvent = startEv;
		}
	} catch (err) {
		console.warn("[烽火连天] 中止战斗事件链时出现可忽略异常", err);
	}
}

/** 安全清理原生/十周年 UI 控制按钮栏，避免残留 detached 的 ui.confirm / _status.createControl 导致 insertBefore 报错 */
function clearControlBarSafely() {
	if (Array.isArray(ui.controls)) {
		for (const ctrl of ui.controls.slice()) {
			try {
				ctrl?.close?.();
			} catch {
				ctrl?.remove?.();
			}
		}
		ui.controls.length = 0;
	}
	if (ui.confirm) {
		try {
			ui.confirm.close?.();
		} catch {
			ui.confirm.remove?.();
		}
		delete ui.confirm;
	}
	if (ui.skillControl) {
		try {
			ui.skillControl.close?.();
		} catch {
			ui.skillControl.remove?.();
		}
		delete ui.skillControl;
	}
	if (ui.gskillControl) {
		try {
			ui.gskillControl.close?.();
		} catch {
			ui.gskillControl.remove?.();
		}
		delete ui.gskillControl;
	}
	delete _status.createControl;
	if (ui.control) {
		ui.control.innerHTML = "";
	}
}

/** 强制关闭托管状态并同步清除所有 DOM 托管标记（不依赖可能因 hidden/paused2 静默返回的 ui.click.auto） */
export function forceDisableAutoPlay() {
	_status.auto = false;
	if ("_swipeorigin" in _status) {
		delete _status._swipeorigin;
	}
	if (game?.notMe) {
		game.notMe = false;
	}
	try {
		ui?.arena?.classList?.remove?.("auto");
		ui?.auto?.classList?.remove?.("glow");
		ui?.shortcut?.autobutton?.classList?.remove?.("active");
		if (ui?.control && typeof ui.control.show === "function") {
			ui.control.show();
		}
	} catch {
		// 忽略 DOM 未就绪异常
	}
}

/** 战后立即切回探索/地图层（0ms 无刷新隐藏原生战场、清理 HUD 与弹窗） */
export function teardownBattleToOverlay() {
	delete _status.fhBattleEnv;
	detachWashListener();
	unmountBattleHud();
	restorePrivatePileEnginePatches();
	restoreFenghuoBattleComfortPatches();
	forceDisableAutoPlay();
	try {
		game.stopCountChoose?.();
		game.uncheck?.();
		ui.clear?.();
		if (Array.isArray(ui.dialogs)) {
			for (const dlg of ui.dialogs.slice()) {
				dlg?.close?.();
			}
			ui.dialogs.length = 0;
		}
		delete ui.dialog;
		clearControlBarSafely();
	} catch {
		// 忽略原生 UI 清理异常
	}
	if (ui.arena) ui.arena.style.display = "none";
	if (ui.system) ui.system.style.display = "none";
	const rb = document.getElementById("resource-packs-button");
	if (rb) {
		rb.style.top = "auto";
		rb.style.bottom = "12px";
	}
	enterFenghuoViewportMode();
}

/** 等待上一场可中止 phaseLoop 干净退出；返回 true 表示可安全原地连战 */
export async function unwindPreviousBattleLoop(timeoutMs = 600) {
	const loopEv = _status.fhLoopEvent;
	const donePromise = _status.fhLoopDonePromise;
	if (!loopEv && !donePromise) return true;
	_status.fhBattleEnded = true;
	abortActiveBattleEvents(loopEv);
	try {
		// 关键：PauseManager.waitPause() 同时等待 pause/pause2/pause3/over/delay，
		// 必须先将 _status.over 复原为 false 并 resolve 挂起的 Deferred，旧 phaseLoop 才能立即退栈
		_status.over = false;
		const pm = _status.pauseManager;
		if (pm) {
			pm.over?.resolve?.();
			pm.pause?.resolve?.();
			pm.pause2?.resolve?.();
			pm.pause3?.resolve?.();
			pm.delay?.resolve?.();
		}
		game.uncheck?.();
		if (_status.paused) {
			game.resume?.();
		}
		if (_status.paused2) {
			game.resume2?.();
		}
		_status.paused = false;
		_status.paused2 = false;
		_status.paused3 = false;
	} catch {
		// 忽略 resume 异常
	}
	if (donePromise) {
		await Promise.race([donePromise, new Promise(resolve => setTimeout(resolve, timeoutMs))]);
	}
	const startEv = _status.fhStartEvent;
	if (startEv?.manager && startEv.manager.tempEvent === startEv) {
		startEv.manager.tempEvent = undefined;
	}
	const clean = !!_status.fhLoopFinished;
	if (clean) {
		_status.fhLoopEvent = null;
		_status.fhLoopDonePromise = null;
		if (startEv) {
			if (Array.isArray(startEv.next)) startEv.next.length = 0;
			if (Array.isArray(startEv.after)) startEv.after.length = 0;
			if (_status.event !== startEv && startEv.manager?.setStatusEvent) {
				startEv.manager.setStatusEvent(startEv, false);
			}
		}
	}
	return clean;
}

/** 彻底清理上一场战场 DOM、角色触发器、全局技能与牌堆，供原地无刷新开启下一场战斗 */
export function resetArenaForNextBattle() {
	detachWashListener();
	unmountBattleHud();
	restorePrivatePileEnginePatches();
	restoreFenghuoBattleComfortPatches();
	clearPrivatePile();

	// 1. 移除旧角色注册在 lib.hook 中的所有触发器，防止跨局技能串台
	const oldIds = new Set();
	for (const p of [...(game.players || []), ...(game.dead || [])]) {
		if (p?.playerid) oldIds.add(String(p.playerid));
		try {
			p?.node?.handcards1?.remove?.();
			p?.node?.handcards2?.remove?.();
			p?.node?.equips?.remove?.();
			p?.node?.judges?.remove?.();
		} catch {
			// 忽略节点移除异常
		}
	}
	if (game.playerMap && typeof game.playerMap === "object") {
		for (const key of Object.keys(game.playerMap)) oldIds.add(key);
		game.playerMap = {};
	}
	if (lib.hook && typeof lib.hook === "object" && oldIds.size > 0) {
		for (const hookKey of Object.keys(lib.hook)) {
			const sep = hookKey.indexOf("_");
			if (sep > 0 && oldIds.has(hookKey.slice(0, sep))) {
				delete lib.hook[hookKey];
			}
		}
	}

	// 2. 还原全局技能列表，移除上一场武将通过 info.global 注入的全局技能（同步清理 globalmap 与 hook.globalskill）
	if (Array.isArray(_status.fhBaseGlobalSkills) && Array.isArray(lib.skill?.global)) {
		const baseSet = new Set(_status.fhBaseGlobalSkills);
		for (const sk of lib.skill.global.slice()) {
			if (!baseSet.has(sk)) {
				if (typeof game.removeGlobalSkill === "function") {
					game.removeGlobalSkill(sk);
				} else {
					lib.skill.global.remove(sk);
				}
			}
		}
	}
	if (_status.globalSkill && typeof _status.globalSkill === "object") {
		_status.globalSkill = {};
	}
	// 清理上一局通过 player.when() 动态注入的临时闭包技能（注意其通过 defineProperty 设为 enumerable: false，须用 getOwnPropertyNames），并恢复阶段/轮次/洗牌全局钩子基线
	if (lib.skill && typeof lib.skill === "object") {
		for (const sk of Object.getOwnPropertyNames(lib.skill)) {
			if (sk.startsWith("player_when_")) {
				delete lib.skill[sk];
				if (lib.translate) delete lib.translate[sk];
			}
		}
	}
	if (_status.postReconnect && typeof _status.postReconnect === "object") {
		delete _status.postReconnect.player_when;
	}
	if (Array.isArray(_status.fhBaseOnphase) && Array.isArray(lib.onphase)) {
		lib.onphase.length = 0;
		lib.onphase.push(..._status.fhBaseOnphase);
	}
	if (Array.isArray(_status.fhBaseOnround) && Array.isArray(lib.onround)) {
		lib.onround.length = 0;
		lib.onround.push(..._status.fhBaseOnround);
	}
	if (Array.isArray(_status.fhBaseOnwash) && Array.isArray(lib.onwash)) {
		lib.onwash.length = 0;
		lib.onwash.push(..._status.fhBaseOnwash);
	}

	// 3. 清理原生与十周年 UI 战场容器（兼容 ui.playerids 为空的情况）
	try {
		game.stopCountChoose?.();
		game.uncheck?.();
		ui.clear?.();
		if (Array.isArray(ui.dialogs)) {
			for (const dlg of ui.dialogs.slice()) dlg?.close?.();
			ui.dialogs.length = 0;
		}
		delete ui.dialog;
		clearControlBarSafely();
		if (ui.arenalog) ui.arenalog.innerHTML = "";
		if (ui.sidebar) ui.sidebar.innerHTML = "";
		if (ui.sidebar3) ui.sidebar3.innerHTML = "";
		if (ui.cardPile) ui.cardPile.innerHTML = "";
		if (ui.discardPile) ui.discardPile.innerHTML = "";
		if (ui.special) ui.special.innerHTML = "";
		if (ui.ordering) ui.ordering.innerHTML = "";
		if (ui.cardPileNumber) ui.cardPileNumber.innerHTML = "";
		if (ui.roundNumber) ui.roundNumber.innerHTML = "";
		if (ui.historybar) ui.historybar.innerHTML = "";
		if (ui.equipSolts && typeof ui.equipSolts.remove === "function") {
			ui.equipSolts.remove();
			ui.equipSolts = null;
		}
		if (ui.playerids && typeof ui.playerids.remove === "function") {
			ui.playerids.remove();
		}
		if (ui.arena) {
			const keep = new Set([ui.canvas, ui.control, ui.arenalog, ui.roundmenu, ui.timer, ui.autonode, ui.historybar, ui.cardPileNumber, ui.roundNumber].filter(Boolean));
			for (const child of Array.from(ui.arena.childNodes)) {
				if (keep.has(child)) continue;
				// 保留十周年 UI 常驻非对局层，清除角色、手牌区、装备槽、弹窗与卡牌
				if (child.nodeType === 1) {
					const elChild = child;
					if (elChild.id === "me" || elChild.id === "mebg" || elChild.classList.contains("player") || elChild.classList.contains("hand-wrap") || elChild.classList.contains("equips-wrap") || elChild.classList.contains("card") || elChild.classList.contains("dialog") || elChild.classList.contains("thrown")) {
						elChild.remove();
						continue;
					}
					// 若为原生非系统节点（无 id 或属于上局临时节点），按 game.clearArena 约定移除
					if (!elChild.id || elChild.id === "playerids" || elChild.id === "handcards2") {
						elChild.remove();
					}
				}
			}
			ui.arena.classList.remove("choose-character", "single-handcard", "thrownhighlight", "nome", "decadeUI-pause", "auto");
		}
		forceDisableAutoPlay();
		// 防止十周年 UI 每次 ui.create.me 重复追加 resize 监听器
		if (typeof _status.fhBaseBodySensorLen === "number" && Array.isArray(window?.decadeUI?.bodySensor?.callbacks) && window.decadeUI.bodySensor.callbacks.length > _status.fhBaseBodySensorLen) {
			window.decadeUI.bodySensor.callbacks.length = _status.fhBaseBodySensorLen;
		}
	} catch (err) {
		throw new Error(`战场 UI 重置失败: ${err?.message || err}`);
	}

	// 4. 重置角色数组、历史记录、轮次与公共牌堆快照
	game.players.length = 0;
	game.dead.length = 0;
	game.me = null;
	game.zhu = null;
	if (game.videoId) game.videoId = null;
	game.roundNumber = 0;
	game.phaseNumber = 0;
	game.shuffleNumber = 0;
	if (Array.isArray(lib.inpile)) lib.inpile.length = 0;
	if (Array.isArray(lib.inpile_nature)) lib.inpile_nature.length = 0;
	if (Array.isArray(_status.discarded)) _status.discarded.length = 0;
	if (ui.todiscard && typeof ui.todiscard === "object") {
		for (const key of Object.keys(ui.todiscard)) delete ui.todiscard[key];
	}
	if (Array.isArray(_status.fhBaseCardList) && lib.card) {
		lib.card.list = _status.fhBaseCardList.map(entry => (Array.isArray(entry) ? entry.slice() : entry));
	}
	_status.fhEnemyDeckSummary = null;
	_status.globalHistory = [{ cardMove: [], custom: [], useCard: [], changeHp: [], everything: [] }];
	_status.roundStart = null;
	_status.lastPhasedPlayer = null;
	_status.seatNumSettled = false;
	_status.roundSkipped = false;
	// 还原为 undefined（与引擎初始态一致），确保第 2 战起【刻名】【化身】等按 `if (!_status.characterlist)` 正常初始化武将池
	delete _status.characterlist;
	if (Array.isArray(_status.dying)) _status.dying.length = 0;
	if (Array.isArray(_status.dieClose)) _status.dieClose.length = 0;
	if (Array.isArray(_status.prehidden_skills)) _status.prehidden_skills.length = 0;
	if (Array.isArray(_status.renku)) _status.renku.length = 0;
	if (Array.isArray(_status.sxrmConnectCards)) _status.sxrmConnectCards.length = 0;
	if (lib.commonArea && typeof lib.commonArea.values === "function") {
		for (const area of lib.commonArea.values()) {
			const key = area?.areaStatusName;
			if (key && Array.isArray(_status[key])) _status[key].length = 0;
		}
	}
	_status.cardtag = {
		yingbian_zhuzhan: [],
		yingbian_kongchao: [],
		yingbian_fujia: [],
		yingbian_canqu: [],
		yingbian_force: [],
	};
	_status.countDialogs = {};
	for (const leakKey of [
		"_rest_return",
		"changshiMap",
		"jinhe",
		"chiling",
		"binglinchengxiax",
		"playerDistanceMap",
		"noclearcountdown",
		"tempNoButton",
		"waitingForTransition",
		"mbbojian",
		"xinfu_pingcai_finished",
		"olduoqi_record",
		"isRoundFilter",
		"pileTop",
		"daiyan_notao",
		"lieshen_map",
		"dcbenxi_map",
		"dunshi_list",
	]) {
		if (leakKey in _status) delete _status[leakKey];
	}
	_status.auto = false;
	_status.over = false;
	_status.paused = false;
	_status.paused2 = false;
	_status.gameStarted = false;
	_status.gameDrawed = false;
	_status.videoInited = false;
	_status.waitingForCards = null;
	_status.fhHasMafeisan = false;
	_status.currentPhase = null;
	_status.clicked = false;
	_status.imchoosing = false;
	_status.fhCardMapReset = true;
}

/** 创建可干净中止的 phaseLoop（事件名保持 "phaseLoop" 以完全兼容所有官方技能） */
function createInterruptiblePhaseLoop(firstPlayer) {
	const next = game.createEvent("phaseLoop");
	next.player = firstPlayer;
	next.setContent(async function fhPhaseLoopContent(event) {
		let num = 1;
		let current = event.player;
		while (current && current.getSeatNum() === 0) {
			current.setSeatNum(num);
			current = current.next;
			num++;
		}
		while (!_status.fhBattleEnded && !_status.over) {
			if (!event.player || !game.players.length) break;
			if (game.players.includes(event.player)) {
				lib.onphase.forEach(i => i());
				const phase = event.player.phase();
				event.next.remove(phase);
				let isRoundEnd = false;
				if (lib.onround.every(i => i(phase, event.player))) {
					isRoundEnd = _status.roundSkipped;
					if (_status.isRoundFilter) {
						isRoundEnd = _status.isRoundFilter(phase, event.player);
					} else if (_status.seatNumSettled) {
						const seatNum = event.player.getSeatNum();
						if (seatNum != 0) {
							if (get.itemtype(_status.lastPhasedPlayer) != "player" || seatNum < _status.lastPhasedPlayer.getSeatNum()) {
								isRoundEnd = true;
							}
						}
					} else if (event.player == _status.roundStart) {
						isRoundEnd = true;
					}
					if (isRoundEnd && _status.globalHistory.some(i => i.isRound)) {
						game.log();
						await event.trigger("roundEnd");
					}
				}
				if (_status.fhBattleEnded || _status.over) break;
				event.next.push(phase);
				await phase;
			}
			if (_status.fhBattleEnded || _status.over) break;
			await event.trigger("phaseOver");
			if (_status.fhBattleEnded || _status.over) break;
			const players = game.players
				.slice(0)
				.concat(game.dead)
				.sort((a, b) => parseInt(a.dataset.position) - parseInt(b.dataset.position));
			if (!players.length) break;
			const position = parseInt(event.player.dataset.position);
			let nextPlayer = players[0];
			for (const candidate of players) {
				if (parseInt(candidate.dataset.position) > position) {
					nextPlayer = candidate;
					break;
				}
			}
			event.player = nextPlayer;
		}
	});
	return next;
}

/** 启动实际无名杀牌局（在 mode.start 的 while 循环中调用，返回战后玩家点击返回地图时的 Promise） */
export async function launchBattle(run, battle, startEvent = null) {
	captureEngineBaseSnapshot();
	_status.fhStartEvent = startEvent || _status.fhStartEvent || _status.event;
	_status.fhRun = run;
	_status.fhBattle = battle;
	_status.fhBattleEnded = false;
	_status.fhRobGoldDropped = 0;
	_status.fhWuhuDrawRound = 0;
	_status.fhBattleCount = (_status.fhBattleCount || 0) + 1;
	_status.over = false;
	// 开战前强制清除任何残留托管态与手势起点（含第 1 场战斗与战前滑动残留）
	forceDisableAutoPlay();

	let resolveBattleExit = null;
	const battleExitPromise = new Promise(resolve => {
		resolveBattleExit = resolve;
	});
	_status.fhResolveBattleExit = resolveBattleExit;

	const diffCfg = DIFFICULTIES[run.difficulty] || DIFFICULTIES.easy;
	const spirit = SPIRIT_MAP[run.spiritId] || SPIRIT_MAP.none;
	const { sig: activeAdaptiveSig, snap: liveSpSnap, meta: liveMeta } = getAdaptiveCacheSig(run);
	const enemySpecs = canReuseEnemySpecs(run, battle, battle._frozenSpecs) && (!battle._adaptiveSig || battle._adaptiveSig === activeAdaptiveSig) ? battle._frozenSpecs : buildEnemySpecs(run, battle, { spiritSnapshot: liveSpSnap, meta: liveMeta });

	// 决定是否携带副将（严格还原：独立友方单位，固定 AI 托管）
	const deputyInst = run.selectedDeputyUid ? run.deputies.find(d => d.uid === run.selectedDeputyUid && d.usesLeft > 0) : null;
	const hasDeputy = !!deputyInst;
	const totalSeats = 1 + (hasDeputy ? 1 : 0) + enemySpecs.length;

	// 按配置构建本场战斗的敌方公共牌堆（默认启用烽火专属压制牌库，含梯度乐/兵与控制锦囊；战后自动还原全局快照）
	const enemyDeckMode = getExtConfig("enemy_deck_mode", "fenghuo");
	if (lib.card) {
		if (enemyDeckMode !== "vanilla") {
			const customList = buildEnemyPublicCardList(run, battle);
			if (customList.length >= 60) {
				lib.card.list = customList;
			}
		} else if (Array.isArray(_status.fhBaseCardList)) {
			lib.card.list = _status.fhBaseCardList.map(entry => (Array.isArray(entry) ? entry.slice() : entry));
		}
		_status.fhEnemyDeckSummary = {
			mode: enemyDeckMode === "vanilla" ? "vanilla" : "fenghuo",
			...summarizeEnemyDeck(lib.card.list || []),
		};
	}

	// 初始化牌局座位（确保恢复原版视口、原生战场与顶栏显示）
	leaveFenghuoViewportMode();
	// 启用内存态牌局舒适度补丁与私人牌堆引擎级兼容补丁（绝不写入持久化 config）
	applyFenghuoBattleComfortPatches();
	applyPrivatePileEnginePatches();
	if (ui.arena) ui.arena.style.display = "";
	if (ui.system) ui.system.style.display = "";
	game.prepareArena(totalSeats);
	supplementBattleInpileMetadata(run);
	forceDisableAutoPlay();
	attachHorizontalWheelSupport();
	// 必须先为每名角色分配唯一 playerid 并注册到 game.playerMap：
	// 否则 player.addSkillTrigger 中 `if (info.trigger && this.playerid)` 会跳过全部触发技，
	// addToExpansion/give 查 game.playerMap[id] 会报 lose undefined，otherPile[me.playerid] 也会键冲突。
	for (const current of game.players) {
		current.getId();
	}
	game.roundNumber = 0;
	game.phaseNumber = 0;
	game.shuffleNumber = 0;
	_status.gameStarted = false;
	_status.gameDrawed = false;

	// 分配主将（game.me = 0 号位；先标记 isZhu = true 确保主公技在 init/reinit 中正常挂载）
	const me = game.players[0];
	game.me = me;
	game.zhu = me;
	me.isZhu = true;
	me.identity = "zhu";
	me.side = true;
	me.identityShown = true;
	me.ai.shown = 1;
	me.init(run.selectedGeneral);
	// 实时同步当前将灵的最新养成快照（确保局内回将灵家园升级/升阶解锁二技能、换装或切换纯净模式后下一战立即生效）
	const spSnap = buildSpiritSnapshot(loadMeta(), spirit.id);
	run.spiritSnapshot = spSnap;
	me._fhSpiritSnap = spSnap;

	// 体力上限加成：将灵基础 + SSA 满阶(+1) + 五维体魄加点 + 装备词条 max_hp
	const ssaHp = spSnap.enabled && spirit.id !== "none" && spSnap.stage >= 3 ? 1 : 0;
	const attrHp = spSnap.enabled ? spSnap.attrPoints?.hp || 0 : 0;
	const affixHp = spSnap.enabled ? spSnap.affixTotals?.max_hp || 0 : 0;
	const totalBonusHp = (spirit.bonusHp || 0) + ssaHp + attrHp + affixHp;
	if (totalBonusHp > 0) {
		me.maxHp += totalBonusHp;
		me.hp += totalBonusHp;
		me.update();
	}
	// 开局护甲：五维护甲加点 + 装备词条 start_armor
	const totalStartArmor = spSnap.enabled ? (spSnap.attrPoints?.armor || 0) + (spSnap.affixTotals?.start_armor || 0) : 0;
	if (totalStartArmor > 0 && typeof me.changeHujia === "function") {
		await me.changeHujia(totalStartArmor);
	}
	me.setIdentity("主");
	me.node.identity.dataset.color = "zhu";
	// 强制保留主将自带技能与将灵招牌技在技能栏可见，其余纯被动烽火系统/宝物/套装/装备/丹药技登记为可收纳候选
	const baseGeneralSkills = [...(Array.isArray(me.skills) ? me.skills : [])];
	const keepVisibleSkills = [...baseGeneralSkills];
	if (spirit.id !== "none") {
		if (spirit.skillId) keepVisibleSkills.push(spirit.skillId);
		if (spirit.skill1bId) keepVisibleSkills.push(spirit.skill1bId);
		if (spirit.skill2Id && spSnap.stage >= 1) keepVisibleSkills.push(spirit.skill2Id);
	}
	const effActive = run.activeItem === "jiuweihu" ? run.jiuweihuActiveId : run.activeItem;
	const effActiveSkill = effActive ? resolveBattleSkillForItem(effActive) : null;
	if (effActiveSkill) keepVisibleSkills.push(effActiveSkill);
	resetBattleSkillCompactRegistry(keepVisibleSkills, baseGeneralSkills);

	const addCompactableSkill = (skillId, sourceLabel) => {
		if (!skillId || !lib.skill[skillId]) return;
		registerCompactPassiveCandidate(skillId, sourceLabel);
		me.addSkill(skillId);
	};

	addCompactableSkill("fh_private_pile", "系统");
	addCompactableSkill("fh_bingjin", "系统");

	// 构建玩家私人牌堆
	initPrivatePile(me, run.deck);

	// 挂载将灵初始技、张琪瑛双初始技「点化」、已解锁二技能，并动态更新当前概率说明
	if (spirit.id !== "none") {
		if (spirit.skillId && lib.skill[spirit.skillId]) {
			lib.translate[`${spirit.skillId}_info`] = `【${spirit.name} Lv.${spSnap.level} · ${spSnap.badge} · 当前概率 ${spSnap.probs.sk1}%】${getSpiritSkillText(spirit, "sk1", spSnap)}`;
			registerSkillSource(spirit.skillId, "将灵");
			me.addSkill(spirit.skillId);
		}
		if (spirit.skill1bId && lib.skill[spirit.skill1bId]) {
			lib.translate[`${spirit.skill1bId}_info`] = `【${spirit.name} 双初始技 · 当前概率 ${spSnap.probs.sk1b}%】${getSpiritSkillText(spirit, "sk1b", spSnap)}`;
			registerSkillSource(spirit.skill1bId, "将灵");
			me.addSkill(spirit.skill1bId);
		}
		if (spirit.skill2Id && spSnap.stage >= 1 && lib.skill[spirit.skill2Id]) {
			lib.translate[`${spirit.skill2Id}_info`] = `【${spirit.name} 二技能 · 当前概率 ${spSnap.probs.sk2}%】${getSpiritSkillText(spirit, "sk2", spSnap)}`;
			registerSkillSource(spirit.skill2Id, "将灵");
			me.addSkill(spirit.skill2Id);
		}
		if (spSnap.enabled) {
			const hasAttr = Object.values(spSnap.attrPoints || {}).some(v => v > 0);
			if (hasAttr && lib.skill.fh_growth_attrs) addCompactableSkill("fh_growth_attrs", "属性");
			for (const eq of spSnap.equips || []) {
				if (eq.skillId && lib.skill[eq.skillId]) addCompactableSkill(eq.skillId, "装备");
			}
			if (Object.keys(spSnap.affixTotals || {}).length > 0 && lib.skill.fh_equip_affixes) {
				addCompactableSkill("fh_equip_affixes", "装备");
			}
		}
	}

	// 挂载主动道具技能（兼容【九尾狐】随机幻化）
	if (effActiveSkill && lib.skill[effActiveSkill]) {
		registerSkillSource(effActiveSkill, "主动宝物");
		me.addSkill(effActiveSkill);
	}

	// 挂载全部被动道具技能（含 enable/viewAs 的交互技会自动保留在技能栏，纯被动技可收纳）
	for (const pid of run.passives) {
		const sk = resolveBattleSkillForItem(pid);
		if (sk && lib.skill[sk]) addCompactableSkill(sk, "宝物");
	}

	// 挂载全部已激活套装技能
	for (const st of getSetStatus(run)) {
		for (const tier of st.activeTiers) {
			if (tier.skillId && lib.skill[tier.skillId]) {
				addCompactableSkill(tier.skillId, "套装");
			}
		}
	}

	// 挂载战前消耗丹药 Buff（并记录待消耗；实际消耗在开战后移除，防止玩家强退白嫖/误丢）
	const activeBuffs = (run.nextBattleBuffs || []).slice();
	_status.fhHasMafeisan = activeBuffs.includes("mafeisan");
	for (const bid of activeBuffs) {
		const sk = resolveBattleSkillForItem(bid);
		if (sk && lib.skill[sk]) addCompactableSkill(sk, "丹药");
	}
	run.nextBattleBuffs = [];

	// 同步被动技能收纳状态（纯修改 nopop，绝不影响触发技、mod 或 init 生效）
	syncCompactPassiveSkills(isCompactPassiveSkillsEnabled(), me);

	// 规划物理座位与行动顺位（BOSS 战首领居正对面 C 位、先手时玩家居中间顺位；眷侣 5 号 / 慈母 2 号）
	const seating = planBattleSeating(run, battle, enemySpecs, {
		hasDeputy,
		deputyLabel: deputyInst?.name || "副将",
		meLabel: lib.translate?.[run.selectedGeneral] || "我方主将",
	});
	battle._seatingPlan = seating;

	// 分配副将（固定 pos 1 紧随主将之后行动，AI 托管）
	if (hasDeputy) {
		const depPlayer = game.players[1];
		const depDef = DEPUTY_MAP[deputyInst.id];
		depPlayer.identity = "zhong";
		depPlayer.side = true;
		depPlayer.identityShown = true;
		depPlayer.ai.shown = 1;
		depPlayer.init(depDef.id);
		depPlayer.setIdentity("副");
		depPlayer.node.identity.dataset.color = "zhong";
		depPlayer.addSkill("fh_bingjin");
		// 消耗 1 次出战次数
		deputyInst.usesLeft--;
		if (deputyInst.usesLeft <= 0) {
			run.deputies = run.deputies.filter(d => d.uid !== deputyInst.uid);
			if (run.selectedDeputyUid === deputyInst.uid) {
				run.selectedDeputyUid = run.deputies[0]?.uid || null;
			}
		}
		recordStat("deputyUsed", 1, true, run.difficulty);
	}

	// 构建本场境域环境总览并挂载至 _status 与全部敌将，确保战内点开任意敌将都能直接看到境域与环境技能信息
	const battleEnv = buildBattleEnvSummary(run, battle);
	const representativeAdaptive = enemySpecs.find(s => s.adaptiveInfo?.active)?.adaptiveInfo || null;
	if (representativeAdaptive) {
		battleEnv.adaptiveInfo = representativeAdaptive;
	}
	_status.fhBattleEnv = battleEnv;

	// 按 seating.enemyAssignments 分配敌方物理座位（支持 replaceSkills / removeSkillNames / fh_diff_pressure 与自定义展示名）
	for (const assign of seating.enemyAssignments) {
		const { spec, position } = assign;
		const ep = game.players[position];
		ep.identity = "fan";
		ep.side = false;
		ep.identityShown = true;
		ep.ai.shown = 1;
		ep._fhIsBoss = !!spec.isBoss;
		ep._fhDisplayName = spec.label || "";
		ep._fhSleepTarget = spec.sleepTarget;
		ep._fhPressure = spec.pressure ? { ...spec.pressure } : null;
		ep._fhAdaptiveInfo = spec.adaptiveInfo || null;
		ep._fhVariantNote = spec.variantNote || "";
		ep._fhBattleEnv = battleEnv;
		ep.init(spec.charId);
		if (spec.label && lib.translate?.[spec.charId] !== spec.label && ep.node?.name) {
			try {
				ep.node.name.innerHTML = typeof get.verticalStr === "function" ? get.verticalStr(spec.label) : spec.label;
			} catch {
				// 忽略自定义皮肤 DOM 差异
			}
		}
		// 同步移除被境域魔改替换/剔除的原武将固有技能
		const rawInnate = getCharacterInnateSkills(spec.charId);
		const { keptInnate, extra } = resolveEffectiveEnemySkills(spec.charId, spec);
		const keepSet = new Set(keptInnate);
		ep._fhRemovedSkillNames = rawInnate
			.filter(id => !keepSet.has(id))
			.map(id => lib.translate?.[id] || id)
			.filter(Boolean);
		if (spec.replaceSkills || spec.removeSkills?.length || spec.removeSkillNames?.length) {
			for (const sk of [...(Array.isArray(ep.skills) ? ep.skills : [])]) {
				if (!keepSet.has(sk)) ep.removeSkill(sk);
			}
		}
		ep.maxHp = spec.maxHp;
		ep.hp = spec.hp;
		ep.update();
		if (spec.startArmor > 0 && typeof ep.changeHujia === "function") {
			await ep.changeHujia(spec.startArmor);
		}
		if (Array.isArray(spec.shopCardStock)) {
			ep._fhShopCardStock = spec.shopCardStock.map(item => (Array.isArray(item) ? item.slice() : item));
		}
		ep._fhStartEquips = Array.isArray(spec.startEquips) ? spec.startEquips.slice() : [];
		ep.setIdentity(spec.isBoss ? "首" : "敌");
		ep.node.identity.dataset.color = "fan";
		ep._fhEnvSkillIds = [...new Set([...(spec.charId?.startsWith("fh_npc_") ? keptInnate : []), ...extra])];
		ep._fhTeamSkillIds = battleEnv.teamSkillIds.filter(id => extra.includes(id));
		for (const sk of extra) {
			if (lib.skill[sk]) ep.addSkill(sk);
		}
		if (lib.skill?.fh_realm_env) ep.addSkill("fh_realm_env");
		ep.addSkill("fh_bingjin");
		if (lib.skill?.fh_enemy_tactics) ep.addSkill("fh_enemy_tactics");
		ep._fhExtraDraw = spec.extraDraw || 0;
	}
	// 全场技能挂载完成后再同步一次无选择自动发动（覆盖所有动态挂载的 fh_* 锁定技）
	syncAutoTriggerPassiveSkills(isAutoTriggerPassiveSkillsEnabled());

	saveRun(run);

	// 公共牌堆洗牌次数 > 10 次判负监听（具名保存以便战后精准移除，杜绝跨战泄漏）
	detachWashListener();
	const onWashHandler = () => {
		if (typeof _status.fhUpdateHud === "function") _status.fhUpdateHud();
		if (game.shuffleNumber > MAX_PUBLIC_SHUFFLES && !_status.fhBattleEnded) {
			game.log(`公共牌堆洗牌超过 ${MAX_PUBLIC_SHUFFLES} 次，判定牌局失败！`);
			finishBattle(false, `公共牌堆洗牌超过 ${MAX_PUBLIC_SHUFFLES} 次`);
		}
	};
	_status.fhOnWashHandler = onWashHandler;
	lib.onwash.add(onWashHandler);

	// 挂载战斗内精简 HUD（私人牌堆实时查看、和弦提示、轮数/洗牌/撤退按钮）
	mountBattleHud(run, battle, () => {
		if (!_status.fhBattleEnded) {
			finishBattle(false, "主动撤退");
		}
	});

	// 计算主将初始手牌（基础 4 + 谋略属性每2点+1 + 宝物起手路线 + 装备词条 start_draw）
	let extraStartDraw = 0;
	if (spSnap.enabled && spirit.id !== "none") {
		extraStartDraw += Math.floor((spSnap.attrPoints?.draw || 0) / 2);
		extraStartDraw += spSnap.affixTotals?.start_draw || 0;
		for (const eq of spSnap.equips || []) {
			const tpl = SPIRIT_EQUIP_MAP[eq.templateId];
			if (tpl?.params?.startDraw) extraStartDraw += tpl.params.startDraw;
		}
	}

	// 决定先手角色并在 gameStart 前预同步 1..N 行动号位（确保开局技与 UI 角标直接读到真实顺位）
	const firstPlayer = game.players[seating.firstPos] || me;
	_status.roundStart = firstPlayer;
	let seatNo = 1;
	let curSeatPlayer = firstPlayer;
	while (curSeatPlayer && curSeatPlayer.getSeatNum() === 0 && seatNo <= totalSeats) {
		curSeatPlayer.setSeatNum(seatNo++);
		curSeatPlayer = curSeatPlayer.next;
	}

	// 按无名杀标准模式顺序同步状态、触发 gameStart（设置 _status.gameStarted 与开局技）并初始化录像信息
	if (typeof game.showIdentity === "function") game.showIdentity(true);
	game.syncState();
	const triggerHost = startEvent || _status.event;
	if (triggerHost && typeof triggerHost.trigger === "function") {
		await triggerHost.trigger("gameStart");
	}
	// 为携带初始神兵/防具/坐骑的挑战 NPC、五虎上将与奇遇头目安全穿戴装备
	for (const p of game.players) {
		if (!Array.isArray(p?._fhStartEquips) || !p._fhStartEquips.length) continue;
		const equippedNames = [];
		for (const eqSpec of p._fhStartEquips) {
			const rn = resolveAvailableCardName(Array.isArray(eqSpec) ? eqSpec[2] : eqSpec?.name);
			if (await equipSafeCard(p, eqSpec)) {
				if (rn) equippedNames.push(lib.translate?.[rn] || rn);
			}
		}
		if (equippedNames.length) {
			game.log(p, `披挂初始装备：【${equippedNames.join("】【")}】`);
		}
	}
	const videoPlayers = get.players(lib.sort.position);
	const videoInfo = videoPlayers.map(current => ({
		name: current.name1,
		name2: current.name2,
		identity: current.identity,
		nickname: current.node?.nameol?.innerHTML || "",
	}));
	_status.videoInited = true;
	game.addVideo("init", null, videoInfo);

	// 发初始手牌（通过引擎原生 otherPile 让主将起手牌与手气卡换牌全部走私人牌堆，敌将与副将走公共牌堆）
	await game
		.gameDraw(firstPlayer, player => {
			if (player === me) return 4 + extraStartDraw;
			return 4 + (player._fhExtraDraw || 0);
		})
		.set("otherPile", {
			[me.playerid]: {
				getCards: num => pullFromPrivatePile(num),
				discard: card => returnCardToPrivatePile(card),
			},
		});
	reclaimPrivateDiscards();
	// 发牌完成后再同步一次技能栏与手牌露边/滚轮监听，并按开关清理任何开局期间产生的倒计时条
	syncCompactPassiveSkills(isCompactPassiveSkillsEnabled(), me);
	refreshHandLayout();
	if (isDisableCountdownEnabled()) purgeCountdownUi();

	if (firstPlayer !== me) {
		game.log(`【${diffCfg.name}·首领战】`, firstPlayer, `（1号位）率先行动，我方居第 ${seating.meSeatNum}/${totalSeats} 号位（先动敌将 ${seating.enemiesBeforeMe} 名、后动 ${seating.enemiesAfterMe} 名）！`);
	}

	// 若在 gameStart / gameDraw 期间已分出胜负（例如极端开局扣血），直接等待玩家确认返回地图
	if (!_status.fhBattleEnded) {
		_status.fhLoopFinished = false;
		const loopEv = createInterruptiblePhaseLoop(firstPlayer);
		_status.fhLoopEvent = loopEv;
		// 显式调用 forResult() 触发无名杀 GameEvent thenable 调度并自动从 startEvent.next 出队
		_status.fhLoopDonePromise = loopEv
			.forResult()
			.catch(err => {
				if (!_status.fhBattleEnded) console.error("[烽火连天] phaseLoop 异常", err);
			})
			.finally(() => {
				_status.fhLoopFinished = true;
			});
	} else {
		_status.fhLoopFinished = true;
		_status.fhLoopEvent = null;
		_status.fhLoopDonePromise = null;
	}

	// 等待玩家在战后横幅点击「领取战利品并返回地图」/「返回迷雾地图」/「查看本局结算」
	const exitedRun = await battleExitPromise;
	// 后台异步退栈旧 phaseLoop，绝不阻塞 0ms 返回地图与弹出战利品
	_status.fhUnwindPromise = unwindPreviousBattleLoop(600);
	return exitedRun || run;
}

/** 胜负判定与战后状态落盘（兼容 swapControl 临时控敌 _trueMe 与敌将休整/离场 isOut 状态） */
export function checkFenghuoResult() {
	if (_status.fhBattleEnded) return;
	const hero = getBattleHero();
	const meAlive = Boolean(hero && hero.isAlive());
	const enemyAlive = game.hasPlayer(p => p.side === false && p.isAlive(), true);
	if (!meAlive) {
		finishBattle(false, "主将阵亡");
	} else if (!enemyAlive) {
		finishBattle(true, "击破全部敌将");
	}
}

export function finishBattle(victory, reason = "") {
	if (_status.fhBattleEnded) return;
	_status.fhBattleEnded = true;
	const run = _status.fhRun;
	const battle = _status.fhBattle;
	if (!run || !battle) {
		game.over(victory);
		return;
	}

	const summaryLines = [];
	if (victory) {
		run.stats.battlesWon++;
		recordStat("battlesWon", 1, false, run.difficulty);
		// 标记地图节点已清理
		if (battle.r != null && battle.c != null && run.map?.grid?.[battle.r]?.[battle.c]) {
			const cell = run.map.grid[battle.r][battle.c];
			if (battle.kind === "rob") {
				cell.data = cell.data || {};
				cell.data.robbed = true;
				cell.cleared = true;
			} else if (battle.kind === "recruit") {
				cell.data = cell.data || {};
				cell.data.done = true;
				cell.cleared = true;
			} else {
				cell.cleared = true;
			}
			if (battle.kind === "boss") {
				run.map.bossDefeated = true;
				run.stats.bossesDefeated++;
				recordStat("bossesDefeated", 1, false, run.difficulty);
			}
		}

		battle._goldDropped = _status.fhRobGoldDropped || 0;
		const reward = buildBattleReward(run, battle);
		summaryLines.push(...reward.notes);

		if (battle.kind === "boss" && run.floor >= run.maxFloors) {
			run.phase = "victory";
			run.pendingBattle = null;
			run.pendingReward = null;
			recordRunEnd(run, true);
			addLog(run, `恭喜通关【${DIFFICULTIES[run.difficulty]?.name}】难度全部 ${run.maxFloors} 层！`);
		} else {
			run.phase = "reward";
			run.pendingBattle = null;
			run.pendingReward = reward;
		}
	} else {
		run.losses = (run.losses || 0) + 1;
		run.pendingBattle = null;
		let saved = false;
		if (_status.fhHasMafeisan) {
			saved = true;
			summaryLines.push("【麻沸散】生效：本次战败免除扣除将灵体力！");
			addLog(run, "战败，但【麻沸散】免除了体力扣减");
		} else if (run.passives.includes("zhoutai_shabu") && run.silver >= 100 && rollProb(run, 25)) {
			saved = true;
			changeSilver(run, -100, "【周泰的纱布】免死");
			summaryLines.push("【周泰的纱布】触发：消耗 100 碎银，避免将灵体力损失！");
		}
		if (!saved) {
			loseLife(run, 1);
			summaryLines.push(`将灵体力 -1（剩余 ${run.hp}/${run.maxHp}）`);
			addLog(run, `战斗失败（${reason}），剩余体力 ${run.hp}/${run.maxHp}`);
		}
		if (run.hp <= 0) {
			run.phase = "defeat";
			recordRunEnd(run, false);
		} else {
			run.phase = "map";
		}
	}

	saveRun(run);
	_status.over = true;
	game.pause();

	showBattleEndBanner({
		victory,
		reason,
		isFinalVictory: run.phase === "victory",
		isDefeat: run.phase === "defeat",
		lines: summaryLines,
		onContinue: () => {
			if (typeof _status.fhResolveBattleExit === "function") {
				const done = _status.fhResolveBattleExit;
				_status.fhResolveBattleExit = null;
				teardownBattleToOverlay();
				done(run);
			} else {
				// 极端情况无外部循环接管时回退至跳过 splash 的干净重载
				directReload();
			}
		},
	});
}
