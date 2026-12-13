// 「烽火」场景技：私人牌堆与私人弃牌堆全链路实现
// 1. 维护有序私人牌堆（队头=牌堆顶，队尾=牌堆底，洗牌打乱），同时支持随机/牌堆顶/牌堆底摸牌、观星控顶控底与判定
// 2. 双向所有权防护：私人牌进弃牌堆在同级技能结算完毕后再归档，并兼容 filterInD / get.discardPile / get.cardPile；
//    私人牌被置入公共牌堆（cardsGotoPile / lose 到 ui.cardPile）时自动精准归回私人牌堆对应位置，严防串库或丢牌；
//    任何私人牌被 gain/equip/addJudge/expansion 移走时实时清理引用，彻底杜绝幽灵引用与洗牌跨区抢牌。
// 3. 引擎级方法包装全内存态可逆（applyPrivatePileEnginePatches / restorePrivatePileEnginePatches），绝不污染非烽火模式。
import { lib, game, ui, get, _status } from "noname";
import { MODE_NAME } from "../constants.js";
import { shuffle } from "../core/helpers.js";

/** 公共牌池全局事件白名单（此类事件需从公共牌堆发牌给全场角色，不走玩家私人牌堆） */
const PUBLIC_SHARED_EVENTS = new Set(["gameDraw", "washCard", "cardsGotoPile", "wugu", "zhulu_card"]);

/** 引擎原生方法快照（仅在烽火战斗期间内存态包装，战后 100% 还原） */
const origEngine = {
	getCards: null,
	getBottomCards: null,
	getCardPile: null,
	getPosition: null,
	cardsGotoPileDom: null,
	washCard: null,
	filterInD: null,
	someInD: null,
	everyInD: null,
	skillMethods: [],
	cardPileEl: null,
	cardPileInsertBefore: null,
	cardPileAppendChild: null,
	cardPileRemoveChild: null,
	discardPileEl: null,
	discardPileRemoveChild: null,
};
let patchesInstalled = false;

function isFenghuoPrivateActive() {
	if (!_status.fhPrivate || !_status.fhPrivate.owner) return false;
	if (_status.fhBattleEnded) return false;
	try {
		return typeof get?.mode === "function" ? get.mode() === MODE_NAME : lib?.config?.mode === MODE_NAME;
	} catch {
		return lib?.config?.mode === MODE_NAME;
	}
}

/** 判断某张卡牌当前是否位于仁库、连接牌等挂载在 ui.special 下的全局共享牌区 */
function isCardInCommonSharedArea(card) {
	if (!card) return false;
	if (Array.isArray(_status.renku) && _status.renku.includes(card)) return true;
	if (Array.isArray(_status.sxrmConnectCards) && _status.sxrmConnectCards.includes(card)) return true;
	if (lib.commonArea && typeof lib.commonArea.values === "function") {
		for (const area of lib.commonArea.values()) {
			const key = area?.areaStatusName;
			if (key && Array.isArray(_status[key]) && _status[key].includes(card)) return true;
		}
	}
	return false;
}

/** 校验某张私人卡牌当前确实静置在私人牌堆/私人弃牌堆中（未被角色持有、未在公共牌堆、处理区或仁库等共享特殊区） */
function isCardRestingInPrivate(card) {
	if (!card || !card._fhPrivateOwner || card._selfDestroyed) return false;
	const parent = card.parentNode;
	if (!parent) return false;
	if (parent !== ui.special) return false;
	if (card.destiny && card.destiny !== ui.special) return false;
	if (isCardInCommonSharedArea(card)) return false;
	try {
		if (get.owner(card, "judge")) return false;
	} catch {
		// 忽略孤立节点 owner 查询异常
	}
	return true;
}

/** 清理私人牌堆与私人弃牌堆中的失效/重复引用，防止已被拿走的牌在洗牌时被强抢回牌堆 */
export function purgeStalePrivateRefs() {
	const st = _status.fhPrivate;
	if (!st) return false;
	let changed = false;
	const seen = new Set();

	const nextPile = [];
	for (const c of st.pile || []) {
		if (!seen.has(c) && isCardRestingInPrivate(c)) {
			seen.add(c);
			nextPile.push(c);
		} else {
			changed = true;
		}
	}

	const nextDiscard = [];
	for (const c of st.discard || []) {
		if (!seen.has(c) && isCardRestingInPrivate(c)) {
			seen.add(c);
			nextDiscard.push(c);
		} else {
			changed = true;
		}
	}

	if (changed) {
		st.pile = nextPile;
		st.discard = nextDiscard;
		syncPrivateMark(st.owner);
	}
	return changed;
}

/** 将某张/某些牌从私人牌堆与私人弃牌堆索引中安全摘除（供 gain/equip/addJudge 等转移后同步调用） */
export function detachPrivateCards(cards) {
	const st = _status.fhPrivate;
	if (!st || !cards) return 0;
	const list = Array.isArray(cards) ? cards : [cards];
	let removed = 0;
	for (const c of list) {
		if (!c) continue;
		const pIdx = st.pile.indexOf(c);
		if (pIdx !== -1) {
			st.pile.splice(pIdx, 1);
			removed++;
		}
		const dIdx = st.discard.indexOf(c);
		if (dIdx !== -1) {
			st.discard.splice(dIdx, 1);
			removed++;
		}
	}
	if (removed > 0) syncPrivateMark(st.owner);
	return removed;
}

/** 初始化本场战斗的玩家私人牌堆 */
export function initPrivatePile(player, deckEntries) {
	const cards = [];
	for (const entry of deckEntries) {
		const cardName = lib.card[entry.name] ? entry.name : "sha";
		const nature = cardName === "sha" && entry.nature ? entry.nature : undefined;
		const card = game.createCard(cardName, entry.suit || "spade", entry.number || 7, nature);
		card._fhPrivateOwner = true;
		card._fhDeckUid = entry.uid;
		if (ui.special) ui.special.appendChild(card);
		cards.push(card);
	}
	_status.fhPrivate = {
		owner: player,
		pile: shuffle(cards),
		discard: [],
		onChange: null,
	};
	ensurePileDomMethodPatches();
	syncPrivateMark(player);
}

export function syncPrivateMark(player) {
	const st = _status.fhPrivate;
	if (!st || !player) return;
	player.storage.fh_private_pile = st.pile.slice();
	try {
		player.markSkill("fh_private_pile");
	} catch {
		// 忽略角色未挂载或战后销毁期间的标记更新异常
	}
	if (typeof st.onChange === "function") st.onChange();
}

export function getPrivatePileState() {
	return _status.fhPrivate || { pile: [], discard: [], owner: null };
}

