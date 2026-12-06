// 战斗控制器：构建战场、座位与困难 BOSS 先手、挂载私人牌堆/道具/套装/将灵/副将、洗牌10次判负、胜负结算
import { lib, game, ui, get, _status } from "noname";
import { DIFFICULTIES, MAX_PUBLIC_SHUFFLES } from "../constants.js";
import { REALM_MAP } from "../data/realms.js";
import { SPIRIT_MAP } from "../data/spirits.js";
import { SPIRIT_EQUIP_MAP } from "../data/spiritEquips.js";
import { DEPUTY_MAP } from "../data/deputy.js";
import { getSetStatus, pickOne, resolveCharacterId, rollProb, sampleUnique } from "../core/helpers.js";
import { addLog, buildBattleReward, changeSilver, loseLife } from "../core/runState.js";
import { recordRunEnd, recordStat } from "../core/achievements.js";
import { buildSpiritSnapshot, getSpiritSkillText } from "../core/spiritGrowth.js";
import { directReload, loadMeta, saveRun } from "../core/storage.js";
import { initPrivatePile, pullFromPrivatePile, reclaimPrivateDiscards, returnCardToPrivatePile } from "./privatePile.js";
import { resolveBattleSkillForItem } from "./itemSkills.js";
import { leaveFenghuoViewportMode } from "../ui/components.js";
import { mountBattleHud, showBattleEndBanner } from "../ui/battleHud.js";

