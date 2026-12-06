// 通用 UI 组件工具：DOM 构建器、模态框、Toast、武将头像、道具卡与卡牌徽章
import { lib, ui } from "noname";
import { QUALITY_META } from "../constants.js";
import { SET_MAP } from "../data/sets.js";
import { getCardDisplayName, getCharInfo, getGeneralAvatarUrl, GROUP_COLOR, GROUP_LABEL, isRareCard, numToText, SUIT_COLOR, SUIT_SYMBOL } from "../core/helpers.js";

/** 确保扩展样式表已注入并等待首次加载完成（避免首帧无样式闪烁） */
export function ensureStyleLoaded() {
	const existing = document.getElementById("fh-extension-style");
	if (existing) {
		if (existing.sheet) return Promise.resolve();
		return new Promise(resolve => {
			const timer = setTimeout(resolve, 1500);
			existing.addEventListener(
				"load",
				() => {
					clearTimeout(timer);
					resolve();
				},
				{ once: true }
			);
			existing.addEventListener(
				"error",
				() => {
					clearTimeout(timer);
					resolve();
				},
				{ once: true }
			);
		});
	}
	const link = document.createElement("link");
	link.id = "fh-extension-style";
	link.rel = "stylesheet";
	link.href = encodeURI(`${lib.assetURL}extension/烽火连天/src/ui/style.css`);
	const p = new Promise(resolve => {
		const timer = setTimeout(resolve, 1500);
		link.onload = () => {
			clearTimeout(timer);
			resolve();
		};
		link.onerror = () => {
			clearTimeout(timer);
			resolve();
		};
	});
	document.head.appendChild(link);
	return p;
}

/** 轻量 DOM 工厂 */
export function el(tag, attrs = {}, children = []) {
	const node = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs || {})) {
		if (v == null || v === false) continue;
		if (k === "class") node.className = v;
		else if (k === "style" && typeof v === "object") Object.assign(node.style, v);
		else if (k === "text") node.textContent = String(v);
		else if (k === "html") node.innerHTML = String(v);
		else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
		else node.setAttribute(k, v === true ? "" : String(v));
	}
	const list = Array.isArray(children) ? children : [children];
	for (const c of list) {
		if (c == null || c === false) continue;
		node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
	}
	return node;
}

let savedViewportContent = null;
let viewportModeActive = false;

/** 获取独立于 body 缩放(transform: scale)的顶层挂载节点，确保手机端 1:1 清晰显示 */
export function getOverlayHost() {
	return document.documentElement || document.body;
}

/** 探索/大厅阶段启用 device-width 移动视口，避免真机按 980px 虚拟桌面宽度把文字缩成 0.4 倍 */
export function enterFenghuoViewportMode() {
	if (typeof document === "undefined" || viewportModeActive) return;
	const meta = document.querySelector('meta[name="viewport"]');
	if (meta) {
		savedViewportContent = meta.getAttribute("content") ?? "user-scalable=no, viewport-fit=cover";
		meta.setAttribute("content", "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover");
		viewportModeActive = true;
	}
}

/** 进入牌局或离开模式前恢复无名杀原版 viewport 与缩放，保证十周年UI/原版战场完全不受影响 */
export function leaveFenghuoViewportMode() {
	if (typeof document === "undefined" || !viewportModeActive) return;
	const meta = document.querySelector('meta[name="viewport"]');
	if (meta && savedViewportContent !== null) {
		meta.setAttribute("content", savedViewportContent);
	}
	viewportModeActive = false;
	try {
		if (typeof ui?.updatex === "function") {
			setTimeout(() => ui.updatex(), 0);
		}
	} catch {
		// 忽略测试环境无 ui.updatex 时的异常
	}
}

/** 浮动 Toast 提示（最多同时保留 2 条，避免连续点击遮挡标题栏） */
export function showToast(msg, duration = 2000) {
	let box = document.getElementById("fh-toast-box");
	if (!box) {
		box = el("div", { id: "fh-toast-box", class: "fh-toast-box" });
		getOverlayHost().appendChild(box);
	}
	while (box.children.length >= 2) {
		box.firstElementChild?.remove();
	}
	const item = el("div", { class: "fh-toast", text: msg });
	box.appendChild(item);
	setTimeout(() => {
		item.remove();
	}, duration);
}

/** 弹出模态框，返回关闭函数 */
export function openModal({ title, subtitle = "", body, footer = null, narrow = false, closable = true, onClose = null }) {
	const backdrop = el("div", { class: "fh-modal-backdrop" });
	const close = () => {
		backdrop.remove();
		if (typeof onClose === "function") onClose();
	};
	if (closable) {
		backdrop.addEventListener("click", e => {
			if (e.target === backdrop) close();
		});
	}
	const headerLeft = el("div", {}, [el("h3", { text: title }), subtitle ? el("div", { class: "fh-muted", text: subtitle }) : null]);
	const header = el("div", { class: "fh-modal-header" }, [headerLeft, closable ? el("button", { class: "fh-btn sm ghost", text: "关闭", onClick: close }) : null]);
	const bodyWrap = el("div", { class: "fh-modal-body" }, Array.isArray(body) ? body : [body]);
	const modal = el("div", { class: `fh-modal${narrow ? " narrow" : ""}` }, [header, bodyWrap, footer ? el("div", { class: "fh-modal-footer" }, Array.isArray(footer) ? footer : [footer]) : null]);
	backdrop.appendChild(modal);
	getOverlayHost().appendChild(backdrop);
	return { close, backdrop, bodyWrap };
}

