// 通用 UI 组件工具：DOM 构建器、模态框、Toast、武将头像、道具卡与卡牌徽章
import { lib, ui, _status } from "noname";
import { QUALITY_META } from "../constants.js";
import { SET_MAP } from "../data/sets.js";
import { EQUIP_QUALITY_META } from "../data/spiritEquips.js";
import { getCardDisplayName, getCharInfo, getEligibleGeneralPool, getGeneralAvatarUrl, GROUP_COLOR, GROUP_LABEL, isRareCard, numToText, SUIT_COLOR, SUIT_SYMBOL } from "../core/helpers.js";
import { getCardArtUrl, getEquipArtUrl, getItemArtUrl, getItemFallbackIcon } from "./art.js";
import { createIcon, iconText } from "./icons.js";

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
		else if (k === "style" && typeof v === "object") {
			for (const [sk, sv] of Object.entries(v)) {
				if (sv != null && sv !== false) node.style[sk] = sv;
			}
		} else if (k === "dataset" && typeof v === "object") Object.assign(node.dataset, v);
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

/** 阻断烽火覆盖层/弹窗内的触摸滑动与右键冒泡至 document，防止误触发无名杀全局手势（如默认上滑 swipe_up="auto" 托管、下滑菜单、右键暂停） */
export function isolateOverlayFromEngineGestures(node) {
	if (!node || typeof node.addEventListener !== "function" || node._fhGestureIsolated) return node;
	node._fhGestureIsolated = true;
	const stopBubble = e => {
		if (_status && "_swipeorigin" in _status) {
			delete _status._swipeorigin;
		}
		e.stopPropagation();
	};
	node.addEventListener("touchstart", stopBubble, { passive: true });
	node.addEventListener("touchmove", stopBubble, { passive: true });
	node.addEventListener("touchend", stopBubble, { passive: true });
	node.addEventListener("contextmenu", stopBubble);
	return node;
}

/** 同步顶层弹窗状态类（供 CSS 自动避让原生 #resource-packs-button 等浮动按钮） */
function syncModalOpenClass() {
	if (typeof document === "undefined") return;
	const hasModal = Boolean(document.querySelector(".fh-modal-backdrop"));
	document.documentElement?.classList.toggle("fh-modal-open", hasModal);
}

/** 探索/大厅阶段启用 device-width 移动视口，避免真机按 980px 虚拟桌面宽度把文字缩成 0.4 倍 */
export function enterFenghuoViewportMode() {
	if (typeof document === "undefined") return;
	document.documentElement?.classList.add("fh-overlay-mode");
	if (viewportModeActive) return;
	const meta = document.querySelector('meta[name="viewport"]');
	if (meta) {
		savedViewportContent = meta.getAttribute("content") ?? "user-scalable=no, viewport-fit=cover";
		meta.setAttribute("content", "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover");
		viewportModeActive = true;
	}
}

