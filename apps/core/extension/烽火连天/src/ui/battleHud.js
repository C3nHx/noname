// 战斗内 HUD（私人牌堆/弃牌堆实时查看、技能与宝物速查、一键理牌、手牌牌距三档切换、嵇康和弦高亮、轮数/兵尽、洗牌上限、撤退与战后横幅）
import { lib, game, get, _status } from "noname";
import { BINGJIN_ROUND, MAX_PUBLIC_SHUFFLES } from "../constants.js";
import { ITEM_MAP } from "../data/items.js";
import { REALM_MAP } from "../data/realms.js";
import { SPIRIT_ATTR_DEFS, SPIRIT_MAP } from "../data/spirits.js";
import { AFFIX_TIER_META, EQUIP_QUALITY_META, formatEquipAffix } from "../data/spiritEquips.js";
import { getSetStatus } from "../core/helpers.js";
import { getPrivatePileState } from "../battle/privatePile.js";
import { attachHorizontalWheelSupport, cycleHandDensityMode, getHandDensityMeta, getPassiveSkillCompactStats, getSkillSourceLabel, isAutoTriggerPassiveSkillsEnabled, isCompactPassiveSkillsEnabled, isCompactablePassiveSkill, isDisableCountdownEnabled, purgeCountdownUi, skillHasInteractiveEnable, sortPlayerHandcards, syncAutoTriggerPassiveSkills, syncCompactPassiveSkills, updateSkillControlCrowding } from "../battle/comfort.js";
import { el, ensureStyleLoaded, getOverlayHost, isolateOverlayFromEngineGestures, openModal, renderDeckCard, renderItemCard, showToast } from "./components.js";

const CHORD_TEXT = { basic: "基本牌（本）", trick: "锦囊牌（囊）", equip: "装备牌（备）" };
const CHORD_SHORT = { basic: "♪本", trick: "♪囊", equip: "♪备" };

/** 战斗 HUD 事件清理器 */
let hudCleanups = [];

function clearHudListeners() {
	for (const fn of hudCleanups) {
		try {
			fn();
		} catch {
			// 忽略清理异常
		}
	}
	hudCleanups = [];
}

function isRectVisible(elNode) {
	if (!elNode || elNode.nodeType !== 1) return false;
	const cs = getComputedStyle(elNode);
	if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) <= 0.02) return false;
	const b = elNode.getBoundingClientRect();
	return b.width >= 10 && b.height >= 10;
}

/** 收集场上角色牌与角落原生/扩展浮动按钮的矩形，供 HUD 胶囊自动避让 */
function collectBattleObstacles(hudNode) {
	const vw = window.innerWidth || 1280;
	const vh = window.innerHeight || 800;
	const boxes = [];
	const pushRect = (b, padX = 4, padTop = 4, padBottom = 4, weight = 1) => {
		if (!b || b.width < 10 || b.height < 10) return;
		boxes.push({
			l: b.left - padX,
			t: b.top - padTop,
			r: b.right + padX,
			b: b.bottom + padBottom,
			weight,
		});
	};

	const arena = document.getElementById("arena");
	if (arena) {
		// 角色牌给予更高权重与额外外扩，避开龙框、身份角标与底部距离文字
		arena.querySelectorAll(":scope > .player").forEach(p => {
			if (!isRectVisible(p)) return;
			pushRect(p.getBoundingClientRect(), 8, 12, 16, 4);
		});
		// 扫描 #arena 直接子级中的小型 UI 控件（帮助问号、牌堆计数、菜单、按钮、确认栏、技能栏）
		// 若直接子级是透明无边框的宽容器（如手杀风顶栏包装盒），仅采集其内部真实可见子元素，避免误封空白区
		for (const ch of Array.from(arena.children)) {
			if (ch === hudNode || hudNode.contains(ch)) continue;
			if (ch.classList.contains("player") || ch.classList.contains("card") || ch.classList.contains("dialog")) continue;
			if (ch.id === "me" || ch.id === "mebg" || ch.id === "autonode" || ch.id === "historybar" || ch.id === "sandbag") continue;
			if (!isRectVisible(ch)) continue;
			const br = ch.getBoundingClientRect();
			if (br.width > vw * 0.65 && br.height > vh * 0.45) continue;
			const cs = getComputedStyle(ch);
			const isTransparentWrapper = ch.children.length > 0 && (br.width > 160 || br.height > 90) && (cs.backgroundColor === "rgba(0, 0, 0, 0)" || cs.backgroundColor === "transparent") && cs.backgroundImage === "none";
			if (isTransparentWrapper) {
				for (const sub of Array.from(ch.children)) {
					if (!isRectVisible(sub)) continue;
					const sr = sub.getBoundingClientRect();
					if (sr.width <= vw * 0.5 && sr.height <= vh * 0.4) pushRect(sr, 4, 4, 4, 2);
				}
				continue;
			}
			if (br.width > vw * 0.85) continue;
			pushRect(br, 4, 4, 4, 2);
		}
		// 显式避开各皮肤顶部深层嵌套的计时、轮次、牌堆数与文字状态节点（含手杀风无特定类名的 00:00 第N轮）
		arena.querySelectorAll("div, span").forEach(node => {
			if (node === hudNode || hudNode.contains(node) || node.children.length > 1) return;
			if (node.closest(".player, .card, .dialog, #me, .skill-control")) return;
			const txt = (node.textContent || "").trim();
			if (!txt || txt.length > 24) return;
			if (!isRectVisible(node)) return;
			const nr = node.getBoundingClientRect();
			if (nr.top < 48 && nr.bottom <= 72 && nr.width >= 12 && nr.width <= 220 && nr.height >= 8 && nr.height <= 44) {
				pushRect(nr, 6, 4, 4, 2.5);
			}
		});
	}

	// 顶栏按钮、手牌区、资源包按钮与 body 直接挂载的角落小控件
	const selectors = ["#system > div", "#resource-packs-button", "#handcards1Container", "#dui-controls", ".dui-controls", "#control"];
	document.querySelectorAll(selectors.join(",")).forEach(node => {
		if (node === hudNode || hudNode.contains(node) || !isRectVisible(node)) return;
		const br = node.getBoundingClientRect();
		if (br.width > vw * 0.9 && br.height > vh * 0.4) return;
		pushRect(br, 4, 4, 4, 2);
	});

	for (const ch of Array.from(document.body?.children || [])) {
		if (ch === hudNode || hudNode.contains(ch)) continue;
		if (ch.id === "window" || ch.id === "arena" || ch.id === "background" || ch.id === "system" || ch.id === "splash" || ch.id === "chess") continue;
		if (!isRectVisible(ch)) continue;
		const br = ch.getBoundingClientRect();
		if (br.width > vw * 0.4 || br.height > vh * 0.35) continue;
		pushRect(br, 4, 4, 4, 2);
	}

	return boxes;
}

