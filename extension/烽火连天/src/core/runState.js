// 单局 Roguelike 状态管理与 157 件道具的局外触发器（卡牌/道具/武将/副将/路障/倾向/消耗品）
import { DIFFICULTIES, PILL_ITEM_IDS, STORAGE_VERSION } from "../constants.js";
import { STARTER_DECKS } from "../data/decks.js";
import { ITEM_MAP } from "../data/items.js";
import { pickNextRealm } from "../data/realms.js";
import { SPIRIT_MAP } from "../data/spirits.js";
import { ALL_DEPUTIES, CAVALRY_DEPUTIES, DEPUTY_MAP } from "../data/deputy.js";
import { collectFloorDisplayedItemIds, getCardDisplayName, getCharInfo, getEligibleGeneralPool, getWeaponRange, isMountCard, isRareCard, isWeaponCard, isZhuluCard, makeDeckCard, pickMashuGeneral, pickOne, pickWeightedItem, randInt, rollCardChoices, rollCardTuple, rollProb, sampleUnique, uid } from "./helpers.js";
import { checkCardAndSetAchievements, recordItemCodex, recordRealmCodex, recordStat } from "./achievements.js";
import { generateFloorMap, revealAllFog, revealTreasuresAndRecruit, spawnNodeOnEmpty } from "./mapGen.js";
import { buildSpiritSnapshot } from "./spiritGrowth.js";
import { loadMeta, saveRun } from "./storage.js";

/** 创建新的单局存档（进入第 1 层迷雾地图） */
export function createNewRun({ difficulty = "easy", spiritId = "none", generalId, deckId = "balanced" }) {
	const diffCfg = DIFFICULTIES[difficulty] || DIFFICULTIES.easy;
	const spirit = SPIRIT_MAP[spiritId] || SPIRIT_MAP.none;
	const starter = STARTER_DECKS.find(d => d.id === deckId) || STARTER_DECKS[0];
	const spiritSnapshot = buildSpiritSnapshot(loadMeta(), spirit.id);
	const equipBonusSilver = spiritSnapshot.enabled ? spiritSnapshot.affixTotals?.start_silver || 0 : 0;

	const run = {
		version: STORAGE_VERSION,
		id: uid("run"),
		createdAt: Date.now(),
		phase: "map", // "map" | "battle" | "reward" | "victory" | "defeat"
		difficulty,
		maxFloors: diffCfg.floors,
		floor: 1,
		spiritId: spirit.id,
		spiritSnapshot,
		hp: diffCfg.initialHp,
		maxHp: diffCfg.initialHp,
		silver: diffCfg.initialSilver + (spirit.bonusSilver || 0) + equipBonusSilver,
		renyi: 0,
		canbao: 0,
		losses: 0,
		generals: [generalId],
		selectedGeneral: generalId,
		deputies: [], // { uid, id, name, usesLeft }
		selectedDeputyUid: null,
		deck: starter.cards.map(makeDeckCard),
		activeItem: null,
		jiuweihuActiveId: null, // 九尾狐本场模拟的主动道具 ID
		passives: [],
		consumables: {
			jianshe_zhandao: diffCfg.initialRoadClear, // 初始 3 个清路障消耗品
		},
		collectedItems: [], // 历史获得过的所有主被动道具 ID（套装计数永不减少）
		nextBattleBuffs: [], // 丹药/甘露/麻沸散/对敌计策等下一场战斗 Buff
		skipNextBattle: false,
		visitedRealms: [],
		currentRealmId: null,
		map: null,
		floorFlags: {}, // 每层重置标记（如卫温诸葛直的帆、商人/铁匠符）
		pendingPrompts: [], // 串行待处理弹窗（主动替换/三选一/删牌/复制牌/木牛流马等）
		pendingBattle: null,
		pendingReward: null,
		logs: [],
		stats: { battlesWon: 0, bossesDefeated: 0, roadblocks: 0, events: 0, forged: 0, silverSpent: 0 },
		adaptiveRewardBonusPct: 0, // 本局已触发的最高「将灵威压」结算资源加成百分比
	};

	enterFloor(run, 1, true);
	checkCardAndSetAchievements(run);
	saveRun(run);
	return run;
}

export function addLog(run, text) {
	run.logs.unshift(`[${run.floor}层] ${text}`);
	if (run.logs.length > 60) run.logs.length = 60;
}

export function pushPrompt(run, prompt) {
	run.pendingPrompts.push(prompt);
}

/** 进入指定层并生成新境域迷雾地图 */
export function enterFloor(run, floorNum, isFirst = false) {
	run.floor = floorNum;
	run.floorFlags = {};
	const realm = pickNextRealm(run);
	run.currentRealmId = realm.id;
	run.visitedRealms.push(realm.id);
	recordRealmCodex(realm.id);

	// 仁义/残暴满 100 触发特殊境后适度回落提示保留原值或仅记录已访问（visitedRealms 已防重复）
	const extraEvents = run.passives.includes("sanguo_yanyi") && !isFirst ? 1 : 0;
	run.map = generateFloorMap(run, realm, { extraEvents });
	addLog(run, `踏入第 ${floorNum} 层【${realm.name}·${realm.plaque}】`);

	// 被动【槽枥】：每次进入新的一层，获得一件随机的主动道具
	if (!isFirst && run.passives.includes("caoli")) {
		const act = pickWeightedItem(run, { type: "主动", excludeCurrentActive: true });
		if (act) {
			addLog(run, `【槽枥】触发，发现主动道具【${act.name}】`);
			grantItem(run, act.id, { fromPrompt: false, suppressGongsun: false });
		}
	}
	saveRun(run);
}