/** 进入牌局或离开模式前恢复无名杀原版 viewport 与缩放，保证十周年UI/原版战场完全不受影响 */
export function leaveFenghuoViewportMode() {
	if (typeof document === "undefined") return;
	document.documentElement?.classList.remove("fh-overlay-mode");
	if (!viewportModeActive) return;
	const meta = document.querySelector('meta[name="viewport"]');
	if (meta && savedViewportContent !== null) {
		meta.setAttribute("content", savedViewportContent);
	}
	viewportModeActive = false;
	const refreshViewport = () => {
		try {
			if (typeof ui?.updatex === "function") ui.updatex();
			if (typeof window?.decadeUI?.layout?.resize === "function") window.decadeUI.layout.resize();
		} catch {
			// 忽略测试环境无 ui.updatex 时的异常
		}
	};
	setTimeout(refreshViewport, 0);
	setTimeout(refreshViewport, 180);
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

/** 弹出模态框，返回关闭函数（支持可选暗角场景底图 sceneBg，轻量文字模式自动忽略） */
export function openModal({ title, subtitle = "", body, footer = null, narrow = false, closable = true, onClose = null, sceneBg = "", extraClass = "" }) {
	const inBattle = Boolean(document.body?.classList.contains("fh-in-battle"));
	const backdrop = isolateOverlayFromEngineGestures(el("div", { class: `fh-modal-backdrop${inBattle ? " fh-in-battle-modal" : ""}` }));
	const close = () => {
		backdrop.remove();
		syncModalOpenClass();
		if (typeof onClose === "function") onClose();
	};
	if (closable) {
		backdrop.addEventListener("click", e => {
			if (e.target === backdrop) close();
		});
	}
	const titleNode = typeof title === "string" ? el("h3", { text: title }) : el("h3", {}, [title]);
	const headerLeft = el("div", { style: { minWidth: "0" } }, [titleNode, subtitle ? el("div", { class: "fh-muted fh-modal-subtitle", text: subtitle }) : null]);
	const header = el("div", { class: "fh-modal-header" }, [headerLeft, closable ? el("button", { class: "fh-btn sm ghost", text: "关闭", onClick: close }) : null]);
	const bodyWrap = el("div", { class: "fh-modal-body" }, Array.isArray(body) ? body : [body]);
	const modalCls = `fh-modal${narrow ? " narrow" : ""}${extraClass ? ` ${extraClass}` : ""}${sceneBg ? " has-bg" : ""}`;
	const bgLayer = sceneBg ? el("div", { class: "fh-modal-bg" }, [el("img", { src: sceneBg, alt: "", onError: e => e.currentTarget.parentElement?.remove() })]) : null;
	const modal = el("div", { class: modalCls }, [bgLayer, header, bodyWrap, footer ? el("div", { class: "fh-modal-footer" }, Array.isArray(footer) ? footer : [footer]) : null]);
	backdrop.appendChild(modal);
	getOverlayHost().appendChild(backdrop);
	syncModalOpenClass();
	return { close, backdrop, bodyWrap, modal };
}

const SEAL_BG_BY_GROUP = {
	wei: "#1c2b3f",
	shu: "#3b1c1c",
	wu: "#1a3324",
	qun: "#2b2338",
	jin: "#281e3b",
	shen: "#382a12",
};

/** 渲染武将/将灵/NPC/副将头像（支持专属原创立绘与零 404 回退，文字模式下呈现势力印章徽章） */
export function renderAvatar(charId, labelFallback = "", large = false, opts = {}) {
	const info = getCharInfo(charId);
	const display = labelFallback || info.name || "?";
	const { spiritId = null, size = "", circle = false, borderColor = "" } = opts || {};
	const szCls = size ? ` ${size}` : large ? " lg" : "";
	const sealBg = SEAL_BG_BY_GROUP[info.group] || "#282018";
	const grpCol = borderColor || GROUP_COLOR[info.group] || "rgba(212,170,96,0.48)";
	const wrap = el("div", {
		class: `fh-avatar-wrap${szCls}${circle ? " circle" : ""}`,
		style: { backgroundColor: sealBg, borderColor: grpCol },
	});
	const letter = el("span", { class: "fh-avatar-letter", text: display.replace(/^(?:灵·|OL|SP|TW|界|谋|神|星|手杀)/, "").slice(0, 1) || display.slice(0, 1) });
	wrap.appendChild(letter);
	const url = getGeneralAvatarUrl(charId, { spiritId });
	if (url) {
		const img = document.createElement("img");
		img.src = url;
		img.alt = display;
		img.loading = "lazy";
		img.onerror = () => img.remove();
		wrap.appendChild(img);
	}
	return wrap;
}

/** 渲染道具图标框（完整图包显示语义原画，文字模式/未下载时显示统一暗金国风 SVG） */
export function renderItemIcon(item, size = 44) {
	const q = QUALITY_META[item?.quality] || QUALITY_META.普通;
	const box = el("div", {
		class: `fh-art-thumb q-${q.key || "common"}`,
		style: { width: `${size}px`, height: `${size}px`, borderColor: q.border, backgroundColor: q.bg },
	});
	const svgKey = getItemFallbackIcon(item);
	box.appendChild(createIcon(svgKey, { size: Math.round(size * 0.52), color: q.color }));
	const url = getItemArtUrl(item?.id);
	if (url) {
		const img = document.createElement("img");
		img.src = url;
		img.alt = item?.name || "";
		img.loading = "lazy";
		img.onerror = () => img.remove();
		box.appendChild(img);
	}
	return box;
}

/** 渲染将灵装备图标框（武器/防具/宝物四档品质原画 + SVG 兜底） */
export function renderEquipIcon(templateId, quality = "common", slot = "weapon", size = 46) {
	const qm = EQUIP_QUALITY_META[quality] || EQUIP_QUALITY_META.common;
	const slotSvg = slot === "weapon" ? "bow" : slot === "armor" ? "shield" : "scroll";
	const box = el("div", {
		class: `fh-art-thumb eq-${quality}`,
		style: { width: `${size}px`, height: `${size}px`, borderColor: qm.border, backgroundColor: qm.bg },
	});
	box.appendChild(createIcon(slotSvg, { size: Math.round(size * 0.52), color: qm.color }));
	const url = getEquipArtUrl(templateId);
	if (url) {
		const img = document.createElement("img");
		img.src = url;
		img.alt = templateId || "";
		img.loading = "lazy";
		img.onerror = () => img.remove();
		box.appendChild(img);
	}
	return box;
}

/** 渲染品质与套装标签 */
export function renderQualityTag(quality) {
	const q = QUALITY_META[quality] || QUALITY_META.普通;
	return el("span", { class: "fh-tag", text: q.label, style: { color: q.color, background: q.bg, borderColor: q.border } });
}

export function renderSetTag(setId) {
	if (!setId || !SET_MAP[setId]) return null;
	const s = SET_MAP[setId];
	return el("span", { class: "fh-tag", text: s.name, style: { color: s.color, background: "rgba(0,0,0,0.34)", borderColor: s.color } });
}

/** 渲染通用道具卡片（附带语义原画/SVG 图标框与品质微光） */
export function renderItemCard(item, { badge = "", footer = null, selected = false, sold = false, dim = false, onClick = null } = {}) {
	const q = QUALITY_META[item.quality] || QUALITY_META.普通;
	const card = el(
		"div",
		{
			class: `fh-pick-card fh-item-card q-${q.key || "common"}${selected ? " selected" : ""}${sold ? " sold" : ""}`,
			style: { borderColor: selected ? "#fbbf24" : q.border, opacity: dim ? 0.5 : undefined },
			onClick: sold ? null : onClick,
		},
		[el("div", { class: "fh-row", style: { alignItems: "flex-start", gap: "10px" } }, [renderItemIcon(item, 44), el("div", { style: { flex: "1", minWidth: "0", display: "flex", flexDirection: "column", gap: "4px" } }, [el("div", { class: "fh-row-between", style: { gap: "6px" } }, [el("strong", { text: item.name, style: { color: q.color, fontSize: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }), badge ? el("span", { class: "fh-tag xs", text: badge, style: { color: "#fde68a", flexShrink: "0" } }) : null]), el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "4px" } }, [el("span", { class: "fh-tag xs", text: item.type, style: { color: item.type === "主动" ? "#fb923c" : item.type === "消耗" ? "#6ee7b7" : "#93c5fd" } }), renderQualityTag(item.quality), renderSetTag(item.set)])])]), el("div", { style: { fontSize: "11.5px", lineHeight: "1.52", color: "#e8dcc4", marginTop: "3px" }, text: item.effect }), item.desc ? el("div", { style: { fontSize: "10.5px", color: "#9b8c74", fontStyle: "italic" }, text: `“${item.desc}”` }) : null, footer]
	);
	return card;
}