/** 清理本场战斗的私人牌堆状态与残留 DOM 节点（用于无刷新返回地图/连战） */
export function clearPrivatePile() {
	const st = _status.fhPrivate;
	if (st) {
		st.onChange = null;
		for (const c of [...(st.pile || []), ...(st.discard || [])]) {
			if (c && typeof c.remove === "function") c.remove();
		}
		st.pile = [];
		st.discard = [];
		st.owner = null;
	}
	_status.fhPrivate = null;
}

/** 安全归置卡牌 DOM 至 ui.special，清除悬空动画与公共弃牌堆引用 */
function parkCardInPrivateSpecial(card) {
	if (!card) return;
	if (typeof card.fix === "function") card.fix();
	delete card.destiny;
	card.classList?.remove?.("glow", "glows", "thrownhighlight", "removing");
	if (_status.discarded && typeof _status.discarded.remove === "function") {
		_status.discarded.remove(card);
	}
	if (ui.special && card.parentNode !== ui.special) {
		ui.special.appendChild(card);
	}
}

/** 私人牌堆洗回（先清理失效引用并强制回收全部残留弃牌，再将私人弃牌堆随机洗入私人牌堆） */
function washPrivatePile() {
	const st = _status.fhPrivate;
	if (!st) return false;
	reclaimPrivateDiscards({ includeEternal: true });
	purgeStalePrivateRefs();
	if (!st.discard.length) return false;
	const fresh = st.discard.filter(isCardRestingInPrivate);
	st.discard = [];
	if (!fresh.length) {
		syncPrivateMark(st.owner);
		return false;
	}
	st.pile = st.pile.concat(shuffle(fresh));
	if (st.owner) {
		game.log(st.owner, "将私人弃牌堆洗回了私人牌堆");
	}
	syncPrivateMark(st.owner);
	return true;
}

/**
 * 从私人牌堆抽取 n 张牌（默认从牌堆顶抽，支持 bottom=true 从牌堆底抽与 putBack=true 仅检视放回原位）
 * - 私人牌堆与私人弃牌堆初始/洗回均经过随机打乱，故无控顶时从顶抽等价于随机抽，且完整支持观星置顶/置底与牌堆底摸牌
 * - 不足时自动将私人弃牌堆洗回；若私人牌全在手牌/场上且 allowPublicFallback=true（如判定），可安全借公共牌防卡死
 */
export function pullFromPrivatePile(n, { bottom = false, putBack = false, allowPublicFallback = false } = {}) {
	const st = _status.fhPrivate;
	if (!st || typeof n !== "number" || n <= 0) return [];
	purgeStalePrivateRefs();
	const out = [];
	for (let i = 0; i < n; i++) {
		if (st.pile.length === 0) {
			if (!washPrivatePile() || st.pile.length === 0) break;
		}
		const card = bottom ? st.pile.pop() : st.pile.shift();
		if (!card) break;
		card.original = "c";
		out.push(card);
	}
	if (putBack && out.length) {
		if (bottom) {
			for (let i = out.length - 1; i >= 0; i--) {
				st.pile.push(out[i]);
			}
		} else {
			for (let i = out.length - 1; i >= 0; i--) {
				st.pile.unshift(out[i]);
			}
		}
	}
	// 极端情况：玩家把全部私人牌都握在手里/场上，若需强行取牌（如判定）则从公共牌堆借牌避免卡死
	if (out.length < n && allowPublicFallback) {
		const remain = n - out.length;
		const pubFn = bottom ? origEngine.getBottomCards : origEngine.getCards;
		if (typeof pubFn === "function") {
			const fallback = safeCallPublicPull(pubFn, remain, putBack);
			if (Array.isArray(fallback) && fallback.length) {
				out.push(...fallback);
			}
		}
	}
	syncPrivateMark(st.owner);
	return out;
}

/** 将私人牌按指定位置放回私人牌堆（支持 top 牌堆顶 / bottom 牌堆底 / random 随机位置 / index 指定索引） */
export function putCardsToPrivatePile(cards, { position = "bottom", index = null } = {}) {
	const st = _status.fhPrivate;
	if (!st || !cards) return;
	const list = Array.isArray(cards) ? cards : [cards];
	if (!list.length) return;
	purgeStalePrivateRefs();
	for (const card of list) {
		if (!card || card._selfDestroyed) continue;
		const pIdx = st.pile.indexOf(card);
		if (pIdx !== -1) st.pile.splice(pIdx, 1);
		const dIdx = st.discard.indexOf(card);
		if (dIdx !== -1) st.discard.splice(dIdx, 1);
		parkCardInPrivateSpecial(card);
		if (typeof index === "number" && Number.isFinite(index)) {
			const clamped = Math.max(0, Math.min(st.pile.length, Math.round(index)));
			st.pile.splice(clamped, 0, card);
		} else if (position === "top") {
			st.pile.unshift(card);
		} else if (position === "random") {
			const idx = Math.floor(Math.random() * (st.pile.length + 1));
			st.pile.splice(idx, 0, card);
		} else {
			st.pile.push(card);
		}
	}
	syncPrivateMark(st.owner);
}

/** 解析无名杀 cardsGotoPile / lose(ui.cardPile) 的单张落点（完整兼容观星 top_cards + insert_index 回调） */
function resolveGotoPilePlacement(event, card) {
	if (event?.insert_card) return { position: "top", index: null };
	if (typeof event?.insert_index === "function") {
		if (Array.isArray(event.top_cards) && event.top_cards.includes(card)) {
			return { position: "top", index: null };
		}
		let ref = null;
		try {
			ref = event.insert_index(event, card);
		} catch {
			ref = null;
		}
		if (!ref) return { position: "bottom", index: null };
		if (ui.cardPile && ref === ui.cardPile.firstChild) return { position: "top", index: null };
		if (ui.cardPile && ui.cardPile.childNodes.length > 0) {
			const pubNodes = Array.from(ui.cardPile.childNodes);
			const idx = pubNodes.indexOf(ref);
			if (idx === 0) return { position: "top", index: null };
			if (idx > 0) {
				const ratio = idx / pubNodes.length;
				return { position: "bottom", index: Math.round(ratio * (_status.fhPrivate?.pile?.length || 0)) };
			}
			return { position: "random", index: null };
		}
		return { position: "top", index: null };
	}
	return { position: "bottom", index: null };
}

/** 从私人牌堆指定取出一张牌（供【危月燕】改判、【罗盘】选牌、将灵检索使用） */
export function takeSpecificPrivateCard(card) {
	const st = _status.fhPrivate;
	if (!st || !card) return false;
	const idx = st.pile.indexOf(card);
	if (idx === -1) return false;
	st.pile.splice(idx, 1);
	card.original = "c";
	syncPrivateMark(st.owner);
	return true;
}