/** 变更碎银 */
export function changeSilver(run, delta, reason = "") {
	const actual = delta < 0 ? -Math.min(run.silver, -delta) : Math.round(delta);
	run.silver = Math.max(0, run.silver + actual);
	if (actual < 0) {
		run.stats.silverSpent += -actual;
		recordStat("silverSpent", -actual, false, run.difficulty);
	}
	if (reason && actual !== 0) {
		addLog(run, `${reason}：碎银 ${actual > 0 ? `+${actual}` : actual}`);
	}
	return actual;
}

/** 变更仁义/残暴值（联动【刘备的草鞋】） */
export function changeAlignment(run, { renyi = 0, canbao = 0 } = {}) {
	if (renyi) {
		const before = run.renyi;
		run.renyi = Math.max(0, Math.min(100, run.renyi + renyi));
		const gained = run.renyi - before;
		if (gained > 0 && run.passives.includes("liubei_caoxie")) {
			const bonus = gained * 5;
			changeSilver(run, bonus, "【刘备的草鞋】");
		}
	}
	if (canbao) {
		run.canbao = Math.max(0, Math.min(100, run.canbao + canbao));
	}
}

/** 回复/增加/扣除将灵体力（命数） */
export function healLife(run, amount = 1) {
	const before = run.hp;
	run.hp = Math.min(run.maxHp, run.hp + amount);
	return run.hp - before;
}

export function addMaxLife(run, amount = 1) {
	run.maxHp += amount;
	run.hp = Math.min(run.maxHp, run.hp + amount);
}

/** 扣减将灵体力（联动【曹冲的石头船】） */
export function loseLife(run, amount = 1, { allowStoneBoat = true } = {}) {
	run.hp = Math.max(0, run.hp - amount);
	if (allowStoneBoat && run.passives.includes("caochong_shitouchuan") && run.hp > 0) {
		const drawn = [makeDeckCard(rollCardTuple("standard")), makeDeckCard(rollCardTuple("standard")), makeDeckCard(rollCardTuple("standard")), makeDeckCard(rollCardTuple("standard"))];
		pushPrompt(run, {
			type: "stone_boat",
			title: "【曹冲的石头船】触发",
			desc: "选择点数之和 ≤ 13 的任意张牌加入私人牌堆。",
			cards: drawn,
		});
	}
}

/** 向私人牌堆添加卡牌（联动【朱雀羽扇】【铁蒺藜骨朵】【马术宝典】【卫温诸葛直的帆】） */
export function addCardToDeck(run, cardOrTuple, { source = "", silent = false } = {}) {
	const card = Array.isArray(cardOrTuple) ? makeDeckCard(cardOrTuple) : { ...cardOrTuple, uid: cardOrTuple.uid || uid("c") };

	// 【朱雀羽扇】：获得的【杀】全部变为【火杀】
	if (card.name === "sha" && run.passives.includes("zhuque_yushan_item")) {
		card.nature = "fire";
	}
	run.deck.push(card);

	if (isRareCard(card.name)) {
		recordStat("rareCardsGained", 1, true, run.difficulty);
	}
	if (!silent) {
		addLog(run, `${source ? `${source} ` : ""}获得卡牌【${getCardDisplayName(card)}】`);
	}

	// 【铁蒺藜骨朵】：每次获得武器牌后，获得攻击距离 × 50 碎银
	if (isWeaponCard(card.name) && run.passives.includes("tiejili_guduo")) {
		const gain = getWeaponRange(card.name) * 50;
		changeSilver(run, gain, `【铁蒺藜骨朵】(${getCardDisplayName(card)})`);
	}

	// 【马术宝典】：每次获得坐骑牌时，随机一位带「马术」技能的角色加入武将队伍
	if (isMountCard(card.name) && run.passives.includes("mashu_baodian")) {
		const gen = pickMashuGeneral(run.generals);
		if (gen) {
			addGeneral(run, gen, { source: "【马术宝典】", fromRecruit: false });
		}
	}

	// 【卫温诸葛直的帆】：每次获得逐鹿天下卡牌后，在地图生成一个事件房（每层限 1 次）
	if (isZhuluCard(card.name) && run.passives.includes("weiwenzhugezhi_fan") && !run.floorFlags.fanTriggered && run.map) {
		if (spawnNodeOnEmpty(run.map, "event")) {
			run.floorFlags.fanTriggered = true;
			addLog(run, "【卫温诸葛直的帆】触发：本层地图新增 1 个事件房！");
		}
	}

	checkCardAndSetAchievements(run);
	return card;
}

/** 从私人牌堆删除指定 uid 的卡牌 */
export function removeCardFromDeck(run, cardUid) {
	const idx = run.deck.findIndex(c => c.uid === cardUid);
	if (idx === -1) return null;
	const [removed] = run.deck.splice(idx, 1);
	return removed;
}