/** 根据当前境域与战斗类型构建敌方角色列表 */
export function buildEnemySpecs(run, battle) {
	const diffCfg = DIFFICULTIES[run.difficulty] || DIFFICULTIES.easy;
	const floorIdx = Math.min(run.floor - 1, diffCfg.enemyHpScale.length - 1);
	const hpScale = diffCfg.enemyHpScale[floorIdx];
	const extraDraw = diffCfg.enemyExtraDraw[floorIdx];
	const isHighTier = run.floor >= diffCfg.highTierFloor;
	const realm = REALM_MAP[run.currentRealmId] || REALM_MAP.huangjin;

	// 1. 华容道：严格还原 4 血五虎将（无论在哪层均为 4 血）
	if (battle.kind === "huarong") {
		const tigers = [
			["关羽", ["guanyu", "re_guanyu"]],
			["张飞", ["zhangfei", "re_zhangfei"]],
			["赵云", ["zhaoyun", "re_zhaoyun"]],
			["马超", ["machao", "re_machao"]],
			["黄忠", ["re_huangzhong", "huangzhong"]],
		];
		return tigers.map(([cn, cands], idx) => ({
			charId: resolveCharacterId(cands, cn),
			label: cn,
			hp: 4,
			maxHp: 4,
			extraDraw: 0,
			isBoss: idx === 0,
			extraSkills: [],
		}));
	}

	// 2. 招募台武力降伏
	if (battle.kind === "recruit" && battle.recruitCharId) {
		const mainHp = Math.max(4, Math.round(5 * hpScale));
		const guardCn = pickOne(realm.allies);
		const specs = [
			{
				charId: battle.recruitCharId,
				label: lib.translate[battle.recruitCharId] || "名将",
				hp: mainHp,
				maxHp: mainHp,
				extraDraw: Math.min(2, extraDraw),
				isBoss: true,
				extraSkills: [],
			},
		];
		if (run.floor >= 2) {
			specs.push({
				charId: resolveCharacterId([], guardCn),
				label: guardCn,
				hp: Math.max(3, Math.round(3.5 * hpScale)),
				maxHp: Math.max(3, Math.round(3.5 * hpScale)),
				extraDraw: 0,
				isBoss: false,
				extraSkills: [],
			});
		}
		return specs;
	}

	// 3. 挑战（打劫）铁匠 / 商人
	if (battle.kind === "rob") {
		const bossId = battle.npcType === "blacksmith" ? "fh_npc_smith" : "fh_npc_merchant";
		const bHp = Math.max(6, Math.round(diffCfg.bossHpBase[floorIdx] * 0.72));
		const guards = sampleUnique(realm.allies, Math.min(2, diffCfg.minionCount[floorIdx]));
		return [
			{ charId: bossId, label: lib.translate[bossId], hp: bHp, maxHp: bHp, extraDraw: Math.min(3, extraDraw), isBoss: true, extraSkills: [] },
			...guards.map(cn => ({
				charId: resolveCharacterId([], cn),
				label: cn,
				hp: Math.max(3, Math.round(4 * hpScale)),
				maxHp: Math.max(3, Math.round(4 * hpScale)),
				extraDraw: 0,
				isBoss: false,
				extraSkills: [],
			})),
		];
	}

	const teamSkills = [];
	if (isHighTier) teamSkills.push(...(realm.highTeamSkills || []));
	else if (realm.midFloor && run.floor >= realm.midFloor) teamSkills.push(...(realm.midTeamSkills || []));
	else teamSkills.push(...(realm.lowTeamSkills || []));

	// 4. 首领 BOSS 战
	if (battle.kind === "boss") {
		const bossHp = diffCfg.bossHpBase[floorIdx];
		let bossSkills = [...(realm.boss.skills || []), ...teamSkills];
		if (isHighTier && realm.highBossSkills) bossSkills.push(...realm.highBossSkills);
		if (isHighTier && realm.highBossRemoveSkills) {
			bossSkills = bossSkills.filter(sk => !realm.highBossRemoveSkills.includes(sk));
		}
		const specs = [
			{
				charId: resolveCharacterId(realm.boss.candidates, realm.boss.name),
				label: realm.boss.name,
				hp: bossHp,
				maxHp: bossHp,
				extraDraw: Math.min(6, extraDraw + (run.difficulty === "hard" ? 2 : 1)),
				isBoss: true,
				extraSkills: [...new Set(bossSkills)],
			},
		];

		const allyCount = Math.min(4, diffCfg.bossAllyCount[floorIdx]);
		const usedNames = new Set([realm.boss.name]);
		for (const sp of realm.specialAllies || []) {
			if (specs.length - 1 >= allyCount) break;
			const charId = sp.isCustom ? sp.isCustom : resolveCharacterId(sp.candidates || [], sp.name);
			const aHp = Math.max(3, Math.round(bossHp * 0.42));
			specs.push({
				charId,
				label: sp.name,
				hp: aHp,
				maxHp: aHp,
				extraDraw: Math.min(3, Math.floor(extraDraw / 2)),
				isBoss: false,
				extraSkills: [...new Set([...(sp.skills || []), ...teamSkills])],
			});
			usedNames.add(sp.name);
		}
		const restNames = sampleUnique(
			realm.allies.filter(n => !usedNames.has(n)),
			Math.max(0, allyCount - (specs.length - 1))
		);
		for (const cn of restNames) {
			const aHp = Math.max(3, Math.round(bossHp * 0.36));
			specs.push({
				charId: resolveCharacterId([], cn),
				label: cn,
				hp: aHp,
				maxHp: aHp,
				extraDraw: Math.min(2, Math.floor(extraDraw / 2)),
				isBoss: false,
				extraSkills: [...new Set(teamSkills)],
			});
		}
		return specs;
	}

	// 5. 普通敌人 / 精英敌人
	const isElite = battle.kind === "elite" || battle.elite;
	const count = Math.min(4, diffCfg.minionCount[floorIdx] + (isElite ? 1 : 0));
	const chosen = sampleUnique(realm.allies, count);
	return chosen.map((cn, idx) => {
		const base = isElite ? 5.2 : 3.6;
		const hp = Math.max(2, Math.round(base * hpScale * (idx === 0 && isElite ? 1.35 : 1)));
		return {
			charId: resolveCharacterId([], cn),
			label: cn,
			hp,
			maxHp: hp,
			extraDraw: idx === 0 && isElite ? Math.min(3, extraDraw) : 0,
			isBoss: isElite && idx === 0,
			extraSkills: isElite ? [...new Set(teamSkills)] : [],
		};
	});
}