const NATURE_CLASS = { fire: "nature-fire", thunder: "nature-thunder", ice: "nature-ice", stab: "nature-stab" };

/** 渲染单张私人牌堆卡牌（完整图包叠加卡牌原画与自然属性色调，文字模式优雅回退） */
export function renderDeckCard(card, { selected = false, extra = null, onClick = null } = {}) {
	const sym = SUIT_SYMBOL[card.suit] || "♠";
	const col = SUIT_COLOR[card.suit] || "#cbd5e1";
	const rare = isRareCard(card.name);
	const name = getCardDisplayName(card);
	const cType = lib?.card?.[card.name]?.type || "basic";
	const typeLabel = cType === "equip" ? "装备" : cType === "trick" ? "锦囊" : cType === "delay" ? "延时" : "基本";
	const natureCls = card.name === "sha" && card.nature && NATURE_CLASS[card.nature] ? ` ${NATURE_CLASS[card.nature]}` : "";
	const artUrl = getCardArtUrl(card.name);
	const bgImg = artUrl
		? el("img", {
				class: "fh-playcard-art",
				src: artUrl,
				alt: name,
				loading: "lazy",
				onError: e => e.currentTarget.remove(),
			})
		: null;
	return el(
		"div",
		{
			class: `fh-playcard type-${cType}${artUrl ? " has-art" : ""}${selected ? " selected" : ""}${rare ? " rare" : ""}${natureCls}`,
			onClick,
		},
		[bgImg, el("div", { class: "fh-playcard-scrim" }), el("div", { class: "fh-playcard-content" }, [el("div", { class: "fh-row-between", style: { gap: "4px" } }, [el("span", { class: "fh-playcard-suit", text: `${sym}${numToText(card.number)}`, style: { color: col } }), el("span", { class: "fh-playcard-type", text: typeLabel, style: { color: rare ? "#7dd3fc" : "#d6c8ad" } })]), el("div", { class: "fh-playcard-name", text: name, style: { color: rare ? "#e0f2fe" : "#f8efe0" } }), extra ? el("div", { class: "fh-playcard-extra" }, [extra]) : null])]
	);
}

/** 清洗无名杀翻译文本中的 HTML 标签（保留分段换行） */
export function stripHtmlToText(raw) {
	if (!raw) return "";
	return String(raw)
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/(?:p|div|li)>/gi, "\n")
		.replace(/<[^>]+>/g, "")
		.replace(/&nbsp;/gi, " ")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&amp;/gi, "&")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** 提取某个武将的完整技能与衍生技详情（供长按看将详情弹窗使用） */
export function getGeneralSkillDetails(charId) {
	const info = getCharInfo(charId);
	const rawChar = lib?.character?.[charId];
	let armor = 0;
	if (rawChar && !Array.isArray(rawChar) && typeof rawChar.hujia === "number") {
		armor = rawChar.hujia;
	} else if (Array.isArray(rawChar) && typeof rawChar[2] === "string" && rawChar[2].includes("/")) {
		const parts = rawChar[2].split("/");
		if (parts.length >= 3) armor = parseInt(parts[2], 10) || 0;
	}
	const titleRaw = lib?.characterTitle?.[charId] || "";
	const title = stripHtmlToText(titleRaw);

	const resolveSkillTags = def => {
		const tags = [];
		if (!def) return tags;
		if (def.dutySkill) tags.push({ label: "使命技", color: "#f472b6" });
		if (def.juexingji) tags.push({ label: "觉醒技", color: "#c084fc" });
		if (def.limited) tags.push({ label: "限定技", color: "#fb923c" });
		if (def.zhuanhuanji) tags.push({ label: "转换技", color: "#38bdf8" });
		if (def.zhuSkill) tags.push({ label: "主公技", color: "#facc15" });
		if (def.locked || def.forced) tags.push({ label: "锁定技", color: "#f87171" });
		else if (def.enable) tags.push({ label: "主动技", color: "#4ade80" });
		return tags;
	};

	const buildEntry = (skillId, isDerivation = false) => {
		const def = lib?.skill?.[skillId] || {};
		const name = stripHtmlToText(lib?.translate?.[skillId] || skillId) || skillId;
		let rawDesc = lib?.translate?.[`${skillId}_info`] || "";
		if (!rawDesc && typeof lib?.dynamicTranslate?.[skillId] === "function") {
			try {
				rawDesc = lib.dynamicTranslate[skillId](null) || "";
			} catch {
				rawDesc = "";
			}
		}
		const desc = rawDesc && rawDesc !== `${skillId}_info` ? stripHtmlToText(rawDesc) : "（暂无文字说明）";
		return {
			id: skillId,
			name,
			desc,
			isDerivation,
			tags: resolveSkillTags(def),
		};
	};

	const seen = new Set();
	const mainSkills = [];
	const derivationIds = [];
	for (const sk of info.skills || []) {
		if (!sk || seen.has(sk)) continue;
		seen.add(sk);
		mainSkills.push(buildEntry(sk, false));
		const deriv = lib?.skill?.[sk]?.derivation;
		if (Array.isArray(deriv)) {
			for (const d of deriv) if (d && !seen.has(d)) derivationIds.push(d);
		} else if (typeof deriv === "string" && deriv && !seen.has(deriv)) {
			derivationIds.push(deriv);
		}
	}
	const derivations = [];
	for (const dsk of derivationIds) {
		if (!dsk || seen.has(dsk)) continue;
		seen.add(dsk);
		derivations.push(buildEntry(dsk, true));
	}

	return {
		...info,
		armor,
		title,
		mainSkills,
		derivations,
	};
}