/** 渲染武将头像（兼容轻量文字模式，图片 404 时优雅回退首字徽章） */
export function renderAvatar(charId, labelFallback = "", large = false) {
	const info = getCharInfo(charId);
	const display = labelFallback || info.name || "?";
	const wrap = el("div", { class: `fh-avatar-wrap${large ? " lg" : ""}` });
	const letter = el("span", { text: display.slice(0, 1) });
	wrap.appendChild(letter);
	const url = getGeneralAvatarUrl(charId);
	if (url && !lib?.resourcePacks?.textMode) {
		const img = document.createElement("img");
		img.src = url;
		img.alt = display;
		img.style.position = "absolute";
		img.style.inset = "0";
		img.onerror = () => img.remove();
		wrap.appendChild(img);
	}
	return wrap;
}

/** 渲染品质与套装标签 */
export function renderQualityTag(quality) {
	const q = QUALITY_META[quality] || QUALITY_META.普通;
	return el("span", { class: "fh-tag", text: q.label, style: { color: q.color, background: q.bg, borderColor: q.border } });
}

export function renderSetTag(setId) {
	if (!setId || !SET_MAP[setId]) return null;
	const s = SET_MAP[setId];
	return el("span", { class: "fh-tag", text: s.name, style: { color: s.color, background: "rgba(0,0,0,0.3)", borderColor: s.color } });
}

/** 渲染通用道具卡片 */
export function renderItemCard(item, { badge = "", footer = null, selected = false, sold = false, dim = false, onClick = null } = {}) {
	const q = QUALITY_META[item.quality] || QUALITY_META.普通;
	const card = el(
		"div",
		{
			class: `fh-pick-card${selected ? " selected" : ""}${sold ? " sold" : ""}`,
			style: { borderColor: selected ? "#fbbf24" : q.border, opacity: dim ? 0.45 : undefined },
			onClick: sold ? null : onClick,
		},
		[el("div", { class: "fh-row-between" }, [el("strong", { text: item.name, style: { color: q.color, fontSize: "13px" } }), badge ? el("span", { class: "fh-tag", text: badge, style: { color: "#fde68a" } }) : null]), el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "4px" } }, [el("span", { class: "fh-tag", text: item.type, style: { color: item.type === "主动" ? "#fb923c" : item.type === "消耗" ? "#6ee7b7" : "#93c5fd" } }), renderQualityTag(item.quality), renderSetTag(item.set)]), el("div", { style: { fontSize: "11.5px", lineHeight: "1.5", color: "#e8dcc4", marginTop: "2px" }, text: item.effect }), item.desc ? el("div", { style: { fontSize: "10.5px", color: "#9b8c74", fontStyle: "italic" }, text: `“${item.desc}”` }) : null, footer]
	);
	return card;
}

/** 渲染单张私人牌堆卡牌 */
export function renderDeckCard(card, { selected = false, extra = null, onClick = null } = {}) {
	const sym = SUIT_SYMBOL[card.suit] || "♠";
	const col = SUIT_COLOR[card.suit] || "#cbd5e1";
	const rare = isRareCard(card.name);
	const name = getCardDisplayName(card);
	const typeLabel = lib?.card?.[card.name]?.type === "equip" ? "装备" : lib?.card?.[card.name]?.type === "trick" ? "锦囊" : lib?.card?.[card.name]?.type === "delay" ? "延时" : "基本";
	return el(
		"div",
		{
			class: `fh-playcard${selected ? " selected" : ""}${rare ? " rare" : ""}`,
			onClick,
		},
		[el("div", { class: "fh-row-between" }, [el("span", { text: `${sym}${numToText(card.number)}`, style: { color: col, fontWeight: "700" } }), el("span", { text: typeLabel, style: { fontSize: "10px", color: rare ? "#7dd3fc" : "#a89b84" } })]), el("div", { text: name, style: { fontWeight: "700", fontSize: "13px", color: rare ? "#e0f2fe" : "#f5ebd6" } }), extra]
	);
}

/** 渲染武将信息徽章 */
export function renderGeneralChip(charId, { selected = false, extra = null, onClick = null } = {}) {
	const info = getCharInfo(charId);
	const grpColor = GROUP_COLOR[info.group] || "#a3a3a3";
	const skillNames = info.skills
		.map(s => lib?.translate?.[s] || s)
		.slice(0, 4)
		.join(" / ");
	return el(
		"div",
		{
			class: `fh-pick-card${selected ? " selected" : ""}`,
			onClick,
		},
		[el("div", { class: "fh-row" }, [renderAvatar(charId, info.name), el("div", { style: { minWidth: "0", flex: "1" } }, [el("div", { class: "fh-row", style: { gap: "5px" } }, [el("span", { class: "fh-tag", text: GROUP_LABEL[info.group] || info.group, style: { color: grpColor } }), el("strong", { text: info.name, style: { fontSize: "14px" } })]), el("div", { class: "fh-muted", text: `体力 ${info.hp}/${info.maxHp} · ${info.sex === "female" ? "女" : "男"}` }), el("div", { style: { fontSize: "11px", color: "#e5cf9f", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, text: skillNames || "无技能" })])]), extra]
	);
}
