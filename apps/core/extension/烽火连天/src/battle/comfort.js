// 牌局舒适度增强模块：仅在「烽火连天」牌局内生效的内存态补丁（零写入污染其他模式配置）
// 1. 禁用出牌/响应倒计时（保留 _status.imchoosing = true，确保手动托管可用）
// 2. 大量手牌三档露边密度（适中/舒展/全览）、鼠标滚轮横向滚动与一键理牌
// 3. 大量纯被动烽火技能可逆收纳（通过 info.nopop 与本体战法/十周年 UI 全皮肤原生兼容）及技能栏拥挤自适应
import { lib, game, ui, get, _status } from "noname";
import { EXTENSION_NAME, MODE_NAME } from "../constants.js";

const HAND_DENSITY_STORAGE_KEY = "fh_hand_density_mode_v1";

/** 手牌折叠最小露边三档预设（十周年 UI 乘以卡牌缩放，原版 UI 直接作用于 offset1） */
export const HAND_DENSITY_PRESETS = [
	{ id: "balanced", label: "适中", decadeFoldMin: 30, vanillaMinGap: 34, hint: "默认露边（清晰展示花色点数，超宽自动横滑）" },
	{ id: "spacious", label: "舒展", decadeFoldMin: 48, vanillaMinGap: 54, hint: "大间距露边（适合理牌与触屏精准点选）" },
	{ id: "compact", label: "全览", decadeFoldMin: 14, vanillaMinGap: 18, hint: "紧凑堆叠（同屏预览更多手牌）" },
];

const BASIC_ORDER = { sha: 0, shan: 1, tao: 2, jiu: 3, du: 4 };
const SUIT_ORDER = { spade: 0, heart: 1, club: 2, diamond: 3, none: 4 };
const TYPE_ORDER = { basic: 0, trick: 1, delay: 2, equip: 3 };
const EQUIP_SUBTYPE_ORDER = { equip1: 0, equip2: 1, equip3: 2, equip4: 3, equip5: 4, equip6: 5 };
const COMPACT_PREFIXES = ["fh_pas_", "fh_fb_", "fh_buf_", "fh_item_", "fh_set_", "fh_eq_", "fh_equip_"];
const COMPACT_EXACT_IDS = new Set(["fh_bingjin", "fh_private_pile", "fh_equip_affixes", "fh_growth_attrs"]);
/** 敌方与 AI 副将专属技能前缀：由 AI 托管且不会给玩家弹选技窗，严禁改写 silent 以免破坏【刻名】等原版技能监听 */
const AUTO_TRIGGER_EXCLUDED_PREFIXES = ["fh_boss_", "fh_npc_", "fh_egg_", "fh_dep_"];

