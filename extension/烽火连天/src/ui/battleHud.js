// 战斗内 HUD（私人牌堆/弃牌堆实时查看、嵇康和弦声明高亮、轮数/兵尽、洗牌上限、撤退与战后横幅）
import { game, get, _status } from "noname";
import { BINGJIN_ROUND, MAX_PUBLIC_SHUFFLES } from "../constants.js";
import { ITEM_MAP } from "../data/items.js";
import { SPIRIT_ATTR_DEFS, SPIRIT_MAP } from "../data/spirits.js";
import { AFFIX_TIER_META, EQUIP_QUALITY_META, formatEquipAffix } from "../data/spiritEquips.js";
import { getSetStatus } from "../core/helpers.js";
import { getPrivatePileState } from "../battle/privatePile.js";
import { el, ensureStyleLoaded, openModal, renderDeckCard, renderItemCard } from "./components.js";

const CHORD_TEXT = { basic: "基本牌（本）", trick: "锦囊牌（囊）", equip: "装备牌（备）" };

export function mountBattleHud(run, battle, onRetreat) {
	ensureStyleLoaded();
	const old = document.getElementById("fh-battle-hud");
	if (old) old.remove();

	const roundChip = el("div", { class: "fh-hud-chip" });
	const shuffleChip = el("div", { class: "fh-hud-chip" });
	const pileBtn = el("button", { class: "fh-hud-chip btn", onClick: () => openPrivatePileModal() });
	const gearBtn = el("button", { class: "fh-hud-chip btn", text: `宝物(${run.passives.length + (run.activeItem ? 1 : 0)})`, onClick: () => openBattleGearModal(run) });
	const chordChip = el("div", { class: "fh-hud-chip chord", style: { display: "none" } });
	const retreatBtn = el("button", {
		class: "fh-hud-chip btn",
		text: "撤退",
		onClick: () => {
			if (confirm("确定撤退并放弃本场战斗？（若无麻沸散/周泰纱布将扣除 1 点将灵体力）")) {
				onRetreat();
			}
		},
	});

	const hud = el("div", { id: "fh-battle-hud", class: "fh-hud" }, [el("div", { class: "fh-hud-chip", text: `${run.floor}层 · ${battle.label || "战斗"}` }), roundChip, shuffleChip, pileBtn, gearBtn, chordChip, retreatBtn]);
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

		const chord = game.me?.storage?.fh_hexian_type;
		if (chord && CHORD_TEXT[chord]) {
			chordChip.style.display = "";
			chordChip.textContent = `♪ 和弦要求：${CHORD_TEXT[chord]}`;
		} else {
			chordChip.style.display = "none";
		}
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

function openBattleGearModal(run) {
	const blocks = [];
	const sp = SPIRIT_MAP[run.spiritId];
	const snap = run.spiritSnapshot;
	if (sp && sp.id !== "none") {
		const attrTxt = snap?.enabled
			? SPIRIT_ATTR_DEFS.filter(a => (snap.attrPoints?.[a.key] || 0) > 0)
					.map(a => `${a.name}+${snap.attrPoints[a.key]}`)
					.join(" · ")
			: "";
		blocks.push(el("div", { class: "fh-side-title", text: "出战将灵与装备" }));
		blocks.push(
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
	if (run.activeItem && ITEM_MAP[run.activeItem]) {
		const extra = run.activeItem === "jiuweihu" && run.jiuweihuActiveId ? `幻化:${ITEM_MAP[run.jiuweihuActiveId]?.name || ""}` : "主动";
		blocks.push(el("div", { class: "fh-side-title", text: "当前主动宝物" }));
		blocks.push(renderItemCard(ITEM_MAP[run.activeItem], { badge: extra }));
	}
	const activeSets = getSetStatus(run).filter(s => s.activeTiers.length > 0);
	if (activeSets.length) {
		blocks.push(el("div", { class: "fh-side-title", text: "已激活套装效果" }));
		for (const s of activeSets) {
			blocks.push(el("div", { class: "fh-side-card" }, [el("strong", { text: `${s.name}（${s.count}/${s.total}）`, style: { color: s.color } }), ...s.activeTiers.map(t => el("div", { class: "fh-muted", text: `${t.count}件：${t.desc}` }))]));
		}
	}
	blocks.push(el("div", { class: "fh-side-title", text: `已持有被动宝物 (${run.passives.length})` }));
	const grid = el("div", { class: "fh-card-grid" });
	for (const id of run.passives) {
		if (ITEM_MAP[id]) grid.appendChild(renderItemCard(ITEM_MAP[id]));
	}
	blocks.push(grid);
	openModal({ title: "本场生效宝物与套装", body: blocks });
}

export function showBattleEndBanner({ victory, reason, isFinalVictory, isDefeat, lines, onContinue }) {
	ensureStyleLoaded();
	const title = isFinalVictory ? "★ 烽火平定 · 通关胜利 ★" : isDefeat ? "将灵力竭 · 闯关失败" : victory ? "战斗胜利" : "战斗失败";
	const btnLabel = isFinalVictory || isDefeat ? "查看本局结算" : victory ? "领取战利品并返回地图" : "返回迷雾地图";

	openModal({
		title,
		subtitle: reason,
		narrow: true,
		closable: false,
		body: [el("div", { class: "fh-side-card" }, lines.length ? lines.map(l => el("div", { style: { padding: "3px 0", fontSize: "13px" }, text: `• ${l}` })) : el("div", { class: "fh-muted", text: "战斗已结束。" }))],
		footer: el("button", { class: `fh-btn ${victory ? "primary" : "danger"}`, text: btnLabel, onClick: onContinue }),
	});
}