/** 从私人牌堆按条件检索最多 limit 张卡牌（支持 top / bottom / random，可选同步摘除） */
export function findPrivatePileCards(filterFn = () => true, { start = "top", limit = 1, remove = false } = {}) {
	const st = _status.fhPrivate;
	if (!st || !st.pile.length || limit <= 0) return [];
	purgeStalePrivateRefs();
	const arr = st.pile;
	const len = arr.length;
	if (!len) return [];
	const indices = [];
	if (start === "bottom") {
		for (let i = len - 1; i >= 0; i--) indices.push(i);
	} else if (start === "random") {
		const offset = Math.floor(Math.random() * len);
		for (let k = 0; k < len; k++) indices.push((offset + k) % len);
	} else {
		for (let i = 0; i < len; i++) indices.push(i);
	}
	const found = [];
	for (const i of indices) {
		const c = arr[i];
		if (c && filterFn(c)) {
			found.push(c);
			if (found.length >= limit) break;
		}
	}
	if (remove && found.length) {
		for (const c of found) {
			const idx = st.pile.indexOf(c);
			if (idx !== -1) st.pile.splice(idx, 1);
			c.original = "c";
		}
		syncPrivateMark(st.owner);
	}
	return found;
}

/** 从私人弃牌堆按条件检索最多 limit 张卡牌（支持 top / bottom / random） */
export function findPrivateDiscardCards(filterFn = () => true, { start = "top", limit = 1 } = {}) {
	const st = _status.fhPrivate;
	if (!st || !st.discard.length || limit <= 0) return [];
	purgeStalePrivateRefs();
	const arr = st.discard;
	const len = arr.length;
	if (!len) return [];
	const indices = [];
	if (start === "bottom") {
		for (let i = len - 1; i >= 0; i--) indices.push(i);
	} else if (start === "random") {
		const offset = Math.floor(Math.random() * len);
		for (let k = 0; k < len; k++) indices.push((offset + k) % len);
	} else {
		for (let i = 0; i < len; i++) indices.push(i);
	}
	const found = [];
	for (const i of indices) {
		const c = arr[i];
		if (c && filterFn(c)) {
			found.push(c);
			if (found.length >= limit) break;
		}
	}
	return found;
}

/** 将手气卡换牌等退回的卡牌放回私人牌堆（供 gameDraw.otherPile.discard 使用） */
export function returnCardToPrivatePile(card) {
	putCardsToPrivatePile(card, { position: "random" });
}

/** 判断卡牌是否带有跨回合保留于弃牌堆检索的 eternal_* 永久标记（如【绮琴】） */
function hasEternalGaintag(card) {
	return Boolean(Array.isArray(card?.gaintag) && card.gaintag.some(tag => typeof tag === "string" && tag.startsWith("eternal_")));
}

/** 私人牌进入弃牌堆后归档，带永久标记的牌保留到私人洗牌前，供【绮琴】等直接检索。 */
export function reclaimPrivateDiscards({ includeEternal = false } = {}) {
	const st = _status.fhPrivate;
	if (!st || !ui.discardPile) return;
	const toMove = [];
	for (const node of Array.from(ui.discardPile.childNodes)) {
		if (node && node._fhPrivateOwner) {
			if (!includeEternal && hasEternalGaintag(node)) continue;
			toMove.push(node);
		}
	}
	if (!toMove.length) return;
	for (const card of toMove) {
		const pIdx = st.pile.indexOf(card);
		if (pIdx !== -1) st.pile.splice(pIdx, 1);
		if (!st.discard.includes(card)) {
			st.discard.push(card);
		}
		parkCardInPrivateSpecial(card);
	}
	syncPrivateMark(st.owner);
}

/** 将误入公共牌堆（ui.cardPile）的玩家私人卡牌按指定方向归回私人牌堆，绝不污染公共牌堆 */
export function reclaimPrivateFromCardPile(positionHint = "bottom") {
	const st = _status.fhPrivate;
	if (!st || !ui.cardPile) return 0;
	const toMove = [];
	for (const node of Array.from(ui.cardPile.childNodes)) {
		if (node && node._fhPrivateOwner) {
			toMove.push(node);
		}
	}
	if (!toMove.length) return 0;
	// 若是置顶，反向逐张 unshift 以保留原始顶至底顺序
	const ordered = positionHint === "top" ? toMove.slice().reverse() : toMove;
	putCardsToPrivatePile(ordered, { position: positionHint });
	if (typeof game.updateRoundNumber === "function") game.updateRoundNumber();
	return toMove.length;
}

/** 读取当前私人弃牌堆中的所有有效卡牌副本（供将灵/宝物等“弃牌堆”类技能兼容检索） */
export function getPrivateDiscardCards() {
	const st = _status.fhPrivate;
	if (!st || !Array.isArray(st.discard)) return [];
	purgeStalePrivateRefs();
	return st.discard.filter(Boolean);
}

/** 判断某张卡牌当前是否有效位于私人牌堆 */
export function isCardInPrivatePile(card) {
	const st = _status.fhPrivate;
	if (!st || !card || !Array.isArray(st.pile)) return false;
	if (!st.pile.includes(card)) return false;
	return isCardRestingInPrivate(card);
}

/** 判断某张卡牌当前是否有效位于私人弃牌堆 */
export function isCardInPrivateDiscard(card) {
	const st = _status.fhPrivate;
	if (!st || !card || !Array.isArray(st.discard)) return false;
	if (!st.discard.includes(card)) return false;
	return isCardRestingInPrivate(card);
}

/** 从私人弃牌堆安全摘除指定卡牌并同步标记（调用方随后可直接 gain 获得，避免残留重复引用） */
export function takeCardsFromPrivateDiscard(cards) {
	const st = _status.fhPrivate;
	if (!st || !Array.isArray(st.discard) || !st.discard.length) return [];
	const list = Array.isArray(cards) ? cards : [cards];
	const removed = [];
	for (const c of list) {
		const idx = st.discard.indexOf(c);
		if (idx !== -1) {
			st.discard.splice(idx, 1);
			removed.push(c);
		}
	}
	if (removed.length) syncPrivateMark(st.owner);
	return removed;
}

// ======================== 引擎级内存态牌堆兼容补丁（战后 100% 还原） ========================