function calcOverlapScore(x, y, w, h, boxes) {
	const r = x + w;
	const b = y + h;
	let score = 0;
	for (let i = 0; i < boxes.length; i++) {
		const o = boxes[i];
		const ox = Math.min(r, o.r) - Math.max(x, o.l);
		if (ox <= 0) continue;
		const oy = Math.min(b, o.b) - Math.max(y, o.t);
		if (oy <= 0) continue;
		score += ox * oy * o.weight;
	}
	return score;
}

/** 读取环境变量 safe-area 像素值（通过探测样式保底） */
function getSafeEdgeInsets() {
	const cs = getComputedStyle(document.documentElement);
	const parsePx = prop => Math.max(0, Math.round(parseFloat(cs.getPropertyValue(prop)) || 0));
	return {
		top: parsePx("--fh-safe-t"),
		right: parsePx("--fh-safe-r"),
		bottom: parsePx("--fh-safe-b"),
		left: parsePx("--fh-safe-l"),
	};
}

/** 根据当前视口大小与场上人数决定是否默认使用折叠胶囊态 */
function shouldUseCompactHud() {
	const vw = window.innerWidth || 1280;
	const vh = window.innerHeight || 800;
	const seatCount = document.querySelectorAll("#arena > .player").length || game.players?.length || 0;
	if (vh <= 580 || vw < 1024) return true;
	if (seatCount >= 5 && vw < 1440) return true;
	return false;
}

/** 将无名杀技能描述中的富文本标签安全转为纯文本 */
function stripHtmlToText(raw) {
	if (!raw) return "";
	return String(raw)
		.replace(/<br\s*\/?>/gi, " / ")
		.replace(/<\/?(?:p|div|li)[^>]*>/gi, " ")
		.replace(/<[^>]+>/g, "")
		.replace(/&nbsp;/gi, " ")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&amp;/gi, "&")
		.replace(/\s+/g, " ")
		.trim();
}

const CHALLENGE_NPC_SKILLS = new Set(["fh_npc_zhubing", "fh_npc_cuihuo", "fh_npc_zhenjia", "fh_npc_huojia", "fh_npc_huandou", "fh_npc_qihuo", "fh_npc_jinjia", "fh_npc_jianbao"]);

/** 判定敌将技能在「敌方情报」面板中的来源标签与排序权重（境域环境/魔改/挑战/威压优先展示） */
function classifyHudEnemySkill(skillId, player, isAlly) {
	if (isAlly) {
		return { label: skillId.startsWith("fh_dep_") ? "副将专属" : "副将技能", isEnv: false, priority: 2 };
	}
	const teamSet = new Set(Array.isArray(player?._fhTeamSkillIds) ? player._fhTeamSkillIds : []);
	const envSet = new Set(Array.isArray(player?._fhEnvSkillIds) ? player._fhEnvSkillIds : []);
	if (skillId === "fh_diff_pressure") return { label: "环境威压", isEnv: true, priority: 3 };
	if (skillId === "fh_bingjin") return { label: "场景技", isEnv: true, priority: 4 };
	if (teamSet.has(skillId) || skillId.startsWith("fh_boss_")) return { label: "境域环境", isEnv: true, priority: 1 };
	if (skillId.startsWith("fh_egg_")) return { label: "事件词缀", isEnv: true, priority: 2 };
	if (skillId.startsWith("fh_npc_relic_")) return { label: "镇店秘宝", isEnv: true, priority: 2 };
	if (CHALLENGE_NPC_SKILLS.has(skillId)) return { label: "挑战专属", isEnv: true, priority: 2 };
	if (skillId.startsWith("fh_npc_")) return { label: "境域魔改", isEnv: true, priority: 2 };
	if (envSet.has(skillId)) return { label: "境域附加", isEnv: true, priority: 2 };
	return { label: "敌将固有", isEnv: false, priority: 5 };
}

/** 安全读取技能中文名与描述（支持 lib.dynamicTranslate 动态数值描述） */
function getSkillDisplayMeta(skillId, player = null) {
	const name = stripHtmlToText(lib.translate?.[skillId] || (typeof get.translation === "function" ? get.translation(skillId) : skillId) || skillId);
	let rawInfo = "";
	if (player && typeof lib.dynamicTranslate?.[skillId] === "function") {
		try {
			rawInfo = lib.dynamicTranslate[skillId](player, skillId) || "";
		} catch {
			rawInfo = "";
		}
	}
	if (!rawInfo) {
		rawInfo = lib.translate?.[`${skillId}_info`] || (typeof get.translation === "function" ? get.translation(`${skillId}_info`) : "");
	}
	const info = rawInfo && rawInfo !== `${skillId}_info` ? stripHtmlToText(rawInfo) : "（无额外文字说明）";
	const def = lib.skill?.[skillId] || {};
	const isInteractive = skillHasInteractiveEnable(skillId);
	const isLocked = Boolean(def.locked || def.forced);
	const isLimited = Boolean(def.limited);
	const isAwaken = Boolean(def.juexingji);
	return { id: skillId, name, info, isInteractive, isLocked, isLimited, isAwaken, def };
}

/** 统计主将当前有效手牌数 */
function countMyHandcards() {
	const me = game.me;
	if (!me) return 0;
	if (typeof me.countCards === "function") {
		try {
			return me.countCards("h") || 0;
		} catch {
			// 降级读取 DOM
		}
	}
	const handNode = me.node?.handcards1;
	if (!handNode) return 0;
	let n = 0;
	for (const node of Array.from(handNode.childNodes)) {
		if (node?.nodeType === 1 && !node.classList.contains("removing") && node.classList.contains("card")) n++;
	}
	return n;
}

