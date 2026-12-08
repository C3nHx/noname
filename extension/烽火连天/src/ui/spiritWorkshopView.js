// 将灵家园：57 将灵培养（升级/品质进化/SA·SS·SSA 升阶/转生）、五维属性加点（含 4500 预设）与家园锻造室（3 炉/200 暴击保底/分解/洗练锁词条刷双红）
import { GRADE_ORDER, SPIRIT_ATTR_DEFS, SPIRIT_ATTR_PRESETS, SPIRIT_GRADE_META, SPIRIT_MAP, SPIRIT_QUALITY_MAP, SPIRIT_QUALITY_TIERS, SPIRIT_STAGE_META, SPIRITS } from "../data/spirits.js";
import { AFFIX_TIER_META, EQUIP_QUALITY_META, EQUIP_SLOT_MAP, EQUIP_SLOTS, FORGE_CRIT_THRESHOLD, FORGE_FURNACES, formatEquipAffix, SPIRIT_EQUIP_MAP } from "../data/spiritEquips.js";
import { adjustSpiritAttr, applySpiritAttrPreset, ascendSpiritStage, canSpiritWearEquip, dismantleSelectedEquips, dismantleSpiritEquip, dismantleUnusedByQuality, ensureGrowth, equipItemOnSpirit, evolveSpiritQuality, exchangePickToken, findEquipOwner, forgeSpiritEquip, getCurrentFurnace, getDefaultSelectedSpiritId, getFavoriteSpiritIds, getLevelUpCost, getQualityLevelCap, getQualityTierIndex, getSpentAttrPoints, getSpiritSkillProb, getSpiritSkillText, getSpiritStageBadge, getSpiritState, getTotalAttrPoints, isSandboxGrowth, isSpiritFavorite, maxOutAllSpiritsInSandbox, maxOutSpiritInSandbox, PICK_TOKEN_LINGYUN_COST, previewDismantleUnused, rebirthSpirit, reforgeEquipAffixes, resetSpiritAttrs, RESOURCE_META, setLastSelectedSpirit, sortSpiritsByGrowth, toggleSpiritFavorite, unequipSlotOnSpirit, upgradeSpiritLevel } from "../core/spiritGrowth.js";
import { loadMeta, saveMeta } from "../core/storage.js";
import { resolveFirstArtUrl, SCENE_ART } from "./art.js";
import { el, openModal, renderAvatar, renderEquipIcon, showToast } from "./components.js";
import { createIcon, iconText } from "./icons.js";

const RES_SVG_MAP = {
	lingyun: "sparkle",
	evoStone: "gem",
	soulSeal: "soul",
	rebirthPill: "pill",
	advRebirthPill: "flame",
	ore: "ore",
	cloth: "silk",
	jade: "jade",
	pickToken: "token",
};

const RATING_LABELS = [
	["dmg", "输出", "#f87171"],
	["draw", "过牌", "#60a5fa"],
	["ctrl", "控制", "#c084fc"],
	["heal", "回复", "#4ade80"],
	["def", "防御", "#fbbf24"],
	["sup", "辅助", "#2dd4bf"],
];