/** 判断当前事件是否属于「玩家结束阶段观星」（方案 B：改走公共牌堆，用于安排下家敌人/副将的判定与摸牌） */
function isEndPhasePublicGuanxing(ev) {
	if (!ev || ev.name !== "chooseToGuanxing") return false;
	const owner = _status.fhPrivate?.owner;
	if (!owner || ev.player !== owner) return false;
	let cur = ev;
	let depth = 0;
	while (cur && depth < 6) {
		if (cur.name === "phaseJieshu" || cur.name === "phaseEnd") return true;
		const trigName = cur.triggername || "";
		if (trigName.startsWith("phaseJieshu") || trigName === "phaseEnd" || trigName === "phaseAfter") return true;
		const trig = typeof cur.getTrigger === "function" ? cur.getTrigger() : cur._trigger;
		if (trig && (trig.name === "phaseJieshu" || trig.name === "phaseEnd")) return true;
		cur = typeof cur.getParent === "function" ? cur.getParent() : cur.parent;
		depth++;
	}
	return false;
}

/** 为玩家观星弹窗自动补全牌堆归属前缀，避免私人牌堆与公共牌堆混淆 */
function tagGuanxingPrompt(ev, prefix) {
	if (!ev || ev.name !== "chooseToGuanxing") return;
	const base = ev.prompt || "点击或拖动将牌移动到牌堆顶或牌堆底";
	if (!base.startsWith("【")) {
		ev.prompt = `${prefix}${base}`;
	}
}

/** 判断当前事件调用栈是否由玩家主将主导且应路由至私人牌堆（兼容 swapControl 临时控敌 _trueMe 与多层嵌套子事件） */
function isPlayerPrivatePileContext() {
	if (!isFenghuoPrivateActive()) return false;
	const owner = _status.fhPrivate.owner;
	const ev = _status.event;
	if (!ev) return false;
	if (isEndPhasePublicGuanxing(ev)) return false;
	// 取最近的事件操作者，同时保留整条事件链上公共发牌、五谷等共享牌池的优先级。
	const seen = new Set();
	let actor;
	let cur = ev;
	while (cur && !seen.has(cur)) {
		seen.add(cur);
		if (PUBLIC_SHARED_EVENTS.has(cur.name)) return false;
		if (cur.name === "useCard" && (cur.card?.name === "wugu" || cur.card?.name === "zhulu_card")) return false;
		if (cur._fhForcePublicPile) return false;
		actor ??= cur.player;
		if (actor && actor !== owner) return false;
		cur = typeof cur.getParent === "function" ? cur.getParent(1, true) : cur.parent;
	}
	return actor === owner;
}

/** 为防止公共牌堆与公共弃牌堆双空触发原生 game.over("平局")，提前检查并安全兜底 */
function ensurePublicPileHasCards(need = 1) {
	if (!ui.cardPile || !ui.discardPile) return;
	reclaimPrivateFromCardPile("bottom");
	// 公共牌足够时不触碰尚在结算或需由【绮琴】等技能检索的弃牌。
	if (ui.cardPile.childNodes.length >= need) return;
	const totalAvail = ui.cardPile.childNodes.length + Array.from(ui.discardPile.childNodes).filter(card => !card._fhPrivateOwner).length;
	if (totalAvail >= need) return;
	// 极端情况：公共牌全被场上角色握在手中，临时补发一套应急公共牌并记 1 次洗牌（仍受 10 次洗牌判负规则制约）
	const emergencyPool = [
		["spade", 7, "sha"],
		["club", 8, "sha"],
		["heart", 10, "sha", "fire"],
		["spade", 6, "sha", "thunder"],
		["heart", 2, "shan"],
		["diamond", 6, "shan"],
		["heart", 6, "tao"],
		["club", 9, "jiu"],
		["spade", 3, "guohe"],
		["heart", 8, "wuzhong"],
		["spade", 6, "lebu"],
		["club", 4, "bingliang"],
	];
	const addCount = Math.max(need + 6, 12);
	for (let i = 0; i < addCount; i++) {
		const spec = emergencyPool[i % emergencyPool.length];
		const cardName = lib.card[spec[2]] ? spec[2] : "sha";
		const card = game.createCard(cardName, spec[0], spec[1], cardName === "sha" ? spec[3] : undefined);
		ui.cardPile.appendChild(card);
	}
	game.shuffleNumber = (game.shuffleNumber || 0) + 1;
	game.log("公共牌堆告急，紧急补充援军牌库（洗牌计数 +1）");
	if (Array.isArray(lib.onwash)) {
		for (const fn of lib.onwash.slice()) {
			try {
				fn();
			} catch {
				// 忽略监听异常
			}
		}
	}
	if (typeof game.updateRoundNumber === "function") game.updateRoundNumber();
}

/** 安全调用原生公共牌堆抽牌，避免双空误触 game.over("平局") */
function safeCallPublicPull(origFn, num, putBack) {
	const want = typeof num === "number" ? num : 1;
	if (want > 0) ensurePublicPileHasCards(want);
	return origFn.call(get, num, putBack);
}

/** 将 get.cardPile 风格的 pattern 编译为卡牌过滤函数 */
function compileCardPattern(pattern) {
	if (pattern === true) return () => true;
	if (typeof pattern === "function") return pattern;
	if (typeof pattern === "string") return card => card.name === pattern;
	if (pattern && typeof pattern === "object") {
		const entries = Object.entries(pattern).map(([key, filterVal]) => ({
			key,
			filterVal,
			isArray: Array.isArray(filterVal),
		}));
		return card => {
			for (const { key, filterVal, isArray } of entries) {
				const value = card[key];
				if (!value) continue;
				if ((!isArray && value !== filterVal) || (isArray && !filterVal.includes(value))) {
					return false;
				}
			}
			return true;
		};
	}
	return null;
}