/** 弹出武将完整技能详情弹窗（支持主技能 + 衍生技 + 体力/护甲/势力/称号展示） */
export function openGeneralDetailModal(charId) {
	const detail = getGeneralSkillDetails(charId);
	const grpColor = GROUP_COLOR[detail.group] || "#a3a3a3";
	const hpText = detail.armor > 0 ? `${detail.hp}/${detail.maxHp} 血 · ${detail.armor} 甲` : `${detail.hp}/${detail.maxHp} 血`;

	const renderSkillBox = sk =>
		el("div", { class: `fh-gen-skill-box${sk.isDerivation ? " is-derivation" : ""}` }, [
			el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px", alignItems: "center", marginBottom: "4px" } }, [
				el("strong", { text: `【${sk.name}】`, style: { fontSize: "13.5px", color: sk.isDerivation ? "#93c5fd" : "#fde68a" } }),
				sk.isDerivation ? el("span", { class: "fh-tag xs", text: "衍生技", style: { color: "#93c5fd", borderColor: "rgba(147,197,253,0.45)" } }) : null,
				...sk.tags.map(t => el("span", { class: "fh-tag xs", text: t.label, style: { color: t.color, borderColor: t.color } })),
			]),
			el("div", { class: "fh-gen-skill-desc", text: sk.desc }),
		]);

	const head = el("div", { class: "fh-side-card fh-row", style: { gap: "12px", alignItems: "center" } }, [
		renderAvatar(charId, detail.name, true),
		el("div", { style: { flex: "1", minWidth: "0" } }, [
			el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px", alignItems: "center" } }, [
				el("span", { class: "fh-tag", text: GROUP_LABEL[detail.group] || detail.group, style: { color: grpColor, borderColor: grpColor } }),
				el("strong", { text: detail.name, style: { fontSize: "17px", color: "#fde68a" } }),
				detail.title ? el("span", { class: "fh-muted", style: { fontSize: "12px" }, text: `「${detail.title}」` }) : null,
			]),
			el("div", { class: "fh-muted", style: { marginTop: "4px", fontSize: "12px" }, text: `体力 ${hpText} · ${detail.sex === "female" ? "女" : "男"}` }),
		]),
	]);

	const body = [
		head,
		el("div", { class: "fh-side-title", style: { marginTop: "10px" }, text: `武将技能（${detail.mainSkills.length}）` }),
		...(detail.mainSkills.length ? detail.mainSkills.map(renderSkillBox) : [el("div", { class: "fh-muted", text: "该武将无技能说明" })]),
		...(detail.derivations.length ? [el("div", { class: "fh-side-title", style: { marginTop: "10px" }, text: `衍生技能（${detail.derivations.length}）` }), ...detail.derivations.map(renderSkillBox)] : []),
	];

	let m;
	m = openModal({
		title: `武将详情 · ${detail.name}`,
		narrow: true,
		body,
		footer: el("button", { class: "fh-btn primary sm", text: "知道了", onClick: () => m.close() }),
	});
	return m;
}

const ENEMY_CAT_COLOR = {
	realm_team: "#fbbf24",
	realm_boss: "#f59e0b",
	variant: "#c084fc",
	challenge: "#38bdf8",
	pressure: "#fb923c",
	scene: "#f87171",
	innate: "#cbd5e1",
};