/** 内存态配置快照（绝不调用 game.saveConfig 覆盖用户全局/十周年 UI 持久化配置） */
const savedConfig = new Map();
/** 已改写 nopop 的技能原始状态快照 */
const savedSkillNopop = new Map();
/** 已改写 silent/direct/content 以自动发动的纯自动烽火技能快照 */
const savedSkillAutoTrigger = new Map();
/** 检测技能 content 是否含玩家交互选择（含交互者保留显式触发提示，不静默自动） */
const INTERACTIVE_CONTENT_RE = /\bchoose(?:Target|Card|Control|Button|Bool|ToDiscard|CardTarget|PlayerCard|ToMove|ToCompare|ToGive|ToGuanxing)\b/;
/** 检测技能 content 是否已自行输出技能播报 */
const HAS_SELF_LOG_RE = /\b(?:logSkill|logSp)\s*\(/;
/** 已包装引擎方法的原始引用 */
const origMethods = {
	countChoose: null,
	countDown: null,
	jindutiaoplayer: null,
	showTimer: null,
	updatehl: null,
	updatec: null,
	updateSkillControl: null,
};
/** 已绑定的窗口尺寸变化清理引用 */
let resizeSkillCleanup = null;
/** 已绑定的滚轮横滑监听清理表 */
const wheelCleanups = new Set();
/** 已包装 skillControl.update 的还原清理表 */
const skillNodeUpdateCleanups = new Map();

function isInFenghuoMode() {
	try {
		return typeof get?.mode === "function" ? get.mode() === MODE_NAME : lib?.config?.mode === MODE_NAME;
	} catch {
		return lib?.config?.mode === MODE_NAME;
	}
}

/** 是否启用“禁用出牌倒计时”（默认 true） */
export function isDisableCountdownEnabled() {
	return lib?.config?.[`extension_${EXTENSION_NAME}_disable_countdown`] !== false;
}

/** 是否启用“收纳纯被动烽火技能”（支持战内实时切换，默认读取扩展配置 true） */
export function isCompactPassiveSkillsEnabled() {
	if (typeof _status.fhCompactPassiveSkills === "boolean") {
		return _status.fhCompactPassiveSkills;
	}
	return lib?.config?.[`extension_${EXTENSION_NAME}_compact_passive_skills`] !== false;
}

/** 是否启用“无额外选择技能自动发动”（支持战内实时切换，默认读取扩展配置 true） */
export function isAutoTriggerPassiveSkillsEnabled() {
	if (typeof _status.fhAutoTriggerPassiveSkills === "boolean") {
		return _status.fhAutoTriggerPassiveSkills;
	}
	return lib?.config?.[`extension_${EXTENSION_NAME}_auto_trigger_passive_skills`] !== false;
}

/** 判断某技能是否属于可静默自动按优先级结算的玩家侧无选择烽火触发技 */
export function isAutoTriggerableFenghuoSkill(skillId, info = lib?.skill?.[skillId]) {
	if (!skillId || typeof skillId !== "string" || !skillId.startsWith("fh_")) return false;
	if (AUTO_TRIGGER_EXCLUDED_PREFIXES.some(prefix => skillId.startsWith(prefix))) return false;
	if (!info || typeof info !== "object") return false;
	if (!info.forced || !info.trigger) return false;
	if (info.cost || info.enable || info.viewAs) return false;
	// 已原生标记 silent 的技能（含 98 个将灵技与多分支清理技）保持原样，不二次包装
	if (info.silent && !savedSkillAutoTrigger.has(skillId)) return false;
	if (typeof info.content !== "function") return false;
	const origFn = savedSkillAutoTrigger.get(skillId)?.content || info.content;
	const src = Function.prototype.toString.call(origFn);
	if (INTERACTIVE_CONTENT_RE.test(src)) return false;
	return true;
}

/** 还原所有被自动发动开关临时改写的烽火技能定义 */
export function restoreAllAutoTriggerSkills() {
	for (const [skillId, entry] of savedSkillAutoTrigger.entries()) {
		const info = lib?.skill?.[skillId];
		if (!info) continue;
		if (entry.hadSilent) info.silent = entry.silent;
		else delete info.silent;
		if (entry.hadDirect) info.direct = entry.direct;
		else delete info.direct;
		info.content = entry.content;
	}
	savedSkillAutoTrigger.clear();
}

/** 同步所有无选择烽火锁定技的自动发动状态（设为 silent+direct 消除 arrangeTrigger 弹窗并避免 popup:false 导致千幻聆音隐藏技能） */
export function syncAutoTriggerPassiveSkills(enabled = isAutoTriggerPassiveSkillsEnabled()) {
	const flag = Boolean(enabled);
	_status.fhAutoTriggerPassiveSkills = flag;
	if (!flag || !_status.fhComfortActive || !isInFenghuoMode() || !lib?.skill) {
		restoreAllAutoTriggerSkills();
		return flag;
	}
	for (const [skillId, info] of Object.entries(lib.skill)) {
		if (savedSkillAutoTrigger.has(skillId)) continue;
		if (!isAutoTriggerableFenghuoSkill(skillId, info)) continue;
		const origContent = info.content;
		const src = Function.prototype.toString.call(origContent);
		const needsLog = !HAS_SELF_LOG_RE.test(src) && !info.sub && Boolean(lib.translate?.[skillId]);
		savedSkillAutoTrigger.set(skillId, {
			hadSilent: Object.prototype.hasOwnProperty.call(info, "silent"),
			silent: info.silent,
			hadDirect: Object.prototype.hasOwnProperty.call(info, "direct"),
			direct: info.direct,
			content: origContent,
		});
		info.silent = true;
		info.direct = true;
		if (needsLog) {
			const wrappedContent = async function fhAutoLogContent(event, trigger, player) {
				try {
					if (player && typeof player.logSkill === "function") {
						const logTarget = trigger?.player && trigger.player !== player && trigger.source === player ? trigger.player : undefined;
						player.logSkill(skillId, logTarget);
					}
				} catch {
					// 忽略极端状态 logSkill 异常
				}
				return await origContent.call(this, event, trigger, player);
			};
			wrappedContent._fhAutoWrapped = true;
			info.content = wrappedContent;
		}
	}
	return flag;
}

function shouldSuppressCountdown() {
	return Boolean(_status.fhComfortActive && isInFenghuoMode() && isDisableCountdownEnabled());
}

function rememberConfig(key, tempValue) {
	if (!lib?.config) return;
	if (!savedConfig.has(key)) {
		savedConfig.set(key, {
			hadKey: Object.prototype.hasOwnProperty.call(lib.config, key),
			value: lib.config[key],
		});
	}
	lib.config[key] = tempValue;
}

function restoreAllConfigs() {
	if (!lib?.config) return;
	for (const [key, entry] of savedConfig.entries()) {
		if (entry.hadKey) {
			lib.config[key] = entry.value;
		} else {
			delete lib.config[key];
		}
	}
	savedConfig.clear();
}

/** 读取当前手牌密度档位 ID */
export function getHandDensityMode() {
	if (_status.fhHandDensityMode && HAND_DENSITY_PRESETS.some(p => p.id === _status.fhHandDensityMode)) {
		return _status.fhHandDensityMode;
	}
	try {
		const raw = localStorage.getItem(HAND_DENSITY_STORAGE_KEY);
		if (raw && HAND_DENSITY_PRESETS.some(p => p.id === raw)) {
			_status.fhHandDensityMode = raw;
			return raw;
		}
	} catch {
		// 忽略隐私模式 localStorage 不可用
	}
	_status.fhHandDensityMode = "balanced";
	return "balanced";
}

/** 获取当前手牌密度预设元信息 */
export function getHandDensityMeta() {
	const id = getHandDensityMode();
	return HAND_DENSITY_PRESETS.find(p => p.id === id) || HAND_DENSITY_PRESETS[0];
}

/** 切换手牌密度档位并立即重排手牌 */
export function setHandDensityMode(modeId) {
	const preset = HAND_DENSITY_PRESETS.find(p => p.id === modeId) || HAND_DENSITY_PRESETS[0];
	_status.fhHandDensityMode = preset.id;
	try {
		localStorage.setItem(HAND_DENSITY_STORAGE_KEY, preset.id);
	} catch {
		// 忽略存储异常
	}
	if (_status.fhComfortActive && isInFenghuoMode()) {
		rememberConfig("fold_card", true);
		rememberConfig("extension_十周年UI_handFoldMin", String(preset.decadeFoldMin));
		if (document?.body) {
			document.body.dataset.fhHandDensity = preset.id;
		}
		refreshHandLayout();
	}
	return preset;
}

/** 循环切换手牌密度：适中 -> 舒展 -> 全览 -> 适中 */
export function cycleHandDensityMode() {
	const cur = getHandDensityMode();
	const idx = HAND_DENSITY_PRESETS.findIndex(p => p.id === cur);
	const next = HAND_DENSITY_PRESETS[(idx + 1) % HAND_DENSITY_PRESETS.length];
	return setHandDensityMode(next.id);
}

/** 清理残留的原生与十周年 UI 倒计时条及定时器 */
export function purgeCountdownUi() {
	try {
		const barIds = ["jindutiaopl", "progresspl", "dui-progress"];
		let hadDecadeBar = false;
		for (const id of barIds) {
			const node = document.getElementById(id);
			if (node) {
				hadDecadeBar = true;
				node.remove();
			}
		}
		const extraBars = document.querySelectorAll(".jindutiaopl");
		if (extraBars.length) {
			hadDecadeBar = true;
			extraBars.forEach(n => n.remove());
		}
		if (hadDecadeBar || typeof window?.decadeUI !== "undefined") {
			if (window.timer != null) {
				clearInterval(window.timer);
				clearTimeout(window.timer);
				window.timer = null;
			}
			if (window.timer2 != null) {
				clearInterval(window.timer2);
				clearTimeout(window.timer2);
				window.timer2 = null;
			}
		}
		if (_status.countDown) {
			clearInterval(_status.countDown);
			delete _status.countDown;
		}
		if (ui?.timer) {
			try {
				if (typeof ui.timer.hide === "function") ui.timer.hide();
			} catch {
				// 忽略 hide 异常
			}
			ui.timer.style.display = "none";
		}
		// 清除角色头顶可能残留的计时条
		document.querySelectorAll(".player > .timer, .player .timebar").forEach(el => {
			el.style.display = "none";
		});
	} catch {
		// 忽略 DOM 未就绪异常
	}
}

/** 判断某技能（含其 group / subSkill / global）是否包含需要玩家主动点击的 enable / viewAs 交互 */
export function skillHasInteractiveEnable(skillId, visited = new Set()) {
	if (!skillId || typeof skillId !== "string" || visited.has(skillId)) return false;
	visited.add(skillId);
	const info = lib?.skill?.[skillId];
	if (!info || typeof info !== "object") return false;
	if (info.enable || info.viewAs) return true;
	if (info.group) {
		const groups = Array.isArray(info.group) ? info.group : [info.group];
		for (const g of groups) {
			if (skillHasInteractiveEnable(g, visited)) return true;
		}
	}
	if (info.subSkill && typeof info.subSkill === "object") {
		for (const subKey of Object.keys(info.subSkill)) {
			const subObj = info.subSkill[subKey];
			if (subObj?.enable || subObj?.viewAs) return true;
			if (skillHasInteractiveEnable(`${skillId}_${subKey}`, visited)) return true;
		}
	}
	if (info.global) {
		const globals = Array.isArray(info.global) ? info.global : [info.global];
		for (const g of globals) {
			if (skillHasInteractiveEnable(g, visited)) return true;
		}
	}
	return false;
}

/** 判断某技能 ID 是否属于可自动收纳的纯被动烽火系统/宝物/套装/装备技能 */
export function isCompactablePassiveSkill(skillId, keepSkillSet = null) {
	if (!skillId || typeof skillId !== "string") return false;
	if (keepSkillSet?.has(skillId)) return false;
	const info = lib?.skill?.[skillId];
	if (!info) return false;
	if (skillHasInteractiveEnable(skillId)) return false;
	if (COMPACT_EXACT_IDS.has(skillId)) return true;
	if (COMPACT_PREFIXES.some(prefix => skillId.startsWith(prefix))) return true;
	return Boolean(_status.fhCompactCandidateSkills?.has(skillId));
}

/** 重置并登记本场主将的被动技能收纳候选集、强制保留集与来源映射表 */
export function resetBattleSkillCompactRegistry(keepSkills = [], generalSkills = []) {
	_status.fhCompactKeepSkills = new Set((keepSkills || []).filter(Boolean));
	_status.fhCompactCandidateSkills = new Set();
	const srcMap = new Map();
	for (const sk of generalSkills || []) {
		if (sk) srcMap.set(sk, "主将");
	}
	_status.fhSkillSourceMap = srcMap;
}

/** 记录技能来源标签（供「技能与宝物速查」弹窗准确分类，优先保留主将/将灵既有来源） */
export function registerSkillSource(skillId, sourceLabel) {
	if (!skillId || !sourceLabel) return;
	if (!_status.fhSkillSourceMap) _status.fhSkillSourceMap = new Map();
	if (!_status.fhSkillSourceMap.has(skillId)) {
		_status.fhSkillSourceMap.set(skillId, sourceLabel);
	}
}

/** 读取技能来源标签 */
export function getSkillSourceLabel(skillId) {
	const mapped = _status.fhSkillSourceMap?.get(skillId);
	if (mapped) return mapped;
	if (!skillId || typeof skillId !== "string") return "其他";
	if (skillId.startsWith("fh_act_") || skillId.startsWith("fh_pas_") || skillId.startsWith("fh_fb_") || skillId.startsWith("fh_item_")) return "宝物";
	if (skillId.startsWith("fh_buf_")) return "丹药";
	if (skillId.startsWith("fh_set_")) return "套装";
	if (skillId.startsWith("fh_eq_") || skillId === "fh_equip_affixes") return "装备";
	if (skillId === "fh_growth_attrs") return "属性";
	if (skillId.startsWith("fh_sp_")) return "将灵";
	if (skillId.startsWith("fh_")) return "系统";
	return "主将";
}

/** 登记可被收纳的纯被动烽火技能（自动跳过任何含 enable/viewAs 的可点击技能） */
export function registerCompactPassiveCandidate(skillId, sourceLabel = "") {
	if (!skillId || typeof skillId !== "string") return;
	if (sourceLabel) registerSkillSource(skillId, sourceLabel);
	if (!_status.fhCompactCandidateSkills) _status.fhCompactCandidateSkills = new Set();
	if (_status.fhCompactKeepSkills?.has(skillId)) return;
	if (skillHasInteractiveEnable(skillId)) return;
	_status.fhCompactCandidateSkills.add(skillId);
}

/** 还原所有被本模块临时改写过 nopop 的技能定义 */
function restoreAllSkillNopop() {
	for (const [skillId, entry] of savedSkillNopop.entries()) {
		const info = lib?.skill?.[skillId];
		if (!info) continue;
		if (entry.hadOwn) {
			info.nopop = entry.value;
		} else {
			delete info.nopop;
		}
	}
	savedSkillNopop.clear();
}

/** 仅同步 nopop 标志（不触发 ui.updateSkillControl，供刷新钩子安全复用避免递归） */
function applyCompactNopopFlags(flag, player = game?.me) {
	const keepSet = _status.fhCompactKeepSkills || new Set();
	const allTargets = new Set();
	if (_status.fhCompactCandidateSkills) {
		for (const sk of _status.fhCompactCandidateSkills) allTargets.add(sk);
	}
	if (player) {
		const pSkills = new Set(Array.isArray(player.skills) ? player.skills : []);
		if (typeof player.getSkills === "function") {
			try {
				for (const sk of player.getSkills(null, false, false) || []) pSkills.add(sk);
			} catch {
				// 忽略极端状态 getSkills 异常
			}
		}
		for (const sk of pSkills) {
			if (isCompactablePassiveSkill(sk, keepSet)) {
				allTargets.add(sk);
			}
		}
	}

	if (flag && _status.fhComfortActive && isInFenghuoMode()) {
		for (const sk of allTargets) {
			if (!isCompactablePassiveSkill(sk, keepSet)) continue;
			const info = lib?.skill?.[sk];
			if (!info) continue;
			if (!savedSkillNopop.has(sk)) {
				savedSkillNopop.set(sk, {
					hadOwn: Object.prototype.hasOwnProperty.call(info, "nopop"),
					value: info.nopop,
				});
			}
			info.nopop = true;
		}
	} else {
		restoreAllSkillNopop();
	}
}

/** 按开关同步主将纯被动烽火技能的 nopop 状态，并刷新技能栏（兼容原版与十周年 UI 全部 6 套皮肤） */
export function syncCompactPassiveSkills(enabled = isCompactPassiveSkillsEnabled(), player = game?.me) {
	const flag = Boolean(enabled);
	_status.fhCompactPassiveSkills = flag;
	applyCompactNopopFlags(flag, player);

	if (document?.body) {
		document.body.classList.toggle("fh-skills-compacted", flag && Boolean(_status.fhComfortActive));
	}

	try {
		if (player && typeof ui?.updateSkillControl === "function") {
			ui.updateSkillControl(player, true);
		}
	} catch {
		// 忽略十周年 UI 未初始化时的刷新异常
	}
	updateSkillControlCrowding();
	return flag;
}

/** 统计主将当前技能总数、已收纳被动数与可见数 */
export function getPassiveSkillCompactStats(player = game?.me) {
	const keepSet = _status.fhCompactKeepSkills || new Set();
	const raw = Array.isArray(player?.skills) ? [...new Set(player.skills)] : [];
	let compacted = 0;
	let interactive = 0;
	let totalReadable = 0;
	for (const sk of raw) {
		const info = lib?.skill?.[sk];
		if (!info || info.sub) continue;
		totalReadable++;
		if (skillHasInteractiveEnable(sk)) interactive++;
		if (isCompactPassiveSkillsEnabled() && isCompactablePassiveSkill(sk, keepSet) && info.nopop) {
			compacted++;
		}
	}
	return {
		total: totalReadable,
		compacted,
		visible: Math.max(0, totalReadable - compacted),
		interactive,
		enabled: isCompactPassiveSkillsEnabled(),
	};
}

/** 测量当前可见的确认/结束出牌/触发选择栏底边，避免十周年技能栏向上遮挡关键按钮 */
function measureSkillTopFloor(scRect, arenaEl) {
	const vh = window.innerHeight || 800;
	let floor = 0;
	const checkRect = (b, expandX = 120) => {
		if (!b || b.width <= 1 || b.height <= 1) return;
		// 仅考虑位于技能栏底边上方、且在战场下半区（确认栏/控制条）的元素
		if (b.bottom >= scRect.bottom - 42 || b.top < vh * 0.25) return;
		if (b.right < scRect.left - expandX || b.left > scRect.right + expandX) return;
		if (b.bottom > floor) floor = b.bottom;
	};
	const isVis = el => {
		if (!el) return false;
		const cs = getComputedStyle(el);
		return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.02;
	};

	const confirmSelectors = "#arena > .lbtn-confirm, #dui-controls, .dui-controls, #control";
	document.querySelectorAll(confirmSelectors).forEach(box => {
		if (!isVis(box)) return;
		const children = Array.from(box.children).filter(ch => {
			if (!isVis(ch)) return false;
			if (ch.classList.contains("controlscrollbar")) return false;
			const r = ch.getBoundingClientRect();
			return r.width > 12 && r.height > 12;
		});
		if (children.length) {
			for (const ch of children) checkRect(ch.getBoundingClientRect(), 180);
		} else {
			checkRect(box.getBoundingClientRect(), 180);
		}
	});

	// 同步避开正上方的敌将/副将角色牌（水平直接投影重叠时）
	if (arenaEl) {
		arenaEl.querySelectorAll(":scope > .player").forEach(p => {
			if (p === game?.me || !isVis(p)) return;
			const pr = p.getBoundingClientRect();
			if (pr.width <= 1 || pr.height <= 1) return;
			if (pr.bottom >= scRect.bottom - 48) return;
			if (pr.right > scRect.left - 8 && pr.left < scRect.right + 8) {
				if (pr.bottom + 12 > floor) floor = pr.bottom + 12;
			}
		});
	}
	return floor;
}

/** 中和手杀皮肤在拥挤态下写入 .enable 的内联 translateX(-20px) !important 避免左列被裁切或水平跳动 */
function normalizeCrowdedEnableTransform(node) {
	if (!node || !node.classList?.contains("fh-skill-crowded")) return;
	const enableEl = node.node?.enable || node.querySelector?.(":scope > .enable");
	if (enableEl?.style && enableEl.style.transform && enableEl.style.transform !== "none") {
		enableEl.style.removeProperty("transform");
	}
}

/** 幂等包装 skillControl.update，确保定时刷新不会重新推入内联位移导致水平抖动 */
function ensureSkillNodeUpdateGuard(node) {
	if (!node || typeof node.update !== "function" || node.update._fhWrapped) return;
	const origUpdate = node.update;
	const wrapped = function fhSkillNodeUpdate(...args) {
		const res = origUpdate.apply(this, args);
		if (_status.fhComfortActive && isInFenghuoMode()) {
			normalizeCrowdedEnableTransform(this);
		}
		return res;
	};
	wrapped._fhWrapped = true;
	node.update = wrapped;
	skillNodeUpdateCleanups.set(node, () => {
		try {
			if (node.update === wrapped) node.update = origUpdate;
		} catch {
			// 忽略卸载异常
		}
	});
}

function clearSkillNodeUpdateGuards() {
	for (const fn of skillNodeUpdateCleanups.values()) fn();
	skillNodeUpdateCleanups.clear();
}

/** 重置指定技能栏节点的拥挤态迟滞缓存与内联尺寸变量 */
function resetSkillControlCrowdState(node) {
	node.classList.remove("fh-skill-crowded", "fh-skill-dense");
	node.style.removeProperty("--fh-skill-max-h");
	node.style.removeProperty("--fh-skill-width");
	delete node._fhCrowdState;
}

/** 根据技能按钮数量、高度与确认栏位置给十周年 UI 技能栏挂上稳定拥挤样式并限高防遮挡（带单调迟滞防止来回抖动变形） */
export function updateSkillControlCrowding() {
	if (typeof document === "undefined") return;
	try {
		const arenaEl = document.getElementById("arena");
		const nodes = document.querySelectorAll("#arena > .skill-control, #arena > .skill-controlzuoshou, #arena > .gskill-control");
		const vh = window.innerHeight || 800;
		const vw = window.innerWidth || 1280;
		const isCompactVp = vh <= 580 || vw <= 900;
		const baseCap = isCompactVp ? Math.max(88, Math.min(138, Math.round(vh * 0.31))) : Math.min(196, Math.round(vh * 0.26));
		const handEl = document.getElementById("handcards1Container") || ui?.handcards1Container;
		const handRect = handEl && getComputedStyle(handEl).display !== "none" ? handEl.getBoundingClientRect() : null;
		const isRightLayout = arenaEl?.dataset?.rightLayout !== "off";
		const vpKey = `${vw}x${vh}|${isRightLayout ? "R" : "L"}`;
		const pureCountThreshold = isCompactVp ? 5 : 7;

		nodes.forEach(node => {
			if (!_status.fhComfortActive || !isInFenghuoMode()) {
				resetSkillControlCrowdState(node);
				return;
			}
			const items = node.querySelectorAll(".skillitem, .xiandingji");
			const count = items.length;
			if (count === 0) {
				resetSkillControlCrowdState(node);
				return;
			}

			// 仅在视口尺寸或左右手布局变更时重建迟滞缓存，避免日常刷新导致框体反复伸缩
			let state = node._fhCrowdState;
			if (!state || state.vpKey !== vpKey) {
				state = {
					vpKey,
					crowdedMinCount: null,
					stableMaxH: baseCap,
					stableWidth: null,
				};
				node._fhCrowdState = state;
			}

			const wasCrowded = node.classList.contains("fh-skill-crowded");
			const scRect = node.getBoundingClientRect();
			const scaleY = node.offsetHeight > 0 && scRect.height > 0 ? scRect.height / node.offsetHeight : 1;
			const scaleX = node.offsetWidth > 0 && scRect.width > 0 ? scRect.width / node.offsetWidth : 1;
			const topFloor = scRect.height > 0 ? measureSkillTopFloor(scRect, arenaEl) : 0;

			// 以当前真实渲染底边为基准单调收敛可用高度上限，防止确认栏显隐导致 max-height 反复弹跳
			if (topFloor > 0 && scRect.bottom > topFloor + 52) {
				const roomCss = Math.floor((scRect.bottom - topFloor - 6) / (scaleY || 1));
				const clamped = Math.max(66, Math.min(baseCap, roomCss));
				const quantized = Math.max(66, Math.floor(clamped / 4) * 4);
				if (quantized < state.stableMaxH) {
					state.stableMaxH = quantized;
				}
			}
			const safeMaxH = state.stableMaxH;

			// 单调迟滞判定：绝不用已收缩的 crowded 尺寸反向解除 crowded，从根源消除 1 秒震荡循环
			let isCrowded = false;
			if (count >= pureCountThreshold) {
				isCrowded = true;
			} else if (count <= 2) {
				isCrowded = false;
			} else if (state.crowdedMinCount != null && count >= state.crowdedMinCount) {
				isCrowded = true;
			} else if (!wasCrowded) {
				const scrollH = node.scrollHeight || node.offsetHeight || 0;
				const hitsTopFloor = topFloor > 0 && scRect.top < topFloor + 4;
				const overflowsH = count >= 4 && scrollH > safeMaxH + 4;
				if ((count >= 3 && hitsTopFloor) || overflowsH) {
					state.crowdedMinCount = count;
					isCrowded = true;
				}
			}

			const isDense = count >= 14 || (count >= 8 && isCompactVp);

			if (wasCrowded !== isCrowded) {
				node.classList.toggle("fh-skill-crowded", isCrowded);
			}
			if (node.classList.contains("fh-skill-dense") !== isDense) {
				node.classList.toggle("fh-skill-dense", isDense);
			}

			if (isCrowded) {
				ensureSkillNodeUpdateGuard(node);
				normalizeCrowdedEnableTransform(node);
				const maxHVal = `${safeMaxH}px`;
				if (node.style.getPropertyValue("--fh-skill-max-h") !== maxHVal) {
					node.style.setProperty("--fh-skill-max-h", maxHVal);
				}
				// 窄屏/横屏右手布局下锁定一次有效列宽，避免手牌动态滑动微变触发反复改宽
				if (isRightLayout && handRect && handRect.width > 80 && scRect.right > 0 && handRect.right < scRect.right) {
					const availW = Math.floor((scRect.right - handRect.right - 4) / (scaleX || 1));
					const defaultW = isCompactVp ? 128 : 148;
					if (availW >= 104 && availW < defaultW) {
						const qW = Math.max(104, Math.floor(availW / 4) * 4);
						if (state.stableWidth == null || qW < state.stableWidth) {
							state.stableWidth = qW;
						}
					}
				}
				if (state.stableWidth != null) {
					const wVal = `${state.stableWidth}px`;
					if (node.style.getPropertyValue("--fh-skill-width") !== wVal) {
						node.style.setProperty("--fh-skill-width", wVal);
					}
				} else if (node.style.getPropertyValue("--fh-skill-width")) {
					node.style.removeProperty("--fh-skill-width");
				}
			} else {
				if (node.style.getPropertyValue("--fh-skill-max-h")) node.style.removeProperty("--fh-skill-max-h");
				if (node.style.getPropertyValue("--fh-skill-width")) node.style.removeProperty("--fh-skill-width");
			}
		});
		// 同步给标记过多的角色牌挂紧凑类，防止遮盖头像
		document.querySelectorAll("#arena .player > .marks").forEach(marksEl => {
			if (!_status.fhComfortActive || !isInFenghuoMode()) {
				marksEl.classList.remove("fh-marks-crowded");
				return;
			}
			const visibleCount = marksEl.childElementCount || 0;
			marksEl.classList.toggle("fh-marks-crowded", visibleCount >= (isCompactVp ? 4 : 5));
		});
	} catch {
		// 忽略 DOM 查询异常
	}
}

/** 为横向滚动容器（手牌区 / 溢出控制栏）绑定鼠标滚轮横向滚动 */
export function attachHorizontalWheelSupport() {
	if (typeof document === "undefined") return;
	const candidates = [ui?.handcards1Container, ui?.handcards2Container, ui?.control].filter(Boolean);
	for (const container of candidates) {
		if (container._fhWheelBound) continue;
		const onWheel = ev => {
			if (!_status.fhComfortActive || !isInFenghuoMode()) return;
			if (container.scrollWidth <= container.clientWidth + 2) return;
			const absY = Math.abs(ev.deltaY || 0);
			const absX = Math.abs(ev.deltaX || 0);
			if (absY <= absX || absY === 0) return;
			// 控制栏仅在 controloverflow 状态下拦截滚轮
			if (container === ui?.control && !container.classList.contains("controloverflow")) return;
			ev.preventDefault();
			container.scrollLeft += ev.deltaY * 1.15;
		};
		container.addEventListener("wheel", onWheel, { passive: false });
		container._fhWheelBound = true;
		wheelCleanups.add(() => {
			try {
				container.removeEventListener("wheel", onWheel);
				delete container._fhWheelBound;
			} catch {
				// 忽略卸载异常
			}
		});
	}
}

function clearHorizontalWheelSupport() {
	for (const fn of wheelCleanups) fn();
	wheelCleanups.clear();
}

/** 原版 UI（无十周年 UI 接管时）按当前手牌密度档位重算折叠间距与横滑宽度 */
function applyVanillaHandDensityPostpass() {
	if (!_status.fhComfortActive || !isInFenghuoMode()) return;
	// 若十周年 UI 正在接管手牌布局，直接由 decadeUI.layout.updateHand 读取 handFoldMin
	if (typeof window?.decadeUI?.layout?.updateHand === "function") return;
	if (!lib?.config?.fold_card) return;
	const container = ui?.handcards1Container;
	const handNode = container?.firstChild;
	if (!container || !handNode || !handNode.childElementCount) return;

	const preset = getHandDensityMeta();
	const minGap = preset.vanillaMinGap;
	const hs1 = [];
	for (let i = 0; i < handNode.childElementCount; i++) {
		const child = handNode.childNodes[i];
		if (child?.nodeType === 1 && !child.classList.contains("removing")) {
			hs1.push(child);
		}
	}
	if (hs1.length <= 1) {
		container.classList.remove("scrollh");
		return;
	}

	const containerW = container.offsetWidth || 600;
	let offset1 = Math.min(112, (containerW - 128) / (hs1.length - 1));
	if (offset1 < minGap) {
		offset1 = minGap;
		container.classList.add("scrollh");
	} else {
		container.classList.remove("scrollh");
	}

	const offset12Base = offset1 < 100 ? 100 - offset1 : 0;
	const spread1 = typeof ui?.getSpreadOffset === "function" ? ui.getSpreadOffset(hs1, { currentMargin: offset1 }) : { spreadLeft: 0, spreadRight: 0, spreadIndex: -1 };
	for (let i = 0; i < hs1.length; i++) {
		let x1 = i * offset1;
		if (spread1.spreadLeft || spread1.spreadRight) {
			if (i < spread1.spreadIndex) x1 -= spread1.spreadLeft;
			else if (i > spread1.spreadIndex) x1 += spread1.spreadRight;
		}
		const baseTransform1 = `translateX(${x1}px)`;
		hs1[i]._transform = baseTransform1;
		hs1[i].style.transform = hs1[i].classList.contains("selected") ? `${baseTransform1} translateY(-20px)` : baseTransform1;
		const infoNode = hs1[i].node?.info;
		const nameNode = hs1[i].node?.name;
		if (infoNode && nameNode) {
			const span = infoNode.querySelector("span");
			if (offset12Base > 40) {
				const shift = 90 - (infoNode.offsetWidth || 20);
				if (span) span.style.display = "none";
				if (nameNode.classList.contains("long")) {
					nameNode.style.transform = "translateY(16px) scale(0.85)";
					nameNode.style.transformOrigin = "top left";
				} else {
					nameNode.style.transform = "translateY(16px)";
				}
				infoNode.style.transform = `translateX(-${shift}px) translateY(-3px)`;
			} else {
				if (span) span.style.display = "";
				nameNode.style.transform = "";
				nameNode.style.transformOrigin = "";
				infoNode.style.transform = `translateX(-${offset12Base}px)`;
			}
		}
	}
	handNode.style.width = `${Math.round(offset1 * (hs1.length - 1) + 118 + (spread1.spreadLeft + spread1.spreadRight))}px`;
}

/** 立即刷新手牌布局并绑定滚轮横滑 */
export function refreshHandLayout() {
	attachHorizontalWheelSupport();
	try {
		if (typeof window?.decadeUI?.layout?.updateHand === "function") {
			window.decadeUI.layout.updateHand();
		} else if (typeof ui?.updatehl === "function") {
			ui.updatehl();
		}
	} catch {
		// 忽略布局刷新异常
	}
}

/** 计算单张卡牌的理牌排序权重（基本 -> 锦囊 -> 延时 -> 装备；同类聚合同名 -> 花色 -> 点数） */
export function compareCardsForSort(a, b) {
	const typeA = (typeof get?.type === "function" ? get.type(a) : a?.type) || "other";
	const typeB = (typeof get?.type === "function" ? get.type(b) : b?.type) || "other";
	const twA = TYPE_ORDER[typeA] ?? 9;
	const twB = TYPE_ORDER[typeB] ?? 9;
	if (twA !== twB) return twA - twB;

	if (typeA === "basic") {
		const bwA = BASIC_ORDER[a?.name] ?? 50;
		const bwB = BASIC_ORDER[b?.name] ?? 50;
		if (bwA !== bwB) return bwA - bwB;
		const natA = (typeof get?.nature === "function" ? get.nature(a) : a?.nature) || "";
		const natB = (typeof get?.nature === "function" ? get.nature(b) : b?.nature) || "";
		if (natA !== natB) return String(natA).localeCompare(String(natB));
	} else if (typeA === "equip") {
		const subA = (typeof get?.subtype === "function" ? get.subtype(a) : a?.subtype) || "";
		const subB = (typeof get?.subtype === "function" ? get.subtype(b) : b?.subtype) || "";
		const swA = EQUIP_SUBTYPE_ORDER[subA] ?? 9;
		const swB = EQUIP_SUBTYPE_ORDER[subB] ?? 9;
		if (swA !== swB) return swA - swB;
	}

	const nameA = String(a?.name || "");
	const nameB = String(b?.name || "");
	if (nameA !== nameB) return nameA.localeCompare(nameB);

	const suitA = (typeof get?.suit === "function" ? get.suit(a) : a?.suit) || "none";
	const suitB = (typeof get?.suit === "function" ? get.suit(b) : b?.suit) || "none";
	const suwA = SUIT_ORDER[suitA] ?? 9;
	const suwB = SUIT_ORDER[suitB] ?? 9;
	if (suwA !== suwB) return suwA - suwB;

	const numA = Number(typeof get?.number === "function" ? get.number(a) : a?.number) || 0;
	const numB = Number(typeof get?.number === "function" ? get.number(b) : b?.number) || 0;
	if (numA !== numB) return numA - numB;

	return String(a?.cardid || "").localeCompare(String(b?.cardid || ""));
}

/** 一键理牌：仅重排 DOM 子节点顺序，不触发 lose/gain 等技能事件 */
export function sortPlayerHandcards(player = game?.me) {
	const handNode = player?.node?.handcards1;
	if (!handNode || !handNode.childElementCount) return 0;
	const cards = [];
	for (const node of Array.from(handNode.childNodes)) {
		if (node?.nodeType === 1 && !node.classList.contains("removing") && node.classList.contains("card")) {
			cards.push(node);
		}
	}
	if (cards.length < 2) return cards.length;
	cards.sort(compareCardsForSort);
	const frag = document.createDocumentFragment();
	for (const c of cards) frag.appendChild(c);
	handNode.appendChild(frag);
	refreshHandLayout();
	if (ui?.handcards1Container) {
		ui.handcards1Container.scrollLeft = 0;
	}
	return cards.length;
}

/** 安装/刷新引擎级轻量包装（全部幂等，且严格限定在 fenghuo 战斗态生效） */
function installMethodWrappers() {
	if (typeof game?.countChoose === "function" && !game.countChoose._fhWrapped) {
		const origCountChoose = game.countChoose;
		origMethods.countChoose = origCountChoose;
		const wrapped = function fhCountChoose(...args) {
			if (shouldSuppressCountdown()) {
				// 必须保留 _status.imchoosing = true，否则手动托管按钮会失效
				_status.imchoosing = true;
				purgeCountdownUi();
				return;
			}
			return origCountChoose.apply(this, args);
		};
		wrapped._fhWrapped = true;
		game.countChoose = wrapped;
	}

	if (typeof game?.countDown === "function" && !game.countDown._fhWrapped) {
		const origCountDown = game.countDown;
		origMethods.countDown = origCountDown;
		const wrapped = function fhCountDown(...args) {
			if (shouldSuppressCountdown()) {
				purgeCountdownUi();
				return;
			}
			return origCountDown.apply(this, args);
		};
		wrapped._fhWrapped = true;
		game.countDown = wrapped;
	}

	if (typeof game?.Jindutiaoplayer === "function" && !game.Jindutiaoplayer._fhWrapped) {
		const origJindutiao = game.Jindutiaoplayer;
		origMethods.jindutiaoplayer = origJindutiao;
		const wrapped = function fhJindutiaoplayer(...args) {
			if (shouldSuppressCountdown()) {
				purgeCountdownUi();
				return;
			}
			return origJindutiao.apply(this, args);
		};
		wrapped._fhWrapped = true;
		game.Jindutiaoplayer = wrapped;
	}

	const playerProto = lib?.element?.player;
	if (playerProto && typeof playerProto.showTimer === "function" && !playerProto.showTimer._fhWrapped) {
		const origShowTimer = playerProto.showTimer;
		origMethods.showTimer = origShowTimer;
		const wrapped = function fhShowTimer(...args) {
			if (shouldSuppressCountdown()) {
				return this;
			}
			return origShowTimer.apply(this, args);
		};
		wrapped._fhWrapped = true;
		playerProto.showTimer = wrapped;
	}

	if (typeof ui?.updatehl === "function" && !ui.updatehl._fhWrapped) {
		const origUpdatehl = ui.updatehl;
		origMethods.updatehl = origUpdatehl;
		const wrapped = function fhUpdatehl(...args) {
			const res = origUpdatehl.apply(this, args);
			if (_status.fhComfortActive && isInFenghuoMode()) {
				applyVanillaHandDensityPostpass();
				attachHorizontalWheelSupport();
			}
			return res;
		};
		wrapped._fhWrapped = true;
		ui.updatehl = wrapped;
	}

	if (typeof ui?.updatec === "function" && !ui.updatec._fhWrapped) {
		const origUpdatec = ui.updatec;
		origMethods.updatec = origUpdatec;
		const wrapped = function fhUpdatec(...args) {
			const res = origUpdatec.apply(this, args);
			if (_status.fhComfortActive && isInFenghuoMode()) {
				updateSkillControlCrowding();
			}
			return res;
		};
		wrapped._fhWrapped = true;
		ui.updatec = wrapped;
	}

	if (typeof ui?.updateSkillControl === "function" && !ui.updateSkillControl._fhWrapped) {
		const origUpdateSkillControl = ui.updateSkillControl;
		origMethods.updateSkillControl = origUpdateSkillControl;
		const wrapped = function fhUpdateSkillControl(player, ...rest) {
			const active = Boolean(_status.fhComfortActive && isInFenghuoMode());
			if (active && player === game?.me) {
				applyCompactNopopFlags(isCompactPassiveSkillsEnabled(), player);
			}
			// 十周年 UI 定时器每 1 秒可能带 clear=true 重建按钮，预先记录滚动位置防止回顶抖动
			const prevScScroll = active && ui?.skillControl?.scrollTop > 0 ? ui.skillControl.scrollTop : 0;
			const prevGscScroll = active && ui?.gskillControl?.scrollTop > 0 ? ui.gskillControl.scrollTop : 0;
			const res = origUpdateSkillControl.apply(this, [player, ...rest]);
			if (active) {
				updateSkillControlCrowding();
				if (prevScScroll > 0 && ui?.skillControl) {
					ui.skillControl.scrollTop = prevScScroll;
				}
				if (prevGscScroll > 0 && ui?.gskillControl) {
					ui.gskillControl.scrollTop = prevGscScroll;
				}
			}
			return res;
		};
		wrapped._fhWrapped = true;
		ui.updateSkillControl = wrapped;
	}

	if (typeof window !== "undefined" && !resizeSkillCleanup) {
		const onResize = () => {
			if (_status.fhComfortActive && isInFenghuoMode()) {
				requestAnimationFrame(() => updateSkillControlCrowding());
			}
		};
		window.addEventListener("resize", onResize);
		resizeSkillCleanup = () => window.removeEventListener("resize", onResize);
	}
}

/** 还原全部引擎方法包装 */
function uninstallMethodWrappers() {
	clearSkillNodeUpdateGuards();
	if (resizeSkillCleanup) {
		resizeSkillCleanup();
		resizeSkillCleanup = null;
	}
	if (origMethods.countChoose && game?.countChoose?._fhWrapped) {
		game.countChoose = origMethods.countChoose;
		origMethods.countChoose = null;
	}
	if (origMethods.countDown && game?.countDown?._fhWrapped) {
		game.countDown = origMethods.countDown;
		origMethods.countDown = null;
	}
	if (origMethods.jindutiaoplayer && game?.Jindutiaoplayer?._fhWrapped) {
		game.Jindutiaoplayer = origMethods.jindutiaoplayer;
		origMethods.jindutiaoplayer = null;
	}
	if (origMethods.showTimer && lib?.element?.player?.showTimer?._fhWrapped) {
		lib.element.player.showTimer = origMethods.showTimer;
		origMethods.showTimer = null;
	}
	if (origMethods.updatehl && ui?.updatehl?._fhWrapped) {
		ui.updatehl = origMethods.updatehl;
		origMethods.updatehl = null;
	}
	if (origMethods.updatec && ui?.updatec?._fhWrapped) {
		ui.updatec = origMethods.updatec;
		origMethods.updatec = null;
	}
	if (origMethods.updateSkillControl && ui?.updateSkillControl?._fhWrapped) {
		ui.updateSkillControl = origMethods.updateSkillControl;
		origMethods.updateSkillControl = null;
	}
}

/** 进入「烽火连天」牌局时启用全部舒适度补丁（纯内存态，可重复调用） */
export function applyFenghuoBattleComfortPatches() {
	_status.fhComfortActive = true;
	const noCountdown = isDisableCountdownEnabled();
	const density = getHandDensityMeta();

	// 仅改写内存态 lib.config，绝不调用 game.saveConfig 污染其他模式
	rememberConfig("fold_card", true);
	rememberConfig("extension_十周年UI_handFoldMin", String(density.decadeFoldMin));
	// 启用千幻聆音对局动态技能展示，使查看敌方将领时完整显示本场挂载的境域环境技能（战后自动还原）
	rememberConfig("qhly_skillingame", true);
	if (noCountdown) {
		rememberConfig("extension_十周年UI_jindutiaoYangshi", "0");
		// 自用美化子弹窗（观星/拆顺/拼点/魄袭/五谷）按 jindutiaoST / 2 秒绘制红条，给 24 小时避免 30s 倒数视觉干扰
		rememberConfig("extension_十周年UI_jindutiaoST", "172800");
	}

	installMethodWrappers();
	syncAutoTriggerPassiveSkills(isAutoTriggerPassiveSkillsEnabled());

	if (document?.body) {
		document.body.classList.add("fh-in-battle");
		document.body.classList.toggle("fh-no-countdown", noCountdown);
		document.body.dataset.fhHandDensity = density.id;
	}

	if (noCountdown) {
		purgeCountdownUi();
	}
	attachHorizontalWheelSupport();
	updateSkillControlCrowding();
}

/** 退出牌局/返回地图时彻底还原所有内存态配置、技能 nopop、DOM 类名与方法包装 */
export function restoreFenghuoBattleComfortPatches() {
	_status.fhComfortActive = false;
	clearHorizontalWheelSupport();
	restoreAllAutoTriggerSkills();
	restoreAllSkillNopop();
	restoreAllConfigs();
	uninstallMethodWrappers();
	if (document?.body) {
		document.body.classList.remove("fh-in-battle", "fh-no-countdown", "fh-skills-compacted");
		delete document.body.dataset.fhHandDensity;
	}
	updateSkillControlCrowding();
}