/** 为 ui.cardPile / ui.discardPile 挂载可逆 DOM 直写拦截，兼容直接调用 insertBefore / appendChild 的旧式技能与 phaseDraw.attachDraw */
function ensurePileDomMethodPatches() {
	if (!patchesInstalled) return;
	if (ui.cardPile && ui.cardPile !== origEngine.cardPileEl) {
		if (origEngine.cardPileEl) {
			if (origEngine.cardPileInsertBefore) origEngine.cardPileEl.insertBefore = origEngine.cardPileInsertBefore;
			if (origEngine.cardPileAppendChild) origEngine.cardPileEl.appendChild = origEngine.cardPileAppendChild;
			if (origEngine.cardPileRemoveChild) origEngine.cardPileEl.removeChild = origEngine.cardPileRemoveChild;
		}
		const pileEl = ui.cardPile;
		const origInsertBefore = pileEl.insertBefore;
		const origAppendChild = pileEl.appendChild;
		const origRemoveChild = pileEl.removeChild;
		origEngine.cardPileEl = pileEl;
		origEngine.cardPileInsertBefore = origInsertBefore;
		origEngine.cardPileAppendChild = origAppendChild;
		origEngine.cardPileRemoveChild = origRemoveChild;

		const wrappedInsertBefore = function fhCardPileInsertBefore(node, refNode) {
			if (isFenghuoPrivateActive() && node && node._fhPrivateOwner) {
				const st = _status.fhPrivate;
				let placement = { position: "top", index: null };
				if (!refNode) {
					placement = { position: "bottom", index: null };
				} else if (st?.pile?.includes(refNode)) {
					placement = { position: "bottom", index: st.pile.indexOf(refNode) };
				} else if (refNode === this.firstChild) {
					placement = { position: "top", index: null };
				} else if (this.childNodes?.length > 0) {
					const pubNodes = Array.from(this.childNodes);
					const idx = pubNodes.indexOf(refNode);
					if (idx === 0) {
						placement = { position: "top", index: null };
					} else if (idx > 0) {
						const ratio = idx / pubNodes.length;
						placement = { position: "bottom", index: Math.round(ratio * (st?.pile?.length || 0)) };
					}
				}
				putCardsToPrivatePile([node], placement);
				if (typeof game.updateRoundNumber === "function") game.updateRoundNumber();
				return node;
			}
			return origInsertBefore.call(this, node, refNode);
		};
		wrappedInsertBefore._fhPileWrapped = true;
		pileEl.insertBefore = wrappedInsertBefore;

		const wrappedAppendChild = function fhCardPileAppendChild(node) {
			if (isFenghuoPrivateActive() && node && node._fhPrivateOwner) {
				putCardsToPrivatePile([node], { position: "bottom", index: null });
				if (typeof game.updateRoundNumber === "function") game.updateRoundNumber();
				return node;
			}
			return origAppendChild.call(this, node);
		};
		wrappedAppendChild._fhPileWrapped = true;
		pileEl.appendChild = wrappedAppendChild;

		const wrappedRemoveChild = function fhCardPileRemoveChild(node) {
			if (isFenghuoPrivateActive() && node && node._fhPrivateOwner && node.parentNode !== this) {
				detachPrivateCards([node]);
				return node;
			}
			return origRemoveChild.call(this, node);
		};
		wrappedRemoveChild._fhPileWrapped = true;
		pileEl.removeChild = wrappedRemoveChild;
	}

	if (ui.discardPile && ui.discardPile !== origEngine.discardPileEl) {
		if (origEngine.discardPileEl && origEngine.discardPileRemoveChild) {
			origEngine.discardPileEl.removeChild = origEngine.discardPileRemoveChild;
		}
		const discEl = ui.discardPile;
		const origDiscRemoveChild = discEl.removeChild;
		origEngine.discardPileEl = discEl;
		origEngine.discardPileRemoveChild = origDiscRemoveChild;
		const wrappedDiscRemoveChild = function fhDiscardPileRemoveChild(node) {
			if (isFenghuoPrivateActive() && node && node._fhPrivateOwner && node.parentNode !== this) {
				detachPrivateCards([node]);
				return node;
			}
			return origDiscRemoveChild.call(this, node);
		};
		wrappedDiscRemoveChild._fhPileWrapped = true;
		discEl.removeChild = wrappedDiscRemoveChild;
	}
}

