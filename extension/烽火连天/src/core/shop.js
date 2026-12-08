// 五大固定建筑业务逻辑：铁匠铺、卡牌商人、宝物商人、招募台（财力/降伏/名士游说）、宝物台
import { calcPrice, NODE_TYPES } from "../constants.js";
import { ALL_DEPUTIES, DEPUTY_MAP } from "../data/deputy.js";
import { ITEM_MAP } from "../data/items.js";
import { collectFloorDisplayedItemIds, getCardDisplayName, getCharInfo, getEligibleGeneralPool, isEquipCard, isRareCard, makeDeckCard, pickOne, pickWeightedItem, rollCardTuple, rollUniqueCardTuple, sampleUnique } from "./helpers.js";
import { addCardToDeck, addDeputy, addGeneral, addLog, changeSilver, grantItem, pushPrompt, removeCardFromDeck } from "./runState.js";
import { recordStat } from "./achievements.js";
import { addPickToken, consumePickToken } from "./spiritGrowth.js";
import { loadMeta, saveRun } from "./storage.js";

/** 当前仍在前端交互中（逛店或挑战商人的战前备战中）的商人格集合，刷新页面后自动清空用于防 SL */
const activeShopCells = new WeakSet();

export function isShopNodeType(type) {
	return type === NODE_TYPES.CARD_SHOP || type === NODE_TYPES.ITEM_SHOP || type === NODE_TYPES.BLACKSMITH;
}

function getShopLabel(type) {
	if (type === NODE_TYPES.CARD_SHOP) return "卡牌商人";
	if (type === NODE_TYPES.ITEM_SHOP) return "宝物商人";
	if (type === NODE_TYPES.BLACKSMITH) return "隐世铁匠";
	return "行商";
}

export function isShopCellActive(cell) {
	return Boolean(cell && activeShopCells.has(cell));
}

/** 正式开战进入牌局时释放前端商铺交互占位（战斗结束后由 finishBattle / cleanupDepartedShops 接管） */
export function releaseActiveShopCell(cell) {
	if (cell) activeShopCells.delete(cell);
}

/** 标记商人已被遭遇：立即置 cleared 落盘，防止通过刷新页面或走回头路重复购买 */
export function markShopEncountered(run, cell) {
	if (!cell || !isShopNodeType(cell.type)) return;
	cell.data = cell.data || {};
	cell.data.encountered = true;
	cell.data.departed = false;
	cell.cleared = true;
	activeShopCells.add(cell);
	saveRun(run);
}

/**
 * 商人收摊离去（Roguelike 一次性规则）
 * - keepStockForBattle = true：玩家选择挑战商人，保留货架供战斗【货架】与战后白嫖结算，但保持 cleared 不可回头购买
 * - keepStockForBattle = false：玩家离开商铺或放弃挑战，商人彻底从地图消失为空地
 */
export function departShop(run, cell, { keepStockForBattle = false, silent = false } = {}) {
	if (!cell) return false;
	if (!isShopNodeType(cell.type)) {
		activeShopCells.delete(cell);
		return false;
	}
	const label = getShopLabel(cell.type);
	cell.cleared = true;
	if (keepStockForBattle) {
		cell.data = cell.data || {};
		cell.data.encountered = true;
		cell.data.departed = true;
		cell.data.robbing = true;
		activeShopCells.add(cell);
		saveRun(run);
		return true;
	}
	const alreadyLogged = Boolean(cell.data?.departLogged);
	activeShopCells.delete(cell);
	cell.type = NODE_TYPES.EMPTY;
	cell.data = null;
	if (!silent && !alreadyLogged) {
		addLog(run, `${label}已收摊离去`);
	}
	saveRun(run);
	return true;
}

