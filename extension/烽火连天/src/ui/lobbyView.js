// 模式大厅、开局 3 步向导（难度 / 57 将灵筛选 / 8选1初始主将 / 初始私人牌堆）与通关/失败结算页
import { game } from "noname";
import { DIFFICULTIES, DIFFICULTY_ORDER } from "../constants.js";
import { STARTER_DECKS } from "../data/decks.js";
import { REALM_MAP } from "../data/realms.js";
import { GRADE_ORDER, SPIRIT_GRADE_META, SPIRIT_MAP, SPIRIT_QUALITY_MAP, SPIRIT_QUALITY_TIERS, SPIRITS } from "../data/spirits.js";
import { getCharInfo, getEligibleGeneralPool, getSetStatus, sampleUnique } from "../core/helpers.js";
import { createNewRun } from "../core/runState.js";
import { buildSpiritSnapshot, calcAdaptiveEnemyBonus, consumePickToken, ensureGrowth, getDefaultSelectedSpiritId, getFavoriteSpiritIds, getPickTokenCount, getSpentAttrPoints, getSpiritSkillProb, getSpiritStageBadge, getSpiritState, isAdaptiveGrowthScaleEnabled, isSandboxGrowth, RESOURCE_META, setLastSelectedSpirit, sortSpiritsByGrowth, toggleSpiritFavorite } from "../core/spiritGrowth.js";
import { clearRun, getExtConfig, loadMeta, loadRun, saveMeta } from "../core/storage.js";
import { resolveFirstArtUrl, SCENE_ART } from "./art.js";
import { el, leaveFenghuoViewportMode, openGeneralPickerModal, renderAvatar, renderGeneralChip, showToast } from "./components.js";
import { iconText } from "./icons.js";
import { openCodexModal } from "./panelViews.js";
import { openSpiritWorkshopModal } from "./spiritWorkshopView.js";