/** 招募主将入队（联动【史记】【出师表】【周妃的箜篌】【雄骑手册】） */
export function addGeneral(run, charId, { source = "", fromRecruit = true } = {}) {
	if (!charId || run.generals.includes(charId)) return false;
	run.generals.push(charId);
	const info = getCharInfo(charId);
	addLog(run, `${source ? `${source} ` : ""}武将【${info.name}】加入队伍`);
	recordStat("generalsRecruited", 1, true, run.difficulty);

	// 【史记】：每次有新武将加入队伍，立刻获得 50 碎银
	if (run.passives.includes("shiji")) {
		changeSilver(run, 50, "【史记】");
	}
	// 【出师表】：每次有新武将加入队伍，获得一张随机锦囊牌
	if (run.passives.includes("chushibiao")) {
		addCardToDeck(run, rollCardTuple("trick"), { source: "【出师表】" });
	}
	// 【周妃的箜篌】：从招募台或事件获得新武将时，可删除牌堆两张同点数的牌，然后获得一张该点数的牌
	if (fromRecruit && run.passives.includes("zhoufei_konghou")) {
		const counts = {};
		for (const c of run.deck) counts[c.number] = (counts[c.number] || 0) + 1;
		const pairs = Object.keys(counts)
			.map(Number)
			.filter(n => counts[n] >= 2);
		if (pairs.length) {
			pushPrompt(run, {
				type: "zhoufei_konghou",
				title: "【周妃的箜篌】触发",
				desc: "可选择删除私人牌堆中 2 张同点数的牌，换取 1 张该点数的随机卡牌。",
				numbers: pairs,
			});
		}
	}
	// 【雄骑手册】：每次招募武将后，从白马义从、虎豹骑、狼骑兵中随机获得一名副将
	if (fromRecruit && run.passives.includes("xiongqi_shouce")) {
		const cav = pickOne(CAVALRY_DEPUTIES);
		if (cav) addDeputy(run, cav.id, { source: "【雄骑手册】" });
	}
	return true;
}

/** 移除主将（至少保留 1 名） */
export function removeGeneral(run, charId) {
	if (run.generals.length <= 1) return false;
	const idx = run.generals.indexOf(charId);
	if (idx === -1) return false;
	run.generals.splice(idx, 1);
	if (run.selectedGeneral === charId) run.selectedGeneral = run.generals[0];
	return true;
}

/** 添加副将 */
export function addDeputy(run, deputyId, { uses = null, source = "" } = {}) {
	const def = DEPUTY_MAP[deputyId];
	if (!def) return null;
	const inst = {
		uid: uid("dep"),
		id: def.id,
		name: def.name,
		usesLeft: uses ?? def.uses ?? 3,
	};
	run.deputies.push(inst);
	if (!run.selectedDeputyUid) run.selectedDeputyUid = inst.uid;
	addLog(run, `${source ? `${source} ` : ""}副将【${def.name}】加入（可出战 ${inst.usesLeft} 次）`);
	return inst;
}

/** 发放道具（自动分流主动/被动/消耗；联动套装永久计数 & 【公孙渊的珠宝】） */
export function grantItem(run, itemId, { source = "", forceReplaceActive = false, suppressGongsun = false } = {}) {
	const item = ITEM_MAP[itemId];
	if (!item) return { ok: false, reason: "未知道具" };

	recordItemCodex(itemId, run.difficulty);

	if (item.type === "消耗") {
		run.consumables[itemId] = (run.consumables[itemId] || 0) + 1;
		addLog(run, `${source ? `${source} ` : ""}获得消耗品【${item.name}】`);
	} else if (item.type === "被动") {
		if (run.passives.includes(itemId)) {
			// 同种被动仅限一件，重复转为碎银补偿
			const comp = Math.round(item.price * 0.5);
			changeSilver(run, comp, `重复被动【${item.name}】折算`);
			return { ok: true, converted: true };
		}
		run.passives.push(itemId);
		if (!run.collectedItems.includes(itemId)) run.collectedItems.push(itemId);
		addLog(run, `${source ? `${source} ` : ""}获得被动宝物【${item.name}】`);
	} else if (item.type === "主动") {
		if (!run.collectedItems.includes(itemId)) run.collectedItems.push(itemId);
		if (!run.activeItem || forceReplaceActive) {
			run.activeItem = itemId;
			if (itemId === "jiuweihu") rollJiuweihu(run);
			addLog(run, `${source ? `${source} ` : ""}装备主动宝物【${item.name}】`);
		} else if (run.activeItem === itemId) {
			const comp = Math.round(item.price * 0.5);
			changeSilver(run, comp, `重复主动【${item.name}】折算`);
		} else {
			// 已有其他主动道具，弹出替换选择（无论是否替换均已计入 collectedItems 套装收集）
			pushPrompt(run, {
				type: "replace_active",
				title: "替换主动宝物",
				newItemId: itemId,
				oldItemId: run.activeItem,
				desc: `主动宝物仅能装备 1 件。注意：替换后原宝物仍计入套装收集进度！`,
			});
			addLog(run, `${source ? `${source} ` : ""}发现主动宝物【${item.name}】（已计入套装）`);
		}
	}

	// 【公孙渊的珠宝】：每次获得道具后，从三张逐鹿天下牌中选一张加入牌堆
	if (!suppressGongsun && itemId !== "gongsunyuan_zhubao" && item.type !== "消耗" && run.passives.includes("gongsunyuan_zhubao")) {
		pushPrompt(run, {
			type: "card_choice",
			title: "【公孙渊的珠宝】触发",
			desc: "从三张逐鹿天下扩展包卡牌中选择加入私人牌堆。",
			cards: rollCardChoices("zhulu", 3),
			maxPick: run.passives.includes("zhouyu_toukui") ? 2 : 1,
		});
	}

	checkCardAndSetAchievements(run);
	saveRun(run);
	return { ok: true };
}

