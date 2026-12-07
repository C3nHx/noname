// 五大固定建筑业务逻辑：铁匠铺、卡牌商人、宝物商人、招募台（财力/降伏/名士游说）、宝物台
import { calcPrice } from "../constants.js";
import { ALL_DEPUTIES, DEPUTY_MAP } from "../data/deputy.js";
import { ITEM_MAP } from "../data/items.js";
import { getCardDisplayName, getCharInfo, getEligibleGeneralPool, isEquipCard, isRareCard, makeDeckCard, pickOne, pickWeightedItem, rollCardTuple, sampleUnique } from "./helpers.js";
import { addCardToDeck, addDeputy, addGeneral, addLog, changeSilver, grantItem, pushPrompt, removeCardFromDeck } from "./runState.js";
import { recordStat } from "./achievements.js";
import { addPickToken, consumePickToken } from "./spiritGrowth.js";
import { loadMeta, saveRun } from "./storage.js";

/** 初始化卡牌商人货架：上 3 高级 + 下 5 普通（严格还原官方公告） */
export function ensureCardShopData(run, cell) {
	if (!cell.data?.initialized) {
		const high = Array.from({ length: 3 }, () => {
			const card = makeDeckCard(rollCardTuple("rare"));
			return { card, basePrice: 75, tier: "high", sold: false };
		});
		const low = Array.from({ length: 5 }, () => {
			const card = makeDeckCard(rollCardTuple("common"));
			return { card, basePrice: 38, tier: "low", sold: false };
		});
		cell.data = { initialized: true, high, low, refilled: 0, robbed: false };
		// 被动【祝融令】：每次遭遇卡牌商人后，牌堆加入一张【南蛮入侵】
		if (run.passives.includes("zhurong_ling")) {
			addCardToDeck(run, ["spade", 13, "nanman"], { source: "【祝融令】" });
		}
		saveRun(run);
	}
	return cell.data;
}

export function buyShopCard(run, cell, slot) {
	if (slot.sold) return { ok: false, msg: "已售罄" };
	const price = calcPrice(slot.basePrice, run, { isShopItem: true, isEquipCard: isEquipCard(slot.card.name) });
	if (run.silver < price) return { ok: false, msg: "碎银不足" };
	if (price > 0) changeSilver(run, -price, `购买【${getCardDisplayName(slot.card)}】`);
	else addLog(run, `【胡车儿的面罩】免费获得装备【${getCardDisplayName(slot.card)}】`);
	addCardToDeck(run, slot.card, { source: "卡牌商人", silent: true });

	// 【糜竺的账本】：购买后可刷新栏位（每个商人至多 5 次）
	if (run.passives.includes("mizhu_zhangben") && cell.data.refilled < 5) {
		slot.card = makeDeckCard(rollCardTuple(slot.tier === "high" ? "rare" : "common"));
		slot.sold = false;
		cell.data.refilled++;
	} else {
		slot.sold = true;
	}
	saveRun(run);
	return { ok: true, msg: `购入【${getCardDisplayName(slot.card)}】！` };
}

/** 初始化宝物商人货架：上 3 高级（主/被动）+ 下 5 普通（主/被动/消耗/副将） */
export function ensureItemShopData(run, cell) {
	if (!cell.data?.initialized) {
		const usedIds = new Set();
		const rollSlot = (tier, idx) => {
			if (tier === "high") {
				const type = Math.random() < 0.25 ? "主动" : "被动";
				for (let k = 0; k < 25; k++) {
					const it = pickWeightedItem(run, { type, minQuality: "稀有", highTier: true });
					if (it && !usedIds.has(it.id)) {
						usedIds.add(it.id);
						return { kind: "item", itemId: it.id, basePrice: it.price, tier, sold: false };
					}
				}
			}
			// 下方第 5 格固定售卖一名副将
			if (tier === "low" && idx === 4) {
				const dep = pickOne(ALL_DEPUTIES);
				return { kind: "deputy", deputyId: dep.id, basePrice: dep.price, tier, sold: false };
			}
			const r = Math.random();
			const type = r < 0.48 ? "消耗" : r < 0.84 ? "被动" : "主动";
			for (let k = 0; k < 25; k++) {
				const it = pickWeightedItem(run, { type });
				if (it && !usedIds.has(it.id)) {
					usedIds.add(it.id);
					return { kind: "item", itemId: it.id, basePrice: it.price, tier, sold: false };
				}
			}
			const fb = pickWeightedItem(run, { type: "消耗" });
			return { kind: "item", itemId: fb.id, basePrice: fb.price, tier, sold: false };
		};

		const high = [0, 1, 2].map(i => rollSlot("high", i));
		const low = [0, 1, 2, 3, 4].map(i => rollSlot("low", i));
		cell.data = { initialized: true, high, low, refilled: 0, robbed: false };

		// 被动【木牛流马】：每次遭遇宝物商人后，可将身上一件被动道具变成随机另一件
		if (run.passives.includes("muniuliuma_item") && run.passives.length >= 2) {
			pushPrompt(run, {
				type: "swap_passive",
				title: "【木牛流马】触发",
				desc: "你可以选择将 1 件已持有被动宝物重铸为另一件随机被动宝物（原宝物仍计入套装收集）。",
			});
		}
		saveRun(run);
	}
	return cell.data;
}