export function renderLobbyView(root, { onStartRun, onResumeRun }) {
	const unlockAll = getExtConfig("unlock_all_diff", true);

	let view = "home"; // "home" | "setup"
	let selectedDiff = "easy";
	let selectedSpirit = getDefaultSelectedSpiritId(loadMeta());
	let spiritPickerExpanded = false; // 入口将灵列表默认折叠，避免全量 57 灵撑满首屏
	let spiritGradeFilter = "ALL"; // "ALL" | "FAV" | "S" | "A" | "B" | "C" | "D" | "E"
	let spiritSearch = "";
	let candidateGenerals = sampleUnique(getEligibleGeneralPool({ isInitial: true }), 8);
	let selectedGeneral = candidateGenerals[0] || "caocao";
	let customPickedGeneral = null; // 使用【点将令】指定的武将（启程入梦时才真正扣令）
	let selectedDeck = "balanced";
	let rerollsLeft = 1;

	function draw() {
		const meta = loadMeta();
		const growth = ensureGrowth(meta);
		const saved = loadRun();
		const isDiffUnlocked = id => {
			if (unlockAll || id === "easy") return true;
			if (id === "normal") return (meta.wins?.easy || 0) >= 1;
			if (id === "hard") return (meta.wins?.normal || 0) >= 1;
			return true;
		};

		root.innerHTML = "";
		const lobbyBgUrl = resolveFirstArtUrl(SCENE_ART.lobby);
		if (lobbyBgUrl) {
			root.appendChild(el("div", { class: "fh-root-bg" }, [el("img", { src: lobbyBgUrl, alt: "", onError: e => e.currentTarget.parentElement?.remove() })]));
		}
		const topbar = el("div", { class: "fh-topbar" }, [
			el("div", { class: "fh-row" }, [el("strong", { style: { color: "#f7d58b", fontSize: "15px", letterSpacing: "2px" } }, [iconText("flame", "烽火连天 · 瀑雪狂风", { size: 17, color: "#fb923c" })])]),
			el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px" } }, [
				el(
					"button",
					{
						class: "fh-btn sm primary",
						onClick: () =>
							openSpiritWorkshopModal({
								initialSpiritId: selectedSpirit !== "none" ? selectedSpirit : "caoying",
								onChanged: sid => {
									if (sid && view === "setup") selectedSpirit = sid;
									draw();
								},
							}),
					},
					[iconText("spirit", "将灵养成与锻造", { size: 14, color: "#1c1306" })]
				),
				el("button", { class: "fh-btn sm", onClick: () => openCodexModal() }, [iconText("book", `图鉴 (${meta.unlocked.length})`, { size: 13, color: "#fde68a" })]),
				el("button", {
					class: "fh-btn sm ghost",
					text: "切换模式",
					onClick: () => {
						leaveFenghuoViewportMode();
						game.saveConfig("mode", "identity");
						game.reload();
					},
				}),
			]),
		]);

		const body = el("div", { class: "fh-lobby" });

		if (view === "home") {
			const heroBg = resolveFirstArtUrl(SCENE_ART.lobby);
			body.appendChild(
				el("div", { class: `fh-hero${heroBg ? " has-bg" : ""}` }, [
					heroBg ? el("img", { class: "fh-hero-img", src: heroBg, alt: "", onError: e => e.currentTarget.remove() }) : null,
					el("div", { class: "fh-hero-inner" }, [
						el("div", { class: "fh-hero-eyebrow", text: "一将成名 · 瀑雪狂风" }),
						el("h1", { text: "烽 火 连 天" }),
						el("p", {
							text: "陈寿整理《三国志》手稿时闻香入梦，踏入二十四重主题幻境，率将灵与副将闯关破阵。",
						}),
					]),
				])
			);

			if (saved && saved.phase !== "victory" && saved.phase !== "defeat") {
				const d = DIFFICULTIES[saved.difficulty] || DIFFICULTIES.easy;
				const r = REALM_MAP[saved.currentRealmId];
				body.appendChild(
					el("div", { class: "fh-section", style: { borderColor: "#fbbf24", background: "rgba(251,191,36,0.08)" } }, [
						el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "12px" } }, [
							el("div", {}, [
								el("strong", { text: `发现进行中的冒险存档 · ${d.name} 第 ${saved.floor}/${saved.maxFloors} 层【${r?.name || ""}】`, style: { color: "#fde68a", fontSize: "15px" } }),
								el("div", {
									class: "fh-muted",
									style: { marginTop: "4px" },
									text: `主将：${getCharInfo(saved.selectedGeneral).name}（共${saved.generals.length}将） · 体力 ${saved.hp}/${saved.maxHp} · 碎银 ${saved.silver} · 牌堆 ${saved.deck.length} 张 · 被动 ${saved.passives.length} 件`,
								}),
							]),
							el("div", { class: "fh-row" }, [
								el("button", { class: "fh-btn primary", text: "继续冒险", onClick: () => onResumeRun(saved) }),
								el("button", {
									class: "fh-btn danger sm",
									text: "放弃存档",
									onClick: () => {
										if (confirm("确定放弃当前进行中的冒险存档？")) {
											clearRun();
											draw();
										}
									},
								}),
							]),
						]),
					])
				);
			}

			body.appendChild(
				el("div", { class: "fh-section" }, [
					el("h2", {}, [el("span", { text: "选择挑战难度" })]),
					el(
						"div",
						{ class: "fh-card-grid wide" },
						DIFFICULTY_ORDER.map(id => {
							const d = DIFFICULTIES[id];
							const unlocked = isDiffUnlocked(id);
							const sel = selectedDiff === id;
							const diffArt = resolveFirstArtUrl(id === "hard" ? SCENE_ART.diffHard : id === "normal" ? SCENE_ART.diffNormal : SCENE_ART.diffEasy);
							const bossOrderMode = getExtConfig("boss_turn_order", "hard");
							const bossActsFirst = bossOrderMode === "all" || (bossOrderMode === "normal_hard" && (id === "normal" || id === "hard")) || d.bossFirst;
							const diffDesc = bossActsFirst && !d.bossFirst ? d.desc.replace("我方先手", "首领战敌方先手") : d.desc;
							return el(
								"div",
								{
									class: `fh-pick-card fh-diff-card diff-${id}${diffArt ? " has-bg" : ""}${sel ? " selected" : ""}${!unlocked ? " locked" : ""}`,
									onClick: () => {
										if (!unlocked) {
											showToast("请先通关上一难度（或在扩展设置中开启全难度解锁）");
											return;
										}
										selectedDiff = id;
										draw();
									},
								},
								[
									diffArt ? el("img", { class: "fh-card-bg-img", src: diffArt, alt: "", onError: e => e.currentTarget.remove() }) : null,
									el("div", { class: "fh-card-fg" }, [
										el("div", { class: "fh-row-between" }, [el("strong", { text: `${d.name}（${d.alias}）`, style: { fontSize: "16px", color: id === "hard" ? "#fca5a5" : id === "normal" ? "#7dd3fc" : "#86efac" } }), el("span", { class: "fh-tag", text: `${d.floors} 层地图`, style: { color: "#fde68a" } })]),
										el("div", { style: { fontSize: "12px", color: "#ede2cc", lineHeight: "1.6", marginTop: "6px" }, text: diffDesc }),
										el("div", { class: "fh-row-between", style: { marginTop: "8px" } }, [
											el("span", {
												class: "fh-muted",
												text: bossActsFirst ? "⚠ 首领先手（我方中间顺位）" : "我方先手",
											}),
											el("span", { class: "fh-muted", text: unlocked ? `已通关 ${meta.wins[id] || 0} 次` : "未解锁" }),
										]),
									]),
								]
							);
						})
					),
					el("div", { style: { marginTop: "16px", display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "12px" } }, [
						el("button", {
							class: "fh-btn primary",
							style: { padding: "10px 32px", fontSize: "15px" },
							text: `开启【${DIFFICULTIES[selectedDiff].name}】新冒险 →`,
							onClick: () => {
								if (saved && saved.phase !== "victory" && saved.phase !== "defeat") {
									if (!confirm("开启新冒险将覆盖当前存档，确定继续？")) return;
								}
								candidateGenerals = sampleUnique(getEligibleGeneralPool({ isInitial: true }), 8);
								selectedGeneral = candidateGenerals[0] || "caocao";
								rerollsLeft = 1;
								spiritPickerExpanded = false;
								selectedSpirit = getDefaultSelectedSpiritId(loadMeta());
								view = "setup";
								draw();
							},
						}),
						el(
							"button",
							{
								class: "fh-btn",
								style: { padding: "10px 22px", fontSize: "14px" },
								onClick: () => openSpiritWorkshopModal({ onChanged: () => draw() }),
							},
							[iconText("spirit", `将灵家园（装备 ${growth.equipBag.length} · 灵韵 ${growth.resources.lingyun} · 点将令 ${getPickTokenCount(meta)}）`, { size: 15, color: "#fbbf24" })]
						),
					]),
				])
			);
		} else {
			// 开局向导：过滤并按「收藏置顶 + 等级降序」排序 57 将灵 + 无将灵
			const favoriteIds = getFavoriteSpiritIds(meta);
			const favoriteSet = new Set(favoriteIds);
			const favoriteSpirits = sortSpiritsByGrowth(
				meta,
				favoriteIds.map(id => SPIRIT_MAP[id]).filter(Boolean),
				{ favoritesFirst: true, keepNoneLast: true }
			);

			const selectedSp = SPIRIT_MAP[selectedSpirit] || SPIRITS.find(s => s.id === "caoying") || SPIRITS[0];
			const selectedIsNone = !selectedSp || selectedSp.id === "none";
			const selectedSt = selectedIsNone ? null : getSpiritState(meta, selectedSp.id);
			const selectedGm = SPIRIT_GRADE_META[selectedSp?.grade] || SPIRIT_GRADE_META.C;
			const selectedQm = selectedSt ? SPIRIT_QUALITY_MAP[selectedSt.quality] || SPIRIT_QUALITY_TIERS[0] : null;
			const selectedEqCnt = selectedSt ? Object.values(selectedSt.equipUids || {}).filter(Boolean).length : 0;
			const selectedAttrCnt = selectedSt ? getSpentAttrPoints(selectedSt) : 0;
			const selectedP1 = selectedSt ? getSpiritSkillProb(selectedSp, "sk1", selectedSt) : 0;
			const selectedFav = !selectedIsNone && favoriteSet.has(selectedSp.id);

			const filteredSpirits = sortSpiritsByGrowth(
				meta,
				SPIRITS.filter(sp => {
					if (spiritGradeFilter === "FAV") {
						if (sp.id === "none" || !favoriteSet.has(sp.id)) return false;
					} else if (sp.id === "none") {
						if (spiritGradeFilter !== "ALL" && spiritGradeFilter !== "C") return false;
					} else if (spiritGradeFilter !== "ALL" && sp.grade !== spiritGradeFilter) {
						return false;
					}
					if (spiritSearch.trim()) {
						const q = spiritSearch.trim().toLowerCase();
						return (
							sp.name.toLowerCase().includes(q) ||
							(sp.shortName || "").toLowerCase().includes(q) ||
							(sp.sk1Name || "").toLowerCase().includes(q) ||
							(sp.sk2Name || "").toLowerCase().includes(q)
						);
					}
					return true;
				}),
				{ favoritesFirst: true, keepNoneLast: true }
			);

			const searchEl = el("input", {
				class: "fh-input",
				style: { maxWidth: "200px" },
				type: "text",
				placeholder: "搜索将灵或技能名...",
				value: spiritSearch,
				onInput: e => {
					spiritSearch = e.target.value;
					draw();
					const inp = body.querySelector(".fh-input");
					if (inp) {
						inp.focus();
						inp.setSelectionRange(spiritSearch.length, spiritSearch.length);
					}
				},
			});

			const summaryBar = el(
				"div",
				{
					class: "fh-spirit-summary",
					style: selectedQm ? { borderColor: selectedQm.border } : undefined,
					onClick: () => {
						spiritPickerExpanded = !spiritPickerExpanded;
						draw();
					},
				},
				[
					el("div", { class: "fh-row", style: { flex: "1", minWidth: "0", gap: "10px" } }, [
						renderAvatar(selectedSp.avatar, selectedSp.shortName || selectedSp.name.replace("灵·", ""), false, { spiritId: selectedSp.id, borderColor: selectedQm?.color }),
						el("div", { style: { minWidth: "0", flex: "1" } }, [
							el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px", alignItems: "center" } }, [
								el("strong", { text: selectedSp.name, style: { fontSize: "14px", color: "#fde68a" } }),
								el("span", { class: "fh-tag xs", text: selectedIsNone ? "C·纯净" : getSpiritStageBadge(selectedSp, selectedSt), style: { color: selectedGm.color, borderColor: selectedGm.border } }),
								!selectedIsNone
									? el("span", {
											class: `fh-tag xs fh-spirit-lv-badge${selectedSt.level > 1 ? " is-raised" : ""}`,
											text: `Lv.${selectedSt.level}/${selectedSp.maxLevel}`,
										})
									: null,
								selectedQm ? el("span", { class: "fh-tag xs", text: selectedQm.label, style: { color: selectedQm.color, borderColor: selectedQm.border } }) : null,
								!selectedIsNone && (selectedEqCnt > 0 || selectedAttrCnt > 0)
									? el("span", { class: "fh-tag xs", text: `加点${selectedAttrCnt} · 装${selectedEqCnt}/3`, style: { color: "#86efac", borderColor: "rgba(134,239,172,0.4)" } })
									: null,
							]),
							el("div", {
								class: "fh-muted fh-clamp-1",
								style: { fontSize: "11.5px", marginTop: "3px" },
								text: selectedIsNone
									? `${selectedSp.desc}（开局 +40 碎银）`
									: `技1「${selectedSp.sk1Name}」${selectedP1}%${selectedSp.sk2 ? (selectedSt.stage >= 1 ? ` · 已解「${selectedSp.sk2Name}」` : ` · 锁「${selectedSp.sk2Name}」`) : ""} — ${selectedSp.sk1?.tiers?.[selectedSt.quality] || selectedSp.desc}`,
							}),
						]),
					]),
					el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px", flexShrink: "0" } }, [
						!selectedIsNone
							? el("button", {
									class: `fh-btn sm fh-fav-btn${selectedFav ? " is-fav" : ""}`,
									title: selectedFav ? "取消收藏当前将灵" : "收藏当前将灵以便快速切换与置顶",
									text: selectedFav ? "★ 已收藏" : "☆ 收藏",
									onClick: e => {
										e.stopPropagation();
										const res = toggleSpiritFavorite(meta, selectedSp.id);
										if (res.msg) showToast(res.msg);
										draw();
									},
								})
							: null,
						el("button", {
							class: `fh-btn sm ${spiritPickerExpanded ? "ghost" : "primary"}`,
							text: spiritPickerExpanded ? "▴ 收起列表" : "▾ 展开更换 (57灵)",
							onClick: e => {
								e.stopPropagation();
								spiritPickerExpanded = !spiritPickerExpanded;
								draw();
							},
						}),
					]),
				]
			);

			const favQuickBar = favoriteSpirits.length
				? el("div", { class: "fh-spirit-fav-bar" }, [
						el("span", { class: "fh-spirit-fav-label", text: `★ 收藏(${favoriteSpirits.length})` }),
						...favoriteSpirits.map(sp => {
							const st = getSpiritState(meta, sp.id);
							const qm = SPIRIT_QUALITY_MAP[st.quality] || SPIRIT_QUALITY_TIERS[0];
							const isSel = selectedSpirit === sp.id;
							return el(
								"button",
								{
									class: `fh-spirit-fav-chip${isSel ? " selected" : ""}`,
									style: !isSel ? { borderColor: qm.border } : undefined,
									title: `${sp.name} Lv.${st.level} ${qm.label} · ${getSpiritStageBadge(sp, st)}`,
									onClick: () => {
										selectedSpirit = sp.id;
										setLastSelectedSpirit(meta, sp.id);
										draw();
									},
								},
								[
									el("span", { text: "★", style: { color: "#fbbf24" } }),
									el("span", { text: sp.shortName || sp.name.replace("灵·", "") }),
									el("span", { class: "fh-spirit-fav-lv", text: `Lv.${st.level}` }),
								]
							);
						}),
					])
				: null;

			const expandedPanel = spiritPickerExpanded
				? el("div", { class: "fh-spirit-picker-body" }, [
						el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "8px", marginBottom: "10px" } }, [
							el(
								"div",
								{ class: "fh-tabs" },
								["ALL", "FAV", ...GRADE_ORDER].map(g => {
									const cnt = g === "ALL" ? 57 : g === "FAV" ? favoriteSpirits.length : SPIRITS.filter(s => s.id !== "none" && s.grade === g).length;
									const gm = SPIRIT_GRADE_META[g];
									return el("button", {
										class: `fh-tab sm${spiritGradeFilter === g ? " active" : ""}`,
										style: spiritGradeFilter === g ? undefined : { color: g === "FAV" ? "#fbbf24" : gm?.color },
										text: g === "ALL" ? `全部(${cnt})` : g === "FAV" ? `★ 收藏(${cnt})` : `${g}(${cnt})`,
										onClick: () => {
											spiritGradeFilter = g;
											draw();
										},
									});
								})
							),
							el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "8px", alignItems: "center" } }, [searchEl]),
						]),
						filteredSpirits.length
							? el(
									"div",
									{ class: "fh-card-grid fh-spirit-pick-scroll" },
									filteredSpirits.map(sp => {
										const isNone = sp.id === "none";
										const st = isNone ? null : getSpiritState(meta, sp.id);
										const gm = SPIRIT_GRADE_META[sp.grade] || SPIRIT_GRADE_META.C;
										const qm = st ? SPIRIT_QUALITY_MAP[st.quality] || SPIRIT_QUALITY_TIERS[0] : null;
										const eqCnt = st ? Object.values(st.equipUids || {}).filter(Boolean).length : 0;
										const attrCnt = st ? getSpentAttrPoints(st) : 0;
										const p1 = st ? getSpiritSkillProb(sp, "sk1", st) : 0;
										const fav = !isNone && favoriteSet.has(sp.id);
										return el(
											"div",
											{
												class: `fh-pick-card${selectedSpirit === sp.id ? " selected" : ""}${fav ? " is-favorited" : ""}`,
												style: qm && selectedSpirit !== sp.id ? { borderColor: fav ? "rgba(251,191,36,0.58)" : qm.border } : undefined,
												onClick: () => {
													selectedSpirit = sp.id;
													setLastSelectedSpirit(meta, sp.id);
													draw();
												},
											},
											[
												el("div", { class: "fh-row" }, [
													renderAvatar(sp.avatar, sp.shortName || sp.name.replace("灵·", ""), false, { spiritId: sp.id, borderColor: qm?.color }),
													el("div", { style: { minWidth: "0", flex: "1" } }, [
														el("div", { class: "fh-row-between", style: { gap: "4px" } }, [
															el("strong", { text: sp.name, style: { fontSize: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }),
															el("div", { class: "fh-row", style: { gap: "4px", flexShrink: "0" } }, [
																el("span", { class: "fh-tag xs", text: isNone ? "C·纯净" : getSpiritStageBadge(sp, st), style: { color: gm.color, borderColor: gm.border } }),
																!isNone
																	? el("button", {
																			class: `fh-fav-star-btn${fav ? " active" : ""}`,
																			title: fav ? "取消收藏" : "收藏此将灵（置顶显示）",
																			text: fav ? "★" : "☆",
																			onClick: e => {
																				e.stopPropagation();
																				const res = toggleSpiritFavorite(meta, sp.id);
																				if (res.msg) showToast(res.msg);
																				draw();
																			},
																		})
																	: null,
															]),
														]),
														el("div", { class: "fh-row", style: { gap: "4px", flexWrap: "wrap", marginTop: "2px", alignItems: "center" } }, [
															!isNone
																? el("span", {
																		class: `fh-spirit-lv-inline${st.level > 1 ? " is-raised" : ""}`,
																		text: `Lv.${st.level}`,
																	})
																: null,
															el("span", {
																class: "fh-muted",
																style: { fontSize: "10.5px" },
																text: isNone ? "开局+40碎银" : `${qm.label} · 技1:${p1}%${sp.sk2 ? (st.stage >= 1 ? ` · 已解「${sp.sk2Name}」` : ` · 锁「${sp.sk2Name}」`) : ""}`,
															}),
														]),
													]),
												]),
												el("div", { class: "fh-clamp-2", style: { fontSize: "11px", color: "#dfd3bc", lineHeight: "1.4" }, text: isNone ? sp.desc : `${sp.sk1Name}：${sp.sk1?.tiers?.[st.quality] || sp.desc}` }),
												!isNone && (eqCnt > 0 || attrCnt > 0) ? el("div", { style: { fontSize: "10.5px", color: "#86efac" }, text: `已加点 ${attrCnt} · 已穿装备 ${eqCnt}/3` }) : null,
											]
										);
									})
								)
							: el("div", {
									class: "fh-muted",
									style: { padding: "18px 8px", textAlign: "center" },
									text: spiritGradeFilter === "FAV" ? "暂未收藏任何将灵，切到「全部」后点击卡片右上角的 ☆ 即可收藏。" : "未找到匹配的将灵，请尝试更换筛选或搜索词。",
								}),
					])
				: null;

			body.appendChild(
				el("div", { class: "fh-section" }, [
					el("h2", {}, [
						el("span", { text: `① 选择出战将灵（难度：${DIFFICULTIES[selectedDiff].name}）` }),
						el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px" } }, [
							el("button", {
								class: `fh-btn sm ${growth.enableGrowthInBattle ? "" : "danger"}`,
								text: growth.enableGrowthInBattle ? "✔ 属性/装备生效" : "○ 纯净挑战",
								onClick: () => {
									growth.enableGrowthInBattle = !growth.enableGrowthInBattle;
									saveMeta(meta);
									draw();
								},
							}),
							(() => {
								const adaptiveOn = isAdaptiveGrowthScaleEnabled(meta);
								const extAdaptive = getExtConfig("adaptive_growth_scale", true);
								const previewSnap = buildSpiritSnapshot(meta, selectedSpirit);
								const previewBonus = calcAdaptiveEnemyBonus({ difficulty: selectedDiff }, previewSnap, { isBoss: true, floorIdx: 0, meta });
								return el("button", {
									class: `fh-btn sm ${adaptiveOn ? "" : "ghost"}`,
									title: !extAdaptive ? "已在扩展设置中全局关闭「将灵威压」" : previewBonus.active ? `当前将灵战力分 ${previewBonus.score}：1层首领 +${previewBonus.hpBonusPct}%血/+${previewBonus.extraArmor}甲/+${previewBonus.extraStartDraw}牌，结算灵韵与材料 +${previewBonus.rewardBonusPct}%` : "根据出战将灵养成与装备强度动态补偿敌方数值，并提高战后灵韵与材料结算奖励",
									text: adaptiveOn ? `⚖ 动态威压:开${previewBonus.rewardBonusPct > 0 ? `(+${previewBonus.rewardBonusPct}%奖)` : ""}` : "○ 动态威压:关",
									onClick: () => {
										if (!extAdaptive) {
											showToast("请先在扩展设置中启用「将灵威压（动态难度平衡）」");
											return;
										}
										growth.adaptiveScale = !(growth.adaptiveScale !== false);
										saveMeta(meta);
										draw();
										showToast(growth.adaptiveScale ? "已开启将灵威压：敌方随装备动态补强，结算资源同步加成" : "已关闭将灵威压：敌方仅按固定难度曲线出兵");
									},
								});
							})(),
							el("button", {
								class: "fh-btn sm primary",
								text: "培养/换装",
								onClick: () =>
									openSpiritWorkshopModal({
										initialSpiritId: selectedSpirit !== "none" ? selectedSpirit : "caoying",
										onChanged: sid => {
											if (sid) {
												selectedSpirit = sid;
												setLastSelectedSpirit(loadMeta(), sid);
											}
											draw();
										},
									}),
							}),
							el("button", {
								class: "fh-btn sm ghost",
								text: "← 返回大厅",
								onClick: () => {
									view = "home";
									draw();
								},
							}),
						]),
					]),
					summaryBar,
					favQuickBar,
					expandedPanel,
				])
			);

			const sandboxOn = isSandboxGrowth(meta);
			const pickTokens = getPickTokenCount(meta);
			const usingCustomPick = !!customPickedGeneral && selectedGeneral === customPickedGeneral && !candidateGenerals.includes(customPickedGeneral);
			const displayCandidates = usingCustomPick || (customPickedGeneral && !candidateGenerals.includes(customPickedGeneral)) ? [customPickedGeneral, ...candidateGenerals] : candidateGenerals;

			body.appendChild(
				el("div", { class: "fh-section" }, [
					el("h2", {}, [
						el("span", { text: "② 选择初始主将" }),
						el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px" } }, [
							el(
								"button",
								{
									class: `fh-btn sm ${sandboxOn || pickTokens > 0 ? "primary" : "ghost"}`,
									title: sandboxOn ? "沙盒模式下点将免消耗" : "消耗 1 枚【点将令】自定义指定初始主将（点击启程时扣除；击杀首领/通关/宝物商人/400灵韵兑换可获得）",
									onClick: () => {
										if (!sandboxOn && pickTokens <= 0) {
											showToast("【点将令】不足！可在「将灵家园」用 400 灵韵兑换，或在局内击杀首领/宝物商人获取。", 2800);
											return;
										}
										openGeneralPickerModal({
											title: iconText("token", "开局点将台 · 指定初始主将", { size: 16, color: "#fbbf24" }),
											subtitle: sandboxOn ? "沙盒自由养成已开启：本次点将免消耗。" : `当前持有【点将令】${pickTokens} 枚 · 选定后仅在点击「启程入梦」时扣除 1 枚，反悔可切回随机候选。`,
											isInitial: true,
											selectedId: customPickedGeneral || selectedGeneral,
											confirmLabel: sandboxOn ? "免费点选" : "点选(启程扣1令)",
											onPick: gid => {
												customPickedGeneral = gid;
												selectedGeneral = gid;
												showToast(candidateGenerals.includes(gid) ? `【${getCharInfo(gid).name}】已在随机候选中，无需消耗点将令！` : sandboxOn ? `已点选【${getCharInfo(gid).name}】（沙盒免消耗）` : `已暂选【${getCharInfo(gid).name}】，启程时将消耗 1 枚【点将令】`);
												draw();
											},
										});
									},
								},
								[iconText("token", sandboxOn ? "自由点将（沙盒）" : `点将（余 ${pickTokens} 令）`, { size: 14, color: sandboxOn || pickTokens > 0 ? "#1c1306" : "#d4aa60" })]
							),
							el("button", {
								class: "fh-btn sm",
								text: `重随候选 (${rerollsLeft})`,
								disabled: rerollsLeft <= 0,
								onClick: () => {
									rerollsLeft--;
									candidateGenerals = sampleUnique(getEligibleGeneralPool({ isInitial: true }), 8);
									if (!customPickedGeneral) selectedGeneral = candidateGenerals[0] || "caocao";
									draw();
								},
							}),
						]),
					]),
					el(
						"div",
						{ class: "fh-card-grid" },
						displayCandidates.map(gid => {
							const isCustomChip = customPickedGeneral === gid && !candidateGenerals.includes(gid);
							return renderGeneralChip(gid, {
								selected: selectedGeneral === gid,
								extra: isCustomChip ? el("span", { class: "fh-tag xs", text: sandboxOn ? "🎯 沙盒点将" : "🎯 点将·启程扣1令", style: { color: "#facc15", alignSelf: "flex-start", marginTop: "4px" } }) : null,
								onClick: () => {
									selectedGeneral = gid;
									draw();
								},
							});
						})
					),
				])
			);

			body.appendChild(
				el("div", { class: "fh-section" }, [
					el("h2", { text: "③ 选择初始私人牌堆" }),
					el(
						"div",
						{ class: "fh-card-grid wide" },
						STARTER_DECKS.map(dk =>
							el(
								"div",
								{
									class: `fh-pick-card${selectedDeck === dk.id ? " selected" : ""}`,
									onClick: () => {
										selectedDeck = dk.id;
										draw();
									},
								},
								[el("div", { class: "fh-row-between" }, [el("strong", { text: dk.name, style: { color: "#f7d58b" } }), el("span", { class: "fh-tag", text: dk.tag, style: { color: "#86efac" } })]), el("div", { class: "fh-muted", style: { lineHeight: "1.5" }, text: dk.desc })]
							)
						)
					),
					el("div", { style: { marginTop: "18px", display: "flex", justifyContent: "center" } }, [
						el("button", {
							class: "fh-btn primary",
							style: { padding: "11px 40px", fontSize: "15px" },
							text: usingCustomPick && !sandboxOn ? "🔥 启程入梦（消耗 1 枚点将令）" : "🔥 启程入梦，踏入第 1 层！",
							onClick: () => {
								if (usingCustomPick) {
									const latestMeta = loadMeta();
									const used = consumePickToken(latestMeta, 1);
									if (!used.ok) {
										showToast(used.msg, 2800);
										draw();
										return;
									}
									if (!used.free) {
										showToast(`已消耗 1 枚【点将令】点选【${getCharInfo(selectedGeneral).name}】（余 ${used.left} 枚）`);
									}
								}
								setLastSelectedSpirit(loadMeta(), selectedSpirit);
								const run = createNewRun({
									difficulty: selectedDiff,
									spiritId: selectedSpirit,
									generalId: selectedGeneral,
									deckId: selectedDeck,
								});
								onStartRun(run);
							},
						}),
					]),
				])
			);
		}

		root.appendChild(topbar);
		root.appendChild(body);
	}

	draw();
}