/** 安装烽火连天战斗内牌堆/牌底/弃牌堆内存态兼容补丁（退出战斗自动 100% 还原） */
export function applyPrivatePileEnginePatches() {
	if (patchesInstalled) return;
	patchesInstalled = true;
	ensurePileDomMethodPatches();

	// 1. 包装 get.cards（牌堆顶）
	if (typeof get.cards === "function" && !get.cards._fhPileWrapped) {
		const origGetCards = get.cards;
		origEngine.getCards = origGetCards;
		const wrappedCards = function fhGetCards(num, putBack) {
			// 【雄志】先观看再尝试使用，不能使用时引擎不会另行放回这张牌。
			if (_status.event?.name === "xiongzhi" && isFenghuoPrivateActive()) putBack = true;
			if (isFenghuoPrivateActive() && isEndPhasePublicGuanxing(_status.event)) {
				tagGuanxingPrompt(_status.event, "【公共牌堆·控下家】");
				return safeCallPublicPull(origGetCards, num, putBack);
			}
			if (isPlayerPrivatePileContext()) {
				const want = typeof num === "number" ? num : 1;
				if (_status.event?.name === "chooseToGuanxing") {
					tagGuanxingPrompt(_status.event, "【私人牌堆】");
				}
				// 常规 player.draw 已由 fh_private_pile 的 drawBefore 接管走纯私人牌堆；
				// 此处由技能直接调用的 get.cards（如谋诸葛亮/标界诸葛亮观星、孤熠、七星、判定、拼点及亮牌顶技能）
				// 优先从私人牌堆抽取并自动洗回私人弃牌堆，仅当私人牌堆与私人弃牌堆彻底双空凑不够张数时，
				// 临时从公共牌堆借出差额（不带私人标记、用完/放回仍归公共牌堆），避免空观星、白耗次数或选牌卡死。
				return pullFromPrivatePile(want, { putBack: Boolean(putBack), allowPublicFallback: true });
			}
			if (isFenghuoPrivateActive()) {
				return safeCallPublicPull(origGetCards, num, putBack);
			}
			return origGetCards.call(this, num, putBack);
		};
		wrappedCards._fhPileWrapped = true;
		get.cards = wrappedCards;
	}

	// 2. 包装 get.bottomCards（牌堆底）
	if (typeof get.bottomCards === "function" && !get.bottomCards._fhPileWrapped) {
		const origGetBottomCards = get.bottomCards;
		origEngine.getBottomCards = origGetBottomCards;
		const wrappedBottomCards = function fhGetBottomCards(num, putBack) {
			if (isPlayerPrivatePileContext()) {
				const want = typeof num === "number" ? num : 1;
				return pullFromPrivatePile(want, { bottom: true, putBack: Boolean(putBack), allowPublicFallback: true });
			}
			if (isFenghuoPrivateActive()) {
				const res = safeCallPublicPull(origGetBottomCards, num, putBack);
				// 记录非玩家角色直接调用 get.bottomCards 取走的牌，供【虎痴】等牌堆底监听技识别
				if (!putBack && Array.isArray(res) && res.length) {
					const actor = _status.event?.player;
					if (actor && actor !== _status.fhPrivate.owner) {
						for (const c of res) {
							c._fhDrawnFromBottomBy = actor.playerid;
							c._fhDrawnFromBottomTurn = game.phaseNumber || 0;
						}
					}
				}
				return res;
			}
			return origGetBottomCards.call(this, num, putBack);
		};
		wrappedBottomCards._fhPileWrapped = true;
		get.bottomCards = wrappedBottomCards;
	}

	// 3. 包装 get.cardPile（同时覆盖 get.cardPile2 与 get.discardPile）
	if (typeof get.cardPile === "function" && !get.cardPile._fhPileWrapped) {
		const origGetCardPile = get.cardPile;
		origEngine.getCardPile = origGetCardPile;
		const wrappedCardPile = function fhGetCardPile(pattern, position, start = "top") {
			if (isFenghuoPrivateActive() && isPlayerPrivatePileContext()) {
				const matcher = compileCardPattern(pattern);
				if (matcher) {
					if (position === "discardPile") {
						// 玩家检索弃牌堆：先查私人弃牌堆，再查公共弃牌堆
						const privDisc = findPrivateDiscardCards(matcher, { start, limit: 1 });
						if (privDisc.length) return privDisc[0];
						return origGetCardPile.call(this, pattern, position, start);
					}
					if (position === "cardPile") {
						// 玩家检索牌堆：优先查私人牌堆，不足时回退公共牌堆
						const priv = findPrivatePileCards(matcher, { start, limit: 1, remove: false });
						if (priv.length) return priv[0];
						return origGetCardPile.call(this, pattern, position, start);
					}
					if (!position || position === true || position === "field") {
						if (start === "bottom") {
							const privDisc = findPrivateDiscardCards(matcher, { start: "bottom", limit: 1 });
							if (privDisc.length) return privDisc[0];
							const priv = findPrivatePileCards(matcher, { start: "bottom", limit: 1, remove: false });
							if (priv.length) return priv[0];
						} else {
							const priv = findPrivatePileCards(matcher, { start, limit: 1, remove: false });
							if (priv.length) return priv[0];
							const privDisc = findPrivateDiscardCards(matcher, { start, limit: 1 });
							if (privDisc.length) return privDisc[0];
						}
					}
				}
			}
			return origGetCardPile.call(this, pattern, position, start);
		};
		wrappedCardPile._fhPileWrapped = true;
		get.cardPile = wrappedCardPile;
	}

	// 4. 包装 game.$cardsGotoPile：拦截私人牌，精准放回私人牌堆顶/底/指定位置，严防进入公共牌堆
	if (typeof game.$cardsGotoPile === "function" && !game.$cardsGotoPile._fhPileWrapped) {
		const origGotoPileDom = game.$cardsGotoPile;
		origEngine.cardsGotoPileDom = origGotoPileDom;
		const wrappedGotoPile = function fhCardsGotoPileDom(event) {
			if (!isFenghuoPrivateActive() || !Array.isArray(event?.cards) || !event.cards.length) {
				return origGotoPileDom.call(this, event);
			}
			const privCards = [];
			const pubCards = [];
			for (const c of event.cards) {
				if (c && c._fhPrivateOwner) privCards.push(c);
				else pubCards.push(c);
			}
			if (privCards.length) {
				for (const c of privCards) {
					if (typeof c.willBeDestroyed === "function" && c.willBeDestroyed("cardPile", null, event)) {
						c.selfDestroy?.(event);
						continue;
					}
					const placement = resolveGotoPilePlacement(event, c);
					putCardsToPrivatePile([c], placement);
				}
			}
			if (pubCards.length) {
				const saved = event.cards;
				event.cards = pubCards;
				try {
					origGotoPileDom.call(this, event);
				} finally {
					event.cards = saved;
				}
			} else if (typeof game.updateRoundNumber === "function") {
				game.updateRoundNumber();
			}
		};
		wrappedGotoPile._fhPileWrapped = true;
		game.$cardsGotoPile = wrappedGotoPile;
	}

	// 5. 公共洗牌同步收集弃牌。暂存带永久标记的私人牌，收集完仍放回弃牌区。
	if (typeof game.washCard === "function" && !game.washCard._fhPileWrapped) {
		const origWashCard = game.washCard;
		origEngine.washCard = origWashCard;
		const wrappedWashCard = function fhWashCard() {
			if (!isFenghuoPrivateActive()) return origWashCard.call(this);
			reclaimPrivateDiscards();
			reclaimPrivateFromCardPile("bottom");
			const discard = ui.discardPile;
			const held = document.createDocumentFragment();
			for (const card of Array.from(discard.childNodes)) {
				if (card._fhPrivateOwner) held.appendChild(card);
			}
			try {
				return origWashCard.call(this);
			} finally {
				discard.appendChild(held);
			}
		};
		wrappedWashCard._fhPileWrapped = true;
		game.washCard = wrappedWashCard;
	}

	// 5b. 包装 get.position：让静置在 ui.special 内的私人弃牌堆/私人牌堆卡牌对 get.position(card[, true]) 精确映射为 "d" / "c"，
	//     完整兼容全武将库 180+ 处 `get.position(card, true) === "d"` 弃牌回收技、card.isInPile() 与拼点中断延迟清理
	if (typeof get.position === "function" && !get.position._fhPileWrapped) {
		const origGetPosition = get.position;
		origEngine.getPosition = origGetPosition;
		const wrappedPosition = function fhGetPosition(card, ordering) {
			const pos = origGetPosition.call(this, card, ordering);
			if (pos === "s" && isFenghuoPrivateActive() && card && card._fhPrivateOwner) {
				if (isCardInPrivateDiscard(card)) return "d";
				if (isCardInPrivatePile(card)) return "c";
			}
			return pos;
		};
		wrappedPosition._fhPileWrapped = true;
		get.position = wrappedPosition;
	}

	// 6. 包装 Array.prototype.filterInD / someInD / everyInD：让私人弃牌堆中的有效牌被引擎识别为处于弃牌堆 "d"
	if (typeof Array.prototype.filterInD === "function" && !Array.prototype.filterInD._fhPileWrapped) {
		const origFilterInD = Array.prototype.filterInD;
		origEngine.filterInD = origFilterInD;
		const wrappedFilterInD = function fhFilterInD(pos = "o") {
			if (typeof pos !== "string") pos = "o";
			if (!isFenghuoPrivateActive() || !pos.includes("d")) {
				return origFilterInD.call(this, pos);
			}
			return this.filter(card => pos.includes(get.position(card, true)) || isCardInPrivateDiscard(card));
		};
		wrappedFilterInD._fhPileWrapped = true;
		Object.defineProperty(Array.prototype, "filterInD", {
			configurable: true,
			enumerable: false,
			writable: true,
			value: wrappedFilterInD,
		});
	}
	if (typeof Array.prototype.someInD === "function" && !Array.prototype.someInD._fhPileWrapped) {
		const origSomeInD = Array.prototype.someInD;
		origEngine.someInD = origSomeInD;
		const wrappedSomeInD = function fhSomeInD(pos = "o") {
			if (typeof pos !== "string") pos = "o";
			if (!isFenghuoPrivateActive() || !pos.includes("d")) {
				return origSomeInD.call(this, pos);
			}
			return this.some(card => pos.includes(get.position(card, true)) || isCardInPrivateDiscard(card));
		};
		wrappedSomeInD._fhPileWrapped = true;
		Object.defineProperty(Array.prototype, "someInD", {
			configurable: true,
			enumerable: false,
			writable: true,
			value: wrappedSomeInD,
		});
	}
	if (typeof Array.prototype.everyInD === "function" && !Array.prototype.everyInD._fhPileWrapped) {
		const origEveryInD = Array.prototype.everyInD;
		origEngine.everyInD = origEveryInD;
		const wrappedEveryInD = function fhEveryInD(pos = "o") {
			if (typeof pos !== "string") pos = "o";
			if (!isFenghuoPrivateActive() || !pos.includes("d")) {
				return origEveryInD.call(this, pos);
			}
			return this.every(card => pos.includes(get.position(card, true)) || isCardInPrivateDiscard(card));
		};
		wrappedEveryInD._fhPileWrapped = true;
		Object.defineProperty(Array.prototype, "everyInD", {
			configurable: true,
			enumerable: false,
			writable: true,
			value: wrappedEveryInD,
		});
	}

	patchPileSkills();
}