/** 弹出敌方将领完整详情弹窗（清晰分区展示境域/环境技能、魔改/挑战技能、威压数值、武将固有技及当前境域规则） */
export function openEnemyDetailModal(enemy, battleEnv = null) {
	if (!enemy) return null;
	const detail = getGeneralSkillDetails(enemy.charId);
	const grpColor = GROUP_COLOR[detail.group] || "#a3a3a3";
	const displayName = enemy.name || detail.name;
	const envSkills = Array.isArray(enemy.envSkillDetails) ? enemy.envSkillDetails : [];

	// 结合 getGeneralSkillDetails 补全固有技能的类型标签与衍生技
	const mainById = new Map((detail.mainSkills || []).map(sk => [sk.id, sk]));
	const innateList = Array.isArray(enemy.innateSkillDetails)
		? enemy.innateSkillDetails.map(sk => {
				const rich = mainById.get(sk.id);
				return {
					id: sk.id,
					name: rich?.name || sk.name,
					desc: rich?.desc || stripHtmlToText(sk.desc) || "（暂无文字说明）",
					tags: rich?.tags || [],
					isDerivation: false,
				};
			})
		: detail.mainSkills || [];
	const keptInnateIds = new Set(innateList.map(sk => sk.id));
	// 仅保留仍由保留固有技能衍生出的衍生技，避免已被本境移除的原技能还附带无效衍生技
	const activeDerivations = [];
	const seenDeriv = new Set([...keptInnateIds, ...envSkills.map(s => s.id)]);
	for (const skId of keptInnateIds) {
		const deriv = lib?.skill?.[skId]?.derivation;
		const list = Array.isArray(deriv) ? deriv : typeof deriv === "string" && deriv ? [deriv] : [];
		for (const dId of list) {
			if (!dId || seenDeriv.has(dId)) continue;
			seenDeriv.add(dId);
			const hit = (detail.derivations || []).find(d => d.id === dId);
			if (hit) activeDerivations.push(hit);
		}
	}

	const renderEnvSkillBox = sk => {
		const tone = ENEMY_CAT_COLOR[sk.category] || "#fbbf24";
		const def = lib?.skill?.[sk.id] || {};
		return el("div", { class: "fh-gen-skill-box is-env", style: { borderColor: `${tone}66` } }, [
			el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px", alignItems: "center", marginBottom: "4px" } }, [
				el("span", { class: "fh-tag xs", text: sk.tagLabel || "环境技能", style: { color: tone, borderColor: `${tone}88`, background: "rgba(251,191,36,0.1)" } }),
				el("strong", { text: `【${sk.name}】`, style: { fontSize: "13.5px", color: tone } }),
				sk.isTeamEnv ? el("span", { class: "fh-tag xs", text: "全队共享", style: { color: "#fde68a", borderColor: "rgba(253,230,138,0.45)" } }) : null,
				def.limited ? el("span", { class: "fh-tag xs", text: "限定技", style: { color: "#fb923c", borderColor: "#fb923c" } }) : null,
				def.locked || def.forced ? el("span", { class: "fh-tag xs", text: "锁定技", style: { color: "#f87171", borderColor: "#f87171" } }) : null,
			]),
			el("div", { class: "fh-gen-skill-desc", text: stripHtmlToText(sk.desc) || "（暂无文字说明）" }),
		]);
	};

	const renderInnateSkillBox = sk =>
		el("div", { class: `fh-gen-skill-box${sk.isDerivation ? " is-derivation" : ""}` }, [
			el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px", alignItems: "center", marginBottom: "4px" } }, [
				el("strong", { text: `【${sk.name}】`, style: { fontSize: "13.5px", color: sk.isDerivation ? "#93c5fd" : "#e2e8f0" } }),
				sk.isDerivation ? el("span", { class: "fh-tag xs", text: "衍生技", style: { color: "#93c5fd", borderColor: "rgba(147,197,253,0.45)" } }) : null,
				...(sk.tags || []).map(t => el("span", { class: "fh-tag xs", text: t.label, style: { color: t.color, borderColor: t.color } })),
			]),
			el("div", { class: "fh-gen-skill-desc", text: sk.desc }),
		]);

	const statBadges = [
		el("span", { class: "fh-tag xs", text: `${enemy.hp} 血`, style: { color: "#f87171" } }),
		enemy.startArmor > 0 ? el("span", { class: "fh-tag xs", text: `+${enemy.startArmor} 甲`, style: { color: "#93c5fd", borderColor: "rgba(96,165,250,0.45)" } }) : null,
		el("span", { class: "fh-tag xs", text: `起手 ${enemy.startHand ?? 4} 牌`, style: { color: (enemy.startHand ?? 4) > 4 ? "#fde68a" : "#cbd5e1" } }),
		enemy.turnDraw > 0 ? el("span", { class: "fh-tag xs", text: `摸牌 +${enemy.turnDraw}`, style: { color: "#6ee7b7", borderColor: "rgba(52,211,153,0.45)" } }) : null,
		enemy.extraSlash > 0 ? el("span", { class: "fh-tag xs", text: `出杀 +${enemy.extraSlash}`, style: { color: "#fdba74", borderColor: "rgba(251,146,60,0.45)" } }) : null,
		enemy.maxHandBonus > 0 ? el("span", { class: "fh-tag xs", text: `手牌上限 +${enemy.maxHandBonus}`, style: { color: "#a5b4fc", borderColor: "rgba(165,180,252,0.45)" } }) : null,
	].filter(Boolean);

	const head = el("div", { class: "fh-side-card fh-row", style: { gap: "12px", alignItems: "center", borderColor: enemy.isBoss ? "rgba(248,113,113,0.55)" : enemy.isVariant ? "rgba(192,132,252,0.5)" : undefined } }, [
		renderAvatar(enemy.charId, displayName, true, { borderColor: enemy.isBoss ? "#f87171" : enemy.isVariant ? "#c084fc" : undefined }),
		el("div", { style: { flex: "1", minWidth: "0" } }, [
			el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px", alignItems: "center" } }, [
				el("span", { class: "fh-tag xs", text: GROUP_LABEL[detail.group] || detail.group, style: { color: grpColor, borderColor: grpColor } }),
				el("strong", { text: displayName, style: { fontSize: "16.5px", color: enemy.isBoss ? "#fca5a5" : "#fde68a" } }),
				enemy.isBoss ? el("span", { class: "fh-tag xs", text: "首领/头目", style: { color: "#fca5a5", borderColor: "rgba(248,113,113,0.55)", background: "rgba(185,28,28,0.2)" } }) : null,
				enemy.isVariant ? el("span", { class: "fh-tag xs", text: "境域魔改", style: { color: "#e9d5ff", borderColor: "rgba(192,132,252,0.55)", background: "rgba(126,34,206,0.2)" } }) : null,
				enemy.seatNum ? el("span", { class: "fh-tag xs", text: `${enemy.seatNum}号位`, style: { color: "#cbd5e1" } }) : null,
			]),
			el("div", { class: "fh-row", style: { gap: "4px", flexWrap: "wrap", marginTop: "6px" } }, statBadges),
			enemy.startEquips?.length ? el("div", { style: { marginTop: "4px", fontSize: "11.5px", color: "#fcd34d" }, text: `初始装备：${enemy.startEquips.map(n => `【${n}】`).join("")}` }) : null,
			enemy.variantNote ? el("div", { style: { marginTop: "4px", fontSize: "11.5px", color: "#d8b4fe" }, text: `⚠ ${enemy.variantNote}` }) : null,
		]),
	]);

	const body = [
		head,
		el("div", { class: "fh-side-title", style: { marginTop: "10px", color: "#fbbf24" }, text: `境域与环境技能（${envSkills.length}）` }),
		...(envSkills.length ? envSkills.map(renderEnvSkillBox) : [el("div", { class: "fh-muted", text: "无额外环境技能。" })]),
		enemy.removedInnateNames?.length
			? el("div", {
					class: "fh-side-card",
					style: { marginTop: "8px", padding: "6px 10px", fontSize: "11.5px", color: "#d8b4fe", borderColor: "rgba(192,132,252,0.4)", background: "rgba(126,34,206,0.1)" },
					text: `✂ 本境已移除/替换原武将技能：${enemy.removedInnateNames.map(n => `【${n}】`).join("")}`,
				})
			: null,
		el("div", { class: "fh-side-title", style: { marginTop: "10px" }, text: `武将固有技能（${innateList.length}）` }),
		...(innateList.length ? innateList.map(renderInnateSkillBox) : [el("div", { class: "fh-muted", text: enemy.removedInnateNames?.length ? "原武将固有技能已由本境魔改全部替换。" : "无其他固有技能。" })]),
		...(activeDerivations.length ? [el("div", { class: "fh-side-title", style: { marginTop: "10px" }, text: `衍生技能（${activeDerivations.length}）` }), ...activeDerivations.map(renderInnateSkillBox)] : []),
		battleEnv
			? el("div", { class: "fh-side-card fh-env-rule-box", style: { marginTop: "10px" } }, [
					el("div", { class: "fh-row-between", style: { gap: "6px", flexWrap: "wrap", marginBottom: "4px" } }, [
						el("strong", { text: `当前境域环境 · ${battleEnv.realmName}${battleEnv.plaque ? `（${battleEnv.plaque}）` : ""}`, style: { color: "#fde68a", fontSize: "12.5px" } }),
						el("span", { class: "fh-tag xs", text: `第 ${battleEnv.floor} 层 · ${battleEnv.tierLabel}`, style: { color: battleEnv.isHighTier ? "#fca5a5" : "#93c5fd", borderColor: battleEnv.isHighTier ? "rgba(248,113,113,0.5)" : "rgba(147,197,253,0.45)" } }),
					]),
					battleEnv.envDesc ? el("div", { style: { fontSize: "12px", color: "#e5d7be", lineHeight: "1.5" }, text: battleEnv.envDesc }) : null,
					battleEnv.teamSkillsNote ? el("div", { class: "fh-muted", style: { marginTop: "3px", fontSize: "11.5px" }, text: battleEnv.teamSkillsNote }) : null,
					el("div", { class: "fh-muted", style: { marginTop: "4px", fontSize: "11.5px", color: "#fdba74" }, text: `通用场景技【兵尽】：牌局超过 ${battleEnv.bingjinRound || 10} 轮后，每名角色回合结束失去 1 点体力；公共牌堆洗牌超过 ${battleEnv.maxPublicShuffles || 10} 次判负。` }),
				])
			: null,
	].filter(Boolean);

	let m;
	m = openModal({
		title: `敌将情报 · ${displayName}`,
		subtitle: battleEnv ? `${battleEnv.realmName} · 第 ${battleEnv.floor} 层` : "",
		narrow: true,
		body,
		footer: el("button", { class: "fh-btn primary sm", text: "知道了", onClick: () => m.close() }),
	});
	return m;
}