/** 刷新【九尾狐】随机模拟的其他主动道具（严格排除自身与上一次幻化目标，全主动池等权/加权轮换） */
export function rollJiuweihu(run) {
	const skip = new Set(["jiuweihu"]);
	if (run.jiuweihuActiveId) skip.add(run.jiuweihuActiveId);
	const act = pickWeightedItem(run, { type: "主动", excludeCurrentActive: false, excludeCollected: false, excludeIds: skip }) || pickWeightedItem(run, { type: "主动", excludeCurrentActive: false, excludeCollected: false, excludeIds: ["jiuweihu"] });
	run.jiuweihuActiveId = act?.id || "tianlang";
}

/** 清除路障时的被动联动（【吕凯的司南】【吕蒙的白衣】） */
export function onRoadblockCleared(run, count = 1) {
	run.stats.roadblocks += count;
	recordStat("roadblocksCleared", count, true, run.difficulty);
	for (let i = 0; i < count; i++) {
		if (run.passives.includes("lvkai_sinan")) {
			addCardToDeck(run, rollCardTuple("zhulu"), { source: "【吕凯的司南】" });
		}
		if (run.passives.includes("lvmeng_baiyi")) {
			pushPrompt(run, {
				type: "card_choice",
				title: "【吕蒙的白衣】触发",
				desc: "路障已清除，从三张锦囊牌中选择加入私人牌堆。",
				cards: rollCardChoices("trick", 3),
				maxPick: run.passives.includes("zhouyu_toukui") ? 2 : 1,
			});
		}
	}
}

/** 发放随机丹药（单次多枚时尽量互不重复） */
export function grantRandomPill(run, count = 1, source = "") {
	const got = [];
	const used = new Set();
	for (let i = 0; i < count; i++) {
		const candPool = PILL_ITEM_IDS.filter(id => !used.has(id));
		const id = pickOne(candPool.length ? candPool : PILL_ITEM_IDS);
		if (id) {
			used.add(id);
			grantItem(run, id, { source, suppressGongsun: true });
			got.push(ITEM_MAP[id]);
		}
	}
	return got;
}

/** 消耗 1 个指定消耗品 */
export function consumeOne(run, itemId) {
	const qty = run.consumables[itemId] || 0;
	if (qty <= 0) return false;
	if (qty === 1) delete run.consumables[itemId];
	else run.consumables[itemId] = qty - 1;
	return true;
}

/**
 * 使用任意 40 件消耗品之一
 * 返回 { ok, msg, triggerBattle?, needUi? }
 */
