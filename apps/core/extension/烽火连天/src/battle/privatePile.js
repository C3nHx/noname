// 「烽火」场景技：私人牌堆与私人弃牌堆实现
// 严格还原官方规则：玩家从牌堆摸牌替换为从私人牌堆随机获取等量牌；玩家牌进弃牌堆归入私人弃牌堆；不足时洗回。
import { lib, game, ui, _status } from "noname";
import { shuffle } from "../core/helpers.js";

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
	syncPrivateMark(player);
}

export function syncPrivateMark(player) {
	const st = _status.fhPrivate;
	if (!st || !player) return;
	player.storage.fh_private_pile = st.pile.slice();
	player.markSkill("fh_private_pile");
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

/** 从私人牌堆随机抽取 n 张牌（不足时将私人弃牌堆洗回） */
export function pullFromPrivatePile(n) {
	const st = _status.fhPrivate;
	if (!st || n <= 0) return [];
	const out = [];
	for (let i = 0; i < n; i++) {
		if (st.pile.length === 0) {
			if (st.discard.length === 0) break;
			st.pile = shuffle(st.discard);
			st.discard = [];
			if (st.owner) {
				game.log(st.owner, "将私人弃牌堆洗回了私人牌堆");
			}
		}
		// 官方原文：从私人牌堆随机获得等量张数的牌
		const idx = Math.floor(Math.random() * st.pile.length);
		const [card] = st.pile.splice(idx, 1);
		if (card) out.push(card);
	}
	syncPrivateMark(st.owner);
	return out;
}

/** 从私人牌堆指定取出一张牌（供【危月燕】改判、【罗盘】选牌使用） */
export function takeSpecificPrivateCard(card) {
	const st = _status.fhPrivate;
	if (!st || !card) return false;
	const idx = st.pile.indexOf(card);
	if (idx === -1) return false;
	st.pile.splice(idx, 1);
	syncPrivateMark(st.owner);
	return true;
}

/** 将手气卡换牌等退回的卡牌放回私人牌堆（供 gameDraw.otherPile.discard 使用） */
export function returnCardToPrivatePile(card) {
	const st = _status.fhPrivate;
	if (!st || !card) return;
	const list = Array.isArray(card) ? card : [card];
	for (const c of list) {
		if (!st.pile.includes(c)) st.pile.push(c);
		if (ui.special) ui.special.appendChild(c);
	}
	syncPrivateMark(st.owner);
}

/** 将误入公共弃牌堆的玩家私人卡牌回收至私人弃牌堆 */
export function reclaimPrivateDiscards() {
	const st = _status.fhPrivate;
	if (!st || !ui.discardPile) return;
	const toMove = [];
	for (const node of Array.from(ui.discardPile.childNodes)) {
		if (node && node._fhPrivateOwner) {
			toMove.push(node);
		}
	}
	if (!toMove.length) return;
	for (const card of toMove) {
		if (!st.discard.includes(card) && !st.pile.includes(card)) {
			st.discard.push(card);
		}
		if (ui.special) ui.special.appendChild(card);
	}
	syncPrivateMark(st.owner);
}

/** 读取当前私人弃牌堆中的所有卡牌副本（供将灵/宝物等“弃牌堆”类技能兼容检索） */
export function getPrivateDiscardCards() {
	const st = _status.fhPrivate;
	return st && Array.isArray(st.discard) ? st.discard.filter(Boolean) : [];
}

/** 判断某张卡牌当前是否位于私人弃牌堆 */
export function isCardInPrivateDiscard(card) {
	const st = _status.fhPrivate;
	return Boolean(st && card && Array.isArray(st.discard) && st.discard.includes(card));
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

/** 「烽火」场景技能定义（全 Async Content） */
export const privatePileSkills = {
	fh_private_pile: {
		charlotte: true,
		superCharlotte: true,
		forced: true,
		silent: true,
		priority: 100,
		mark: true,
		marktext: "私",
		intro: {
			name: "私人牌堆（烽火）",
			content() {
				const st = _status.fhPrivate;
				if (!st) return "暂无私人牌堆";
				return `私人牌堆剩余 ${st.pile.length} 张 · 私人弃牌堆 ${st.discard.length} 张（可点击左上角「私人牌堆」按钮查看详情）`;
			},
			markcount() {
				return _status.fhPrivate?.pile?.length || 0;
			},
		},
		trigger: {
			player: ["drawBefore"],
			global: ["loseAfter", "cardsDiscardAfter", "useCardAfter", "respondAfter", "judgeAfter"],
		},
		filter(event, player, name) {
			const st = _status.fhPrivate;
			if (!st || st.owner !== player) return false;
			if (name === "drawBefore") {
				return !event.otherGetCards && event.num > 0;
			}
			// 检查公共弃牌堆中是否有属于玩家的私人牌
			if (!ui.discardPile) return false;
			for (const node of ui.discardPile.childNodes) {
				if (node && node._fhPrivateOwner) return true;
			}
			return false;
		},
		async content(event, trigger, player) {
			if (event.triggername === "drawBefore") {
				trigger.otherGetCards = num => pullFromPrivatePile(num);
				return;
			}
			reclaimPrivateDiscards();
		},
	},
};

export const privatePileTranslate = {
	fh_private_pile: "烽火",
	fh_private_pile_info: "场景技。游戏开始时携带你的私人牌堆。你从牌堆摸牌时改为从私人牌堆随机获得等量牌；你的牌进入弃牌堆时归入私人弃牌堆；私人牌堆不足时自动将私人弃牌堆洗回。",
};