export function mountBattleHud(run, battle, onRetreat) {
	ensureStyleLoaded();
	unmountBattleHud();

	let manualCompact = null; // null 跟随自动判断；true/false 记录玩家手动切换
	let drawerOpen = false;

	const titleChip = el("div", { class: "fh-hud-chip title", text: `${run.floor}层 · ${battle.label || "战斗"}` });
	const roundChip = el("div", { class: "fh-hud-chip" });
	const shuffleChip = el("div", { class: "fh-hud-chip" });
	const pileBtn = el("button", {
		class: "fh-hud-chip btn",
		dataset: { fhHud: "pile" },
		onClick: () => {
			if (drawerOpen) setDrawerOpen(false);
			openPrivatePileModal();
		},
	});
	const gearBtn = el("button", {
		class: "fh-hud-chip btn",
		dataset: { fhHud: "gear" },
		title: "查看我方全部技能、已收纳被动宝物、套装与敌方情报（无倒计时可随时细读）",
		onClick: () => {
			if (drawerOpen) setDrawerOpen(false);
			openBattleGearModal(run);
		},
	});
	const sortBtn = el("button", {
		class: "fh-hud-chip btn",
		dataset: { fhHud: "sort" },
		title: "按 基本→锦囊→延时→装备、同类牌名、花色与点数整理手牌（不触发技能事件）",
		onClick: () => {
			const count = sortPlayerHandcards(game.me);
			if (count >= 2) {
				showToast(`已整理 ${count} 张手牌`, 1400);
			} else {
				showToast("手牌不足 2 张，无需整理", 1200);
			}
		},
	});
	const densityBtn = el("button", {
		class: "fh-hud-chip btn",
		dataset: { fhHud: "density" },
		onClick: () => {
			const next = cycleHandDensityMode();
			update();
			showToast(`手牌牌距：${next.label}（${next.hint}）`, 1800);
		},
	});
	const chordChip = el("div", { class: "fh-hud-chip chord", style: { display: "none" } });
	const retreatBtn = el("button", {
		class: "fh-hud-chip btn danger-chip",
		dataset: { fhHud: "retreat" },
		text: "撤退",
		onClick: () => {
			if (confirm("确定撤退并放弃本场战斗？（若无麻沸散/周泰纱布将扣除 1 点将灵体力）")) {
				if (drawerOpen) setDrawerOpen(false);
				onRetreat();
			}
		},
	});
	const resetPosBtn = el("button", {
		class: "fh-hud-chip btn subtle",
		dataset: { fhHud: "resetPos" },
		text: "自动避让",
		title: "恢复胶囊自动避让定位",
		style: { display: "none" },
		onClick: () => {
			delete _status.fhHudCustomPos;
			positionHudSmart();
			resetPosBtn.style.display = "none";
			showToast("已恢复 HUD 自动避让位置", 1200);
		},
	});
	const collapseDesktopBtn = el("button", {
		class: "fh-hud-chip btn subtle fh-hud-collapse-btn",
		dataset: { fhHud: "collapse" },
		text: "收起 ▴",
		title: "折叠为紧凑悬浮胶囊，避免遮挡视野",
		onClick: () => {
			manualCompact = true;
			drawerOpen = false;
			applyModeClasses();
			positionHudSmart();
		},
	});

	// 紧凑模式胶囊（手机横屏与多人局默认收起，单行仅 ~24px 高，支持拖动与一键展开）
	const pillLabel = el("span", { class: "fh-hud-pill-text", text: "烽火 · 私0" });
	const pillArrow = el("span", { class: "fh-hud-pill-arrow", text: "▾" });
	const pillChord = el("span", { class: "fh-hud-pill-chord", style: { display: "none" } });
	const pillBtn = el(
		"button",
		{
			class: "fh-hud-pill",
			type: "button",
			dataset: { fhHud: "toggle" },
			title: "点击展开/收起烽火工具栏；按住可拖动到任意空白处",
		},
		[el("span", { class: "fh-hud-pill-dot", text: "🔥" }), pillLabel, pillChord, pillArrow]
	);

	const drawer = el("div", { class: "fh-hud-drawer" }, [titleChip, roundChip, shuffleChip, pileBtn, gearBtn, sortBtn, densityBtn, chordChip, retreatBtn, resetPosBtn, collapseDesktopBtn]);

	const hud = isolateOverlayFromEngineGestures(el("div", { id: "fh-battle-hud", class: "fh-hud" }, [pillBtn, drawer]));
	// 挂载在 document.documentElement 上，彻底规避无名杀 document.body transform/scale 造成的 fixed 坐标错位
	getOverlayHost().appendChild(hud);

	function isCompactNow() {
		return manualCompact === null ? shouldUseCompactHud() : manualCompact;
	}

	function alignDrawer() {
		if (!hud.classList.contains("is-compact") || !drawerOpen) {
			drawer.style.left = "";
			drawer.style.right = "";
			drawer.style.top = "";
			drawer.style.bottom = "";
			return;
		}
		const vw = window.innerWidth || 1280;
		const vh = window.innerHeight || 800;
		const pr = pillBtn.getBoundingClientRect();
		const dw = Math.min(340, vw - 16);
		drawer.style.width = `${dw}px`;
		// 水平优先左对齐，右侧不够则贴视口右边
		const shiftX = Math.max(8 - pr.left, Math.min(0, vw - 8 - (pr.left + dw)));
		drawer.style.left = `${Math.round(shiftX)}px`;
		drawer.style.right = "auto";
		// 垂直优先向下展开，下方不足则向上展开
		const dh = drawer.offsetHeight || 110;
		if (pr.bottom + 6 + dh <= vh - 8 || pr.top < vh * 0.45) {
			drawer.style.top = `${Math.round(pr.height + 5)}px`;
			drawer.style.bottom = "auto";
		} else {
			drawer.style.bottom = `${Math.round(pr.height + 5)}px`;
			drawer.style.top = "auto";
		}
	}

	function setDrawerOpen(open) {
		drawerOpen = Boolean(open);
		hud.classList.toggle("is-expanded", drawerOpen);
		pillArrow.textContent = drawerOpen ? "▴" : "▾";
		resetPosBtn.style.display = _status.fhHudCustomPos ? "" : "none";
		if (drawerOpen) {
			requestAnimationFrame(alignDrawer);
		}
	}

	function applyModeClasses() {
		const compact = isCompactNow();
		hud.classList.toggle("is-compact", compact);
		if (!compact) {
			drawerOpen = false;
			hud.classList.remove("is-expanded");
			drawer.style.width = "";
			drawer.style.left = "";
			drawer.style.right = "";
			drawer.style.top = "";
			drawer.style.bottom = "";
			hud.style.left = "";
			hud.style.top = "";
		} else {
			hud.classList.toggle("is-expanded", drawerOpen);
			pillArrow.textContent = drawerOpen ? "▴" : "▾";
		}
	}

	/** 紧凑胶囊智能避让定位（零遮挡敌将头像、牌堆计数与角落按钮） */
	function positionHudSmart() {
		if (!hud.isConnected || !hud.classList.contains("is-compact") || drawerOpen) return;
		const vw = window.innerWidth || 1280;
		const vh = window.innerHeight || 800;
		const safe = getSafeEdgeInsets();
		const pr = pillBtn.getBoundingClientRect();
		const w = Math.max(92, Math.ceil(pr.width || 116));
		const h = Math.max(22, Math.ceil(pr.height || 24));
		const minX = safe.left + 6;
		const maxX = Math.max(minX, vw - safe.right - w - 6);
		const minY = safe.top + 4;
		const maxY = Math.max(minY, vh - safe.bottom - h - 6);
		const clampX = x => Math.round(Math.max(minX, Math.min(maxX, x)));
		const clampY = y => Math.round(Math.max(minY, Math.min(maxY, y)));

		// 若玩家手动拖拽过，尊重用户停靠比例并钳制在视口内
		if (_status.fhHudCustomPos) {
			hud.style.left = `${clampX(_status.fhHudCustomPos.rx * vw)}px`;
			hud.style.top = `${clampY(_status.fhHudCustomPos.ry * vh)}px`;
			return;
		}

		const boxes = collectBattleObstacles(hud);
		const candidates = [];
		const addCand = (x, y, prio) => {
			candidates.push({ x: clampX(x), y: clampY(y), prio });
		};

		// 1. 优先顶部左上偏右（手杀风问号右侧黄金空位）与问号/牌堆正下方留白
		addCand(safe.left + 68, safe.top + 8, 0);
		addCand(safe.left + 8, safe.top + 48, 1);
		addCand(safe.left + 10, safe.top + 56, 2);
		addCand(safe.left + 8, safe.top + 6, 3);
		// 2. 左上角牌堆下方更低一格与右侧（十周年风黄金空位）
		addCand(safe.left + 8, safe.top + 66, 4);
		addCand(safe.left + 114, safe.top + 6, 5);
		// 3. 右上角菜单/资源按钮左侧
		addCand(vw - safe.right - 195 - w, safe.top + 6, 6);
		addCand(vw - safe.right - 235 - w, safe.top + 6, 7);
		addCand(vw - safe.right - 135 - w, safe.top + 6, 8);

		// 4. 顶部上排障碍之间的动态空隙
		const topObs = boxes.filter(o => o.t < vh * 0.25 && o.b > safe.top + 2).sort((a, b) => a.l - b.l);
		let cursor = minX;
		for (const o of topObs) {
			if (o.l - cursor >= w + 4) {
				addCand(cursor + Math.min(8, (o.l - cursor - w) / 2), safe.top + 6, 4);
			}
			if (o.r > cursor) cursor = o.r + 2;
		}
		if (maxX + w - cursor >= w + 4) {
			addCand(cursor + 2, safe.top + 6, 5);
		}

		// 5. 左侧边栏最左角色下方（原版 UI 6~8 人局黄金空位）
		const leftPlayers = Array.from(document.querySelectorAll("#arena > .player"))
			.filter(p => p !== game?.me && isRectVisible(p))
			.map(p => p.getBoundingClientRect())
			.filter(b => b.left < vw * 0.2);
		if (leftPlayers.length) {
			const maxLeftB = Math.max(...leftPlayers.map(b => b.bottom));
			addCand(safe.left + 8, maxLeftB + 18, 9);
		}
		// 6. 右侧边栏最右角色上方/下方
		const rightPlayers = Array.from(document.querySelectorAll("#arena > .player"))
			.filter(p => p !== game?.me && isRectVisible(p))
			.map(p => p.getBoundingClientRect())
			.filter(b => b.right > vw * 0.8);
		if (rightPlayers.length) {
			const minRightT = Math.min(...rightPlayers.map(b => b.top));
			if (minRightT - h - 14 >= minY) addCand(vw - safe.right - w - 8, minRightT - h - 14, 10);
		}

		let best = { x: clampX(safe.left + 64), y: clampY(safe.top + 6), score: Infinity, prio: 999 };
		for (const c of candidates) {
			const sc = calcOverlapScore(c.x, c.y, w, h, boxes);
			if (sc < best.score || (sc === best.score && c.prio < best.prio)) {
				best = { ...c, score: sc };
				if (sc === 0 && c.prio <= 3) break;
			}
		}

		// 7. 若预设锚点均有碰撞，对顶部与左右中段边缘做细粒度网格采样寻找零碰撞点
		if (best.score > 0) {
			const topLimit = Math.min(maxY, Math.round(vh * 0.26));
			for (let y = minY; y <= topLimit; y += 10) {
				for (let x = minX; x <= maxX; x += 18) {
					const sc = calcOverlapScore(x, y, w, h, boxes);
					const edgeBias = Math.min(x - minX, maxX - x) * 0.001 + (y - minY) * 0.002;
					if (sc < best.score || (sc === best.score && edgeBias < best.prio)) {
						best = { x, y, score: sc, prio: edgeBias };
					}
				}
			}
		}
		if (best.score > 0) {
			const midTop = Math.round(vh * 0.42);
			const midBot = Math.min(maxY, Math.round(vh * 0.6));
			const sideXs = [minX, Math.min(maxX, minX + 20), Math.max(minX, maxX - 20), maxX];
			for (let y = midTop; y <= midBot; y += 10) {
				for (const x of sideXs) {
					const sc = calcOverlapScore(x, y, w, h, boxes);
					if (sc < best.score) best = { x, y, score: sc, prio: 500 };
				}
			}
		}

		hud.style.left = `${best.x}px`;
		hud.style.top = `${best.y}px`;
	}

	// 支持手指/鼠标按住胶囊自由拖动（超过 6px 视为拖动，不误触展开）
	let dragState = null;
	let suppressNextClick = false;
	const onPointerDown = ev => {
		if (!hud.classList.contains("is-compact")) return;
		if (ev.button != null && ev.button !== 0) return;
		const hr = hud.getBoundingClientRect();
		dragState = {
			id: ev.pointerId,
			startX: ev.clientX,
			startY: ev.clientY,
			origL: hr.left,
			origT: hr.top,
			moved: false,
		};
		try {
			pillBtn.setPointerCapture?.(ev.pointerId);
		} catch {
			// 忽略无 pointer capture 支持
		}
	};
	const onPointerMove = ev => {
		if (!dragState || ev.pointerId !== dragState.id) return;
		const dx = ev.clientX - dragState.startX;
		const dy = ev.clientY - dragState.startY;
		if (!dragState.moved && Math.hypot(dx, dy) > 6) {
			dragState.moved = true;
			hud.classList.add("is-dragging");
			if (drawerOpen) setDrawerOpen(false);
		}
		if (!dragState.moved) return;
		const vw = window.innerWidth || 1280;
		const vh = window.innerHeight || 800;
		const pr = pillBtn.getBoundingClientRect();
		const nx = Math.round(Math.max(4, Math.min(vw - pr.width - 4, dragState.origL + dx)));
		const ny = Math.round(Math.max(4, Math.min(vh - pr.height - 4, dragState.origT + dy)));
		hud.style.left = `${nx}px`;
		hud.style.top = `${ny}px`;
		_status.fhHudCustomPos = { rx: nx / vw, ry: ny / vh };
	};
	const onPointerEnd = ev => {
		if (!dragState || ev.pointerId !== dragState.id) return;
		const wasMoved = dragState.moved;
		dragState = null;
		hud.classList.remove("is-dragging");
		try {
			pillBtn.releasePointerCapture?.(ev.pointerId);
		} catch {
			// 忽略释放异常
		}
		if (wasMoved) {
			suppressNextClick = true;
			resetPosBtn.style.display = "";
			setTimeout(() => {
				suppressNextClick = false;
			}, 120);
		}
	};
	pillBtn.addEventListener("pointerdown", onPointerDown);
	pillBtn.addEventListener("pointermove", onPointerMove);
	pillBtn.addEventListener("pointerup", onPointerEnd);
	pillBtn.addEventListener("pointercancel", onPointerEnd);
	pillBtn.addEventListener("click", ev => {
		ev.stopPropagation();
		if (suppressNextClick) return;
		setDrawerOpen(!drawerOpen);
	});

	// 点击抽屉外部自动收起
	const onDocPointerDown = ev => {
		if (!drawerOpen || !hud.isConnected) return;
		if (!hud.contains(ev.target)) setDrawerOpen(false);
	};
	const onWinResize = () => {
		if (!hud.isConnected) return;
		applyModeClasses();
		positionHudSmart();
		if (drawerOpen) alignDrawer();
	};
	document.addEventListener("pointerdown", onDocPointerDown);
	window.addEventListener("resize", onWinResize);
	hudCleanups.push(() => {
		document.removeEventListener("pointerdown", onDocPointerDown);
		window.removeEventListener("resize", onWinResize);
	});

	const update = () => {
		const r = game.roundNumber || 0;
		const sh = game.shuffleNumber || 0;
		const st = getPrivatePileState();
		roundChip.textContent = r > BINGJIN_ROUND ? `第${r}轮 · 兵尽(-1/回合)` : `第${r}轮 / ${BINGJIN_ROUND}`;
		roundChip.className = `fh-hud-chip${r > BINGJIN_ROUND ? " warn" : ""}`;
		shuffleChip.textContent = `洗牌 ${sh}/${MAX_PUBLIC_SHUFFLES}`;
		shuffleChip.className = `fh-hud-chip${sh >= 7 ? " warn" : ""}`;
		pileBtn.textContent = `私人牌堆 ${st.pile.length} | 弃 ${st.discard.length}`;

		const itemCount = run.passives.length + (run.activeItem ? 1 : 0);
		const skStats = getPassiveSkillCompactStats(game.me);
		gearBtn.textContent = skStats.compacted > 0 ? `技能·宝物(${skStats.total}｜收${skStats.compacted})` : `技能·宝物(${Math.max(skStats.total, itemCount)})`;

		const handCount = countMyHandcards();
		if (handCount >= 12) {
			sortBtn.textContent = `理牌 · ${handCount}张 ↔`;
			sortBtn.className = "fh-hud-chip btn accent";
		} else {
			sortBtn.textContent = handCount > 0 ? `理牌(${handCount})` : "理牌";
			sortBtn.className = "fh-hud-chip btn";
		}

		const dm = getHandDensityMeta();
		densityBtn.textContent = `牌距:${dm.label}`;
		densityBtn.title = `当前：${dm.label} — ${dm.hint}（点击循环切换）`;

		const chord = game.me?.storage?.fh_hexian_type;
		if (chord && CHORD_TEXT[chord]) {
			chordChip.style.display = "";
			chordChip.textContent = `♪ 和弦要求：${CHORD_TEXT[chord]}`;
			pillChord.style.display = "";
			pillChord.textContent = CHORD_SHORT[chord] || "♪";
		} else {
			chordChip.style.display = "none";
			pillChord.style.display = "none";
		}

		// 更新紧凑胶囊精简摘要（仅显示最关键的轮次/私人牌堆/预警状态）
		const warnState = r > BINGJIN_ROUND || sh >= 7;
		pillLabel.textContent = r > BINGJIN_ROUND ? `兵尽R${r}·私${st.pile.length}` : `R${r}·私${st.pile.length}`;
		pillBtn.classList.toggle("warn", warnState);

		// 轻量兜底：清理延迟生成的倒计时条并维护滚轮横滑与技能栏拥挤态
		if (isDisableCountdownEnabled()) purgeCountdownUi();
		attachHorizontalWheelSupport();
		updateSkillControlCrowding();
		applyModeClasses();
		positionHudSmart();
	};

	const st = getPrivatePileState();
	st.onChange = update;
	_status.fhUpdateHud = update;
	update();
	// 进战初期十周年 UI 角色与角落按钮异步就位，额外做两次快速校准
	const t1 = setTimeout(() => hud.isConnected && update(), 220);
	const t2 = setTimeout(() => hud.isConnected && update(), 650);
	const timer = setInterval(() => {
		if (!document.getElementById("fh-battle-hud")) {
			clearInterval(timer);
			return;
		}
		update();
	}, 900);
	hudCleanups.push(() => {
		clearTimeout(t1);
		clearTimeout(t2);
		clearInterval(timer);
	});
}