/**
 * 为卡片绑定通用长按与桌面右键回调（兼容触屏与鼠标、滑动取消防误触发、触发后自动吞掉松手 click 防误选）
 */
export function bindLongPress(node, onLongPress, { delay = 420, moveThreshold = 10, allowContextMenu = true } = {}) {
	if (!node || typeof onLongPress !== "function") return node;
	let timer = null;
	let startX = 0;
	let startY = 0;
	let triggered = false;
	let suppressUntil = 0;

	const clearTimer = () => {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
		node.classList?.remove?.("fh-longpress-holding");
	};

	const shouldIgnoreTarget = target => {
		if (!target || typeof target.closest !== "function") return false;
		return Boolean(target.closest("button, a, input, select, textarea"));
	};

	const startPress = (x, y, target) => {
		if (shouldIgnoreTarget(target)) return;
		clearTimer();
		triggered = false;
		startX = x;
		startY = y;
		node.classList?.add?.("fh-longpress-holding");
		timer = setTimeout(() => {
			timer = null;
			triggered = true;
			suppressUntil = Date.now() + 650;
			node.classList?.remove?.("fh-longpress-holding");
			onLongPress();
		}, delay);
	};

	const checkMove = (x, y) => {
		if (timer === null) return;
		if (Math.hypot(x - startX, y - startY) > moveThreshold) {
			clearTimer();
		}
	};

	if (typeof window !== "undefined" && "PointerEvent" in window) {
		node.addEventListener("pointerdown", e => {
			if (e.pointerType === "mouse" && e.button !== 0) return;
			startPress(e.clientX, e.clientY, e.target);
		});
		node.addEventListener("pointermove", e => checkMove(e.clientX, e.clientY));
		node.addEventListener("pointerup", clearTimer);
		node.addEventListener("pointercancel", clearTimer);
		node.addEventListener("pointerleave", clearTimer);
	} else {
		node.addEventListener(
			"touchstart",
			e => {
				const t = e.touches?.[0];
				if (t) startPress(t.clientX, t.clientY, e.target);
			},
			{ passive: true }
		);
		node.addEventListener(
			"touchmove",
			e => {
				const t = e.touches?.[0];
				if (t) checkMove(t.clientX, t.clientY);
			},
			{ passive: true }
		);
		node.addEventListener("touchend", clearTimer);
		node.addEventListener("touchcancel", clearTimer);
		node.addEventListener("mousedown", e => {
			if (e.button !== 0) return;
			startPress(e.clientX, e.clientY, e.target);
		});
		node.addEventListener("mousemove", e => checkMove(e.clientX, e.clientY));
		node.addEventListener("mouseup", clearTimer);
		node.addEventListener("mouseleave", clearTimer);
	}

	// 长按触发后在捕获阶段吞掉紧随其后的 click，防止松手瞬间误选或误领
	node.addEventListener(
		"click",
		e => {
			if (triggered || Date.now() < suppressUntil) {
				triggered = false;
				suppressUntil = 0;
				e.preventDefault();
				e.stopPropagation();
			}
		},
		true
	);

	if (allowContextMenu) {
		node.addEventListener("contextmenu", e => {
			if (shouldIgnoreTarget(e.target)) return;
			e.preventDefault();
			clearTimer();
			// 若刚刚已因触屏长按弹出详情，则不再重复弹出
			if (triggered || Date.now() < suppressUntil) {
				triggered = false;
				return;
			}
			onLongPress();
		});
	}

	return node;
}