/** 预览某场战斗敌方简报（供战前备战面板显示），并冻结阵容确保侦察与开战一致 */
export function previewEnemySummary(run, battle) {
	const cell = battle.r != null && battle.c != null ? run.map?.grid?.[battle.r]?.[battle.c] : null;
	if (!battle._frozenSpecs) {
		if (cell?.data?.frozenSpecs?.length && battle.kind !== "rob" && battle.kind !== "recruit") {
			battle._frozenSpecs = cell.data.frozenSpecs;
		} else {
			battle._frozenSpecs = buildEnemySpecs(run, battle);
			if (cell && battle.kind !== "rob" && battle.kind !== "recruit") {
				cell.data = cell.data || {};
				cell.data.frozenSpecs = battle._frozenSpecs;
				saveRun(run);
			}
		}
	}
	return battle._frozenSpecs.map(s => ({
		charId: s.charId,
		name: s.label,
		hp: s.hp,
		isBoss: s.isBoss,
		skills: s.extraSkills.map(id => lib.translate[id] || id),
	}));
}

/** 启动实际无名杀牌局（在 mode.start 的 Async Content 中调用） */
export async function launchBattle(run, battle, startEvent = null) {
	_status.fhRun = run;
	_status.fhBattle = battle;
	_status.fhBattleEnded = false;

	const diffCfg = DIFFICULTIES[run.difficulty] || DIFFICULTIES.easy;
	const spirit = SPIRIT_MAP[run.spiritId] || SPIRIT_MAP.none;
	const enemySpecs = battle._frozenSpecs || buildEnemySpecs(run, battle);

	// 决定是否携带副将（严格还原：独立友方单位，固定 AI 托管）
	const deputyInst = run.selectedDeputyUid ? run.deputies.find(d => d.uid === run.selectedDeputyUid && d.usesLeft > 0) : null;
	const hasDeputy = !!deputyInst;
	const totalSeats = 1 + (hasDeputy ? 1 : 0) + enemySpecs.length;

	// 初始化牌局座位（确保恢复原版视口、原生战场与顶栏显示）
	leaveFenghuoViewportMode();
	if (ui.arena) ui.arena.style.display = "";
	if (ui.system) ui.system.style.display = "";
	game.prepareArena(totalSeats);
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

	// 分配主将（game.me = 0 号位）
	const me = game.players[0];
	game.me = me;
	game.zhu = me;
	me.identity = "zhu";
	me.side = true;
	me.identityShown = true;
	me.ai.shown = 1;
	me.init(run.selectedGeneral);
	// 读取本局锁定的将灵养成快照（兼容旧存档即时生成）
	const spSnap = run.spiritSnapshot?.spiritId === spirit.id ? run.spiritSnapshot : buildSpiritSnapshot(loadMeta(), spirit.id);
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
	me.addSkill("fh_private_pile");
	me.addSkill("fh_bingjin");

	// 构建玩家私人牌堆
	initPrivatePile(me, run.deck);

	// 挂载将灵初始技、张琪瑛双初始技「点化」、已解锁二技能，并动态更新当前概率说明
	if (spirit.id !== "none") {
		if (spirit.skillId && lib.skill[spirit.skillId]) {
			lib.translate[`${spirit.skillId}_info`] = `【${spirit.name} Lv.${spSnap.level} · ${spSnap.badge} · 当前概率 ${spSnap.probs.sk1}%】${getSpiritSkillText(spirit, "sk1", spSnap)}`;
			me.addSkill(spirit.skillId);
		}
		if (spirit.skill1bId && lib.skill[spirit.skill1bId]) {
			lib.translate[`${spirit.skill1bId}_info`] = `【${spirit.name} 双初始技 · 当前概率 ${spSnap.probs.sk1b}%】${getSpiritSkillText(spirit, "sk1b", spSnap)}`;
			me.addSkill(spirit.skill1bId);
		}
		if (spirit.skill2Id && spSnap.stage >= 1 && lib.skill[spirit.skill2Id]) {
			lib.translate[`${spirit.skill2Id}_info`] = `【${spirit.name} 二技能 · 当前概率 ${spSnap.probs.sk2}%】${getSpiritSkillText(spirit, "sk2", spSnap)}`;
			me.addSkill(spirit.skill2Id);
		}
		if (spSnap.enabled) {
			const hasAttr = Object.values(spSnap.attrPoints || {}).some(v => v > 0);
			if (hasAttr && lib.skill.fh_growth_attrs) me.addSkill("fh_growth_attrs");
			for (const eq of spSnap.equips || []) {
				if (eq.skillId && lib.skill[eq.skillId]) me.addSkill(eq.skillId);
			}
			if (Object.keys(spSnap.affixTotals || {}).length > 0 && lib.skill.fh_equip_affixes) {
				me.addSkill("fh_equip_affixes");
			}
		}
	}

	// 挂载主动道具技能（兼容【九尾狐】随机幻化）
	const effActive = run.activeItem === "jiuweihu" ? run.jiuweihuActiveId : run.activeItem;
	if (effActive) {
		const sk = resolveBattleSkillForItem(effActive);
		if (sk && lib.skill[sk]) me.addSkill(sk);
	}

	// 挂载全部被动道具技能
	for (const pid of run.passives) {
		const sk = resolveBattleSkillForItem(pid);
		if (sk && lib.skill[sk]) me.addSkill(sk);
	}

	// 挂载全部已激活套装技能
	for (const st of getSetStatus(run)) {
		for (const tier of st.activeTiers) {
			if (tier.skillId && lib.skill[tier.skillId]) {
				me.addSkill(tier.skillId);
			}
		}
	}

	// 挂载战前消耗丹药 Buff（并记录待消耗；实际消耗在开战后移除，防止玩家强退白嫖/误丢）
	const activeBuffs = (run.nextBattleBuffs || []).slice();
	_status.fhHasMafeisan = activeBuffs.includes("mafeisan");
	for (const bid of activeBuffs) {
		const sk = resolveBattleSkillForItem(bid);
		if (sk && lib.skill[sk]) me.addSkill(sk);
	}
	run.nextBattleBuffs = [];

	// 分配副将（紧随主将或对侧，固定 AI 托管，不赋予 game.me 控制权）
	let seatIdx = 1;
	if (hasDeputy) {
		const depPlayer = game.players[seatIdx++];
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

	// 分配敌方角色
	let bossPlayer = null;
	for (const spec of enemySpecs) {
		const ep = game.players[seatIdx++];
		ep.identity = "fan";
		ep.side = false;
		ep.identityShown = true;
		ep.ai.shown = 1;
		ep._fhIsBoss = !!spec.isBoss;
		ep.init(spec.charId);
		ep.maxHp = spec.maxHp;
		ep.hp = spec.hp;
		ep.update();
		ep.setIdentity(spec.isBoss ? "首" : "敌");
		ep.node.identity.dataset.color = "fan";
		for (const sk of spec.extraSkills) {
			if (lib.skill[sk]) ep.addSkill(sk);
		}
		ep.addSkill("fh_bingjin");
		ep._fhExtraDraw = spec.extraDraw || 0;
		if (spec.isBoss && !bossPlayer) bossPlayer = ep;
	}

	saveRun(run);

	// 公共牌堆洗牌次数 > 10 次判负监听
	lib.onwash.add(() => {
		if (typeof _status.fhUpdateHud === "function") _status.fhUpdateHud();
		if (game.shuffleNumber > MAX_PUBLIC_SHUFFLES && !_status.fhBattleEnded) {
			game.log(`公共牌堆洗牌超过 ${MAX_PUBLIC_SHUFFLES} 次，判定牌局失败！`);
			finishBattle(false, `公共牌堆洗牌超过 ${MAX_PUBLIC_SHUFFLES} 次`);
		}
	});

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

	// 决定先手角色：困难模式的首领战由首领率先行动，其余均由 0 号位玩家先手
	const firstPlayer = diffCfg.bossFirst && battle.kind === "boss" && bossPlayer ? bossPlayer : me;

	// 按无名杀标准模式顺序同步状态、触发 gameStart（设置 _status.gameStarted 与开局技）并初始化录像信息
	if (typeof game.showIdentity === "function") game.showIdentity(true);
	game.syncState();
	const triggerHost = startEvent || _status.event;
	if (triggerHost && typeof triggerHost.trigger === "function") {
		await triggerHost.trigger("gameStart");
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

	if (firstPlayer !== me) {
		game.log(`【困难模式】首领`, firstPlayer, "率先行动！");
	}

	game.phaseLoop(firstPlayer);
}

/** 胜负判定与战后状态落盘 */
export function checkFenghuoResult() {
	if (_status.fhBattleEnded) return;
	const meAlive = game.me && game.me.isAlive();
	const enemyAlive = game.hasPlayer(p => p.side === false);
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
		onContinue: () => directReload(),
	});
}