function cardObjToDisplay(card) {
	return {
		suit: get.suit(card) || card.suit || "spade",
		number: get.number(card) || card.number || 7,
		name: card.name,
		nature: get.nature(card) || card.nature || "",
	};
}

function openPrivatePileModal() {
	const st = getPrivatePileState();
	let tab = "pile";
	const content = el("div", { class: "fh-card-grid tight" });
	const tabPile = el("button", { class: "fh-tab active", text: `待摸私人牌堆 (${st.pile.length})`, onClick: () => switchTab("pile") });
	const tabDisc = el("button", { class: "fh-tab", text: `私人弃牌堆 (${st.discard.length})`, onClick: () => switchTab("discard") });

	function switchTab(t) {
		tab = t;
		tabPile.className = `fh-tab${tab === "pile" ? " active" : ""}`;
		tabDisc.className = `fh-tab${tab === "discard" ? " active" : ""}`;
		content.innerHTML = "";
		const list = tab === "pile" ? st.pile : st.discard;
		if (!list.length) {
			content.appendChild(el("div", { class: "fh-muted", text: "当前为空" }));
			return;
		}
		for (const c of list) {
			content.appendChild(renderDeckCard(cardObjToDisplay(c)));
		}
	}
	switchTab("pile");
	openModal({
		title: "私人牌堆（烽火）",
		subtitle: "从左至右依次为牌堆顶至牌堆底",
		body: [el("div", { class: "fh-tabs" }, [tabPile, tabDisc]), content],
	});
}