/** 通用暗金国风二次确认弹窗（用于奖励领取、跳过未领奖励等防误触确认） */
export function openConfirmModal({ title = "确认领取", subtitle = "", message = "", preview = null, confirmText = "确认领取", cancelText = "返回重选", danger = false, onConfirm = null, onCancel = null } = {}) {
	let m;
	let settled = false;
	const doCancel = () => {
		if (settled) return;
		settled = true;
		m?.close();
		onCancel?.();
	};
	const doConfirm = () => {
		if (settled) return;
		settled = true;
		m?.close();
		onConfirm?.();
	};
	const body = [];
	if (preview) {
		body.push(el("div", { class: "fh-confirm-preview" }, Array.isArray(preview) ? preview : [preview]));
	}
	if (message) {
		body.push(el("div", { class: "fh-confirm-msg", text: message }));
	}
	m = openModal({
		title,
		subtitle,
		narrow: true,
		closable: true,
		extraClass: "fh-confirm-modal",
		onClose: () => {
			if (!settled) {
				settled = true;
				onCancel?.();
			}
		},
		body,
		footer: [
			el("button", { class: "fh-btn ghost", text: cancelText, onClick: doCancel }),
			el("button", { class: `fh-btn ${danger ? "danger" : "primary"}`, text: confirmText, onClick: doConfirm }),
		],
	});
	return m;
}

