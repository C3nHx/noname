// 战斗内 HUD（私人牌堆/弃牌堆实时查看、技能与宝物速查、一键理牌、手牌牌距三档切换、嵇康和弦高亮、轮数/兵尽、洗牌上限、撤退与战后横幅）
import { lib, game, get, _status } from "noname";
import { BINGJIN_ROUND, MAX_PUBLIC_SHUFFLES } from "../constants.js";
import { ITEM_MAP } from "../data/items.js";
import { SPIRIT_ATTR_DEFS, SPIRIT_MAP } from "../data/spirits.js";
import { AFFIX_TIER_META, EQUIP_QUALITY_META, formatEquipAffix } from "../data/spiritEquips.js";
import { getSetStatus } from "../core/helpers.js";
import { getPrivatePileState } from "../battle/privatePile.js";
import { attachHorizontalWheelSupport, cycleHandDensityMode, getHandDensityMeta, getPassiveSkillCompactStats, getSkillSourceLabel, isCompactPassiveSkillsEnabled, isCompactablePassiveSkill, isDisableCountdownEnabled, purgeCountdownUi, skillHasInteractiveEnable, sortPlayerHandcards, syncCompactPassiveSkills, updateSkillControlCrowding } from "../battle/comfort.js";
import { el, ensureStyleLoaded, openModal, renderDeckCard, renderItemCard, showToast } from "./components.js";

const CHORD_TEXT = { basic: "基本牌（本）", trick: "锦囊牌（囊）", equip: "装备牌（备）" };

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

/** 安全读取技能中文名与描述 */
function getSkillDisplayMeta(skillId) {
	const name = stripHtmlToText(lib.translate?.[skillId] || (typeof get.translation === "function" ? get.translation(skillId) : skillId) || skillId);
	const rawInfo = lib.translate?.[`${skillId}_info`] || (typeof get.translation === "function" ? get.translation(`${skillId}_info`) : "");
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
	const old = document.getElementById("fh-battle-hud");
	if (old) old.remove();

	const roundChip = el("div", { class: "fh-hud-chip" });
	const shuffleChip = el("div", { class: "fh-hud-chip" });
	const pileBtn = el("button", {
		class: "fh-hud-chip btn",
		dataset: { fhHud: "pile" },
		onClick: () => openPrivatePileModal(),
	});
	const gearBtn = el("button", {
		class: "fh-hud-chip btn",
		dataset: { fhHud: "gear" },
		title: "查看我方全部技能、已收纳被动宝物、套装与敌方情报（无倒计时可随时细读）",
		onClick: () => openBattleGearModal(run),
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
		class: "fh-hud-chip btn",
		dataset: { fhHud: "retreat" },
		text: "撤退",
		onClick: () => {
			if (confirm("确定撤退并放弃本场战斗？（若无麻沸散/周泰纱布将扣除 1 点将灵体力）")) {
				onRetreat();
			}
		},
	});

	const hud = el("div", { id: "fh-battle-hud", class: "fh-hud" }, [el("div", { class: "fh-hud-chip", text: `${run.floor}层 · ${battle.label || "战斗"}` }), roundChip, shuffleChip, pileBtn, gearBtn, sortBtn, densityBtn, chordChip, retreatBtn]);
	document.body.appendChild(hud);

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
		} else {
			chordChip.style.display = "none";
		}

		// 轻量兜底：清理延迟生成的倒计时条并维护滚轮横滑与技能栏拥挤态
		if (isDisableCountdownEnabled()) purgeCountdownUi();
		attachHorizontalWheelSupport();
		updateSkillControlCrowding();
	};

	const st = getPrivatePileState();
	st.onChange = update;
	_status.fhUpdateHud = update;
	update();
	const timer = setInterval(() => {
		if (!document.getElementById("fh-battle-hud")) {
			clearInterval(timer);
			return;
		}
		update();
	}, 900);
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
		title: "私人牌堆详情（烽火）",
		subtitle: "你的摸牌将从此牌堆随机抽取；你的弃牌归入私人弃牌堆并在摸空后自动洗回。",
		body: [el("div", { class: "fh-tabs" }, [tabPile, tabDisc]), content],
	});
}