/** 清理已遭遇但未打劫的残留商人格（如逛店/备战中途刷新或挑战商人失败后，彻底从地图消失为空地） */
export function cleanupDepartedShops(run) {
	const grid = run?.map?.grid;
	if (!Array.isArray(grid)) return 0;
	let cleaned = 0;
	for (const row of grid) {
		if (!Array.isArray(row)) continue;
		for (const cell of row) {
			if (!cell || !isShopNodeType(cell.type)) continue;
			if (!cell.cleared) continue;
			if (activeShopCells.has(cell)) continue;
			// 劫掠胜利的商人格保留已探记录；其余已遭遇/已离去的商人彻底消失为空地
			if (cell.data?.robbed) continue;
			cell.type = NODE_TYPES.EMPTY;
			cell.data = null;
			cell.cleared = true;
			cleaned++;
		}
	}
	if (cleaned > 0) saveRun(run);
	return cleaned;
}

/** 计算过门不入直接离开行商/铁匠时可获得的碎银奖励（随层数递增，进店后不可再领） */
export function calcShopLeaveReward(run, cell) {
	const floor = Math.max(1, Number(run?.floor) || 1);
	if (cell?.type === NODE_TYPES.ITEM_SHOP) {
		return 55 + (floor - 1) * 10;
	}
	if (cell?.type === NODE_TYPES.BLACKSMITH) {
		return 50 + (floor - 1) * 8;
	}
	return 45 + (floor - 1) * 8;
}

/** 幂等触发“遭遇商人/铁匠”类被动道具（无论进店或直接离开，每名行商至多触发一次） */
export function triggerShopEncounterPassives(run, cell) {
	if (!cell || !isShopNodeType(cell.type)) return;
	cell.data = cell.data || {};
	if (cell.data.encounterPassiveDone) return;
	cell.data.encounterPassiveDone = true;
	if (cell.type === NODE_TYPES.CARD_SHOP) {
		// 被动【祝融令】：每次遭遇卡牌商人后，牌堆加入一张【南蛮入侵】
		if (run.passives.includes("zhurong_ling")) {
			addCardToDeck(run, ["spade", 13, "nanman"], { source: "【祝融令】" });
		}
	} else if (cell.type === NODE_TYPES.ITEM_SHOP) {
		// 被动【木牛流马】：每次遭遇宝物商人后，可将身上一件被动道具变成随机另一件
		if (run.passives.includes("muniuliuma_item") && run.passives.length >= 2) {
			pushPrompt(run, {
				type: "swap_passive",
				title: "【木牛流马】触发",
				desc: "你可以选择将 1 件已持有被动宝物重铸为另一件随机被动宝物（原宝物仍计入套装收集）。",
			});
		}
	} else if (cell.type === NODE_TYPES.BLACKSMITH) {
		// 被动【蒲元的机械手】：每次遭遇铁匠铺后，获得一张随机蒲元武器牌
		if (run.passives.includes("puyuan_jixieshou")) {
			addCardToDeck(run, rollCardTuple("puyuan"), { source: "【蒲元的机械手】" });
		}
	}
}

/**
 * 标准行商玩法选项 ②：未进店前直接离开，领取碎银奖励并令行商/铁匠离去（不可回头）
 * - 若已进店（cell.data.entered === true）则拒绝发放离开碎银，彻底防 SL
 */
export function leaveShopWithReward(run, cell) {
	if (!cell || !isShopNodeType(cell.type)) return { ok: false, reward: 0, msg: "行商已离去" };
	if (cell.data?.entered || cell.data?.departed || cell.data?.leaveRewarded) {
		return { ok: false, reward: 0, msg: "已进店浏览，无法再领取直接离开的碎银奖励" };
	}
	const label = getShopLabel(cell.type);
	const reward = calcShopLeaveReward(run, cell);
	triggerShopEncounterPassives(run, cell);
	cell.data = cell.data || {};
	cell.data.leaveRewarded = true;
	cell.data.departLogged = true;
	changeSilver(run, reward, `离开${label}获赠`);
	addLog(run, `未进店直接离开${label}，获赠 ${reward} 碎银，${label}已收摊离去`);
	departShop(run, cell, { keepStockForBattle: false, silent: true });
	return { ok: true, reward, msg: `离开${label}：获得 ${reward} 碎银！` };
}

