// 成就实时判定、图鉴记录与跨局统计更新
import { ACHIEVEMENTS } from "../data/achievements.js";
import { GRADE_RANK, SPIRIT_MAP } from "../data/spirits.js";
import { ITEM_MAP } from "../data/items.js";
import { getSetStatus } from "./helpers.js";
import { grantAchievementResources, grantRunEndResources } from "./spiritGrowth.js";
import { loadMeta, saveMeta } from "./storage.js";

function pushUnique(arr, val) {
	if (!arr.includes(val)) arr.push(val);
}

/** 扫描并解锁新达成的成就，返回新解锁成就列表 */
export function evaluateAchievements(meta) {
	const newly = [];
	// 两轮扫描确保「水到渠成」能在第 8 个里程碑解锁同帧解锁
	for (let pass = 0; pass < 2; pass++) {
		for (const ach of ACHIEVEMENTS) {
			if (meta.unlocked.includes(ach.id)) continue;
			const ok = ach.check ? ach.check(meta) : (ach.progress ? ach.progress(meta) : 0) >= (ach.target || 1);
			if (ok) {
				meta.unlocked.push(ach.id);
				newly.push(ach);
			}
		}
	}
	if (newly.length) grantAchievementResources(meta, newly);
	return newly;
}

export function recordItemCodex(itemId, difficulty = "easy") {
	const item = ITEM_MAP[itemId];
	if (!item) return [];
	const meta = loadMeta();
	pushUnique(meta.codex.items, itemId);
	if (item.type === "主动") {
		pushUnique(meta.codex.active, itemId);
		if (difficulty === "normal" || difficulty === "hard") {
			meta.stats.activeItemsGained = (meta.stats.activeItemsGained || 0) + 1;
		}
	} else if (item.type === "被动") {
		pushUnique(meta.codex.passive, itemId);
	} else if (item.type === "消耗") {
		pushUnique(meta.codex.consumable, itemId);
	}
	const newly = evaluateAchievements(meta);
	saveMeta(meta);
	return newly;
}

export function recordRealmCodex(realmId) {
	if (!realmId) return [];
	const meta = loadMeta();
	pushUnique(meta.codex.realms, realmId);
	const newly = evaluateAchievements(meta);
	saveMeta(meta);
	return newly;
}

export function recordStat(key, delta = 1, requireNormalPlus = false, difficulty = "easy") {
	if (requireNormalPlus && difficulty === "easy") return [];
	const meta = loadMeta();
	meta.stats[key] = (meta.stats[key] || 0) + delta;
	const newly = evaluateAchievements(meta);
	saveMeta(meta);
	return newly;
}

export function checkCardAndSetAchievements(run) {
	const meta = loadMeta();
	const names = new Set((run.deck || []).map(c => c.name));
	if (names.has("sha") && names.has("shan") && names.has("tao") && names.has("jiu")) {
		meta.flags.card_minimal = true;
	}
	if (names.has("zhulu_card") && names.has("kaihua") && names.has("jiejia") && names.has("caochuan")) {
		meta.flags.card_zhulu = true;
	}
	if (names.has("nvzhuang") && names.has("yexingyi") && names.has("yinfengjia")) {
		meta.flags.card_lirang = true;
	}
	if (names.has("muniu") && names.has("jinhe")) {
		meta.flags.card_treasure = true;
	}
	if (names.has("pyzhuren_heart") && names.has("pyzhuren_diamond") && names.has("pyzhuren_spade") && names.has("pyzhuren_shandian")) {
		meta.flags.card_puyuan = true;
	}
	for (const st of getSetStatus(run)) {
		if (st.isFull) pushUnique(meta.codex.completedSets, st.id);
	}
	const newly = evaluateAchievements(meta);
	saveMeta(meta);
	return newly;
}

export function recordRunEnd(run, victory) {
	const meta = loadMeta();
	meta.runsPlayed = (meta.runsPlayed || 0) + 1;
	meta.best.maxSilverEnd = Math.max(meta.best.maxSilverEnd || 0, run.silver || 0);
	if ((run.renyi || 0) > 60 && (run.canbao || 0) < 40) meta.stats.renyiEnds = (meta.stats.renyiEnds || 0) + 1;
	if ((run.canbao || 0) > 60 && (run.renyi || 0) < 40) meta.stats.canbaoEnds = (meta.stats.canbaoEnds || 0) + 1;

	if (victory) {
		const diff = run.difficulty;
		meta.wins[diff] = (meta.wins[diff] || 0) + 1;
		if ((run.losses || 0) === 0) meta.noLossWins[diff] = (meta.noLossWins[diff] || 0) + 1;
		if ((run.hp || 0) >= (run.maxHp || 3)) meta.fullHpWins[diff] = (meta.fullHpWins[diff] || 0) + 1;
		meta.best.maxGeneralsWin = Math.max(meta.best.maxGeneralsWin || 0, (run.generals || []).length);
		const totalItems = (run.collectedItems || []).length;
		meta.best.maxItemsWin = Math.max(meta.best.maxItemsWin || 0, totalItems);
		meta.best.minDeckWin = Math.min(meta.best.minDeckWin || 999, (run.deck || []).length);
		meta.best.maxDeckWin = Math.max(meta.best.maxDeckWin || 0, (run.deck || []).length);
		if (diff === "hard") {
			meta.best.maxSilverHardWin = Math.max(meta.best.maxSilverHardWin || 0, run.silver || 0);
		}
		const sp = SPIRIT_MAP[run.spiritId];
		const rank = GRADE_RANK[sp?.grade ?? "C"] ?? GRADE_RANK.C;
		if (diff === "easy" && rank <= GRADE_RANK.C) meta.flags.spirit_c_easy = true;
		if (diff === "normal" && rank <= GRADE_RANK.B) meta.flags.spirit_b_normal = true;
		if (diff === "hard" && rank <= GRADE_RANK.A) meta.flags.spirit_a_hard = true;
	}
	// 结算将灵养成与锻造材料并记录在 run 上供结算页展示
	run.growthRewards = grantRunEndResources(meta, run, victory);
	const newly = evaluateAchievements(meta);
	saveMeta(meta);
	return newly;
}