/** 渲染单条技能速查卡 */
function renderSkillInspectCard(skillId, { compacted = false, sourceLabel = "" } = {}) {
	const meta = getSkillDisplayMeta(skillId);
	const badges = [];
	if (sourceLabel) badges.push(el("span", { class: "fh-sk-badge src", text: sourceLabel }));
	if (meta.isInteractive) badges.push(el("span", { class: "fh-sk-badge active", text: "主动" }));
	else if (meta.isLocked) badges.push(el("span", { class: "fh-sk-badge locked", text: "锁定" }));
	else badges.push(el("span", { class: "fh-sk-badge passive", text: "被动" }));
	if (meta.isLimited) badges.push(el("span", { class: "fh-sk-badge limited", text: "限定" }));
	if (meta.isAwaken) badges.push(el("span", { class: "fh-sk-badge limited", text: "觉醒" }));
	if (compacted) badges.push(el("span", { class: "fh-sk-badge tucked", text: "已收纳" }));

	return el("div", { class: `fh-sk-card${compacted ? " tucked" : ""}` }, [el("div", { class: "fh-sk-head" }, [el("strong", { class: "fh-sk-name", text: meta.name }), el("div", { class: "fh-sk-badges" }, badges)]), el("div", { class: "fh-sk-desc", text: meta.info })]);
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
		shown += appendGroup("主将自带技能（常驻技能栏）", general);
		shown += appendGroup("将灵招牌技与主动宝物（常驻技能栏）", spiritAndActive);
		shown += appendGroup(isCompactPassiveSkillsEnabled() ? "已收纳的纯被动宝物 · 套装 · 装备 · 属性技（全部正常生效）" : "纯被动宝物 · 套装 · 装备 · 属性技（当前已展开）", tuckedPassives);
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
		const others = [...(game.players || []), ...(game.dead || [])].filter(p => p && p !== game.me);
		let shown = 0;
		for (const p of others) {
			const name = stripHtmlToText(lib.translate?.[p.name1] || lib.translate?.[p.name] || p.name || "武将");
			const isAlly = p.side === true;
			const isDead = !p.isAlive?.();
			const roleTag = isAlly ? "友方副将" : p._fhIsBoss ? "首领" : "敌将";
			const skList = [...new Set(Array.isArray(p.skills) ? p.skills : [])].filter(sk => sk !== "fh_bingjin" && lib.skill?.[sk] && !lib.skill[sk].sub);
			const metas = skList.map(getSkillDisplayMeta);
			const hitSelf = matchQuery(name, roleTag);
			const matchedMetas = hitSelf ? metas : metas.filter(m => matchQuery(m.name, m.info, m.id));
			if (!hitSelf && !matchedMetas.length) continue;
			shown++;
			const handNum = typeof p.countCards === "function" ? p.countCards("h") : 0;
			const equips = typeof p.getCards === "function" ? p.getCards("e").map(c => lib.translate?.[c.name] || c.name) : [];
			content.appendChild(
				el("div", { class: `fh-side-card fh-enemy-card${isDead ? " dead" : ""}` }, [
					el("div", { class: "fh-sk-head" }, [el("strong", { text: `${name}（${roleTag}${isDead ? " · 已阵亡" : ""}）`, style: { color: isAlly ? "#86efac" : p._fhIsBoss ? "#fca5a5" : "#fde68a" } }), el("span", { class: "fh-muted", text: `体力 ${p.hp}/${p.maxHp}${p.hujia ? ` +${p.hujia}甲` : ""} · 手牌 ${handNum}` })]),
					equips.length ? el("div", { class: "fh-muted", style: { marginTop: "2px", color: "#93c5fd" }, text: `装备：${equips.join("、")}` }) : null,
					matchedMetas.length
						? el(
								"div",
								{ class: "fh-sk-grid compact", style: { marginTop: "6px" } },
								matchedMetas.map(m => renderSkillInspectCard(m.id))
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

	const toolbar = el("div", { class: "fh-inspect-toolbar" }, [searchInput, toggleBtn]);
	const subtitle = isDisableCountdownEnabled() ? "烽火连天已禁用出牌倒计时，可随时安心查阅全部技能、宝物与敌方情报。" : "可查阅全部技能、宝物与敌方情报，并实时切换被动技能收纳状态。";
	openModal({
		title: "本场技能与宝物速查",
		subtitle,
		body: [toolbar, el("div", { class: "fh-tabs" }, [tabSkills, tabGear, tabEnemies]), content],
	});
}

/** 卸载战斗内 HUD 并清理定时器与回调引用 */
export function unmountBattleHud() {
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