export function useConsumable(run, itemId) {
	const qty = run.consumables[itemId] || 0;
	if (qty <= 0) return { ok: false, msg: "数量不足" };
	const item = ITEM_MAP[itemId];
	if (!item) return { ok: false, msg: "未知道具" };

	// 战前丹药/Buff 类（直接添加到 nextBattleBuffs）
	const buffIds = new Set(["ganlu", "gaochundu_hanshisan", "gaochundu_wushisan", "jinglian_jiudingdan", "jinglian_taiqingdan", "jinglian_yuyedan", "guojia_zhikeyao", "mafeisan", "putong_hanshisan", "putong_jiudingdan", "putong_taiqingdan", "putong_wushisan", "putong_yuyedan", "qingmeijiu"]);
	if (buffIds.has(itemId)) {
		if (run.nextBattleBuffs.includes(itemId)) {
			return { ok: false, msg: `下一场战斗已附加【${item.name}】效果，请勿重复使用` };
		}
		consumeOne(run, itemId);
		run.nextBattleBuffs.push(itemId);
		addLog(run, `使用【${item.name}】，将在下一场战斗生效`);
		saveRun(run);
		return { ok: true, msg: `已服用【${item.name}】，下一场战斗生效！` };
	}

	switch (itemId) {
		case "shuzhong_ditu": {
			consumeOne(run, itemId);
			revealAllFog(run.map);
			addLog(run, "使用【蜀中地图】，本层所有迷雾已清除！");
			saveRun(run);
			return { ok: true, msg: "本层迷雾已全部驱散！" };
		}
		case "guanlu_luopan": {
			consumeOne(run, itemId);
			const n = revealTreasuresAndRecruit(run.map);
			addLog(run, `使用【管辂的罗盘】，显露了 ${n} 处宝物台/招募台`);
			saveRun(run);
			return { ok: true, msg: n ? `已显露本层 ${n} 处宝物台/招募台位置！` : "本层宝物台与招募台已全部显露。" };
		}
		case "wangong_zhandao": {
			let cleared = 0;
			for (const row of run.map.grid) {
				for (const cell of row) {
					if (cell.type === "roadblock") {
						cell.type = "empty";
						cell.cleared = true;
						cleared++;
					}
				}
			}
			consumeOne(run, itemId);
			if (cleared > 0) onRoadblockCleared(run, cleared);
			addLog(run, `使用【完工的栈道】，清除了本层全部 ${cleared} 处路障！`);
			saveRun(run);
			return { ok: true, msg: `已清除本层全部 ${cleared} 处路障！` };
		}
		case "jianshe_zhandao": {
			return { ok: false, msg: "请在地图上直接点击相邻的【路障】格子使用【建设的栈道】清除。" };
		}
		case "shangrenfu": {
			const nodeType = Math.random() < 0.5 ? "item_shop" : "card_shop";
			if (!spawnNodeOnEmpty(run.map, nodeType)) return { ok: false, msg: "本层没有多余空格可召唤商人" };
			consumeOne(run, itemId);
			const label = nodeType === "item_shop" ? "宝物商人" : "卡牌商人";
			addLog(run, `使用【商人符】，召唤了【${label}】！`);
			saveRun(run);
			return { ok: true, msg: `已在地图空格召唤【${label}】！` };
		}
		case "tiejiangfu": {
			if (!spawnNodeOnEmpty(run.map, "blacksmith")) return { ok: false, msg: "本层没有多余空格可召唤铁匠" };
			consumeOne(run, itemId);
			addLog(run, "使用【铁匠符】，召唤了【铁匠铺】！");
			saveRun(run);
			return { ok: true, msg: "已在地图空格召唤【铁匠铺】！" };
		}
		case "tianshifu": {
			if (!spawnNodeOnEmpty(run.map, "event")) return { ok: false, msg: "本层没有多余空格可生成事件" };
			consumeOne(run, itemId);
			addLog(run, "使用【天师符】，生成了 1 个【随机事件】！");
			saveRun(run);
			return { ok: true, msg: "已在地图空格生成 1 个【随机事件】！" };
		}
		case "putong_yaocai": {
			if (run.hp >= run.maxHp) return { ok: false, msg: "将灵体力已满，无需使用" };
			consumeOne(run, itemId);
			healLife(run, 1);
			addLog(run, "使用【普通药材】，回复 1 点将灵体力");
			saveRun(run);
			return { ok: true, msg: "回复 1 点将灵体力！" };
		}
		case "tiancaidibao": {
			consumeOne(run, itemId);
			addMaxLife(run, 1);
			addLog(run, `使用【天材地宝】，将灵体力上限提升至 ${run.maxHp} 并回复 1 点`);
			saveRun(run);
			return { ok: true, msg: `将灵体力上限 +1（当前 ${run.hp}/${run.maxHp}）！` };
		}
		case "duidi_jice": {
			if (run.skipNextBattle) return { ok: false, msg: "已激活【对敌计策】，可跳过下一场非首领战斗" };
			consumeOne(run, itemId);
			run.skipNextBattle = true;
			addLog(run, "使用【对敌计策】，可直接跳过下一场普通/精英战斗");
			saveRun(run);
			return { ok: true, msg: "已部署【对敌计策】，进入下一场战斗时可选择直接跳过！" };
		}
		case "chunyuqiong_jiuhu": {
			consumeOne(run, itemId);
			const suit = pickOne(["spade", "club", "diamond"]);
			addCardToDeck(run, [suit, pickOne([3, 9]), "jiu"], { source: "【淳于琼的酒壶】" });
			saveRun(run);
			return { ok: true, msg: "已将一张【酒】加入私人牌堆！" };
		}
		case "longzhongdui": {
			consumeOne(run, itemId);
			const c = addCardToDeck(run, rollCardTuple("zhulu"), { source: "【隆中对】" });
			saveRun(run);
			return { ok: true, msg: `获得逐鹿天下卡牌【${getCardDisplayName(c)}】！` };
		}
		case "zhengzhaoling": {
			consumeOne(run, itemId);
			const dep = pickOne(ALL_DEPUTIES);
			addDeputy(run, dep.id, { uses: 3, source: "【征召令】" });
			saveRun(run);
			return { ok: true, msg: `征召副将【${dep.name}】（可出战 3 次）！` };
		}
		case "hufu": {
			consumeOne(run, itemId);
			const list = sampleUnique(ALL_DEPUTIES, 3);
			pushPrompt(run, { type: "deputy_choice", title: "【虎符】点将", desc: "从三名随机副将中挑选一名加入队伍。", deputies: list });
			saveRun(run);
			return { ok: true, msg: "请选择副将" };
		}
		case "junzheng_kabao": {
			consumeOne(run, itemId);
			pushPrompt(run, {
				type: "card_choice",
				title: "开启【军争卡包】",
				desc: "从三张军争卡牌中挑选加入私人牌堆。",
				cards: rollCardChoices("extra", 3),
				maxPick: run.passives.includes("zhouyu_toukui") ? 2 : 1,
			});
			saveRun(run);
			return { ok: true, msg: "请选择卡牌" };
		}
		case "longban_sgs": {
			consumeOne(run, itemId);
			pushPrompt(run, {
				type: "card_choice",
				title: "开启【龙版三国杀】",
				desc: "从三张标准包卡牌中挑选加入私人牌堆。",
				cards: rollCardChoices("standard", 3),
				maxPick: run.passives.includes("zhouyu_toukui") ? 2 : 1,
			});
			saveRun(run);
			return { ok: true, msg: "请选择卡牌" };
		}
		case "shier_qice": {
			consumeOne(run, itemId);
			pushPrompt(run, {
				type: "card_choice",
				title: "研读【十二奇策】",
				desc: "从三张锦囊牌中挑选加入私人牌堆。",
				cards: rollCardChoices("trick", 3),
				maxPick: run.passives.includes("zhouyu_toukui") ? 2 : 1,
			});
			saveRun(run);
			return { ok: true, msg: "请选择锦囊牌" };
		}
		case "yuxi": {
			if (!run.deck.length) return { ok: false, msg: "私人牌堆为空" };
			pushPrompt(run, { type: "copy_card", consumeItem: itemId, title: "【玉玺】拓印", desc: "选择私人牌堆中一张卡牌，复制一张完全相同的卡牌加入牌堆。" });
			saveRun(run);
			return { ok: true, msg: "请选择要复制的卡牌" };
		}
		case "liuqi_tizi": {
			const hasTrick = run.deck.some(c => ["trick", "delay"].includes(getCardTypeSafe(c.name)));
			if (!hasTrick) return { ok: false, msg: "私人牌堆中没有锦囊牌" };
			pushPrompt(run, { type: "liuqi_tizi", consumeItem: itemId, title: "【刘琦的梯子】", desc: "删除私人牌堆中 1 张锦囊牌，随机获得 1 件主/被动道具。" });
			saveRun(run);
			return { ok: true, msg: "请选择要删除的锦囊牌" };
		}
		case "dengai_hongxin": {
			const hearts = run.deck.filter(c => c.suit === "heart");
			if (!hearts.length) return { ok: false, msg: "私人牌堆中没有红桃卡牌" };
			pushPrompt(run, { type: "dengai_hongxin", consumeItem: itemId, title: "【邓艾的红心】", desc: "删除私人牌堆中 1–3 张红桃卡牌，获得 1 张随机【顺手牵羊】。" });
			saveRun(run);
			return { ok: true, msg: "请选择红桃卡牌" };
		}
		case "sunce_hongjin": {
			const reds = run.deck.filter(c => c.suit === "heart" || c.suit === "diamond");
			if (reds.length < 2) return { ok: false, msg: "私人牌堆中红色卡牌不足 2 张" };
			pushPrompt(run, { type: "sunce_hongjin", consumeItem: itemId, title: "【孙策的红巾】", desc: "删除 2 张红色卡牌，换取 1 张随机【决斗】。" });
			saveRun(run);
			return { ok: true, msg: "请选择 2 张红色卡牌" };
		}
		case "gaoshun_mianju": {
			const jius = run.deck.filter(c => c.name === "jiu");
			if (!jius.length) return { ok: false, msg: "私人牌堆中没有【酒】" };
			pushPrompt(run, { type: "gaoshun_mianju", consumeItem: itemId, title: "【高顺的面具】", desc: "将任意张【酒】替换为等量随机【杀】。" });
			saveRun(run);
			return { ok: true, msg: "请选择要替换的【酒】" };
		}
		case "fanyufeng_jiubei": {
			const jiu = run.deck.find(c => c.name === "jiu");
			if (!jiu) return { ok: false, msg: "私人牌堆中没有【酒】" };
			consumeOne(run, itemId);
			removeCardFromDeck(run, jiu.uid);
			const males = sampleUnique(getEligibleGeneralPool({ owned: run.generals, filter: (_id, info) => info.sex === "male" }), 3);
			pushPrompt(run, { type: "general_choice", title: "【樊玉凤的酒杯】", desc: "已消耗 1 张【酒】，从三名男性武将中选择一名加入队伍。", generals: males });
			saveRun(run);
			return { ok: true, msg: "请选择男性武将" };
		}
		case "lisu_jinzhu": {
			if (run.generals.length <= 1) return { ok: false, msg: "队伍至少需保留 1 名主将" };
			pushPrompt(run, { type: "remove_general", consumeItem: itemId, rewardSilver: [200, 300], title: "【李肃的金珠】", desc: "删除队伍中 1 名武将，获得 200–300 碎银。" });
			saveRun(run);
			return { ok: true, msg: "请选择要删除的武将" };
		}
		case "jiashuxin": {
			if (run.generals.length <= 1) return { ok: false, msg: "队伍至少需保留 1 名主将" };
			pushPrompt(run, { type: "remove_general", consumeItem: itemId, rewardSilver: null, title: "【假书信】", desc: "删除队伍中任意 1 名武将。" });
			saveRun(run);
			return { ok: true, msg: "请选择要删除的武将" };
		}
		case "huarongdao": {
			consumeOne(run, itemId);
			addLog(run, "使用【华容道】，遭遇 4 血五虎将挑战！");
			saveRun(run);
			return {
				ok: true,
				msg: "进入【华容战】！",
				triggerBattle: {
					kind: "huarong",
					label: "华容战·五虎上将",
					desc: "彩蛋挑战：固定 4 血五虎上将（关羽、张飞、赵云、马超、黄忠）各披历史神兵坐骑并携【五虎】羁绊！胜利固定奖励 2 枚随机丹药 + 额外「五虎军械」装备三选一！",
					rewardPills: 2,
					rewardSilver: 80,
				},
			};
		}
		default:
			return { ok: false, msg: `暂未处理的消耗品：${item.name}` };
	}
}