/** 初始化卡牌商人货架：上 3 高级 + 下 5 普通（严格还原官方公告，且货架内卡牌名去重；进店即标记为一次性） */
export function ensureCardShopData(run, cell) {
	if (!cell.data?.initialized) {
		const usedNames = new Set();
		const makeSlot = (poolKind, basePrice, tier) => {
			const tuple = rollUniqueCardTuple(poolKind, usedNames);
			const card = makeDeckCard(tuple);
			if (card?.name) usedNames.add(card.name);
			return { card, basePrice, tier, sold: false };
		};
		const high = Array.from({ length: 3 }, () => makeSlot("rare", 75, "high"));
		const low = Array.from({ length: 5 }, () => makeSlot("common", 38, "low"));
		const prevPassiveDone = Boolean(cell.data?.encounterPassiveDone);
		cell.data = { initialized: true, entered: true, high, low, refilled: 0, robbed: false, encountered: true, departed: false, encounterPassiveDone: prevPassiveDone, seenCardNames: [...usedNames] };
		triggerShopEncounterPassives(run, cell);
		markShopEncountered(run, cell);
	} else {
		cell.data.entered = true;
		if (!cell.cleared && !cell.data?.departed) {
			// 兼容旧存档中已初始化但尚未标记 cleared 的商人节点
			markShopEncountered(run, cell);
		}
	}
	return cell.data;
}

export function buyShopCard(run, cell, slot) {
	if (!cell || cell.type !== NODE_TYPES.CARD_SHOP || cell.data?.departed) return { ok: false, msg: "卡牌商人已离去" };
	if (slot.sold) return { ok: false, msg: "已售罄" };
	const boughtCard = slot.card;
	const boughtLabel = getCardDisplayName(boughtCard);
	const price = calcPrice(slot.basePrice, run, { isShopItem: true, isEquipCard: isEquipCard(boughtCard.name) });
	if (run.silver < price) return { ok: false, msg: "碎银不足" };
	if (price > 0) changeSilver(run, -price, `购买【${boughtLabel}】`);
	else addLog(run, `【胡车儿的面罩】免费获得装备【${boughtLabel}】`);
	addCardToDeck(run, boughtCard, { source: "卡牌商人", silent: true });

	// 【糜竺的账本】：购买后可刷新栏位（每个商人至多 5 次，排除货架在售与刚买走牌名）
	if (run.passives.includes("mizhu_zhangben") && cell.data.refilled < 5) {
		const excludeNames = new Set(cell.data.seenCardNames || []);
		for (const s of [...(cell.data.high || []), ...(cell.data.low || [])]) {
			if (s && !s.sold && s.card?.name) excludeNames.add(s.card.name);
		}
		if (boughtCard?.name) excludeNames.add(boughtCard.name);
		const poolKind = slot.tier === "high" ? "rare" : "common";
		let nextTuple = rollUniqueCardTuple(poolKind, excludeNames);
		// 若历史牌名已接近穷尽，至少保证不与当前在售栏位和刚买走的牌重名
		const activeNames = new Set([boughtCard?.name].filter(Boolean));
		for (const s of [...(cell.data.high || []), ...(cell.data.low || [])]) {
			if (s && s !== slot && !s.sold && s.card?.name) activeNames.add(s.card.name);
		}
		if (activeNames.has(nextTuple?.[2])) {
			nextTuple = rollUniqueCardTuple(poolKind, activeNames);
		}
		slot.card = makeDeckCard(nextTuple);
		slot.sold = false;
		cell.data.refilled++;
		cell.data.seenCardNames = [...new Set([...(cell.data.seenCardNames || []), boughtCard?.name, slot.card?.name].filter(Boolean))];
	} else {
		slot.sold = true;
	}
	saveRun(run);
	return { ok: true, msg: `购入【${boughtLabel}】！` };
}