/** 渲染单局通关 / 失败总结页面（含将灵养成资源结算奖励） */
export function renderRunEndView(root, run, onBackToLobby) {
	const victory = run.phase === "victory";
	const d = DIFFICULTIES[run.difficulty] || DIFFICULTIES.easy;
	const activeSets = getSetStatus(run).filter(s => s.activeTiers.length > 0);
	root.innerHTML = "";

	const rows = [
		["挑战难度", `${d.name}（${d.floors} 层）`],
		["到达层数", `第 ${run.floor} / ${run.maxFloors} 层`],
		["剩余将灵体力", `${run.hp} / ${run.maxHp}（败场 ${run.losses || 0}）`],
		["结余碎银", `${run.silver}（累计消费 ${run.stats.silverSpent}）`],
		["仁义 / 残暴值", `仁义 ${run.renyi} / 残暴 ${run.canbao}`],
		["主将数量", `${run.generals.length} 名`],
		["私人牌堆", `${run.deck.length} 张`],
		["收集主被动道具", `${run.collectedItems.length} 件`],
		["激活套装", activeSets.length ? activeSets.map(s => s.name).join("、") : "无"],
		["胜场 / 击败首领", `${run.stats.battlesWon} / ${run.stats.bossesDefeated}`],
		["破坏路障 / 遭遇事件", `${run.stats.roadblocks} / ${run.stats.events}`],
		["途经境域", (run.visitedRealms || []).map(id => REALM_MAP[id]?.name || id).join(" → ")],
	];

	const gr = run.growthRewards || null;
	if (gr?.adaptiveBonusPct > 0) {
		rows.push(["将灵威压奖励加成", `灵韵与锻造材料 +${gr.adaptiveBonusPct}%`]);
	}
	const rewardBadges = gr
		? RESOURCE_META.filter(rm => (gr[rm.key] || 0) > 0).map(rm =>
				el("span", {
					class: "fh-ws-res-pill",
					style: { color: rm.color, fontSize: "13px", padding: "5px 12px" },
					text: `${rm.icon} ${rm.label} +${gr[rm.key]}`,
				})
			)
		: [];

	root.appendChild(
		el("div", { class: "fh-lobby", style: { justifyContent: "center" } }, [
			el("div", { class: "fh-hero" }, [el("h1", { text: victory ? "凯 旋 通 关" : "梦 醒 烽 火" }), el("p", { text: victory ? `恭喜平定【${d.name}】难度全部 ${d.floors} 重幻境！图鉴、成就与将灵养成材料已自动发放。` : "将灵体力耗尽，本局主副将、宝物与私人牌堆已消散，但图鉴、成就与将灵养成奖励已保留。" })]),
			rewardBadges.length ? el("div", { class: "fh-section", style: { borderColor: "#fbbf24", background: "rgba(251,191,36,0.08)" } }, [el("h2", { text: "🎁 本局将灵养成奖励（已自动入库）" }), el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "8px" } }, rewardBadges)]) : null,
			el("div", { class: "fh-section" }, [
				el("h2", { text: "本局战报总览" }),
				el(
					"div",
					{ class: "fh-card-grid wide" },
					rows.map(([k, v]) => el("div", { class: "fh-side-card fh-row-between" }, [el("span", { class: "fh-muted", text: k }), el("strong", { text: v, style: { color: "#fde68a", textAlign: "right" } })]))
				),
				el("div", { style: { marginTop: "18px", display: "flex", justifyContent: "center", flexWrap: "wrap", gap: "12px" } }, [
					el("button", { class: "fh-btn", text: "🐉 前往将灵养成", onClick: () => openSpiritWorkshopModal({ initialSpiritId: run.spiritId }) }),
					el("button", { class: "fh-btn", text: "📖 查看图鉴与成就", onClick: () => openCodexModal() }),
					el("button", {
						class: "fh-btn primary",
						text: "返回大厅开启新一局",
						onClick: () => {
							clearRun();
							onBackToLobby();
						},
					}),
				]),
			]),
		])
	);
}