/** 渲染武将信息徽章（默认内置长按/右键/详情角标查看完整技能说明） */
export function renderGeneralChip(charId, { selected = false, extra = null, onClick = null, inspectable = true } = {}) {
	const info = getCharInfo(charId);
	const grpColor = GROUP_COLOR[info.group] || "#a3a3a3";
	const skillNames = info.skills
		.map(s => lib?.translate?.[s] || s)
		.slice(0, 4)
		.join(" / ");
	const detailBtn = inspectable
		? el("button", {
				class: "fh-gen-info-btn",
				title: "查看武将完整技能说明（也可长按或右键卡片）",
				text: "技",
				onClick: e => {
					e.stopPropagation();
					openGeneralDetailModal(charId);
				},
			})
		: null;
	const card = el(
		"div",
		{
			class: `fh-pick-card${selected ? " selected" : ""}${inspectable ? " fh-general-chip" : ""}`,
			title: inspectable ? "点击选中 · 长按或右键查看完整技能说明" : undefined,
			onClick,
		},
		[
			el("div", { class: "fh-row" }, [
				renderAvatar(charId, info.name),
				el("div", { style: { minWidth: "0", flex: "1" } }, [
					el("div", { class: "fh-row-between", style: { gap: "4px", alignItems: "center" } }, [
						el("div", { class: "fh-row", style: { gap: "5px", minWidth: "0", flex: "1" } }, [
							el("span", { class: "fh-tag", text: GROUP_LABEL[info.group] || info.group, style: { color: grpColor, flexShrink: "0" } }),
							el("strong", { text: info.name, style: { fontSize: "14px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }),
						]),
						detailBtn,
					]),
					el("div", { class: "fh-muted", text: `体力 ${info.hp}/${info.maxHp} · ${info.sex === "female" ? "女" : "男"}` }),
					el("div", { style: { fontSize: "11px", color: "#e5cf9f", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, text: skillNames || "无技能" }),
				]),
			]),
			extra,
		]
	);
	if (inspectable) {
		bindLongPress(card, () => openGeneralDetailModal(charId));
	}
	return card;
}

/** 通用自定义点将搜索弹窗（支持按武将名/技能名/ID 搜索、势力筛选、可选含已禁/仅点将武将、增量分页加载） */
export function openGeneralPickerModal({ title = null, subtitle = "", owned = [], isInitial = false, selectedId = null, confirmLabel = "确认点选", onPick }) {
	let groupFilter = "all";
	let query = "";
	let includeBanned = false;
	let pageLimit = 60;
	let currentSelected = selectedId || null;

	const wrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "10px" } });
	const listHost = el("div");
	const countTip = el("span", { class: "fh-muted" });
	let modalRef;

	const searchInput = el("input", {
		class: "fh-input",
		type: "text",
		placeholder: "输入武将名 / 技能名 / ID 搜索（如：神太史慈、苏越、破围）...",
		style: { flex: "1", minWidth: "180px" },
		onInput: e => {
			query = e.target.value;
			pageLimit = 60;
			renderList();
		},
	});

	const groups = [
		["all", "全部"],
		["wei", "魏"],
		["shu", "蜀"],
		["wu", "吴"],
		["qun", "群"],
		["jin", "晋"],
		["shen", "神"],
	];
	const tabRow = el("div", { class: "fh-tabs" });
	const tabBtns = groups.map(([key, label]) => {
		const btn = el("button", {
			class: `fh-tab xs${key === groupFilter ? " active" : ""}`,
			text: label,
			onClick: () => {
				groupFilter = key;
				pageLimit = 60;
				for (const [k2, b2] of tabBtns) b2.className = `fh-tab xs${k2 === groupFilter ? " active" : ""}`;
				renderList();
			},
		});
		tabRow.appendChild(btn);
		return [key, btn];
	});

	const banToggleBtn = el("button", {
		class: "fh-btn xs ghost",
		text: "☐ 含已禁/仅点将",
		title: "默认严格继承身份场与斗转星移禁将；勾选后可搜索仅点将可用或已禁武将。",
		onClick: () => {
			includeBanned = !includeBanned;
			banToggleBtn.className = `fh-btn xs ${includeBanned ? "danger" : "ghost"}`;
			banToggleBtn.textContent = includeBanned ? "☑ 已含已禁/仅点将" : "☐ 含已禁/仅点将";
			pageLimit = 60;
			renderList();
		},
	});

	const confirmBtn = el("button", {
		class: "fh-btn primary",
		text: confirmLabel,
		disabled: !currentSelected,
		onClick: () => {
			if (!currentSelected) return;
			const picked = currentSelected;
			modalRef.close();
			onPick?.(picked);
		},
	});

	function updateConfirmBtn() {
		confirmBtn.disabled = !currentSelected;
		confirmBtn.textContent = currentSelected ? `${confirmLabel}【${getCharInfo(currentSelected).name}】` : confirmLabel;
	}

	function renderList() {
		listHost.innerHTML = "";
		const q = query.trim().toLowerCase();
		const pool = getEligibleGeneralPool({ isInitial, owned, includeBanned });
		const matched = [];
		for (const id of pool) {
			const info = getCharInfo(id);
			if (groupFilter !== "all" && info.group !== groupFilter) continue;
			if (q) {
				const nameLow = (info.name || "").toLowerCase();
				const idLow = id.toLowerCase();
				const skMatch = info.skills.some(s => s.toLowerCase().includes(q) || (lib?.translate?.[s] || "").toLowerCase().includes(q));
				if (!nameLow.includes(q) && !idLow.includes(q) && !skMatch) continue;
			}
			matched.push(id);
		}
		countTip.textContent = `匹配 ${matched.length} / ${pool.length} 名${includeBanned ? "（含已禁）" : "（已继承禁将）"}`;

		if (!matched.length) {
			listHost.appendChild(el("div", { class: "fh-side-card fh-muted", style: { textAlign: "center", padding: "24px" }, text: "未找到符合条件的武将，可尝试清空搜索词或勾选「含已禁/仅点将」。" }));
			return;
		}

		const grid = el("div", { class: "fh-card-grid" });
		const slice = matched.slice(0, pageLimit);
		for (const gid of slice) {
			grid.appendChild(
				renderGeneralChip(gid, {
					selected: currentSelected === gid,
					onClick: () => {
						currentSelected = gid;
						updateConfirmBtn();
						renderList();
					},
				})
			);
		}
		listHost.appendChild(grid);

		if (matched.length > slice.length) {
			listHost.appendChild(
				el("div", { style: { display: "flex", justifyContent: "center", marginTop: "12px" } }, [
					el("button", {
						class: "fh-btn sm",
						text: `加载更多（剩余 ${matched.length - slice.length} 名）`,
						onClick: () => {
							pageLimit += 60;
							renderList();
						},
					}),
				])
			);
		}
	}

	wrap.appendChild(el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "8px" } }, [searchInput, banToggleBtn]));
	wrap.appendChild(el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "6px" } }, [tabRow, countTip]));
	wrap.appendChild(listHost);

	updateConfirmBtn();
	renderList();

	modalRef = openModal({
		title: title || iconText("token", "点将台 · 自定义点将", { size: 17, color: "#fbbf24" }),
		subtitle: subtitle || "支持按武将名、技能名或 ID 检索；长按/右键武将卡或点「技」查看完整技能，点击下方确认按钮生效。",
		body: wrap,
		footer: [el("button", { class: "fh-btn ghost", text: "取消", onClick: () => modalRef.close() }), confirmBtn],
	});
	setTimeout(() => searchInput.focus(), 60);
	return modalRef;
}