/** 渲染单条技能速查卡 */
function renderSkillInspectCard(skillId, { compacted = false, sourceLabel = "", player = null, isEnv = false } = {}) {
	const meta = getSkillDisplayMeta(skillId, player);
	const badges = [];
	if (sourceLabel) badges.push(el("span", { class: `fh-sk-badge ${isEnv ? "env" : "src"}`, text: sourceLabel }));
	if (meta.isInteractive) badges.push(el("span", { class: "fh-sk-badge active", text: "主动" }));
	else if (meta.isLocked) badges.push(el("span", { class: "fh-sk-badge locked", text: "锁定" }));
	else badges.push(el("span", { class: "fh-sk-badge passive", text: "被动" }));
	if (meta.isLimited) badges.push(el("span", { class: "fh-sk-badge limited", text: "限定" }));
	if (meta.isAwaken) badges.push(el("span", { class: "fh-sk-badge limited", text: "觉醒" }));
	if (compacted) badges.push(el("span", { class: "fh-sk-badge tucked", text: "已收纳" }));

	return el("div", { class: `fh-sk-card${compacted ? " tucked" : ""}${isEnv ? " env" : ""}` }, [el("div", { class: "fh-sk-head" }, [el("strong", { class: "fh-sk-name", text: meta.name }), el("div", { class: "fh-sk-badges" }, badges)]), el("div", { class: "fh-sk-desc", text: meta.info })]);
}