/** 预览只展示当前确定的顺序。不能因 AI 评分、过滤或打开面板提前洗牌、补牌或触发判负。 */
function peekPileCards(num, bottom = false) {
	if (!(num > 0)) return [];
	const st = _status.fhPrivate;
	const cards = [];
	for (let i = 0; i < st.pile.length; i++) {
		const card = st.pile[bottom ? st.pile.length - i - 1 : i];
		if (isCardRestingInPrivate(card)) cards.push(card);
		if (cards.length >= num) return cards;
	}
	if (st.discard.some(isCardRestingInPrivate) || Array.from(ui.discardPile.childNodes).some(c => c._fhPrivateOwner)) return cards;
	// 私人牌已全部取尽且没有可洗回的牌时，实际取牌才会接着使用公共牌堆。
	const pub = Array.from(ui.cardPile.childNodes).filter(c => !c._fhPrivateOwner);
	const need = num - cards.length;
	return cards.concat(bottom ? pub.slice(-need).reverse() : pub.slice(0, need));
}

/** 适配直接读取公共牌堆 DOM 或 pileTop 的原版技能。仅替换主将的读取，退出时逐项还原。 */
function patchPileSkills() {
	const skills = lib.skill;
	function patch(target, key, actor, read) {
		const original = target?.[key];
		if (typeof original !== "function" || original._fhPileWrapped) return;
		const wrapped = function (...args) {
			if (!isFenghuoPrivateActive() || game.online || actor(...args) !== _status.fhPrivate.owner) return original.apply(this, args);
			return read.call(this, original, ...args);
		};
		wrapped._fhPileWrapped = true;
		origEngine.skillMethods.push({ target, key, original, wrapped });
		target[key] = wrapped;
	}
	const first = player => player;
	const second = (_, player) => player;
	const current = () => _status.event?.player;
	patch(skills.olsbzhitian, "getCards", first, (_, player) => peekPileCards(Math.max(1, 7 - player.countMark("olsbzhitian"))));
	patch(skills.smyyingshi, "getCards", first, (_, player) => peekPileCards(player.maxHp));
	patch(
		skills.olxiaofan,
		"onChooseToUse",
		event => event.player,
		(_, event) => {
			if (Array.isArray(event.olxiaofan_cards)) return;
			const cards = peekPileCards(skills.olxiaofan.getNum(event.player) + 1, true);
			if (cards.length) event.set("olxiaofan_cards", cards);
		}
	);

	// 仅在同步的提示、AI 和视为牌计算期间提供私顶，避免改写其他角色的公共牌堆缓存。
	function withTop(original, ...args) {
		const top = peekPileCards(1)[0];
		if (!top && original === originalYangView) return null;
		const publicTop = _status.pileTop;
		try {
			_status.pileTop = top;
			return original.apply(this, args);
		} finally {
			_status.pileTop = publicTop;
		}
	}
	const originalYangView = skills.olsbzhijue?.subSkill?.yang?.viewAs;
	patch(skills.spshicai, "prompt", current, withTop);
	patch(skills.spshicai, "check", current, withTop);
	patch(skills.spshicai2?.intro, "mark", (_dialog, _content, player) => player, withTop);
	patch(skills.olsbzhitian?.subSkill?.huogong, "filter", second, withTop);
	patch(skills.olsbzhijue, "filter", second, function (original, event, player) {
		return (player.storage.olsbzhijue || peekPileCards(1).length > 0) && original.call(this, event, player);
	});
	patch(skills.olsbzhijue?.chooseButton, "prompt", second, withTop);
	patch(skills.olsbzhijue?.subSkill?.yang, "viewAs", second, withTop);
}

/** 卸载并 100% 还原牌堆兼容补丁 */
export function restorePrivatePileEnginePatches() {
	if (!patchesInstalled) return;
	patchesInstalled = false;
	if (origEngine.getCards) {
		get.cards = origEngine.getCards;
		origEngine.getCards = null;
	}
	if (origEngine.getBottomCards) {
		get.bottomCards = origEngine.getBottomCards;
		origEngine.getBottomCards = null;
	}
	if (origEngine.getCardPile) {
		get.cardPile = origEngine.getCardPile;
		origEngine.getCardPile = null;
	}
	if (origEngine.getPosition) {
		get.position = origEngine.getPosition;
		origEngine.getPosition = null;
	}
	if (origEngine.cardsGotoPileDom) {
		game.$cardsGotoPile = origEngine.cardsGotoPileDom;
		origEngine.cardsGotoPileDom = null;
	}
	if (origEngine.washCard) {
		game.washCard = origEngine.washCard;
		origEngine.washCard = null;
	}
	if (origEngine.filterInD) {
		Object.defineProperty(Array.prototype, "filterInD", {
			configurable: true,
			enumerable: false,
			writable: true,
			value: origEngine.filterInD,
		});
		origEngine.filterInD = null;
	}
	if (origEngine.someInD) {
		Object.defineProperty(Array.prototype, "someInD", {
			configurable: true,
			enumerable: false,
			writable: true,
			value: origEngine.someInD,
		});
		origEngine.someInD = null;
	}
	if (origEngine.everyInD) {
		Object.defineProperty(Array.prototype, "everyInD", {
			configurable: true,
			enumerable: false,
			writable: true,
			value: origEngine.everyInD,
		});
		origEngine.everyInD = null;
	}
	for (const { target, key, original, wrapped } of origEngine.skillMethods.splice(0)) {
		if (target[key] === wrapped) target[key] = original;
	}
	if (origEngine.cardPileEl) {
		if (origEngine.cardPileInsertBefore) origEngine.cardPileEl.insertBefore = origEngine.cardPileInsertBefore;
		if (origEngine.cardPileAppendChild) origEngine.cardPileEl.appendChild = origEngine.cardPileAppendChild;
		if (origEngine.cardPileRemoveChild) origEngine.cardPileEl.removeChild = origEngine.cardPileRemoveChild;
		origEngine.cardPileEl = null;
		origEngine.cardPileInsertBefore = null;
		origEngine.cardPileAppendChild = null;
		origEngine.cardPileRemoveChild = null;
	}
	if (origEngine.discardPileEl) {
		if (origEngine.discardPileRemoveChild) origEngine.discardPileEl.removeChild = origEngine.discardPileRemoveChild;
		origEngine.discardPileEl = null;
		origEngine.discardPileRemoveChild = null;
	}
}