/** 打开「将灵养成与家园锻造室」弹窗 */
export function openSpiritWorkshopModal({ initialSpiritId = "", initialTab = "train", onChanged = null } = {}) {
	const meta = loadMeta();
	const growth = ensureGrowth(meta);
	let activeTab = initialTab; // "train" | "attr" | "forge"
	let gradeFilter = "ALL"; // "ALL" | "FAV" | "S" | "A" | "B" | "C" | "D" | "E"
	let searchText = "";
	let bagSlotFilter = "all";
	let batchDismantleMode = false;
	const batchSelectedUids = new Set();
	const fallbackSpiritId = getDefaultSelectedSpiritId(meta);
	let selectedId = initialSpiritId && initialSpiritId !== "none" && SPIRIT_MAP[initialSpiritId] ? initialSpiritId : fallbackSpiritId !== "none" && SPIRIT_MAP[fallbackSpiritId] ? fallbackSpiritId : "caoying";
	const lockMap = {}; // [equipUid]: lockIndex (-1 | 0 | 1)

	const wrap = el("div", { class: "fh-ws-wrap" });

	function notify() {
		onChanged?.(selectedId);
	}

	function renderEquipMini(eq, { onClick = null, actions = null, selected = false } = {}) {
		const tpl = SPIRIT_EQUIP_MAP[eq.templateId];
		if (!tpl) return null;
		const qm = EQUIP_QUALITY_META[eq.quality] || EQUIP_QUALITY_META.common;
		const sm = EQUIP_SLOT_MAP[eq.slot];
		const ownerId = findEquipOwner(meta, eq.uid);
		const ownerName = ownerId ? SPIRIT_MAP[ownerId]?.shortName : "";
		const isDoubleRed = (eq.affixes || []).length >= 2 && eq.affixes.every(a => a.tier === "red");
		return el(
			"div",
			{
				class: `fh-ws-equip-card eq-${eq.quality}${isDoubleRed ? " fh-double-red" : ""}${selected ? " fh-batch-selected" : ""}`,
				style: { borderColor: selected ? "#f87171" : qm.border, background: qm.bg, cursor: onClick ? "pointer" : "default" },
				onClick,
			},
			[
				el("div", { class: "fh-row", style: { alignItems: "flex-start", gap: "10px" } }, [renderEquipIcon(eq.templateId, eq.quality, eq.slot, 44), el("div", { style: { flex: "1", minWidth: "0" } }, [el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "4px" } }, [el("strong", { text: tpl.name, style: { color: qm.color, fontSize: "13px" } }), el("div", { class: "fh-row", style: { gap: "4px" } }, [isDoubleRed ? el("span", { class: "fh-tag xs", text: "双红", style: { color: "#fecaca", borderColor: "#f87171", background: "rgba(185,28,28,0.45)" } }) : null, el("span", { class: "fh-tag xs", text: `${qm.label}·${sm?.label || ""}`, style: { color: qm.color, borderColor: qm.border } }), ownerName ? el("span", { class: "fh-tag xs", text: `穿戴:${ownerName}`, style: { color: "#86efac" } }) : null])]), el("div", { style: { fontSize: "11.5px", color: "#ede2cc", marginTop: "3px" }, text: tpl.desc })])]),
				eq.affixes?.length
					? el(
							"div",
							{ style: { marginTop: "4px", display: "flex", flexDirection: "column", gap: "2px" } },
							eq.affixes.map((af, idx) => {
								const tm = AFFIX_TIER_META[af.tier] || AFFIX_TIER_META.white;
								const locked = (lockMap[eq.uid] ?? -1) === idx;
								return el("div", { class: "fh-row-between", style: { fontSize: "11px", color: tm.color } }, [
									el("span", { text: `◆ [${tm.label}] ${formatEquipAffix(af)}` }),
									eq.affixes.length > 1 && activeTab === "forge"
										? el("button", {
												class: `fh-btn xs ${locked ? "primary" : "ghost"}`,
												text: locked ? "🔒已锁" : "锁此条",
												onClick: e => {
													e.stopPropagation();
													lockMap[eq.uid] = locked ? -1 : idx;
													render();
												},
											})
										: null,
								]);
							})
						)
					: null,
				actions ? el("div", { class: "fh-row", style: { marginTop: "6px", flexWrap: "wrap", gap: "6px" } }, actions) : null,
			]
		);
	}

	function openPickEquipSubModal(spiritId, slot) {
		const def = SPIRIT_MAP[spiritId];
		const st = getSpiritState(meta, spiritId);
		const sm = EQUIP_SLOT_MAP[slot];
		const sub = el("div");
		let subRef;
		const renderSub = () => {
			sub.innerHTML = "";
			const list = growth.equipBag.filter(e => e.slot === slot);
			if (!list.length) {
				sub.appendChild(el("div", { class: "fh-muted", text: `仓库中还没有【${sm.label}】装备，请先前往「锻造与分解」打造！` }));
				return;
			}
			const grid = el("div", { class: "fh-card-grid wide" });
			for (const eq of list) {
				const check = canSpiritWearEquip(meta, def, st, eq.quality);
				const isCurrent = st.equipUids?.[slot] === eq.uid;
				const ownerId = findEquipOwner(meta, eq.uid);
				const qm = EQUIP_QUALITY_META[eq.quality] || EQUIP_QUALITY_META.common;
				const tpl = SPIRIT_EQUIP_MAP[eq.templateId];
				grid.appendChild(
					renderEquipMini(eq, {
						actions: [
							el("button", {
								class: `fh-btn sm ${isCurrent ? "ghost" : "primary"}`,
								disabled: !check.ok || isCurrent,
								text: isCurrent ? "当前已穿" : check.ok ? "穿戴" : "阶级不足",
								title: check.reason || "",
								onClick: () => {
									const r = equipItemOnSpirit(meta, spiritId, eq.uid);
									showToast(r.msg);
									if (r.ok) {
										subRef.close();
										notify();
										render();
									}
								},
							}),
							!ownerId
								? el("button", {
										class: "fh-btn sm danger",
										text: `♻ 分解(+${qm.dismantleMat}${sm.materialLabel.slice(0, 1)}/+${qm.dismantleCrit}暴)`,
										onClick: () => {
											if (eq.quality === "legend" && !confirm(`确定分解传说装备【${tpl?.name || eq.templateId}】？`)) return;
											const r = dismantleSpiritEquip(meta, eq.uid);
											showToast(r.msg);
											if (r.ok) {
												notify();
												render();
												renderSub();
											}
										},
									})
								: null,
							!check.ok ? el("span", { class: "fh-muted", style: { fontSize: "10.5px", color: "#fca5a5" }, text: check.reason }) : null,
						],
					})
				);
			}
			sub.appendChild(grid);
		};
		renderSub();
		subRef = openModal({
			title: `为 ${def.name} 选择【${sm.label}】`,
			subtitle: "",
			body: sub,
			footer: st.equipUids?.[slot]
				? el("button", {
						class: "fh-btn danger sm",
						text: "卸下当前装备",
						onClick: () => {
							unequipSlotOnSpirit(meta, spiritId, slot);
							subRef.close();
							notify();
							render();
						},
					})
				: null,
		});
	}

	function renderSpiritSidebar() {
		const favIds = getFavoriteSpiritIds(meta);
		const favSet = new Set(favIds);
		const list = sortSpiritsByGrowth(
			meta,
			SPIRITS.filter(s => {
				if (s.id === "none") return false;
				if (gradeFilter === "FAV" && !favSet.has(s.id)) return false;
				if (gradeFilter !== "ALL" && gradeFilter !== "FAV" && s.grade !== gradeFilter) return false;
				if (searchText.trim()) {
					const q = searchText.trim().toLowerCase();
					return s.shortName.toLowerCase().includes(q) || s.sk1Name.toLowerCase().includes(q) || s.sk2Name.toLowerCase().includes(q) || s.role.toLowerCase().includes(q);
				}
				return true;
			}),
			{ favoritesFirst: true, keepNoneLast: true }
		);

		const searchInput = el("input", {
			class: "fh-input",
			type: "text",
			placeholder: "搜将灵/技能/定位...",
			value: searchText,
			onInput: e => {
				searchText = e.target.value;
				render();
				const nextInput = wrap.querySelector(".fh-input");
				if (nextInput) {
					nextInput.focus();
					nextInput.setSelectionRange(searchText.length, searchText.length);
				}
			},
		});

		const filterRow = el("div", { class: "fh-ws-grade-row" }, [
			...["ALL", "FAV", ...GRADE_ORDER].map(g => {
				const cnt = g === "ALL" ? 57 : g === "FAV" ? favIds.length : SPIRITS.filter(s => s.id !== "none" && s.grade === g).length;
				const gm = SPIRIT_GRADE_META[g];
				return el("button", {
					class: `fh-tab xs${gradeFilter === g ? " active" : ""}`,
					style: gradeFilter === g ? undefined : { color: g === "FAV" ? "#fbbf24" : gm?.color || "#e5d8be" },
					text: g === "ALL" ? `全(${cnt})` : g === "FAV" ? `★(${cnt})` : `${g}(${cnt})`,
					onClick: () => {
						gradeFilter = g;
						render();
					},
				});
			}),
		]);

		const items = el(
			"div",
			{ class: "fh-ws-list" },
			list.length
				? list.map(sp => {
						const st = getSpiritState(meta, sp.id);
						const gm = SPIRIT_GRADE_META[sp.grade];
						const qm = SPIRIT_QUALITY_MAP[st.quality] || SPIRIT_QUALITY_TIERS[0];
						const eqCnt = Object.values(st.equipUids || {}).filter(Boolean).length;
						const fav = favSet.has(sp.id);
						return el(
							"div",
							{
								class: `fh-ws-item${selectedId === sp.id ? " active" : ""}`,
								style: { borderLeftColor: qm.color },
								onClick: () => {
									selectedId = sp.id;
									render();
								},
							},
							[
								renderAvatar(sp.avatar, sp.shortName, false, { spiritId: sp.id, borderColor: qm.color }),
								el("div", { style: { flex: "1", minWidth: "0" } }, [
									el("div", { class: "fh-row-between", style: { gap: "4px" } }, [
										el("strong", { text: sp.shortName, style: { fontSize: "12.5px", color: selectedId === sp.id ? "#fde68a" : "#f5ebd6", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }),
										el("div", { class: "fh-row", style: { gap: "3px", flexShrink: "0" } }, [
											el("span", { class: "fh-tag xs", text: getSpiritStageBadge(sp, st), style: { color: gm.color, borderColor: gm.border } }),
											el("button", {
												class: `fh-fav-star-btn${fav ? " active" : ""}`,
												style: { width: "18px", height: "18px", fontSize: "11px" },
												title: fav ? "取消收藏" : "收藏此将灵",
												text: fav ? "★" : "☆",
												onClick: e => {
													e.stopPropagation();
													const res = toggleSpiritFavorite(meta, sp.id);
													if (res.msg) showToast(res.msg);
													notify();
													render();
												},
											}),
										]),
									]),
									el("div", {
										class: "fh-muted",
										style: { fontSize: "10.5px", marginTop: "2px", color: st.level > 1 ? "#fde68a" : undefined },
										text: `Lv.${st.level}/${sp.maxLevel} · ${qm.label}${eqCnt ? ` · 装${eqCnt}/3` : ""}`,
									}),
								]),
							]
						);
					})
				: [el("div", { class: "fh-muted", style: { padding: "14px 8px", textAlign: "center", fontSize: "11.5px" }, text: gradeFilter === "FAV" ? "暂无收藏将灵，点任意将灵旁的 ☆ 即可收藏" : "无匹配将灵" })]
		);

		return el("div", { class: "fh-ws-side" }, [searchInput, filterRow, items]);
	}

	function renderTrainDetail() {
		const sp = SPIRIT_MAP[selectedId];
		const st = getSpiritState(meta, sp.id);
		const gm = SPIRIT_GRADE_META[sp.grade];
		const qIdx = getQualityTierIndex(st.quality);
		const qm = SPIRIT_QUALITY_MAP[st.quality];
		const nextQ = SPIRIT_QUALITY_TIERS[qIdx + 1];
		const canEvolveGrade = nextQ && nextQ.minLv <= sp.maxLevel;
		const cap = getQualityLevelCap(sp, st.quality);
		const sandbox = isSandboxGrowth(meta);
		const badge = getSpiritStageBadge(sp, st);
		const probBonus = Object.values(st.equipUids || {}).reduce((sum, uidVal) => {
			const eq = growth.equipBag.find(e => e.uid === uidVal);
			if (!eq) return sum;
			return sum + (eq.affixes || []).filter(a => a.id === "spirit_prob").reduce((s, a) => s + a.value, 0);
		}, 0);

		const head = el("div", { class: "fh-side-card" }, [
			el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "10px" } }, [
				el("div", { class: "fh-row", style: { gap: "12px" } }, [renderAvatar(sp.avatar, sp.shortName, true, { spiritId: sp.id, borderColor: qm.color }), el("div", {}, [el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px" } }, [el("strong", { text: sp.name, style: { fontSize: "17px", color: "#fde68a" } }), el("span", { class: "fh-tag", text: `${badge}`, style: { color: gm.color, background: gm.bg, borderColor: gm.border } }), el("span", { class: "fh-tag", text: qm.label, style: { color: qm.color, borderColor: qm.border } }), st.rebirths ? el("span", { class: "fh-tag", text: `转生×${st.rebirths}`, style: { color: "#86efac" } }) : null]), el("div", { class: "fh-muted", style: { marginTop: "4px" }, text: `定位：${sp.role} ｜ 等级：Lv.${st.level} / ${sp.maxLevel}（当前品质上限 Lv.${cap}）` }), el("div", { class: "fh-ws-prog-bar", style: { marginTop: "6px" } }, [el("div", { class: "fh-ws-prog-fill", style: { width: `${Math.round((st.level / Math.max(1, sp.maxLevel)) * 100)}%`, background: qm.color } })])])]),
				el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px" } }, [
					(() => {
						const fav = isSpiritFavorite(meta, sp.id);
						return el("button", {
							class: `fh-btn sm fh-fav-btn${fav ? " is-fav" : ""}`,
							text: fav ? "★ 已收藏" : "☆ 收藏",
							onClick: () => {
								const res = toggleSpiritFavorite(meta, sp.id);
								if (res.msg) showToast(res.msg);
								notify();
								render();
							},
						});
					})(),
					sandbox
						? el("button", {
								class: "fh-btn sm primary",
								text: "⚡ 沙盒满配此灵",
								onClick: () => {
									const r = maxOutSpiritInSandbox(meta, sp.id);
									showToast(r.msg);
									notify();
									render();
								},
							})
						: null,
					el("button", {
						class: "fh-btn sm",
						text: "设为出战将灵",
						onClick: () => {
							setLastSelectedSpirit(meta, sp.id);
							notify();
							showToast(`已设为出战将灵：${sp.name}`);
						},
					}),
				]),
			]),
			// 六维评分条
			el(
				"div",
				{ class: "fh-ws-ratings", style: { marginTop: "10px" } },
				RATING_LABELS.map(([key, label, color]) => {
					const val = sp.rating?.[key] || 0;
					return el("div", { class: "fh-ws-rate-cell" }, [el("span", { text: label, style: { fontSize: "10.5px", color: "#cbbfa8", width: "26px" } }), el("div", { class: "fh-ws-rate-track" }, [el("div", { style: { width: `${Math.min(100, val * 10)}%`, height: "100%", background: color, borderRadius: "99px" } })]), el("span", { text: String(val), style: { fontSize: "10.5px", color, width: "22px", textAlign: "right" } })]);
				})
			),
		]);

		// 培养按钮区：升级 / 进化 / 升阶 / 转生
		const actions = el("div", { class: "fh-side-card" }, [
			el("div", { class: "fh-side-title", text: "等级与突破培养" }),
			el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "8px" } }, [
				el("button", {
					class: "fh-btn sm primary",
					disabled: st.level >= cap,
					text: st.level >= sp.maxLevel ? "已满级" : `升级 +1 (${sandbox ? "免费" : `${getLevelUpCost(st.level)}灵韵`})`,
					onClick: () => {
						const r = upgradeSpiritLevel(meta, sp.id, 1);
						showToast(r.msg);
						notify();
						render();
					},
				}),
				el("button", {
					class: "fh-btn sm",
					disabled: st.level >= cap,
					text: "升级 +5",
					onClick: () => {
						const r = upgradeSpiritLevel(meta, sp.id, 5);
						showToast(r.msg);
						notify();
						render();
					},
				}),
				el("button", {
					class: "fh-btn sm",
					disabled: st.level >= cap,
					text: `升至 Lv.${cap}`,
					onClick: () => {
						const r = upgradeSpiritLevel(meta, sp.id, "cap");
						showToast(r.msg);
						notify();
						render();
					},
				}),
				canEvolveGrade
					? el("button", {
							class: `fh-btn sm${st.level >= cap ? " primary" : ""}`,
							disabled: st.level < cap,
							text: `进化→${nextQ.label} (${sandbox ? "免费" : `${nextQ.evoCost}灵石`})`,
							onClick: () => {
								const r = evolveSpiritQuality(meta, sp.id);
								showToast(r.msg);
								notify();
								render();
							},
						})
					: el("span", { class: "fh-tag", text: "已达最高品质", style: { color: "#fbbf24" } }),
			]),
			gm.hasSk2
				? el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "8px", marginTop: "8px" } }, [
						st.stage < 3
							? el("button", {
									class: "fh-btn sm primary",
									text: `升阶→${SPIRIT_STAGE_META[st.stage + 1].badgeFor(sp.grade)} (${sandbox ? "免费" : `${SPIRIT_STAGE_META[st.stage + 1].soulCost}魂印`})`,
									onClick: () => {
										const r = ascendSpiritStage(meta, sp.id);
										showToast(r.msg);
										notify();
										render();
									},
								})
							: el("span", { class: "fh-tag", text: `★ 已满阶 ${badge}（全技概率+6%，体力+1）`, style: { color: "#fde68a" } }),
						el("span", { class: "fh-muted", text: SPIRIT_STAGE_META[Math.min(3, st.stage + (st.stage < 3 ? 1 : 0))].desc }),
					])
				: null,
			el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "8px", marginTop: "8px" } }, [
				el("button", {
					class: "fh-btn sm ghost",
					disabled: !sandbox && st.level < sp.maxLevel,
					text: `转生 (${sandbox ? "免费" : "1转生丹"}${gm.nextGrade ? ` · 45%升${gm.nextGrade}` : " · 轮回+属性点"})`,
					onClick: () => {
						const r = rebirthSpirit(meta, sp.id, false);
						showToast(r.msg, 3200);
						if (r.ok && r.targetId) selectedId = r.targetId;
						notify();
						render();
					},
				}),
				gm.nextGrade
					? el("button", {
							class: "fh-btn sm ghost",
							disabled: !sandbox && st.level < sp.maxLevel,
							text: `高级转生 (必升${gm.nextGrade}级 · ${sandbox ? "免费" : "1高级丹"})`,
							onClick: () => {
								const r = rebirthSpirit(meta, sp.id, true);
								showToast(r.msg, 3200);
								if (r.ok && r.targetId) selectedId = r.targetId;
								notify();
								render();
							},
						})
					: null,
			]),
		]);

		// 3 格装备槽
		const equipRow = el("div", { class: "fh-side-card" }, [
			el("div", { class: "fh-side-title" }, [el("span", { text: "将灵装备栏" }), el("span", { class: "fh-muted", text: "S 稀有 · SA 史诗 · SS+ 传说" })]),
			el(
				"div",
				{ class: "fh-ws-slot-grid" },
				EQUIP_SLOTS.map(sm => {
					const uidVal = st.equipUids?.[sm.key];
					const eq = uidVal ? growth.equipBag.find(e => e.uid === uidVal) : null;
					if (!eq) {
						const slotIco = sm.key === "weapon" ? "bow" : sm.key === "armor" ? "shield" : "scroll";
						return el("div", { class: "fh-ws-slot-empty", onClick: () => openPickEquipSubModal(sp.id, sm.key) }, [createIcon(slotIco, { size: 22, color: "#d4aa60" }), el("strong", { text: `点击装备${sm.label}`, style: { fontSize: "12px", color: "#d6c7ab", marginTop: "2px" } })]);
					}
					return renderEquipMini(eq, { onClick: () => openPickEquipSubModal(sp.id, sm.key) });
				})
			),
		]);

		// 技能原文对比（当前档 vs 满级）
		const skillBlocks = [];
		const makeSkCard = (label, name, blockKey, unlocked) => {
			const prob = getSpiritSkillProb(sp, blockKey, st, probBonus);
			const curText = getSpiritSkillText(sp, blockKey, st);
			const maxText = sp[blockKey]?.tiers?.max || "";
			return el("div", { class: "fh-side-card", style: { opacity: unlocked ? 1 : 0.65, borderColor: unlocked ? "rgba(246,201,76,0.45)" : undefined } }, [el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "6px" } }, [el("strong", { text: `${label}【${name}】`, style: { color: unlocked ? "#fde68a" : "#a8a29e", fontSize: "13.5px" } }), el("span", { class: "fh-tag", text: unlocked ? `当前触发率 ${prob}%${probBonus ? ` (含词条+${probBonus}%)` : ""}` : "🔒 升阶至 SA/AA 解锁", style: { color: unlocked ? "#86efac" : "#fca5a5" } })]), el("div", { style: { fontSize: "12px", color: "#f2e7d2", lineHeight: "1.55", marginTop: "4px" }, text: `当前（${qm.label}）：${curText}` }), curText !== maxText ? el("div", { class: "fh-muted", style: { fontSize: "11px", marginTop: "4px", lineHeight: "1.45" }, text: `满级（Lv.${sp.maxLevel}）：${maxText}` }) : null]);
		};
		if (sp.sk1) skillBlocks.push(makeSkCard("初始技", sp.sk1Name, "sk1", true));
		if (sp.sk1b) skillBlocks.push(makeSkCard("双初始技", sp.sk1bName, "sk1b", true));
		if (sp.sk2) skillBlocks.push(makeSkCard("觉醒二技能", sp.sk2Name, "sk2", st.stage >= 1));

		return el("div", { class: "fh-ws-detail" }, [head, actions, equipRow, ...skillBlocks]);
	}

	function renderAttrDetail() {
		const sp = SPIRIT_MAP[selectedId];
		const st = getSpiritState(meta, sp.id);
		const total = getTotalAttrPoints(meta, sp, st);
		const spent = getSpentAttrPoints(st);
		const remain = Math.max(0, total - spent);

		return el("div", { class: "fh-ws-detail" }, [
			el("div", { class: "fh-side-card" }, [
				el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "8px" } }, [
					el("div", {}, [el("strong", { text: `${sp.name} · 五维属性加点`, style: { fontSize: "16px", color: "#fde68a" } }), el("div", { class: "fh-muted", text: `已分配 ${spent} / ${total} 点（剩余 ${remain} 点）` })]),
					el("button", {
						class: "fh-btn sm danger",
						disabled: spent === 0,
						text: "↺ 免费重置",
						onClick: () => {
							const r = resetSpiritAttrs(meta, sp.id);
							showToast(r.msg);
							notify();
							render();
						},
					}),
				]),
				el(
					"div",
					{ class: "fh-row", style: { flexWrap: "wrap", gap: "6px", marginTop: "10px" } },
					SPIRIT_ATTR_PRESETS.map(pr =>
						el("button", {
							class: "fh-btn sm",
							title: pr.desc,
							text: `一键 ${pr.name}`,
							onClick: () => {
								const r = applySpiritAttrPreset(meta, sp.id, pr.id);
								showToast(r.msg);
								notify();
								render();
							},
						})
					)
				),
			]),
			...SPIRIT_ATTR_DEFS.map(ad => {
				const val = st.attrPoints?.[ad.key] || 0;
				return el("div", { class: "fh-side-card" }, [
					el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "8px" } }, [
						el("div", { style: { flex: "1", minWidth: "180px" } }, [
							el("strong", { text: `${ad.icon} ${ad.name}（${val} / ${ad.max}）`, style: { color: "#f6d38b", fontSize: "14px" } }),
							el("div", { class: "fh-muted", style: { marginTop: "2px" }, text: ad.perPoint }),
							el(
								"div",
								{ class: "fh-ws-pips", style: { marginTop: "6px" } },
								Array.from({ length: ad.max }, (_, i) => el("span", { class: `fh-ws-pip${i < val ? " on" : ""}` }))
							),
						]),
						el("div", { class: "fh-row", style: { gap: "8px" } }, [
							el("button", {
								class: "fh-btn sm",
								style: { minWidth: "36px" },
								disabled: val <= 0,
								text: "−",
								onClick: () => {
									adjustSpiritAttr(meta, sp.id, ad.key, -1);
									notify();
									render();
								},
							}),
							el("strong", { text: String(val), style: { minWidth: "22px", textAlign: "center", fontSize: "15px", color: "#fde68a" } }),
							el("button", {
								class: "fh-btn sm primary",
								style: { minWidth: "36px" },
								disabled: val >= ad.max || remain <= 0,
								text: "+",
								onClick: () => {
									const r = adjustSpiritAttr(meta, sp.id, ad.key, 1);
									if (!r.ok) showToast(r.msg);
									notify();
									render();
								},
							}),
						]),
					]),
				]);
			}),
		]);
	}

	function renderForgeView() {
		const furnace = getCurrentFurnace(meta);
		const sandbox = isSandboxGrowth(meta);
		const crit = growth.resources.critValue || 0;
		const critReady = crit >= FORGE_CRIT_THRESHOLD;
		const expPct = furnace.nextExp ? Math.min(100, Math.round(((growth.forge.exp - furnace.needExp) / (furnace.nextExp - furnace.needExp)) * 100)) : 100;

		const topCard = el("div", { class: "fh-side-card" }, [
			el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "10px" } }, [el("div", {}, [el("strong", { text: `🔥 ${furnace.name}（Lv.${furnace.level}/${FORGE_FURNACES.length}）`, style: { fontSize: "16px", color: "#fde68a" } }), el("div", { class: "fh-muted", text: `${furnace.desc} ｜ 累计打造 ${growth.forge.totalForged} 件（传说 ${growth.forge.legendForged}）` }), el("div", { class: "fh-muted", style: { fontSize: "11px", marginTop: "3px" }, text: furnace.nextExp ? `熟练度：${growth.forge.exp} / ${furnace.nextExp}` : "熟练度已满（最高级史诗锻造炉）" }), el("div", { class: "fh-ws-prog-bar", style: { marginTop: "4px", maxWidth: "320px" } }, [el("div", { class: "fh-ws-prog-fill", style: { width: `${expPct}%`, background: "#c084fc" } })])]), el("div", { style: { minWidth: "220px" } }, [el("div", { class: "fh-row-between" }, [el("strong", { text: "💥 传说暴击值", style: { color: critReady ? "#f87171" : "#fbbf24", fontSize: "13px" } }), el("span", { text: `${crit} / ${FORGE_CRIT_THRESHOLD}${critReady ? "（已满·必出传说！）" : ""}`, style: { fontSize: "12px", color: critReady ? "#fca5a5" : "#fde68a" } })]), el("div", { class: "fh-ws-prog-bar", style: { marginTop: "5px" } }, [el("div", { class: "fh-ws-prog-fill", style: { width: `${Math.min(100, Math.round((crit / FORGE_CRIT_THRESHOLD) * 100))}%`, background: critReady ? "#ef4444" : "#f59e0b" } })]), el("div", { class: "fh-muted", style: { fontSize: "10.5px", marginTop: "3px" }, text: "分解多余装备积累暴击值，满 200 下次打造必出传说" })])]),
			el(
				"div",
				{ class: "fh-card-grid wide", style: { marginTop: "12px" } },
				EQUIP_SLOTS.map(sm => {
					const have = growth.resources[sm.materialKey] || 0;
					return el("div", { class: "fh-pick-card", style: { cursor: "default" } }, [
						el("div", { class: "fh-row-between" }, [el("strong", { text: `${sm.icon} 打造${sm.label}`, style: { fontSize: "14px", color: "#fde68a" } }), el("span", { class: "fh-tag", text: `${sm.materialLabel}: ${have}` })]),
						el("div", { class: "fh-muted", style: { fontSize: "11px" }, text: `概率：普${furnace.weights.common}% 稀${furnace.weights.rare}% 史${furnace.weights.epic}% 传${furnace.weights.legend}%` }),
						el("div", { class: "fh-row", style: { marginTop: "6px", flexWrap: "wrap", gap: "6px" } }, [
							el("button", {
								class: "fh-btn sm primary",
								text: critReady ? "★ 必出传说打造" : `打造 (${sandbox ? "免费" : `${furnace.matCost}${sm.materialLabel}`})`,
								onClick: () => {
									const r = forgeSpiritEquip(meta, sm.key);
									showToast(r.msg, 2800);
									render();
								},
							}),
							sandbox
								? el("button", {
										class: "fh-btn sm",
										text: "双红传说",
										onClick: () => {
											const r = forgeSpiritEquip(meta, sm.key, { forceQuality: "legend", forceDoubleRed: true });
											showToast(`沙盒直出：${r.msg}`, 2800);
											render();
										},
									})
								: null,
						]),
					]);
				})
			),
		]);

		// 清理失效的批量勾选 UID
		const liveUidSet = new Set(growth.equipBag.map(e => e.uid));
		for (const uidVal of Array.from(batchSelectedUids)) {
			if (!liveUidSet.has(uidVal) || findEquipOwner(meta, uidVal)) batchSelectedUids.delete(uidVal);
		}

		const filtered = bagSlotFilter === "all" ? growth.equipBag : growth.equipBag.filter(e => e.slot === bagSlotFilter);
		const prevCommon = previewDismantleUnused(meta, "common");
		const prevRare = previewDismantleUnused(meta, "rare");
		const prevEpic = previewDismantleUnused(meta, "epic");

		// 统计当前批量选中装备的预计返还
		let selCrit = 0;
		const selMats = { ore: 0, cloth: 0, jade: 0 };
		let selHasLegend = false;
		for (const eq of growth.equipBag) {
			if (!batchSelectedUids.has(eq.uid)) continue;
			const qm = EQUIP_QUALITY_META[eq.quality] || EQUIP_QUALITY_META.common;
			const sm = EQUIP_SLOT_MAP[eq.slot];
			selCrit += qm.dismantleCrit;
			if (sm) selMats[sm.materialKey] += qm.dismantleMat;
			if (eq.quality === "legend") selHasLegend = true;
		}
		const selMatParts = [];
		if (selMats.ore) selMatParts.push(`铁+${selMats.ore}`);
		if (selMats.cloth) selMatParts.push(`布+${selMats.cloth}`);
		if (selMats.jade) selMatParts.push(`玉+${selMats.jade}`);

		const dismantleBar = el("div", { class: "fh-side-card fh-ws-dismantle-bar", style: { marginTop: "10px" } }, [
			el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "8px" } }, [
				el("div", {}, [
					el("strong", { text: "♻ 装备分解工作台", style: { color: "#fca5a5", fontSize: "13.5px" } }),
					el("span", { class: "fh-muted", style: { marginLeft: "8px", fontSize: "11.5px" }, text: "普通+4 · 稀有+12 · 史诗+30 · 传说+65 暴击值" }),
				]),
				el("div", { class: "fh-row", style: { gap: "6px", flexWrap: "wrap" } }, [
					el("button", {
						class: `fh-btn xs ${batchDismantleMode ? "primary" : ""}`,
						text: batchDismantleMode ? "✔ 退出多选分解" : "☑ 批量勾选分解",
						onClick: () => {
							batchDismantleMode = !batchDismantleMode;
							if (!batchDismantleMode) batchSelectedUids.clear();
							render();
						},
					}),
					el("button", {
						class: "fh-btn xs danger",
						disabled: prevCommon.count === 0,
						title: prevCommon.count ? `预计暴击值 +${prevCommon.totalCrit}` : "暂无未穿戴普通装备",
						text: `一键分解普通 (${prevCommon.count})`,
						onClick: () => {
							const r = dismantleUnusedByQuality(meta, "common");
							showToast(r.msg, 2600);
							notify();
							render();
						},
					}),
					el("button", {
						class: "fh-btn xs danger",
						disabled: prevRare.count === 0,
						title: prevRare.count ? `预计暴击值 +${prevRare.totalCrit}` : "暂无未穿戴稀有及以下装备",
						text: `分解稀以下 (${prevRare.count})`,
						onClick: () => {
							const r = dismantleUnusedByQuality(meta, "rare");
							showToast(r.msg, 2600);
							notify();
							render();
						},
					}),
					el("button", {
						class: "fh-btn xs ghost",
						disabled: prevEpic.count === 0,
						title: prevEpic.count ? `包含闲置史诗装备，预计暴击值 +${prevEpic.totalCrit}` : "暂无未穿戴史诗及以下装备",
						text: `分解史诗以下 (${prevEpic.count})`,
						onClick: () => {
							if (!confirm(`确定一键分解全部 ${prevEpic.count} 件未穿戴的史诗及以下装备？（预计获得暴击值 +${prevEpic.totalCrit}）`)) return;
							const r = dismantleUnusedByQuality(meta, "epic");
							showToast(r.msg, 2600);
							notify();
							render();
						},
					}),
				]),
			]),
			batchDismantleMode
				? el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "8px", marginTop: "8px", paddingTop: "8px", borderTop: "1px dashed rgba(248,113,113,0.35)" } }, [
						el("span", {
							style: { fontSize: "12px", color: batchSelectedUids.size ? "#fecaca" : "#cbbfa8" },
							text: batchSelectedUids.size ? `已勾选 ${batchSelectedUids.size} 件：预计返还 暴击值 +${selCrit}${selMatParts.length ? ` · ${selMatParts.join(" ")}` : ""}` : "点击下方任意未穿戴装备卡片即可勾选/取消勾选（已穿戴装备自动保护）",
						}),
						el("div", { class: "fh-row", style: { gap: "6px", flexWrap: "wrap" } }, [
							el("button", {
								class: "fh-btn xs ghost",
								text: "全选当前闲置",
								onClick: () => {
									for (const eq of filtered) {
										if (!findEquipOwner(meta, eq.uid)) batchSelectedUids.add(eq.uid);
									}
									render();
								},
							}),
							el("button", {
								class: "fh-btn xs ghost",
								disabled: batchSelectedUids.size === 0,
								text: "清空勾选",
								onClick: () => {
									batchSelectedUids.clear();
									render();
								},
							}),
							el("button", {
								class: "fh-btn xs danger",
								disabled: batchSelectedUids.size === 0,
								text: `确认分解所选 (${batchSelectedUids.size})`,
								onClick: () => {
									if (selHasLegend && !confirm(`所选装备中包含传说品质装备，确定全部批量分解？`)) return;
									const r = dismantleSelectedEquips(meta, Array.from(batchSelectedUids));
									showToast(r.msg, 2800);
									batchSelectedUids.clear();
									notify();
									render();
								},
							}),
						]),
					])
				: null,
		]);

		const bagHeader = el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "8px", marginTop: "8px", marginBottom: "8px" } }, [
			el("div", { class: "fh-tabs" }, [
				...[["all", `全部(${growth.equipBag.length})`], ...EQUIP_SLOTS.map(s => [s.key, `${s.label}(${growth.equipBag.filter(e => e.slot === s.key).length})`])].map(([k, txt]) =>
					el("button", {
						class: `fh-tab sm${bagSlotFilter === k ? " active" : ""}`,
						text: txt,
						onClick: () => {
							bagSlotFilter = k;
							render();
						},
					})
				),
			]),
			el("span", { class: "fh-muted", style: { fontSize: "11.5px" }, text: `当前选中将灵：${SPIRIT_MAP[selectedId]?.shortName || ""}` }),
		]);

		const bagBody = !filtered.length
			? el("div", { class: "fh-side-card fh-muted", text: "装备仓库为空，可点击上方锻造炉打造装备。" })
			: el(
					"div",
					{ class: "fh-card-grid wide" },
					filtered.map(eq => {
						const qm = EQUIP_QUALITY_META[eq.quality];
						const sm = EQUIP_SLOT_MAP[eq.slot];
						const tpl = SPIRIT_EQUIP_MAP[eq.templateId];
						const ownerId = findEquipOwner(meta, eq.uid);
						const curSp = SPIRIT_MAP[selectedId];
						const curSt = getSpiritState(meta, selectedId);
						const canWear = canSpiritWearEquip(meta, curSp, curSt, eq.quality);
						const lockedIdx = lockMap[eq.uid] ?? -1;
						const reforgeCost = sandbox ? 0 : Math.ceil(qm.reforgeCost * (lockedIdx >= 0 && eq.affixes.length > 1 ? 1.6 : 1));
						const isBatchPicked = batchDismantleMode && !ownerId && batchSelectedUids.has(eq.uid);
						const matShort = sm?.materialLabel?.slice(0, 1) || "材";
						return renderEquipMini(eq, {
							selected: isBatchPicked,
							onClick:
								batchDismantleMode && !ownerId
									? () => {
											if (batchSelectedUids.has(eq.uid)) batchSelectedUids.delete(eq.uid);
											else batchSelectedUids.add(eq.uid);
											render();
										}
									: null,
							actions: batchDismantleMode
								? [
										ownerId
											? el("span", { class: "fh-muted", style: { fontSize: "11px" }, text: `已穿戴于 ${SPIRIT_MAP[ownerId]?.shortName || "将灵"}` })
											: el("button", {
													class: `fh-btn xs ${isBatchPicked ? "danger" : "ghost"}`,
													text: isBatchPicked ? "☑ 已选中分解" : `☐ 勾选分解 (+${qm.dismantleMat}${matShort}/+${qm.dismantleCrit}暴)`,
													onClick: e => {
														e.stopPropagation();
														if (batchSelectedUids.has(eq.uid)) batchSelectedUids.delete(eq.uid);
														else batchSelectedUids.add(eq.uid);
														render();
													},
												}),
									]
								: [
										el("button", {
											class: "fh-btn xs primary",
											disabled: !canWear.ok || ownerId === selectedId,
											title: canWear.reason || "",
											text: ownerId === selectedId ? `${curSp.shortName}已穿` : `给${curSp.shortName}穿`,
											onClick: () => {
												const r = equipItemOnSpirit(meta, selectedId, eq.uid);
												showToast(r.msg);
												notify();
												render();
											},
										}),
										qm.affixCount > 0
											? el("button", {
													class: "fh-btn xs",
													text: `洗练(${sandbox ? "免" : `${reforgeCost}${matShort}`})`,
													onClick: () => {
														const r = reforgeEquipAffixes(meta, eq.uid, { lockIndex: lockedIdx });
														showToast(r.msg);
														notify();
														render();
													},
												})
											: null,
										sandbox && qm.affixCount > 0
											? el("button", {
													class: "fh-btn xs",
													text: "洗红",
													onClick: () => {
														const r = reforgeEquipAffixes(meta, eq.uid, { lockIndex: lockedIdx, forceRed: true });
														showToast(r.msg);
														notify();
														render();
													},
												})
											: null,
										ownerId
											? el("button", {
													class: "fh-btn xs ghost",
													text: "卸下",
													onClick: () => {
														unequipSlotOnSpirit(meta, ownerId, eq.slot);
														notify();
														render();
													},
												})
											: null,
										el("button", {
											class: "fh-btn xs danger",
											text: ownerId ? `卸下并分解(+${qm.dismantleCrit}暴)` : `♻ 分解(+${qm.dismantleMat}${matShort}/+${qm.dismantleCrit}暴)`,
											onClick: () => {
												if ((ownerId || eq.quality === "legend") && !confirm(`确定${ownerId ? `从【${SPIRIT_MAP[ownerId]?.shortName || "将灵"}】卸下并` : ""}分解【${qm.label}·${tpl?.name || eq.templateId}】？（返还 ${sm?.materialLabel || "材料"} +${qm.dismantleMat}、暴击值 +${qm.dismantleCrit}）`)) {
													return;
												}
												const r = dismantleSpiritEquip(meta, eq.uid, { allowEquipped: Boolean(ownerId) });
												showToast(r.msg, 2400);
												notify();
												render();
											},
										}),
									],
						});
					})
				);

		return el("div", { class: "fh-ws-forge-scroll" }, [topCard, dismantleBar, bagHeader, bagBody]);
	}

	function render() {
		wrap.innerHTML = "";
		const sandbox = isSandboxGrowth(meta);

		// 顶部资源栏与模式开关
		const resBar = el("div", { class: "fh-ws-resbar" }, [
			...RESOURCE_META.map(rm => el("span", { class: "fh-ws-res-pill", style: { color: rm.color } }, [iconText(RES_SVG_MAP[rm.key] || "sparkle", `${rm.label} ${growth.resources[rm.key] || 0}`, { size: 13, color: rm.color })])),
			!sandbox
				? el(
						"button",
						{
							class: "fh-btn xs",
							style: { marginLeft: "auto" },
							disabled: (growth.resources.lingyun || 0) < PICK_TOKEN_LINGYUN_COST,
							onClick: () => {
								const r = exchangePickToken(meta);
								showToast(r.msg);
								notify();
								render();
							},
						},
						[iconText("token", `兑点将令(${PICK_TOKEN_LINGYUN_COST}灵韵)`, { size: 12, color: "#fbbf24" })]
					)
				: null,
		]);

		const ctrlBar = el("div", { class: "fh-row-between fh-ws-ctrlbar", style: { flexWrap: "wrap", gap: "8px", marginBottom: "10px" } }, [
			el("div", { class: "fh-tabs" }, [
				el(
					"button",
					{
						class: `fh-tab${activeTab === "train" ? " active" : ""}`,
						onClick: () => {
							activeTab = "train";
							render();
						},
					},
					[iconText("spirit", "将灵培养 (57)", { size: 13 })]
				),
				el(
					"button",
					{
						class: `fh-tab${activeTab === "attr" ? " active" : ""}`,
						onClick: () => {
							activeTab = "attr";
							render();
						},
					},
					[iconText("radar", "五维加点", { size: 13 })]
				),
				el(
					"button",
					{
						class: `fh-tab${activeTab === "forge" ? " active" : ""}`,
						onClick: () => {
							activeTab = "forge";
							render();
						},
					},
					[iconText("anvil", `锻造与分解 (${growth.equipBag.length})`, { size: 13 })]
				),
			]),
			el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px" } }, [
				el("button", {
					class: `fh-btn sm ${growth.enableGrowthInBattle ? "" : "danger"}`,
					text: growth.enableGrowthInBattle ? "✔ 局内生效属性/装备" : "○ 纯净模式（已关属性/装备）",
					onClick: () => {
						growth.enableGrowthInBattle = !growth.enableGrowthInBattle;
						saveMeta(meta);
						notify();
						render();
					},
				}),
				el("button", {
					class: `fh-btn sm ${sandbox ? "primary" : "ghost"}`,
					text: sandbox ? "⚡ 沙盒自由养成:开" : "沙盒自由养成:关",
					onClick: () => {
						growth.sandboxMode = !growth.sandboxMode;
						saveMeta(meta);
						showToast(growth.sandboxMode ? "已开启沙盒自由养成：全部升级/升阶/转生/锻造/洗练免材料且无穿戴门槛！" : "已切回正常单机养成模式");
						notify();
						render();
					},
				}),
				sandbox
					? el("button", {
							class: "fh-btn sm",
							text: "全57灵一键满配",
							onClick: () => {
								const r = maxOutAllSpiritsInSandbox(meta);
								showToast(r.msg, 2800);
								notify();
								render();
							},
						})
					: null,
			]),
		]);

		wrap.appendChild(resBar);
		wrap.appendChild(ctrlBar);

		wrap.classList.toggle("is-forge", activeTab === "forge");
		if (activeTab === "forge") {
			wrap.appendChild(renderForgeView());
		} else {
			wrap.appendChild(el("div", { class: "fh-ws-split" }, [renderSpiritSidebar(), activeTab === "train" ? renderTrainDetail() : renderAttrDetail()]));
		}
	}

	render();
	openModal({
		title: iconText("spirit", "将灵家园 · 养成与锻造室", { size: 18, color: "#fbbf24" }),
		sceneBg: resolveFirstArtUrl(SCENE_ART.workshop),
		extraClass: "fh-modal-workshop",
		body: wrap,
	});
}