export function buyShopItem(run, cell, slot) {
	if (slot.sold) return { ok: false, msg: "已售罄" };
	const price = calcPrice(slot.basePrice, run, { isShopItem: true });
	if (run.silver < price) return { ok: false, msg: "碎银不足" };

	let boughtName = "";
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
			const dep = pickOne(ALL_DEPUTIES);
			slot.deputyId = dep.id;
			slot.basePrice = dep.price;
		} else {
			const nextIt = pickWeightedItem(run, { type: slot.tier === "high" ? "被动" : undefined, minQuality: slot.tier === "high" ? "稀有" : undefined });
			if (nextIt) {
				slot.itemId = nextIt.id;
				slot.basePrice = nextIt.price;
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

/** 初始化铁匠铺（含【蒲元的机械手】与【蒲元的锻锤】） */
export function ensureBlacksmithData(run, cell) {
	if (!cell.data?.initialized) {
		cell.data = {
			initialized: true,
			freeDeletes: run.passives.includes("puyuan_duanchui") ? 2 : 1,
			paidDeletesUsed: 0,
			forgesLeft: 3,
			robbed: false,
		};
		// 【蒲元的机械手】：每次遭遇铁匠铺后，获得一张随机蒲元武器牌
		if (run.passives.includes("puyuan_jixieshou")) {
			addCardToDeck(run, rollCardTuple("puyuan"), { source: "【蒲元的机械手】" });
		}
		saveRun(run);
	}
	return cell.data;
}

/** 铁匠铺锻造：投入 1–3 张私人牌堆牌 + 碎银，生成新牌（材料越多/越稀有，出高级牌/蒲元神兵概率越高） */
export function forgeCards(run, cell, cardUids) {
	const data = ensureBlacksmithData(run, cell);
	if (data.forgesLeft <= 0) return { ok: false, msg: "本层铁匠铺锻造次数已用尽" };
	if (!cardUids.length || cardUids.length > 3) return { ok: false, msg: "请选择 1 至 3 张卡牌作为材料" };
	const materials = cardUids.map(id => run.deck.find(c => c.uid === id)).filter(Boolean);
	if (materials.length !== cardUids.length) return { ok: false, msg: "部分卡牌不存在" };

	const baseCost = [0, 30, 50, 75][materials.length];
	const cost = calcPrice(baseCost, run);
	if (run.silver < cost) return { ok: false, msg: `碎银不足（需要 ${cost}）` };

	const rareCount = materials.filter(c => isRareCard(c.name)).length;
	const rareChance = Math.min(0.95, 0.28 + materials.length * 0.16 + rareCount * 0.18);
	const puyuanChance = materials.length === 3 ? 0.12 + rareCount * 0.08 : 0.03;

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

/** 初始化宝物台（普通 / 特殊高级宝物台，3 选 1，联动【小熊猫】） */
export function ensureTreasureData(run, cell) {
	if (!cell.data?.initialized) {
		const special = !!cell.data?.special;
		const choices = [];
		const seen = new Set();
		for (let i = 0; i < 40 && choices.length < 3; i++) {
			const type = Math.random() < 0.28 ? "主动" : "被动";
			const it = pickWeightedItem(run, {
				type,
				minQuality: special ? "稀有" : undefined,
				highTier: special,
			});
			if (it && !seen.has(it.id)) {
				seen.add(it.id);
				choices.push(it.id);
			}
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