/** 「烽火」场景技能定义（全 Async Content，分离摸牌路由、低优先级弃牌回收与实时引用同步） */
export const privatePileSkills = {
	fh_private_pile: {
		charlotte: true,
		superCharlotte: true,
		forced: true,
		silent: true,
		popup: false,
		priority: 100,
		mark: true,
		marktext: "私",
		intro: {
			name: "私人牌堆（烽火）",
			content() {
				const st = _status.fhPrivate;
				if (!st) return "暂无私人牌堆";
				return `私人牌堆剩余 ${st.pile.length} 张 · 私人弃牌堆 ${st.discard.length} 张（支持牌堆顶/牌堆底摸牌、控顶控底与判定；可点击顶部「私人牌堆」查看详情）`;
			},
			markcount() {
				return _status.fhPrivate?.pile?.length || 0;
			},
		},
		trigger: {
			player: ["drawBefore"],
		},
		filter(event, player) {
			const st = _status.fhPrivate;
			if (!st || st.owner !== player) return false;
			return !event.otherGetCards && event.num > 0;
		},
		async content(event, trigger, player) {
			const parent = typeof trigger.getParent === "function" ? trigger.getParent() : trigger.parent;
			const pendingPublicAttach = parent?.name === "phaseDraw" && Array.isArray(parent.attachDraw) ? parent.attachDraw.filter(c => c && !c._fhPrivateOwner && c.parentNode === ui.cardPile) : [];
			trigger.otherGetCards = num => {
				const out = [];
				while (out.length < num && pendingPublicAttach.length > 0) {
					const c = pendingPublicAttach.shift();
					if (c && c.parentNode === ui.cardPile) {
						c.remove();
						c.original = "c";
						out.push(c);
					}
				}
				const remain = num - out.length;
				if (remain > 0) {
					// 【寸目】【幻界】等在 drawBegin 才能确定本次摸牌方向。
					out.push(...pullFromPrivatePile(remain, { bottom: Boolean(trigger.bottom) }));
				}
				if (out.length && typeof game.updateRoundNumber === "function") {
					game.updateRoundNumber();
				}
				return out;
			};
		},
		group: ["fh_private_pile_sync", "fh_private_pile_reclaim"],
		subSkill: {
			// 实时同步：一旦私人牌被 gain / equip / addJudge / expansion / ordering / special(如仁库) 移出私人区，立即清除数组引用防幽灵牌；
			// 若被 lose 放进公共牌堆 ui.cardPile，立即精准归回私人牌堆对应位置（顶/底）防被敌人摸走。
			sync: {
				charlotte: true,
				superCharlotte: true,
				forced: true,
				silent: true,
				popup: false,
				priority: 95,
				trigger: {
					global: ["gainAfter", "equipAfter", "addJudgeAfter", "addToExpansionAfter", "cardsGotoOrderingAfter", "cardsGotoSpecialAfter", "loseAfter"],
				},
				filter(event, player, name) {
					const st = _status.fhPrivate;
					if (!st || st.owner !== player) return false;
					if (name === "loseAfter") {
						if (event.position === ui.cardPile) {
							return Boolean(event.cards?.some(c => c && c._fhPrivateOwner));
						}
						if (event.position === ui.special) {
							return Boolean(event.cards?.some(c => c && c._fhPrivateOwner && (st.pile.includes(c) || st.discard.includes(c))));
						}
						return false;
					}
					const cards = event.cards || (event.card ? [event.card] : []);
					return cards.some(c => c && c._fhPrivateOwner && (st.pile.includes(c) || st.discard.includes(c)));
				},
				async content(event, trigger) {
					if (event.triggername === "loseAfter" && trigger.position === ui.cardPile) {
						if (typeof trigger.insert_index === "function") {
							const privs = (trigger.cards || []).filter(c => c && c._fhPrivateOwner && c.parentNode === ui.cardPile);
							for (const c of privs) {
								putCardsToPrivatePile([c], resolveGotoPilePlacement(trigger, c));
							}
							reclaimPrivateFromCardPile("bottom");
						} else {
							const pos = trigger.insert_card ? "top" : "bottom";
							reclaimPrivateFromCardPile(pos);
						}
						return;
					}
					const cards = trigger.cards || (trigger.card ? [trigger.card] : []);
					detachPrivateCards(cards);
				},
			},
			// 低优先级归档：等所有同级武将/宝物/将灵的“弃牌堆/失去牌”技能（如落英、奸雄、自书、作业本等）结算完毕后，
			// 再将仍停留在公共弃牌堆中的玩家私人牌安全移入私人弃牌堆，彻底解决抢跑导致 filterInD 失效的问题。
			reclaim: {
				charlotte: true,
				superCharlotte: true,
				forced: true,
				silent: true,
				popup: false,
				lastDo: true,
				priority: -1000,
				trigger: {
					global: ["loseAfter", "loseToDiscardpileAfter", "cardsDiscardAfter", "useCardAfter", "respondAfter", "judgeAfter", "phaseAfter"],
				},
				filter(_event, player) {
					const st = _status.fhPrivate;
					if (!st || st.owner !== player) return false;
					if (ui.discardPile) {
						for (const node of ui.discardPile.childNodes) {
							if (node && node._fhPrivateOwner) return true;
						}
					}
					if (ui.cardPile) {
						for (const node of ui.cardPile.childNodes) {
							if (node && node._fhPrivateOwner) return true;
						}
					}
					return false;
				},
				async content() {
					reclaimPrivateDiscards();
					reclaimPrivateFromCardPile("bottom");
				},
			},
		},
	},
};

export const privatePileTranslate = {
	fh_private_pile: "烽火",
	fh_private_pile_info: "场景技。游戏开始时携带你的私人牌堆。你的摸牌、判定与准备阶段观星作用于你的私人牌堆；结束阶段观星作用于公共牌堆（可安排下家判定与摸牌）；你的牌进入弃牌堆归入私人弃牌堆，被放回牌堆归回私人牌堆对应位置；不足时自动洗回。",
};