/** 挑选一名尽量不重复的副将（优先排除已持有、历史已售与 excludeIds） */
function pickDistinctDeputy(run, excludeIds = new Set(), softExcludeIds = new Set()) {
	const owned = new Set((run.deputies || []).map(d => d.id));
	let pool = ALL_DEPUTIES.filter(d => !excludeIds.has(d.id) && !softExcludeIds.has(d.id) && !owned.has(d.id));
	if (!pool.length) pool = ALL_DEPUTIES.filter(d => !excludeIds.has(d.id) && !owned.has(d.id));
	if (!pool.length) pool = ALL_DEPUTIES.filter(d => !excludeIds.has(d.id));
	return pickOne(pool.length ? pool : ALL_DEPUTIES);
}

/** 按指定优先级链抽取一件严格不与 hardExclude 重复的商店道具 */
function pickDistinctShopItem(run, tier, hardExclude, softExclude) {
	const tryPick = opts =>
		pickWeightedItem(run, {
			...opts,
			excludeIds: hardExclude,
			softExcludeIds: softExclude,
		});
	if (tier === "high") {
		const primary = Math.random() < 0.25 ? "主动" : "被动";
		const alt = primary === "主动" ? "被动" : "主动";
		return tryPick({ type: primary, minQuality: "稀有", highTier: true }) || tryPick({ type: alt, minQuality: "稀有", highTier: true }) || tryPick({ type: primary, highTier: true }) || tryPick({ type: alt, highTier: true }) || tryPick({ type: "消耗", minQuality: "稀有", highTier: true }) || tryPick({ type: "消耗" });
	}
	const r = Math.random();
	const order = r < 0.48 ? ["消耗", "被动", "主动"] : r < 0.84 ? ["被动", "消耗", "主动"] : ["主动", "被动", "消耗"];
	for (const t of order) {
		const found = tryPick({ type: t });
		if (found) return found;
	}
	return tryPick({});
}

/** 初始化宝物商人货架：上 3 高级（主/被动）+ 下 5 普通（主/被动/消耗/副将），全货架严格去重 */
export function ensureItemShopData(run, cell) {
	if (!cell.data?.initialized) {
		const usedIds = new Set();
		const softIds = collectFloorDisplayedItemIds(run, cell);
		const seenDeputyIds = [];
		const rollSlot = (tier, idx) => {
			// 下方第 5 格固定售卖一名副将
			if (tier === "low" && idx === 4) {
				const dep = pickDistinctDeputy(run);
				if (dep?.id) seenDeputyIds.push(dep.id);
				return { kind: "deputy", deputyId: dep.id, basePrice: dep.price, tier, sold: false };
			}
			const it = pickDistinctShopItem(run, tier, usedIds, softIds);
			if (it) {
				usedIds.add(it.id);
				return { kind: "item", itemId: it.id, basePrice: it.price, tier, sold: false };
			}
			// 极端情况：所有道具均已被占满时标记售罄，绝不刷重复占位
			return { kind: "item", itemId: null, basePrice: 0, tier, sold: true };
		};

		const high = [0, 1, 2].map(i => rollSlot("high", i));
		const low = [0, 1, 2, 3, 4].map(i => rollSlot("low", i));
		const prevPassiveDone = Boolean(cell.data?.encounterPassiveDone);
		cell.data = { initialized: true, entered: true, high, low, refilled: 0, robbed: false, encountered: true, departed: false, encounterPassiveDone: prevPassiveDone, seenItemIds: [...usedIds], seenDeputyIds };
		triggerShopEncounterPassives(run, cell);
		markShopEncountered(run, cell);
	} else {
		cell.data.entered = true;
		if (!cell.cleared && !cell.data?.departed) {
			// 兼容旧存档中已初始化但尚未标记 cleared 的商人节点
			markShopEncountered(run, cell);
		}
	}
	return cell.data;
}