/** 分类整理我方当前全部有效技能 */
function collectMySkillGroups(run) {
	const me = game.me;
	const keepSet = _status.fhCompactKeepSkills || new Set();
	const raw = Array.isArray(me?.skills) ? [...new Set(me.skills)] : [];
	const sp = SPIRIT_MAP[run.spiritId];
	const spiritSkillIds = new Set([sp?.skillId, sp?.skill1bId, sp?.skill2Id].filter(Boolean));
	const compactOn = isCompactPassiveSkillsEnabled();

	const general = [];
	const spiritAndActive = [];
	const tuckedPassives = [];

	for (const sk of raw) {
		const info = lib.skill?.[sk];
		if (!info || info.sub) continue;
		const meta = getSkillDisplayMeta(sk);
		const isCompactable = isCompactablePassiveSkill(sk, keepSet);
		const isTucked = Boolean(compactOn && isCompactable && info.nopop);

		const sourceLabel = getSkillSourceLabel(sk);
		if (spiritSkillIds.has(sk) || sourceLabel === "将灵") {
			spiritAndActive.push({ id: sk, meta, compacted: isTucked, sourceLabel: "将灵" });
		} else if (sourceLabel === "主将") {
			general.push({ id: sk, meta, compacted: false, sourceLabel: "主将" });
		} else if (sourceLabel === "主动宝物" || meta.isInteractive) {
			spiritAndActive.push({ id: sk, meta, compacted: false, sourceLabel });
		} else {
			tuckedPassives.push({ id: sk, meta, compacted: isTucked, sourceLabel });
		}
	}
	return { general, spiritAndActive, tuckedPassives };
}