function getCardTypeSafe(name) {
	if (["guohe", "shunshou", "wuzhong", "juedou", "nanman", "wanjian", "taoyuan", "wugu", "jiedao", "wuxie", "huogong", "tiesuo", "lebu", "bingliang", "shandian", "caochuan", "kaihua", "jiejia", "zhulu_card", "shuiyanqijunx", "luojing"].includes(name)) {
		return "trick";
	}
	return "other";
}

/** 战后被动/套装统一结算（返回奖励结构体） */
export function buildBattleReward(run, battle) {
	const diffCfg = DIFFICULTIES[run.difficulty] || DIFFICULTIES.easy;
	const isBoss = battle.kind === "boss";
	const isElite = battle.kind === "elite" || battle.kind === "rob";
	const isRecruit = battle.kind === "recruit";
	const isHuarong = battle.kind === "huarong";

	let baseSilver = battle.rewardSilver || 0;
	if (!baseSilver) {
		if (isBoss) baseSilver = randInt(...diffCfg.silverBoss);
		else if (isElite) baseSilver = randInt(...diffCfg.silverElite);
		else baseSilver = randInt(...diffCfg.silverMinion);
	}

	const notes = [];
	changeSilver(run, baseSilver, "战斗胜利");
	notes.push(`碎银 +${baseSilver}`);

	// 【何进的屠刀】：击败敌人随机 +10~30 碎银
	if (run.passives.includes("hejin_tudao")) {
		const b = randInt(10, 30);
		changeSilver(run, b, "【何进的屠刀】");
		notes.push(`【何进的屠刀】碎银 +${b}`);
	}
	// 【聚宝盆】：每次战斗后增加当前碎银 × 6%
	if (run.passives.includes("jubaopen")) {
		const b = Math.max(1, Math.floor(run.silver * 0.06));
		changeSilver(run, b, "【聚宝盆】");
		notes.push(`【聚宝盆】碎银 +${b}`);
	}
	// 【华佗的药箱】：25%（受乐舞加成）得随机丹药
	if (run.passives.includes("huatuo_yaoxiang") && rollProb(run, 25)) {
		const [pill] = grantRandomPill(run, 1, "【华佗的药箱】");
		if (pill) notes.push(`【华佗的药箱】获【${pill.name}】`);
	}
	// 【诸葛连弩（被动）】：50% 牌堆加入随机【杀】
	if (run.passives.includes("zhuge_liannu_item") && rollProb(run, 50)) {
		const suit = pickOne(["spade", "heart", "club", "diamond"]);
		const c = addCardToDeck(run, [suit, randInt(2, 13), "sha"], { source: "【诸葛连弩】" });
		notes.push(`【诸葛连弩】获【${getCardDisplayName(c)}】`);
	}
	// 桃园 2：50% 获得【桃园结义】
	if (hasSetTierSafe(run, "taoyuan", 2) && rollProb(run, 50)) {
		addCardToDeck(run, ["heart", 1, "taoyuan"], { source: "【桃园套2】" });
		notes.push("【桃园套2】获【桃园结义】");
	}
	// 南蛮 2：50% 获得【南蛮入侵】
	if (hasSetTierSafe(run, "nanman", 2) && rollProb(run, 50)) {
		addCardToDeck(run, ["spade", pickOne([7, 13]), "nanman"], { source: "【南蛮套2】" });
		notes.push("【南蛮套2】获【南蛮入侵】");
	}
	// 【九尾狐】：每次战斗后随机切换模拟的主动道具
	if (run.activeItem === "jiuweihu") {
		rollJiuweihu(run);
		const sim = ITEM_MAP[run.jiuweihuActiveId];
		if (sim) notes.push(`【九尾狐】幻化为【${sim.name}】`);
	}

	// 华容道固定奖励 2 丹药
	if (isHuarong) {
		const pills = grantRandomPill(run, battle.rewardPills || 2, "【华容战】");
		notes.push(`【华容战】奖励丹药：${pills.map(p => `【${p.name}】`).join("、")}`);
	}

	// 武力降伏直接招将
	if (isRecruit && battle.recruitCharId) {
		addGeneral(run, battle.recruitCharId, { source: "武力降伏", fromRecruit: true });
		notes.push(`成功降伏武将【${getCharInfo(battle.recruitCharId).name}】`);
	}

	// 挑战商人/铁匠专属劫掠彩蛋掉落（风险与收益匹配）
	let extraRobGroup = null;
	if (battle.kind === "rob") {
		recordStat("npcRobbed", 1, true, run.difficulty);
		changeAlignment(run, { canbao: 10 });
		notes.push("劫掠商铺：残暴 +10");
		const cell = battle.r != null && battle.c != null ? run.map?.grid?.[battle.r]?.[battle.c] : null;
		if (battle.npcType === "blacksmith") {
			const pyCard = addCardToDeck(run, rollCardTuple("puyuan"), { source: "击败·隐世铁匠" });
			notes.push(`【铁匠彩蛋】缴获蒲元神兵【${getCardDisplayName(pyCard)}】！`);
			extraRobGroup = { kind: "card", title: "【隐世铁匠私藏】装备三选一", cards: rollCardChoices("equip", 3), picksLeft: run.passives.includes("zhouyu_toukui") ? 2 : 1 };
		} else if (battle.npcType === "card_shop") {
			const highUnsold = (cell?.data?.high || []).filter(s => s && !s.sold && s.card);
			const lowUnsold = (cell?.data?.low || []).filter(s => s && !s.sold && s.card);
			const pickPool = highUnsold.length ? highUnsold : lowUnsold;
			if (pickPool.length) {
				const slot = pickOne(pickPool);
				slot.sold = true;
				const lootCard = addCardToDeck(run, [slot.card.suit || "spade", slot.card.number || 7, slot.card.name, slot.card.nature || ""], { source: "击败·卡牌商人" });
				notes.push(`【货架缴获】白嫖本店未售卡牌【${getCardDisplayName(lootCard)}】！`);
			} else {
				changeSilver(run, 100, "卡牌商空架折现");
				notes.push("【货架缴获】本店已买空，额外搜出碎银 +100！");
			}
			extraRobGroup = { kind: "card", title: "【黑市牌阁】高级卡牌三选一", cards: rollCardChoices("rare", 3), picksLeft: run.passives.includes("zhouyu_toukui") ? 2 : 1 };
		} else if (battle.npcType === "item_shop") {
			const dropped = Math.min(6, Math.max(0, Number(battle._goldDropped) || 0));
			if (dropped > 0) {
				const goldBonus = dropped * 25;
				changeSilver(run, goldBonus, "【散财】击落金印赏金");
				notes.push(`【散财赏金】战斗中击落 ${dropped} 枚「金」印，额外碎银 +${goldBonus}！`);
			}
			const unsoldItems = [...(cell?.data?.high || []), ...(cell?.data?.low || [])].filter(s => s && !s.sold && s.kind !== "deputy" && s.itemId && ITEM_MAP[s.itemId]);
			if (unsoldItems.length) {
				const slot = pickOne(unsoldItems);
				slot.sold = true;
				const it = ITEM_MAP[slot.itemId];
				grantItem(run, it.id, { source: "击败·宝物商人" });
				notes.push(`【秘宝缴获】白嫖本店未售宝物【${it.name}】！`);
			} else {
				changeSilver(run, 120, "宝物商空架折现");
				notes.push("【秘宝缴获】本店宝物已售罄，额外搜出碎银 +120！");
			}
		}
	}
	if (battle.eventBattleKind === "bandit") {
		const gift = pickWeightedItem(run, { type: "消耗" });
		if (gift) {
			grantItem(run, gift.id, { source: "护商谢礼" });
			notes.push(`【商队谢礼】获赠消耗品【${gift.name}】`);
		}
	}

	// 【孔明灯】：击败首领后，删 4 张不同花色的牌，随机得 1 件被动道具
	if (isBoss && run.passives.includes("kongmingdeng")) {
		const suits = ["spade", "heart", "club", "diamond"];
		const bySuit = suits.map(s => run.deck.find(c => c.suit === s));
		if (bySuit.every(Boolean)) {
			for (const c of bySuit) removeCardFromDeck(run, c.uid);
			const pas = pickWeightedItem(run, { type: "被动" });
			if (pas) {
				grantItem(run, pas.id, { source: "【孔明灯】" });
				notes.push(`【孔明灯】精简 4 张异花色牌，获被动【${pas.name}】`);
			}
		} else {
			notes.push("【孔明灯】牌堆不足四种花色，未触发");
		}
	}

	// 额外三选一队列（主奖励与【发明套6】共享 rewardSeenIds，跨组严格绝不重复）
	const maxCardPick = run.passives.includes("zhouyu_toukui") ? 2 : 1;
	const rewardSeenIds = new Set();
	const floorSoftIds = collectFloorDisplayedItemIds(run);
	const reward = {
		battleLabel: battle.label || "战斗胜利",
		isBoss,
		notes,
		cardChoices: isBoss ? rollCardChoices("rare", 3) : rollCardChoices("all", 3),
		cardPicksLeft: maxCardPick,
		itemChoices: isBoss || isElite || battle.rewardItem ? pickRewardItems(run, isBoss, rewardSeenIds, floorSoftIds) : [],
		itemPicked: false,
		extraGroups: [],
	};

	if (extraRobGroup) reward.extraGroups.push(extraRobGroup);
	if (isHuarong) {
		reward.extraGroups.push({ kind: "card", title: "【华容战·五虎军械】装备三选一", cards: rollCardChoices("equip", 3), picksLeft: maxCardPick });
	}
	if (battle.eventBattleKind === "arena") {
		reward.extraGroups.push({ kind: "card", title: "【演武夺彩】逐鹿卡牌三选一", cards: rollCardChoices("zhulu", 3), picksLeft: maxCardPick });
	}

	// 发明 4：战后装备三选一
	if (hasSetTierSafe(run, "faming", 4)) {
		reward.extraGroups.push({ kind: "card", title: "【发明套4】装备三选一", cards: rollCardChoices("equip", 3), picksLeft: maxCardPick });
	}
	// 发明 6：战后道具三选一（与主道具三选一共享排重集合）
	if (hasSetTierSafe(run, "faming", 6)) {
		const famingItems = pickRewardItems(run, false, rewardSeenIds, floorSoftIds);
		if (famingItems.length) {
			reward.extraGroups.push({ kind: "item", title: "【发明套6】道具三选一", items: famingItems, picked: false });
		}
	}
	// 逐鹿 3：战后逐鹿牌三选一
	if (hasSetTierSafe(run, "zhulu", 3)) {
		reward.extraGroups.push({ kind: "card", title: "【逐鹿套3】逐鹿牌三选一", cards: rollCardChoices("zhulu", 3), picksLeft: maxCardPick });
	}
	// 【坐骑卡包】：击败首领坐骑三选一
	if (isBoss && run.passives.includes("zuoji_kabao")) {
		reward.extraGroups.push({ kind: "card", title: "【坐骑卡包】坐骑三选一", cards: rollCardChoices("mount", 3), picksLeft: maxCardPick });
	}
	// 【马踏飞燕】：击败首领可删 1 张坐骑牌换随机道具
	if (isBoss && run.passives.includes("mata_feiyan") && run.deck.some(c => isMountCard(c.name))) {
		pushPrompt(run, { type: "mata_feiyan", title: "【马踏飞燕】触发", desc: "可删除私人牌堆中 1 张坐骑牌，随机获得 1 件主/被动宝物。" });
	}

	return reward;
}

function hasSetTierSafe(run, setId, count) {
	const collected = new Set(run.collectedItems || []);
	const red = run.passives.includes("dabing") ? 1 : 0;
	let c = 0;
	for (const id of collected) {
		if (ITEM_MAP[id]?.set === setId) c++;
	}
	return c >= Math.max(1, count - red);
}

function pickRewardItems(run, highTier, sharedSeen = new Set(), softIds = null) {
	const res = [];
	for (let i = 0; i < 3; i++) {
		const primary = Math.random() < 0.25 ? "主动" : "被动";
		const alt = primary === "主动" ? "被动" : "主动";
		const it = pickWeightedItem(run, { type: primary, highTier, excludeIds: sharedSeen, softExcludeIds: softIds }) || pickWeightedItem(run, { type: alt, highTier, excludeIds: sharedSeen, softExcludeIds: softIds });
		if (!it) break;
		sharedSeen.add(it.id);
		res.push(it.id);
	}
	return res;
}