export function buyShopItem(run, cell, slot) {
	if (!cell || cell.type !== NODE_TYPES.ITEM_SHOP || cell.data?.departed) return { ok: false, msg: "宝物商人已离去" };
	if (slot.sold) return { ok: false, msg: "已售罄" };
	const price = calcPrice(slot.basePrice, run, { isShopItem: true });
	if (run.silver < price) return { ok: false, msg: "碎银不足" };

	let boughtName = "";
	const boughtItemId = slot.kind === "deputy" ? null : slot.itemId;
	const boughtDeputyId = slot.kind === "deputy" ? slot.deputyId : null;
	if (slot.kind === "deputy") {
		const dep = DEPUTY_MAP[slot.deputyId];
		changeSilver(run, -price, `雇佣副将【${dep.name}】`);
		addDeputy(run, dep.id, { source: "宝物商人" });
		boughtName = dep.name;
	} else {
		const it = ITEM_MAP[slot.itemId];
		changeSilver(run, -price, `购买【${it.name}】`);
		grantItem(run, it.id, { source: "宝物商人" });
		boughtName = it.name;
	}

	if (run.passives.includes("mizhu_zhangben") && cell.data.refilled < 5) {
		if (slot.kind === "deputy") {
			const hardDep = new Set([boughtDeputyId].filter(Boolean));
			const softDep = new Set(cell.data.seenDeputyIds || []);
			const dep = pickDistinctDeputy(run, hardDep, softDep);
			if (dep && dep.id !== boughtDeputyId) {
				slot.deputyId = dep.id;
				slot.basePrice = dep.price;
				cell.data.seenDeputyIds = [...new Set([...(cell.data.seenDeputyIds || []), boughtDeputyId, dep.id].filter(Boolean))];
			} else {
				slot.sold = true;
			}
		} else {
			// 严格排除：货架所有在售槽位 + 刚买走的道具 + 本店曾刷过的全部道具（池空时仅放宽本店历史已售项，仍严防货架内/刚买走重复）
			const onShelfAndBought = new Set([boughtItemId].filter(Boolean));
			for (const s of [...(cell.data.high || []), ...(cell.data.low || [])]) {
				if (s && s !== slot && !s.sold && s.kind !== "deputy" && s.itemId) {
					onShelfAndBought.add(s.itemId);
				}
			}
			const floorSoft = collectFloorDisplayedItemIds(run, cell);
			const strictSeen = new Set([...onShelfAndBought, ...(cell.data.seenItemIds || [])]);
			let nextIt = pickDistinctShopItem(run, slot.tier, strictSeen, floorSoft);
			if (!nextIt) {
				nextIt = pickDistinctShopItem(run, slot.tier, onShelfAndBought, floorSoft);
			}
			if (nextIt) {
				slot.itemId = nextIt.id;
				slot.basePrice = nextIt.price;
				cell.data.seenItemIds = [...new Set([...(cell.data.seenItemIds || []), boughtItemId, nextIt.id].filter(Boolean))];
			} else {
				slot.sold = true;
			}
		}
		cell.data.refilled++;
	} else {
		slot.sold = true;
	}
	saveRun(run);
	return { ok: true, msg: `购入【${boughtName}】！` };
}

/** 初始化铁匠铺（含【蒲元的机械手】与【蒲元的锻锤】；进店即标记为一次性行商） */
export function ensureBlacksmithData(run, cell) {
	if (!cell.data?.initialized) {
		const prevPassiveDone = Boolean(cell.data?.encounterPassiveDone);
		cell.data = {
			initialized: true,
			entered: true,
			encountered: true,
			departed: false,
			encounterPassiveDone: prevPassiveDone,
			freeDeletes: run.passives.includes("puyuan_duanchui") ? 2 : 1,
			paidDeletesUsed: 0,
			forgesLeft: 3,
			robbed: false,
		};
		triggerShopEncounterPassives(run, cell);
		markShopEncountered(run, cell);
	} else {
		cell.data.entered = true;
		if (!cell.cleared && !cell.data?.departed) {
			markShopEncountered(run, cell);
		}
	}
	return cell.data;
}