function openBattleGearModal(run) {
	let activeTab = "skills";
	let keyword = "";

	const content = el("div", { class: "fh-inspect-body" });
	const toggleBtn = el("button", {
		class: "fh-btn sm",
		dataset: { fhToggleCompact: "1" },
		onClick: () => {
			const next = !isCompactPassiveSkillsEnabled();
			syncCompactPassiveSkills(next, game.me);
			if (typeof _status.fhUpdateHud === "function") _status.fhUpdateHud();
			refreshToggleLabel();
			renderTab();
			showToast(next ? "已收纳纯被动烽火技（仍正常触发）" : "已展开全部技能至技能栏（支持滚动）", 1800);
		},
	});
	const autoTriggerBtn = el("button", {
		class: "fh-btn sm",
		dataset: { fhToggleAutoTrigger: "1" },
		title: "开启后同阶段多个无额外选择的烽火锁定技按最优优先级自动结算（限伤→无限-1→有限-1→代价转化），关闭可手动点选触发顺序",
		onClick: () => {
			const next = !isAutoTriggerPassiveSkillsEnabled();
			syncAutoTriggerPassiveSkills(next);
			refreshToggleLabel();
			showToast(next ? "已开启无选择技能自动发动（按最优优先级结算）" : "已关闭自动发动（同阶段多技将弹窗手动排序）", 2000);
		},
	});
	const searchInput = el("input", {
		class: "fh-inspect-search",
		type: "search",
		placeholder: "搜索技能名、效果关键词、宝物或敌将…",
		onInput: ev => {
			keyword = String(ev.target.value || "")
				.trim()
				.toLowerCase();
			renderTab();
		},
	});

	const tabSkills = el("button", { class: "fh-tab active", text: "我方技能", onClick: () => switchTab("skills") });
	const tabGear = el("button", { class: "fh-tab", text: `宝物与套装 (${run.passives.length + (run.activeItem ? 1 : 0)})`, onClick: () => switchTab("gear") });
	const tabEnemies = el("button", { class: "fh-tab", text: "敌方情报", onClick: () => switchTab("enemies") });

	function refreshToggleLabel() {
		const stats = getPassiveSkillCompactStats(game.me);
		toggleBtn.textContent = stats.enabled ? `被动收纳：开（已收 ${stats.compacted} 项）` : `被动收纳：关（全展开 ${stats.total} 项）`;
		toggleBtn.className = `fh-btn sm${stats.enabled ? " primary" : ""}`;
		const autoOn = isAutoTriggerPassiveSkillsEnabled();
		autoTriggerBtn.textContent = autoOn ? "自动发动：开" : "自动发动：关";
		autoTriggerBtn.className = `fh-btn sm${autoOn ? " primary" : ""}`;
		tabSkills.textContent = `我方技能 (${stats.total})`;
	}

	function matchQuery(...texts) {
		if (!keyword) return true;
		return texts.some(t =>
			String(t || "")
				.toLowerCase()
				.includes(keyword)
		);
	}

	function switchTab(t) {
		activeTab = t;
		tabSkills.className = `fh-tab${activeTab === "skills" ? " active" : ""}`;
		tabGear.className = `fh-tab${activeTab === "gear" ? " active" : ""}`;
		tabEnemies.className = `fh-tab${activeTab === "enemies" ? " active" : ""}`;
		renderTab();
	}

	function renderSkillsTab() {
		const { general, spiritAndActive, tuckedPassives } = collectMySkillGroups(run);
		const appendGroup = (title, items) => {
			const filtered = items.filter(it => matchQuery(it.meta.name, it.meta.info, it.sourceLabel, it.id));
			if (!filtered.length) return 0;
			content.appendChild(el("div", { class: "fh-side-title", text: `${title} (${filtered.length})` }));
			const list = el("div", { class: "fh-sk-grid" });
			for (const it of filtered) {
				list.appendChild(renderSkillInspectCard(it.id, { compacted: it.compacted, sourceLabel: it.sourceLabel }));
			}
			content.appendChild(list);
			return filtered.length;
		};
		let shown = 0;
		shown += appendGroup("主将技能", general);
		shown += appendGroup("将灵与主动宝物", spiritAndActive);
		shown += appendGroup("被动宝物 · 套装 · 装备", tuckedPassives);
		if (!shown) {
			content.appendChild(el("div", { class: "fh-muted", text: keyword ? "未找到匹配的技能，请尝试其他关键词。" : "暂无可展示的技能。" }));
		}
	}

	function renderGearTab() {
		let shown = 0;
		const sp = SPIRIT_MAP[run.spiritId];
		const snap = run.spiritSnapshot;
		if (sp && sp.id !== "none") {
			const attrTxt = snap?.enabled
				? SPIRIT_ATTR_DEFS.filter(a => (snap.attrPoints?.[a.key] || 0) > 0)
						.map(a => `${a.name}+${snap.attrPoints[a.key]}`)
						.join(" · ")
				: "";
			const eqTexts = (snap?.equips || []).map(eq => `${eq.name} ${eq.desc}`).join(" ");
			if (matchQuery(sp.name, sp.sk1Name, sp.sk1bName, sp.sk2Name, attrTxt, eqTexts)) {
				shown++;
				content.appendChild(el("div", { class: "fh-side-title", text: "出战将灵与装备" }));
				content.appendChild(
					el("div", { class: "fh-side-card" }, [
						el("strong", { text: `${sp.name} · ${snap?.badge || `${sp.grade}级`} · Lv.${snap?.level || 1}`, style: { color: "#fde68a" } }),
						el("div", { class: "fh-muted", text: `技1【${sp.sk1Name}】${snap?.probs?.sk1 ?? 50}%${sp.sk1bName ? ` ｜ 【${sp.sk1bName}】${snap?.probs?.sk1b ?? 50}%` : ""}${sp.sk2Name && snap?.stage >= 1 ? ` ｜ 技2【${sp.sk2Name}】${snap?.probs?.sk2 ?? 50}%` : ""}` }),
						attrTxt ? el("div", { style: { fontSize: "11.5px", color: "#86efac", marginTop: "3px" }, text: `属性加点：${attrTxt}` }) : null,
						...(snap?.enabled && snap.equips?.length
							? snap.equips.map(eq => {
									const qm = EQUIP_QUALITY_META[eq.quality] || EQUIP_QUALITY_META.common;
									const afs = (eq.affixes || []).map(a => `[${AFFIX_TIER_META[a.tier]?.label || ""}]${formatEquipAffix(a)}`).join("、");
									return el("div", { style: { fontSize: "11.5px", color: qm.color, marginTop: "3px" }, text: `• ${eq.name}：${eq.desc}${afs ? `（${afs}）` : ""}` });
								})
							: []),
					])
				);
			}
		}
		if (run.activeItem && ITEM_MAP[run.activeItem]) {
			const act = ITEM_MAP[run.activeItem];
			if (matchQuery(act.name, act.effect, act.desc, act.id)) {
				shown++;
				const extra = run.activeItem === "jiuweihu" && run.jiuweihuActiveId ? `幻化:${ITEM_MAP[run.jiuweihuActiveId]?.name || ""}` : "主动";
				content.appendChild(el("div", { class: "fh-side-title", text: "当前主动宝物" }));
				content.appendChild(renderItemCard(act, { badge: extra }));
			}
		}
		const activeSets = getSetStatus(run).filter(s => s.activeTiers.length > 0 && matchQuery(s.name, ...s.activeTiers.map(t => t.desc)));
		if (activeSets.length) {
			shown += activeSets.length;
			content.appendChild(el("div", { class: "fh-side-title", text: `已激活套装效果 (${activeSets.length})` }));
			for (const s of activeSets) {
				content.appendChild(el("div", { class: "fh-side-card" }, [el("strong", { text: `${s.name}（${s.count}/${s.total}）`, style: { color: s.color } }), ...s.activeTiers.map(t => el("div", { class: "fh-muted", text: `${t.count}件：${t.desc}` }))]));
			}
		}
		const filteredPassives = run.passives.map(id => ITEM_MAP[id]).filter(it => it && matchQuery(it.name, it.effect, it.desc, it.id));
		if (filteredPassives.length) {
			shown += filteredPassives.length;
			content.appendChild(el("div", { class: "fh-side-title", text: `已持有被动宝物 (${filteredPassives.length}/${run.passives.length})` }));
			const grid = el("div", { class: "fh-card-grid" });
			for (const item of filteredPassives) {
				grid.appendChild(renderItemCard(item));
			}
			content.appendChild(grid);
		}
		if (!shown) {
			content.appendChild(el("div", { class: "fh-muted", text: keyword ? "未找到匹配的宝物或套装。" : "当前尚未持有宝物。" }));
		}
	}

	function renderEnemiesTab() {
		// 1. 当前境域环境与场景规则总览卡（优先读取 _status.fhBattleEnv，缺省按 run 兜底）
		const fallbackRealm = REALM_MAP[run?.currentRealmId];
		const battleEnv =
			_status.fhBattleEnv ||
			(fallbackRealm
				? {
						realmName: fallbackRealm.name,
						plaque: fallbackRealm.plaque || "",
						floor: run?.floor || 1,
						isHighTier: false,
						tierLabel: "境域环境",
						envDesc: fallbackRealm.lowDesc || "",
						teamSkillDetails: [],
						teamSkillsNote: "",
						bingjinRound: BINGJIN_ROUND,
						maxPublicShuffles: MAX_PUBLIC_SHUFFLES,
					}
				: null);
		const roundNow = game.roundNumber || 0;
		const shuffleNow = game.shuffleNumber || 0;
		const bingjinActive = roundNow > BINGJIN_ROUND;
		if (battleEnv) {
			const teamSkillTexts = (battleEnv.teamSkillDetails || []).map(sd => `${sd.name} ${sd.desc}`);
			if (matchQuery(battleEnv.realmName, battleEnv.plaque, battleEnv.envDesc, battleEnv.teamSkillsNote, "境域", "环境", "兵尽", "洗牌", ...teamSkillTexts)) {
				content.appendChild(
					el("div", { class: "fh-side-card fh-env-rule-box", style: { marginBottom: "8px" } }, [
						el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "6px", alignItems: "center" } }, [
							el("strong", {
								text: `当前境域环境 · ${battleEnv.realmName}${battleEnv.plaque ? `（${battleEnv.plaque}）` : ""}`,
								style: { color: "#fde68a", fontSize: "12.5px" },
							}),
							el("span", {
								class: "fh-tag xs",
								text: `第 ${battleEnv.floor} 层 · ${battleEnv.tierLabel || "境域环境"}`,
								style: {
									color: battleEnv.isHighTier ? "#fca5a5" : "#93c5fd",
									borderColor: battleEnv.isHighTier ? "rgba(248,113,113,0.55)" : "rgba(147,197,253,0.45)",
								},
							}),
						]),
						battleEnv.envDesc ? el("div", { style: { marginTop: "4px", fontSize: "12px", color: "#e5d7be", lineHeight: "1.45" }, text: battleEnv.envDesc }) : null,
						battleEnv.teamSkillsNote ? el("div", { class: "fh-muted", style: { marginTop: "3px", fontSize: "11.5px" }, text: battleEnv.teamSkillsNote }) : null,
						battleEnv.teamSkillDetails?.length
							? el(
									"div",
									{ style: { marginTop: "6px", paddingTop: "6px", borderTop: "1px dashed rgba(251,191,36,0.3)", display: "flex", flexDirection: "column", gap: "3px" } },
									battleEnv.teamSkillDetails.map(sd =>
										el("div", { style: { fontSize: "11.5px", lineHeight: "1.45", color: "#fde68a" }, text: `• 全队环境技【${sd.name}】：${stripHtmlToText(sd.desc)}` })
									)
								)
							: null,
						battleEnv.adaptiveInfo?.active
							? el("div", {
									style: { marginTop: "4px", fontSize: "11.5px", color: "#fbbf24" },
									text: `⚖ 将灵威压（战力分 ${battleEnv.adaptiveInfo.score}）：敌方血量 +${battleEnv.adaptiveInfo.hpBonusPct}%${battleEnv.adaptiveInfo.extraArmor > 0 ? ` / +${battleEnv.adaptiveInfo.extraArmor}甲` : ""}${battleEnv.adaptiveInfo.extraStartDraw > 0 ? ` / +${battleEnv.adaptiveInfo.extraStartDraw}起手牌` : ""}`,
								})
							: null,
						el("div", {
							style: { marginTop: "5px", fontSize: "11.5px", color: bingjinActive ? "#fca5a5" : "#fdba74" },
							text: `场景技【兵尽】：超过 ${BINGJIN_ROUND} 轮每回合结束失 1 体力（当前第 ${roundNow} 轮${bingjinActive ? " · 已生效！" : ""}） ｜ 洗牌 ${shuffleNow}/${MAX_PUBLIC_SHUFFLES} 次`,
						}),
					])
				);
			}
		}

		const deckSum = _status.fhEnemyDeckSummary;
		if (deckSum) {
			content.appendChild(
				el("div", { class: "fh-side-card", style: { marginBottom: "8px", borderColor: "rgba(251,146,60,0.42)", background: "rgba(194,65,12,0.1)" } }, [
					el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "6px" } }, [
						el("strong", { text: deckSum.mode === "fenghuo" ? "敌方公共牌堆（烽火专属压制牌库）" : "敌方公共牌堆（无名杀全局牌堆）", style: { color: "#fdba74", fontSize: "12.5px" } }),
						el("span", { class: "fh-muted", style: { fontSize: "11.5px" }, text: `共 ${deckSum.total} 张 · 乐不思蜀 ${deckSum.lebu} · 兵粮寸断 ${deckSum.bingliang} · 控场牌 ${deckSum.control} · 群攻 ${deckSum.aoe}` }),
					]),
				])
			);
		}
		const others = [...(game.players || []), ...(game.dead || [])].filter(p => p && p !== game.me).sort((a, b) => (a.getSeatNum?.() || 99) - (b.getSeatNum?.() || 99));
		const meSeat = game.me?.getSeatNum?.() || 0;
		let shown = 0;
		for (const p of others) {
			const name = stripHtmlToText(p._fhDisplayName || lib.translate?.[p.name1] || lib.translate?.[p.name] || p.name || "武将");
			const isAlly = p.side === true;
			const isDead = !p.isAlive?.();
			const seatNum = p.getSeatNum?.() || 0;
			const seatTag = seatNum > 0 ? `${seatNum}号位${!isAlly && meSeat > 1 ? (seatNum === 1 ? "·先手" : seatNum < meSeat ? "·先动" : "·后动") : ""} · ` : "";
			const roleTag = isAlly ? "友方副将" : p._fhIsBoss ? "首领" : "敌将";
			// 顶部环境总览已展示【兵尽】与【境域环境】，个体卡片聚焦展示该角色自身生效的环境技能与固有技能
			const skList = [...new Set(Array.isArray(p.skills) ? p.skills : [])].filter(sk => sk !== "fh_bingjin" && sk !== "fh_realm_env" && sk !== "fh_enemy_tactics" && lib.skill?.[sk] && !lib.skill[sk].sub);
			const entries = skList
				.map(sk => ({
					id: sk,
					meta: getSkillDisplayMeta(sk, p),
					cls: classifyHudEnemySkill(sk, p, isAlly),
				}))
				.sort((a, b) => a.cls.priority - b.cls.priority);
			const hitSelf = matchQuery(name, roleTag, p._fhVariantNote || "");
			const matchedEntries = hitSelf ? entries : entries.filter(e => matchQuery(e.meta.name, e.meta.info, e.id, e.cls.label));
			if (!hitSelf && !matchedEntries.length) continue;
			shown++;
			const handNum = typeof p.countCards === "function" ? p.countCards("h") : 0;
			const equips = typeof p.getCards === "function" ? p.getCards("e").map(c => lib.translate?.[c.name] || c.name) : [];
			const envCount = entries.filter(e => e.cls.isEnv).length;
			content.appendChild(
				el("div", { class: `fh-side-card fh-enemy-card${isDead ? " dead" : ""}` }, [
					el("div", { class: "fh-sk-head" }, [
						el("strong", { text: `${name}（${seatTag}${roleTag}${isDead ? " · 已阵亡" : ""}）`, style: { color: isAlly ? "#86efac" : p._fhIsBoss ? "#fca5a5" : "#fde68a" } }),
						el("span", { class: "fh-muted", text: `体力 ${p.hp}/${p.maxHp}${p.hujia ? ` +${p.hujia}甲` : ""} · 手牌 ${handNum}${!isAlly && envCount > 0 ? ` · 环境技 ${envCount}` : ""}` }),
					]),
					equips.length ? el("div", { class: "fh-muted", style: { marginTop: "2px", color: "#93c5fd" }, text: `装备：${equips.join("、")}` }) : null,
					p._fhVariantNote ? el("div", { style: { marginTop: "2px", fontSize: "11.5px", color: "#d8b4fe" }, text: `⚠ ${p._fhVariantNote}` }) : null,
					matchedEntries.length
						? el(
								"div",
								{ class: "fh-sk-grid compact", style: { marginTop: "6px" } },
								matchedEntries.map(e => renderSkillInspectCard(e.id, { sourceLabel: e.cls.label, player: p, isEnv: e.cls.isEnv }))
							)
						: el("div", { class: "fh-muted", style: { marginTop: "4px" }, text: "无额外可见技能" }),
				])
			);
		}
		if (!shown) {
			content.appendChild(el("div", { class: "fh-muted", text: keyword ? "未找到匹配的敌将或技能。" : "场上暂无其他角色。" }));
		}
	}

	function renderTab() {
		content.innerHTML = "";
		if (activeTab === "skills") renderSkillsTab();
		else if (activeTab === "gear") renderGearTab();
		else renderEnemiesTab();
	}

	refreshToggleLabel();
	renderTab();

	const toolbar = el("div", { class: "fh-inspect-toolbar" }, [searchInput, toggleBtn, autoTriggerBtn]);
	openModal({
		title: "本场技能与宝物速查",
		body: [toolbar, el("div", { class: "fh-tabs" }, [tabSkills, tabGear, tabEnemies]), content],
	});
}

