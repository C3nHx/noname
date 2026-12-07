// 烽火连天战斗技能与伤害结算共用辅助函数
import { lib, game, get } from "noname";
import { isCardInPrivateDiscard, takeCardsFromPrivateDiscard } from "./privatePile.js";

/** 判断伤害事件或卡牌是否带有指定属性（兼容 fire|thunder 等复合属性） */
export function hasDamageNature(target, nature) {
	if (!target) return false;
	if (!nature) {
		if (typeof target.hasNature === "function") return Boolean(target.hasNature());
		if (typeof game.hasNature === "function") return Boolean(game.hasNature(target));
		return Boolean(target.nature);
	}
	if (typeof target.hasNature === "function") return Boolean(target.hasNature(nature));
	if (typeof game.hasNature === "function") return Boolean(game.hasNature(target, nature));
	const raw = target.nature;
	if (!raw || typeof raw !== "string") return false;
	const sep = lib.natureSeparator || "|";
	return raw.split(sep).includes(nature);
}

/** 判断伤害事件是否为铁索连环传导伤害（引擎无 event.linked 字段，须查 notLink()） */
export function isLinkedDamage(event) {
	if (!event) return false;
	if (typeof event.notLink === "function") return !event.notLink();
	const parentName = event.getParent?.()?.name;
	if (parentName === "_lianhuan" || parentName === "_lianhuan2") return true;
	return Boolean(event.linked);
}

/** 安全减伤：钳制下界为 0；归零时取消伤害事件，防止负伤回血、零点伤害日志与误触 damageSource */
export function reduceDamage(trigger, amount = 1) {
	if (!trigger) return 0;
	const delta = Math.max(0, Number(amount) || 0);
	const cur = Number(trigger.num) || 0;
	const next = Math.max(0, cur - delta);
	trigger.num = next;
	if (next <= 0 && typeof trigger.cancel === "function") {
		trigger.cancel();
	}
	return next;
}

/** 判断卡牌当前是否仍处于可安全回收的弃牌堆/私人弃牌堆（或可选处理区），防止强抢他人手牌 */
export function isCardInDiscardArea(card, allowOrdering = false) {
	if (!card) return false;
	if (isCardInPrivateDiscard(card)) return true;
	const pos = get.position(card, true);
	if (pos === "d") return true;
	if (allowOrdering && pos === "o") return true;
	return false;
}

/** 筛选仍位于弃牌堆/私人弃牌堆（或处理区）的卡牌，并同步移出私人弃牌堆 */
export function claimDiscardedCards(cards, { allowOrdering = false } = {}) {
	if (!Array.isArray(cards) || !cards.length) return [];
	const live = [];
	const seen = new Set();
	for (const c of cards) {
		if (!c || seen.has(c)) continue;
		if (isCardInDiscardArea(c, allowOrdering)) {
			seen.add(c);
			live.push(c);
		}
	}
	if (live.length) takeCardsFromPrivateDiscard(live);
	return live;
}

const REVIVE_CLEAR_SKILLS = ["fh_sealed_skills", "fh_perm_sealed", "fh_yechou_debuff", "fh_manchuang_tag", "fh_jiban_tag", "fh_kui_tag", "fh_no_tao", "fh_xinjian_mod", "fh_hexian_mark", "fh_zr_lock", "fh_sp_fengyin"];

const REVIVE_CLEAR_STORAGE = ["fh_manchuang", "fh_manchuang_tag", "fh_jiban_mark", "fh_jiban_tag", "fh_kui_mark", "fh_xinjian_debuff", "fh_hexian_type", "fh_used_on_me", "fh_shiba_hit", "fh_bihu_gained", "fh_ding_hurt", "fh_zr_dmg", "fh_zr_rage", "fh_zhu", "fh_zy_cnt"];

/** 复活角色后清理残留负面状态、护甲、横置/翻面与旧标记，并确保场景技 retained */
export function cleanRevivedPlayerState(target, { ensureBingjin = true } = {}) {
	if (!target) return;
	for (const sk of REVIVE_CLEAR_SKILLS) {
		if (target.hasSkill?.(sk)) target.removeSkill(sk);
		if (target.marks?.[sk]) target.unmarkSkill(sk);
	}
	if (target.storage) {
		for (const key of REVIVE_CLEAR_STORAGE) {
			delete target.storage[key];
		}
	}
	if (typeof target.hujia === "number" && target.hujia !== 0) {
		target.hujia = 0;
	}
	if (target.classList) {
		target.classList.remove("linked", "turnedover");
	}
	if (ensureBingjin && lib.skill?.fh_bingjin && !target.hasSkill?.("fh_bingjin")) {
		target.addSkill("fh_bingjin");
	}
	target.update?.();
}