/** 预览铁匠铺锻造各档产出概率（返回 0–1 小数，总和严格为 1） */
export function previewForgeChances(materials = []) {
	const cnt = Math.min(3, Math.max(0, materials.length || 0));
	if (cnt === 0) return { puyuan: 0, rare: 0, common: 0 };
	const rareCount = materials.filter(c => c && isRareCard(c.name)).length;
	const puyuan = cnt === 3 ? 0.12 + rareCount * 0.08 : cnt === 2 ? 0.06 + rareCount * 0.04 : 0.03 + rareCount * 0.02;
	const rareRaw = Math.min(0.95, 0.28 + cnt * 0.16 + rareCount * 0.18);
	const rare = Math.max(0, Math.min(1 - puyuan, rareRaw));
	const common = Math.max(0, 1 - puyuan - rare);
	return { puyuan, rare, common };
}

/** 铁匠铺锻造：投入 1–3 张私人牌堆牌 + 碎银，生成新牌（材料越多/越稀有，出高级牌/蒲元神兵概率越高） */
export function forgeCards(run, cell, cardUids) {
	if (!cell || cell.type !== NODE_TYPES.BLACKSMITH || cell.data?.departed) return { ok: false, msg: "隐世铁匠已离去" };
	const data = ensureBlacksmithData(run, cell);
	if (data.forgesLeft <= 0) return { ok: false, msg: "本层铁匠铺锻造次数已用尽" };
	if (!cardUids.length || cardUids.length > 3) return { ok: false, msg: "请选择 1 至 3 张卡牌作为材料" };
	const materials = cardUids.map(id => run.deck.find(c => c.uid === id)).filter(Boolean);
	if (materials.length !== cardUids.length) return { ok: false, msg: "部分卡牌不存在" };

	const baseCost = [0, 30, 50, 75][materials.length];
	const cost = calcPrice(baseCost, run);
	if (run.silver < cost) return { ok: false, msg: `碎银不足（需要 ${cost}）` };

	const { puyuan: puyuanChance, rare: rareChance } = previewForgeChances(materials);

	changeSilver(run, -cost, "铁匠铺锻造");
	for (const m of materials) removeCardFromDeck(run, m.uid);

	let resultTuple;
	const r = Math.random();
	if (r < puyuanChance) resultTuple = rollCardTuple("puyuan");
	else if (r < puyuanChance + rareChance) resultTuple = rollCardTuple(Math.random() < 0.25 ? "zhulu" : "rare");
	else resultTuple = rollCardTuple("all");

	const created = addCardToDeck(run, resultTuple, { source: "铁匠锻造" });
	data.forgesLeft--;
	run.stats.forged++;
	recordStat("forged", 1, true, run.difficulty);
	saveRun(run);
	return { ok: true, card: created, msg: `锻造成功！获得【${getCardDisplayName(created)}】` };
}

/** 铁匠铺删除单张卡牌 */
export function blacksmithDeleteCard(run, cell, cardUid) {
	if (!cell || cell.type !== NODE_TYPES.BLACKSMITH || cell.data?.departed) return { ok: false, msg: "隐世铁匠已离去" };
	const data = ensureBlacksmithData(run, cell);
	if (run.deck.length <= 4) return { ok: false, msg: "私人牌堆至少需保留 4 张卡牌" };
	const isFree = data.freeDeletes > 0;
	const cost = isFree ? 0 : calcPrice(45 + data.paidDeletesUsed * 25, run);
	if (cost > 0 && run.silver < cost) return { ok: false, msg: `碎银不足（需要 ${cost}）` };

	const removed = removeCardFromDeck(run, cardUid);
	if (!removed) return { ok: false, msg: "未找到该卡牌" };
	if (isFree) data.freeDeletes--;
	else {
		changeSilver(run, -cost, "铁匠铺删牌");
		data.paidDeletesUsed++;
	}
	addLog(run, `铁匠铺删除了【${getCardDisplayName(removed)}】`);
	saveRun(run);
	return { ok: true, msg: `已删除【${getCardDisplayName(removed)}】` };
}