/** 卸载战斗内 HUD 并清理定时器与回调引用 */
export function unmountBattleHud() {
	clearHudListeners();
	const old = document.getElementById("fh-battle-hud");
	if (old) old.remove();
	const st = getPrivatePileState();
	if (st) st.onChange = null;
	_status.fhUpdateHud = null;
}

export function showBattleEndBanner({ victory, reason, isFinalVictory, isDefeat, lines, onContinue }) {
	ensureStyleLoaded();
	const title = isFinalVictory ? "★ 烽火平定 · 通关胜利 ★" : isDefeat ? "将灵力竭 · 闯关失败" : victory ? "战斗胜利" : "战斗失败";
	const btnLabel = isFinalVictory || isDefeat ? "查看本局结算" : victory ? "领取战利品并返回地图" : "返回迷雾地图";
	const toneCls = isFinalVictory ? "fh-end-banner legend" : victory ? "fh-end-banner victory" : "fh-end-banner defeat";

	let modalRef = null;
	modalRef = openModal({
		title,
		subtitle: reason,
		narrow: true,
		closable: false,
		body: [el("div", { class: toneCls }, [el("div", { class: "fh-end-badge", text: isFinalVictory ? "大胜凯旋" : isDefeat ? "力竭而退" : victory ? "克敌制胜" : "暂避锋芒" }), el("div", { class: "fh-side-card" }, lines.length ? lines.map(l => el("div", { style: { padding: "3px 0", fontSize: "13px" }, text: `• ${l}` })) : el("div", { class: "fh-muted", text: "战斗已结束。" }))])],
		footer: el("button", {
			class: `fh-btn ${victory ? "primary" : "danger"}`,
			text: btnLabel,
			onClick: () => {
				modalRef?.close();
				onContinue?.();
			},
		}),
	});
	return modalRef;
}
