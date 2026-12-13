// 通用工具：武将/卡牌/技能安全解析、套装与概率加成计算（大饼 / 乐舞套）
import { lib, game, get, _status } from "noname";
import { BANNED_GENERAL_NAMES, INITIAL_EXCLUDED_GENERAL_NAMES, PUYUAN_WEAPON_NAMES, QUALITY_META, RARE_CARD_NAMES, ZHULU_CARD_NAMES } from "../constants.js";
import { SETS } from "../data/sets.js";
import { ITEM_MAP, ITEMS } from "../data/items.js";
import { EXTRA_POOL, MOUNT_POOL, PUYUAN_POOL, STANDARD_POOL, ZHULU_POOL } from "../data/decks.js";
import { getExtConfig } from "./storage.js";
import { getPortraitArtUrl } from "../ui/art.js";

/** 临时控敌会切换 game.me，战斗主将仍是本场私人牌堆的持有者。 */
export function getBattleHero() {
	return _status.fhPrivate?.owner || game.zhu || game.me?._trueMe || game.me;
}

export function randInt(min, max) {
	return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function pickOne(arr) {
	if (!arr || !arr.length) return null;
	return arr[Math.floor(Math.random() * arr.length)];
}

export function shuffle(arr) {
	const copy = arr.slice();
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

export function sampleUnique(arr, count) {
	return shuffle(arr).slice(0, Math.min(count, arr.length));
}

export function uid(prefix = "id") {
	return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** 花色与点数文本 */
export const SUIT_SYMBOL = { spade: "♠", heart: "♥", club: "♣", diamond: "♦", none: "○" };
export const SUIT_COLOR = { spade: "#cbd5e1", club: "#cbd5e1", heart: "#f87171", diamond: "#f87171", none: "#a3a3a3" };

export function numToText(num) {
	if (num === 1) return "A";
	if (num === 11) return "J";
	if (num === 12) return "Q";
	if (num === 13) return "K";
	return String(num);
}

/** 构造序列化卡牌条目 */
export function makeDeckCard(tuple) {
	const [suit, number, name, nature] = tuple;
	return {
		uid: uid("c"),
		suit: suit || "spade",
		number: number || 7,
		name: name || "sha",
		nature: nature || "",
	};
}

/** 判断卡牌是否在当前引擎中已注册 */
export function isCardSupported(name) {
	return !!lib?.card?.[name];
}

/** 过滤当前引擎支持的牌池，避免某些卡牌包被关闭时报错 */
export function filterSupportedPool(pool) {
	const ok = pool.filter(t => isCardSupported(t[2]));
	return ok.length ? ok : STANDARD_POOL.filter(t => isCardSupported(t[2]));
}

export function getCardDisplayName(card) {
	const name = card.name;
	const base = lib?.translate?.[name] || name;
	if (name === "sha" && card.nature) {
		const nMap = { fire: "火", thunder: "雷", ice: "冰", stab: "刺" };
		return `${nMap[card.nature] || ""}${base}`;
	}
	return base;
}

export function getCardType(cardName) {
	return lib?.card?.[cardName]?.type || "basic";
}

export function getCardSubtype(cardName) {
	return lib?.card?.[cardName]?.subtype || "";
}

export function isWeaponCard(cardName) {
	return getCardSubtype(cardName) === "equip1";
}

export function isMountCard(cardName) {
	const st = getCardSubtype(cardName);
	// BWIKI 明确提示：驽马不是常规坐骑
	if (cardName === "numa") return false;
	return st === "equip3" || st === "equip4" || st === "equip6";
}

export function isEquipCard(cardName) {
	return getCardType(cardName) === "equip";
}

export function isTrickCard(cardName) {
	const t = getCardType(cardName);
	return t === "trick" || t === "delay";
}

export function isZhuluCard(cardName) {
	return ZHULU_CARD_NAMES.includes(cardName);
}

export function isRareCard(cardName) {
	return RARE_CARD_NAMES.includes(cardName);
}

export function getWeaponRange(cardName) {
	const info = lib?.card?.[cardName];
	const range = info?.distance?.attackFrom;
	if (typeof range === "number") return Math.max(1, 1 - range);
	return 2;
}

/** 抽取指定分类卡牌元组 */
export function rollCardTuple(category = "all") {
	if (category === "standard") return pickOne(filterSupportedPool(STANDARD_POOL));
	if (category === "extra") return pickOne(filterSupportedPool(EXTRA_POOL));
	if (category === "zhulu") return pickOne(filterSupportedPool(ZHULU_POOL));
	if (category === "mount") return pickOne(filterSupportedPool(MOUNT_POOL));
	if (category === "puyuan") return pickOne(filterSupportedPool(PUYUAN_POOL));
	const combined = filterSupportedPool([...STANDARD_POOL, ...EXTRA_POOL, ...ZHULU_POOL]);
	if (category === "trick") {
		const list = combined.filter(t => isTrickCard(t[2]));
		return pickOne(list.length ? list : combined);
	}
	if (category === "equip") {
		const list = combined.filter(t => isEquipCard(t[2]));
		return pickOne(list.length ? list : combined);
	}
	if (category === "rare") {
		const list = combined.filter(t => isRareCard(t[2]));
		return pickOne(list.length ? list : combined);
	}
	if (category === "common") {
		const list = combined.filter(t => !isRareCard(t[2]) || ["sha", "shan", "tao", "jiu", "guohe", "shunshou"].includes(t[2]));
		return pickOne(list.length ? list : combined);
	}
	return pickOne(combined);
}

export function rollCardChoices(category, count = 3) {
	const res = [];
	const used = new Set();
	for (let i = 0; i < 40 && res.length < count; i++) {
		const tuple = rollCardTuple(category);
		if (!tuple) break;
		const key = `${tuple[2]}_${tuple[3] || ""}`;
		if (!used.has(key) || i > 20) {
			used.add(key);
			res.push(makeDeckCard(tuple));
		}
	}
	return res;
}

/** 剥离武将前缀取得纯中文名（如 "界刘备" -> "刘备"） */
export function getCleanGeneralName(charId) {
	if (!charId) return "";
	if (typeof get?.rawName2 === "function") {
		return get.rawName2(charId);
	}
	const raw = lib?.translate?.[charId] || charId;
	return raw.replace(/^(?:界|标|新|旧|谋|族|势|SP|TW|OL|手杀|星|乐|幻|威|魔|玄|友|起|承|转|合)+/, "");
}

/** 从 lib.character 读取武将基础信息（兼容对象/数组两种格式） */
export function getCharInfo(charId) {
	const c = lib?.character?.[charId];
	if (!c) return { id: charId, name: lib?.translate?.[charId] || charId, sex: "male", group: "qun", hp: 4, maxHp: 4, skills: [] };
	if (Array.isArray(c)) {
		const hpRaw = c[2];
		const hp = typeof hpRaw === "number" ? hpRaw : parseInt(String(hpRaw).split("/")[0], 10) || 4;
		const maxHp = typeof hpRaw === "number" ? hpRaw : parseInt(String(hpRaw).split("/")[1], 10) || hp;
		return { id: charId, name: lib?.translate?.[charId] || charId, sex: c[0] || "male", group: c[1] || "qun", hp, maxHp, skills: Array.isArray(c[3]) ? c[3].slice() : [] };
	}
	return {
		id: charId,
		name: lib?.translate?.[charId] || charId,
		sex: c.sex || "male",
		group: c.group || "qun",
		hp: c.hp || 4,
		maxHp: c.maxHp || c.hp || 4,
		skills: Array.isArray(c.skills) ? c.skills.slice() : [],
	};
}

/** 按中文名或候选 ID 安全解析武将 ID */
export function resolveCharacterId(candidates = [], chineseName = "", fallback = "caocao") {
	for (const id of candidates) {
		if (lib?.character?.[id]) return id;
	}
	if (chineseName && lib?.character) {
		for (const id of Object.keys(lib.character)) {
			if (id.startsWith("fh_") || id.startsWith("boss_") || id.startsWith("tafang_")) continue;
			if (lib.translate?.[id] === chineseName) return id;
		}
		for (const id of Object.keys(lib.character)) {
			if (id.startsWith("fh_") || id.startsWith("boss_") || id.startsWith("tafang_")) continue;
			if (getCleanGeneralName(id) === chineseName) return id;
		}
	}
	if (lib?.character?.[fallback]) return fallback;
	const first = Object.keys(lib?.character || {}).find(k => !k.startsWith("fh_") && !k.startsWith("boss_"));
	return first || "caocao";
}

/** 按候选列表安全解析已有技能 ID，缺失则返回自定义 fallbackId */
export function resolveSkillId(candidates = [], fallbackId = null) {
	for (const id of candidates) {
		if (lib?.skill?.[id]) return id;
	}
	return fallbackId;
}

/** 收集当前生效的禁将集合（自动继承身份场禁将与斗转星移禁将方案） */
export function getInheritedBanSet() {
	const cfg = lib?.config || {};
	const banned = new Set();
	const addList = list => {
		if (!Array.isArray(list)) return;
		for (const id of list) {
			if (typeof id === "string" && id) banned.add(id);
		}
	};

	addList(cfg.forbidall);
	addList(cfg.forbidai);
	addList(cfg.forbidai_user);
	addList(cfg.banned);

	const modePlan = cfg["extension_斗转星移_modePlan"];
	const hasCustomFenghuoPlan = modePlan && modePlan.fenghuo !== undefined && cfg[`extension_斗转星移_plan${modePlan.fenghuo}`];
	if (hasCustomFenghuoPlan) {
		addList(cfg[`extension_斗转星移_plan${modePlan.fenghuo}`]?.banList);
	}

	const hasOwnFenghuoBan = Array.isArray(cfg.fenghuo_banned);
	if (hasOwnFenghuoBan) {
		addList(cfg.fenghuo_banned);
	}

	// 开启「继承身份场禁将」（默认 true）或尚未单独配置 fenghuo_banned 时，自动继承身份场与斗转星移默认方案
	const inheritIdentity = getExtConfig("inherit_identity_ban", true);
	if (inheritIdentity || (!hasOwnFenghuoBan && !hasCustomFenghuoPlan)) {
		if (Array.isArray(cfg.identity_banned) && cfg.identity_banned.length) {
			addList(cfg.identity_banned);
		} else if (modePlan && modePlan.identity !== undefined) {
			addList(cfg[`extension_斗转星移_plan${modePlan.identity}`]?.banList);
		} else {
			addList(cfg["extension_斗转星移_plan1"]?.banList);
		}
	}
	return banned;
}

/** 将继承的禁将同步到 lib.config.banned（仅内存同步，确保战斗内化身/随机变将与选将池一致） */
export function syncFenghuoBannedConfig() {
	const cfg = lib?.config;
	if (!cfg) return;
	const modePlan = cfg["extension_斗转星移_modePlan"];
	if (modePlan && typeof modePlan === "object" && modePlan.fenghuo === undefined && modePlan.identity !== undefined) {
		modePlan.fenghuo = modePlan.identity;
	}
	const inherited = Array.from(getInheritedBanSet());
	const baseBanned = new Set(Array.isArray(cfg.banned) ? cfg.banned : []);
	const forbidAiSet = new Set([...(Array.isArray(cfg.forbidai) ? cfg.forbidai : []), ...(Array.isArray(cfg.forbidai_user) ? cfg.forbidai_user : [])]);
	for (const id of inherited) {
		// 仅把禁将名单（非纯 AI 禁选）写入 lib.config.banned，避免混淆 forbidai
		if (!forbidAiSet.has(id)) baseBanned.add(id);
	}
	cfg.banned = Array.from(baseBanned);
	if (!Array.isArray(cfg.fenghuo_banned) && Array.isArray(cfg.identity_banned)) {
		cfg.fenghuo_banned = cfg.identity_banned.slice();
	}
}

/** 获取可用玩家武将池（自动继承身份场/斗转星移禁将，过滤不可选/BOSS/隐藏武将与已有同名武将） */
export function getEligibleGeneralPool({ isInitial = false, owned = [], filter = null, includeBanned = false } = {}) {
	const ownedSet = new Set(owned);
	const ownedNames = new Set(owned.map(getCleanGeneralName));
	const userBanned = includeBanned ? new Set() : getInheritedBanSet();
	const res = [];
	for (const [id, info] of Object.entries(lib?.character || {})) {
		if (!info) continue;
		if (id.startsWith("fh_") || id.startsWith("boss_") || id.startsWith("tafang_") || id.startsWith("stone_") || id.startsWith("chess_") || id.startsWith("hs_") || id.startsWith("key_") || id.startsWith("pal_") || id.startsWith("swd_") || id.startsWith("yxs_") || id.startsWith("gjqt_") || id.startsWith("gw_") || id.startsWith("ow_") || id.startsWith("mtg_")) {
			continue;
		}
		if (info.isUnseen || info.isBoss || info.isHiddenBoss || info.isMinskin) continue;
		if (Array.isArray(info) && info[4]?.some(t => t === "unseen" || t === "boss")) continue;
		if (!includeBanned) {
			if (info.isAiForbidden) continue;
			if (Array.isArray(info) && info[4]?.includes("forbidai")) continue;
			if (userBanned.has(id)) continue;
			if (typeof lib?.filter?.characterDisabled === "function" && lib.filter.characterDisabled(id)) continue;
			if (typeof lib?.filter?.characterDisabled2 === "function" && lib.filter.characterDisabled2(id)) continue;
		}
		if (ownedSet.has(id)) continue;
		const parsed = getCharInfo(id);
		if (!parsed.skills.length) continue;
		if (parsed.maxHp <= 0 || parsed.maxHp > 8) continue;
		const clean = getCleanGeneralName(id);
		if (ownedNames.has(clean)) continue;
		if (!includeBanned && BANNED_GENERAL_NAMES.includes(clean)) continue;
		if (!includeBanned && isInitial && INITIAL_EXCLUDED_GENERAL_NAMES.includes(clean)) continue;
		if (filter && !filter(id, parsed)) continue;
		res.push(id);
	}
	// 兜底：若玩家关闭了过多武将包导致池子空
	if (!res.length && !filter) {
		for (const id of Object.keys(lib?.character || {})) {
			if (!id.startsWith("fh_") && !ownedSet.has(id) && !userBanned.has(id)) res.push(id);
			if (res.length >= 20) break;
		}
		if (!res.length) {
			for (const id of Object.keys(lib?.character || {})) {
				if (!id.startsWith("fh_") && !ownedSet.has(id)) res.push(id);
				if (res.length >= 20) break;
			}
		}
	}
	return res;
}

/** 抽取具有「马术」技能的随机武将（供【马术宝典】使用） */
export function pickMashuGeneral(owned = []) {
	const pool = getEligibleGeneralPool({
		owned,
		filter: (_id, info) => info.skills.some(sk => sk === "mashu" || sk.includes("mashu") || lib?.translate?.[sk] === "马术"),
	});
	return pickOne(pool.length ? pool : getEligibleGeneralPool({ owned }));
}

/** 计算套装收集状态（严格还原：失去/替换部件计数不减；【大饼】需求 -1） */
export function getSetStatus(run) {
	const collectedIds = new Set(run.collectedItems || []);
	const hasDabing = (run.passives || []).includes("dabing");
	const reduction = hasDabing ? 1 : 0;

	return SETS.map(set => {
		const members = ITEMS.filter(it => it.set === set.id);
		const ownedMembers = members.filter(it => collectedIds.has(it.id));
		const count = ownedMembers.length;
		const activeTiers = set.tiers.filter(t => count >= Math.max(1, t.count - reduction));
		const isFull = count >= set.total;
		return {
			...set,
			members,
			ownedMemberIds: ownedMembers.map(m => m.id),
			count,
			reduction,
			activeTiers,
			isFull,
		};
	});
}

/** 判断某套装某档位是否激活 */
export function hasSetTier(run, setId, tierCount) {
	if (!run) return false;
	const collectedIds = new Set(run.collectedItems || []);
	const reduction = (run.passives || []).includes("dabing") ? 1 : 0;
	const count = ITEMS.filter(it => it.set === setId && collectedIds.has(it.id)).length;
	return count >= Math.max(1, tierCount - reduction);
}

/** 获取当前已激活的套装技能总数（供【张琪瑛的法箓】使用） */
export function getActiveSetSkillCount(run) {
	return getSetStatus(run).reduce((sum, s) => sum + s.activeTiers.length, 0);
}

/** 计算受「乐舞套」加成的实际触发概率（返回 0–100） */
export function getEffectiveProb(run, basePercent) {
	let bonus = 0;
	if (hasSetTier(run, "yuewu", 5)) bonus += 40;
	if (hasSetTier(run, "yuewu", 3)) bonus += 10;
	return Math.min(100, Math.max(0, basePercent + bonus));
}

export function rollProb(run, basePercent) {
	return Math.random() * 100 < getEffectiveProb(run, basePercent);
}

function toIdSet(input) {
	if (!input) return null;
	if (input instanceof Set) return input;
	if (Array.isArray(input)) return new Set(input.filter(Boolean));
	try {
		return new Set([...input].filter(Boolean));
	} catch {
		return null;
	}
}

/** 收集当前层地图已初始化且未售罄/未领取的宝物商人、宝物台展示中的道具 ID（用于跨建筑软排重） */
export function collectFloorDisplayedItemIds(run, skipCell = null) {
	const ids = new Set();
	const grid = run?.map?.grid;
	if (!Array.isArray(grid)) return ids;
	for (const row of grid) {
		if (!Array.isArray(row)) continue;
		for (const cell of row) {
			if (!cell || cell === skipCell || !cell.data?.initialized) continue;
			if (cell.type === "item_shop" && !cell.cleared && !cell.data.robbed && !cell.data.departed) {
				for (const s of [...(cell.data.high || []), ...(cell.data.low || [])]) {
					if (s && !s.sold && s.kind !== "deputy" && s.itemId) ids.add(s.itemId);
				}
			} else if (cell.type === "treasure" && !cell.data.picked && Array.isArray(cell.data.choices)) {
				for (const id of cell.data.choices) {
					if (id) ids.add(id);
				}
			}
		}
	}
	return ids;
}

/** 抽取一张尽量不与 excludeNames 重名的卡牌元组（若池内全重名则安全回退） */
export function rollUniqueCardTuple(poolKind = "all", excludeNames = null) {
	const skip = toIdSet(excludeNames);
	let last = rollCardTuple(poolKind);
	if (!skip || skip.size === 0) return last;
	for (let i = 0; i < 28; i++) {
		const cand = i === 0 ? last : rollCardTuple(poolKind);
		last = cand;
		const cardName = Array.isArray(cand) ? cand[2] : cand?.name;
		if (cardName && !skip.has(cardName)) return cand;
	}
	return last;
}

/** 获取当前难度下允许出现的道具池（默认排除已持有被动、当前装备主动、非困难模式乐舞套与显式 excludeIds） */
export function getAvailableItemPool(run, { type = null, quality = null, minQuality = null, set = null, excludeOwnedPassive = true, excludeCurrentActive = true, excludeCollected = false, excludeIds = null } = {}) {
	const allowYuewu = run.difficulty === "hard" || getExtConfig("yuewu_all_diff", false);
	const ownedPassives = new Set(run.passives || []);
	const collectedSet = excludeCollected ? new Set(run.collectedItems || []) : null;
	const hardSkip = toIdSet(excludeIds);
	const qRank = { 普通: 1, 稀有: 2, 传说: 3 };
	return ITEMS.filter(it => {
		if (!allowYuewu && it.set === "yuewu") return false;
		if (type && it.type !== type) return false;
		if (quality && it.quality !== quality) return false;
		if (minQuality && (qRank[it.quality] || 1) < (qRank[minQuality] || 1)) return false;
		if (set && it.set !== set) return false;
		if (hardSkip && hardSkip.has(it.id)) return false;
		if (excludeOwnedPassive && it.type === "被动" && ownedPassives.has(it.id)) return false;
		if (excludeCurrentActive && it.type === "主动" && run.activeItem === it.id) return false;
		if (collectedSet && it.type !== "消耗" && collectedSet.has(it.id)) return false;
		return true;
	});
}

/** 计算当前道具池内各品质的实际抽取权重（两阶段品质抽样，避免品类数量多寡二次稀释稀有/传说概率） */
export function calcPoolQualityWeights(run, pool, highTier = false) {
	const buckets = { 普通: [], 稀有: [], 传说: [] };
	for (const it of pool || []) {
		const q = buckets[it?.quality] ? it.quality : "普通";
		buckets[q].push(it);
	}
	const luck = ((run?.canbao || 0) * 0.22 + (highTier ? 28 : 0)) / 100;
	const entries = [];
	for (const q of ["普通", "稀有", "传说"]) {
		if (!buckets[q].length) continue;
		let w = QUALITY_META[q]?.weight || 30;
		if (q === "传说") w *= 1 + luck * 2.2;
		else if (q === "稀有") w *= 1 + luck * 1.1;
		entries.push({ quality: q, weight: w, items: buckets[q] });
	}
	return entries;
}

function drawWeightedFromPool(run, pool, highTier = false) {
	if (!pool.length) return null;
	const entries = calcPoolQualityWeights(run, pool, highTier);
	if (!entries.length) return pickOne(pool);
	const total = entries.reduce((s, x) => s + x.weight, 0);
	let r = Math.random() * total;
	for (const x of entries) {
		r -= x.weight;
		if (r <= 0) return pickOne(x.items);
	}
	return pickOne(entries[entries.length - 1].items);
}

/**
 * 按品质权重随机抽取道具（残暴值越高，高级道具权重越高）
 * 去重分级：严格排除 excludeIds 与当前持有（被动 + 当前主动）；
 * 对主/被动道具默认优先排除本局已收集（run.collectedItems）及 softExcludeIds，池耗尽时逐级优雅回退但始终保留 excludeIds。
 */
export function pickWeightedItem(run, opts = {}) {
	const { softExcludeIds = null, excludeCollected = opts.type === "消耗" ? false : undefined, highTier = false, ...baseOpts } = opts;
	const hardSkip = toIdSet(baseOpts.excludeIds);
	const softSkip = toIdSet(softExcludeIds);
	const mergedSkip = softSkip && softSkip.size ? new Set([...(hardSkip || []), ...softSkip]) : hardSkip;

	const preferUncollected = excludeCollected !== false;
	const strictUncollected = excludeCollected === true;
	const tryPool = (useUncollected, useSoft) =>
		getAvailableItemPool(run, {
			...baseOpts,
			excludeCollected: useUncollected,
			excludeIds: useSoft ? mergedSkip : hardSkip,
		});

	let pool = [];
	if (preferUncollected && softSkip?.size) pool = tryPool(true, true);
	if (!pool.length && preferUncollected) pool = tryPool(true, false);
	if (!pool.length && !strictUncollected && softSkip?.size) pool = tryPool(false, true);
	if (!pool.length && !strictUncollected) pool = tryPool(false, false);
	// 若调用方要求 excludeCollected:true 但全图鉴已收集完，仍安全回退到未持有池避免返回 null 卡死
	if (!pool.length && strictUncollected) pool = tryPool(false, false);
	return drawWeightedFromPool(run, pool, highTier);
}

/** 抽取 count 件互不重复的加权道具（精准累进 excludeIds，绝不重复） */
export function rollItemChoices(run, count = 3, opts = {}) {
	const chosen = [];
	const seen = new Set(toIdSet(opts.excludeIds) || []);
	for (let i = 0; i < count; i++) {
		const it = pickWeightedItem(run, { ...opts, excludeIds: seen });
		if (!it) break;
		seen.add(it.id);
		chosen.push(it);
	}
	return chosen;
}

/** 获取武将/将灵/NPC/副将头像 URL（支持专属原创立绘并自动校验资源包就绪，零 404） */
export function getGeneralAvatarUrl(charId, opts = {}) {
	return getPortraitArtUrl(charId, opts);
}

export function getItemById(id) {
	return ITEM_MAP[id] || null;
}

export const GROUP_LABEL = { wei: "魏", shu: "蜀", wu: "吴", qun: "群", jin: "晋", shen: "神", western: "西", key: "键", ye: "野" };
export const GROUP_COLOR = { wei: "#5a9bd5", shu: "#e06666", wu: "#6aa84f", qun: "#b4a7d6", jin: "#9c72c9", shen: "#f1c232" };