/** 初始化招募台：3 选 1 武将（财力招募 / 武力降伏）+ 名士游说（联动【许劭的名单】） */
export function ensureRecruitData(run, cell) {
	if (!cell.data?.initialized) {
		const pool = getEligibleGeneralPool({ owned: run.generals });
		const candidates = sampleUnique(pool, 3).map(id => ({
			id,
			basePrice: 115,
			recruited: false,
		}));
		cell.data = { initialized: true, candidates, done: false, persuaded: false };
		saveRun(run);
	}
	return cell.data;
}

export function recruitBySilver(run, cell, charId) {
	const data = ensureRecruitData(run, cell);
	if (data.done) return { ok: false, msg: "本招募台已完成招募" };
	const entry = data.candidates.find(c => c.id === charId);
	if (!entry) return { ok: false, msg: "无效武将" };
	const cost = calcPrice(entry.basePrice, run);
	if (run.silver < cost) return { ok: false, msg: `碎银不足（需要 ${cost}）` };
	changeSilver(run, -cost, `财力招募【${getCharInfo(charId).name}】`);
	addGeneral(run, charId, { source: "招募台", fromRecruit: true });
	entry.recruited = true;
	data.done = true;
	cell.cleared = true;
	saveRun(run);
	return { ok: true, msg: `成功招募【${getCharInfo(charId).name}】！` };
}

/** 名士游说（按势力/性别条件定向招募，联动【许劭的名单】额外 +1 名） */
export function persuadeGeneral(run, cell, condKey) {
	const data = ensureRecruitData(run, cell);
	if (data.done || data.persuaded) return { ok: false, msg: "本招募台已使用过游说" };
	const cost = calcPrice(95, run);
	if (run.silver < cost) return { ok: false, msg: `碎银不足（需要 ${cost}）` };

	const filterMap = {
		wei: (_id, info) => info.group === "wei",
		shu: (_id, info) => info.group === "shu",
		wu: (_id, info) => info.group === "wu",
		qun: (_id, info) => info.group === "qun",
		female: (_id, info) => info.sex === "female",
		tank: (_id, info) => info.maxHp >= 4,
	};
	const fn = filterMap[condKey] || (() => true);
	const pool = getEligibleGeneralPool({ owned: run.generals, filter: fn });
	const finalPool = pool.length ? pool : getEligibleGeneralPool({ owned: run.generals });
	if (!finalPool.length) return { ok: false, msg: "没有符合条件的可用武将" };

	changeSilver(run, -cost, "名士游说");
	const g1 = pickOne(finalPool);
	addGeneral(run, g1, { source: "名士游说", fromRecruit: true });
	const gainedNames = [getCharInfo(g1).name];

	// 【许劭的名单】：在招募台进行名士游说后，额外获得一名符合条件的武将
	if (run.passives.includes("xushao_mingdan")) {
		const pool2 = getEligibleGeneralPool({ owned: run.generals, filter: fn });
		const g2 = pickOne(pool2.length ? pool2 : getEligibleGeneralPool({ owned: run.generals }));
		if (g2) {
			addGeneral(run, g2, { source: "【许劭的名单】", fromRecruit: false });
			gainedNames.push(getCharInfo(g2).name);
		}
	}

	data.persuaded = true;
	data.done = true;
	cell.cleared = true;
	saveRun(run);
	return { ok: true, msg: `游说成功！获得：${gainedNames.map(n => `【${n}】`).join("、")}` };
}

/** 在招募台消耗 1 枚【点将令】定向招募任意未拥有武将（沙盒模式免消耗） */
export function recruitByPickToken(run, cell, charId) {
	const data = ensureRecruitData(run, cell);
	if (data.done) return { ok: false, msg: "本招募台已完成招募" };
	if (!charId) return { ok: false, msg: "请选择要招募的武将" };
	if (run.generals.includes(charId)) return { ok: false, msg: "已拥有该武将" };
	const meta = loadMeta();
	const used = consumePickToken(meta, 1);
	if (!used.ok) return used;
	addGeneral(run, charId, { source: used.free ? "沙盒点将" : "点将令招募", fromRecruit: true });
	data.done = true;
	cell.cleared = true;
	saveRun(run);
	const name = getCharInfo(charId).name;
	return { ok: true, msg: used.free ? `沙盒点将成功！获得【${name}】（免消耗）` : `消耗 1 枚【点将令】，成功招募【${name}】！（剩余 ${used.left} 枚）` };
}

/** 在宝物商人处限购 1 枚【点将令】 */
export function buyShopPickToken(run, cell) {
	if (!cell || cell.type !== NODE_TYPES.ITEM_SHOP || cell.data?.departed) return { ok: false, msg: "宝物商人已离去" };
	const data = ensureItemShopData(run, cell);
	if (data.pickTokenSold) return { ok: false, msg: "本层宝物商人的【点将令】已售罄" };
	const cost = calcPrice(140, run, { isShopItem: true });
	if (run.silver < cost) return { ok: false, msg: `碎银不足（需要 ${cost}）` };
	changeSilver(run, -cost, "购买【点将令】");
	const left = addPickToken(loadMeta(), 1);
	data.pickTokenSold = true;
	addLog(run, `在宝物商人处购得【点将令】×1（库存 ${left} 枚）`);
	saveRun(run);
	return { ok: true, msg: `购得【点将令】×1！（当前共 ${left} 枚）` };
}

/** 初始化宝物台（普通 / 特殊高级宝物台，3 选 1，联动【小熊猫】，严格去重且软排重同层建筑） */
export function ensureTreasureData(run, cell) {
	if (!cell.data?.initialized) {
		const special = !!cell.data?.special;
		const choices = [];
		const seen = new Set();
		const softIds = collectFloorDisplayedItemIds(run, cell);
		for (let i = 0; i < 3; i++) {
			const primary = Math.random() < 0.28 ? "主动" : "被动";
			const alt = primary === "主动" ? "被动" : "主动";
			const it = pickWeightedItem(run, { type: primary, minQuality: special ? "稀有" : undefined, highTier: special, excludeIds: seen, softExcludeIds: softIds }) || pickWeightedItem(run, { type: alt, minQuality: special ? "稀有" : undefined, highTier: special, excludeIds: seen, softExcludeIds: softIds }) || (special ? pickWeightedItem(run, { type: primary, highTier: true, excludeIds: seen, softExcludeIds: softIds }) : null) || (special ? pickWeightedItem(run, { type: alt, highTier: true, excludeIds: seen, softExcludeIds: softIds }) : null);
			if (!it) break;
			seen.add(it.id);
			choices.push(it.id);
		}
		cell.data = { initialized: true, special, choices, picked: false };
		saveRun(run);
	}
	return cell.data;
}

export function pickTreasureItem(run, cell, itemId) {
	const data = ensureTreasureData(run, cell);
	if (data.picked) return { ok: false, msg: "已领取过宝物" };
	if (!data.choices.includes(itemId)) return { ok: false, msg: "无效选项" };

	const hadPanda = run.activeItem === "xiaoxiongmao" || (run.activeItem === "jiuweihu" && run.jiuweihuActiveId === "xiaoxiongmao");
	data.picked = true;
	cell.cleared = true;
	grantItem(run, itemId, { source: data.special ? "特殊宝物台" : "宝物台" });

	let extraMsg = "";
	// 【小熊猫】：在宝物房获得道具后，会再随机获得一件未选择的道具
	if (hadPanda) {
		const rest = data.choices.filter(id => id !== itemId);
		const bonusId = pickOne(rest);
		if (bonusId) {
			grantItem(run, bonusId, { source: "【小熊猫】" });
			extraMsg = `，【小熊猫】额外附赠【${ITEM_MAP[bonusId].name}】！`;
		}
	}
	saveRun(run);
	return { ok: true, msg: `获得【${ITEM_MAP[itemId].name}】${extraMsg}` };
}
