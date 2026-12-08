// 弹窗面板：背包（主动/被动/40消耗品使用）、11套装进度、私人牌堆、主副将阵容、157道具+24境图鉴与成就
import { ACHIEVEMENTS } from "../data/achievements.js";
import { DEPUTY_MAP } from "../data/deputy.js";
import { ITEM_MAP, ITEMS } from "../data/items.js";
import { REALMS } from "../data/realms.js";
import { SETS } from "../data/sets.js";
import { SPIRIT_ATTR_DEFS, SPIRIT_MAP, SPIRIT_QUALITY_MAP } from "../data/spirits.js";
import { AFFIX_TIER_META, EQUIP_QUALITY_META, formatEquipAffix } from "../data/spiritEquips.js";
import { getEffectiveProb, getSetStatus, resolveCharacterId } from "../core/helpers.js";
import { useConsumable } from "../core/runState.js";
import { loadMeta, saveRun } from "../core/storage.js";
import { getRealmBgUrl } from "./art.js";
import { el, openModal, renderAvatar, renderDeckCard, renderGeneralChip, renderItemCard, showToast } from "./components.js";
import { iconText } from "./icons.js";

/** 打开背包面板（主动 / 被动 / 消耗品直接使用） */
export function openBagModal(run, { onRefresh, onTriggerBattle, onProcessPrompts, onClose } = {}) {
	let activeTab = "consumable";
	const wrap = el("div");
	let modalRef;
	let skipCloseCb = false;

	function render() {
		wrap.innerHTML = "";
		const consEntries = Object.entries(run.consumables || {}).filter(([, n]) => n > 0);
		const consTotal = consEntries.reduce((s, [, n]) => s + n, 0);
		const tabs = el("div", { class: "fh-tabs", style: { marginBottom: "12px" } }, [
			el("button", {
				class: `fh-tab${activeTab === "consumable" ? " active" : ""}`,
				text: `消耗品 (${consTotal})`,
				onClick: () => {
					activeTab = "consumable";
					render();
				},
			}),
			el("button", {
				class: `fh-tab${activeTab === "passive" ? " active" : ""}`,
				text: `被动宝物 (${run.passives.length})`,
				onClick: () => {
					activeTab = "passive";
					render();
				},
			}),
			el("button", {
				class: `fh-tab${activeTab === "active" ? " active" : ""}`,
				text: `主动宝物 (${run.activeItem ? 1 : 0}/1)`,
				onClick: () => {
					activeTab = "active";
					render();
				},
			}),
		]);
		wrap.appendChild(tabs);

		if (run.nextBattleBuffs?.length || run.skipNextBattle) {
			const names = run.nextBattleBuffs.map(id => `【${ITEM_MAP[id]?.name || id}】`);
			if (run.skipNextBattle) names.push("【对敌计策·跳过下战】");
			wrap.appendChild(el("div", { class: "fh-side-card", style: { marginBottom: "10px", fontSize: "12px", color: "#86efac" }, text: `下场战斗已激活：${names.join(" ")}` }));
		}

		if (activeTab === "active") {
			if (!run.activeItem || !ITEM_MAP[run.activeItem]) {
				wrap.appendChild(el("div", { class: "fh-muted", text: "尚未装备主动宝物（可在宝物台/宝物商人/首领奖励中获取，仅可同时装备 1 件，替换不影响套装计数）。" }));
			} else {
				const it = ITEM_MAP[run.activeItem];
				const badge = it.id === "jiuweihu" && run.jiuweihuActiveId ? `当前幻化：${ITEM_MAP[run.jiuweihuActiveId]?.name}` : "已装备";
				wrap.appendChild(renderItemCard(it, { badge }));
			}
			return;
		}

		if (activeTab === "passive") {
			if (!run.passives.length) {
				wrap.appendChild(el("div", { class: "fh-muted", text: "尚未持有被动宝物。" }));
				return;
			}
			const grid = el("div", { class: "fh-card-grid" });
			const yuewuBonus = getEffectiveProb(run, 0);
			for (const id of run.passives) {
				const it = ITEM_MAP[id];
				if (!it) continue;
				const probNote = it.hasProb ? (yuewuBonus > 0 ? `乐舞概率 +${yuewuBonus}%` : "含概率触发") : "";
				grid.appendChild(renderItemCard(it, { badge: probNote }));
			}
			wrap.appendChild(grid);
			return;
		}

		if (!consEntries.length) {
			wrap.appendChild(el("div", { class: "fh-muted", text: "背包中没有消耗品。" }));
			return;
		}
		const grid = el("div", { class: "fh-card-grid" });
		for (const [id, qty] of consEntries) {
			const it = ITEM_MAP[id];
			if (!it) continue;
			const useBtn = el("button", {
				class: "fh-btn sm primary",
				style: { marginTop: "6px" },
				text: id === "jianshe_zhandao" ? "点击地图路障使用" : "使用",
				disabled: id === "jianshe_zhandao",
				onClick: () => {
					const res = useConsumable(run, id);
					showToast(res.msg);
					if (!res.ok) return;
					onRefresh?.();
					if (res.triggerBattle) {
						skipCloseCb = true;
						modalRef.close();
						onTriggerBattle?.(res.triggerBattle);
						return;
					}
					if (run.pendingPrompts.length) {
						skipCloseCb = true;
						modalRef.close();
						let resumed = false;
						onProcessPrompts?.(() => {
							if (!resumed && !run.pendingPrompts.length) {
								resumed = true;
								onClose?.();
							}
						});
						return;
					}
					render();
				},
			});
			grid.appendChild(renderItemCard(it, { badge: `×${qty}`, footer: useBtn }));
		}
		wrap.appendChild(grid);
	}

	render();
	modalRef = openModal({
		title: "行囊背包",
		subtitle: "主动限 1 件（替换保留套装进度） · 被动同种限 1 件 · 消耗品不限数量",
		body: wrap,
		onClose: () => {
			if (!skipCloseCb) onClose?.();
		},
	});
}

/** 打开 11 大套装进度面板 */
export function openSetsModal(run) {
	const hasDabing = run.passives.includes("dabing");
	const statuses = getSetStatus(run).sort((a, b) => b.activeTiers.length - a.activeTiers.length || b.count - a.count);
	const body = statuses.map(st =>
		el("div", { class: "fh-side-card" }, [
			el("div", { class: "fh-row-between", style: { marginBottom: "6px", flexWrap: "wrap", gap: "6px" } }, [el("div", { class: "fh-row", style: { flexWrap: "wrap", gap: "6px", minWidth: "0" } }, [el("strong", { text: st.name, style: { color: st.color, fontSize: "14px" } }), el("span", { class: "fh-muted", text: `「${st.slogan}」` }), st.hardOnly ? el("span", { class: "fh-tag", text: "困难专属", style: { color: "#c084fc" } }) : null, st.expansion ? el("span", { class: "fh-tag", text: st.expansion, style: { color: "#7dd3fc" } }) : null]), el("span", { text: `已收集 ${st.count}/${st.total}`, style: { fontWeight: "700", color: st.isFull ? "#fbbf24" : "#e5d8be", whiteSpace: "nowrap" } })]),
			...st.tiers.map(t => {
				const need = Math.max(1, t.count - st.reduction);
				const active = st.count >= need;
				return el("div", { style: { fontSize: "12px", padding: "3px 0", color: active ? "#86efac" : "#8f8370" } }, [el("strong", { text: `${active ? "✔ " : "○ "}${t.count}件${hasDabing ? `(大饼→${need})` : ""}：` }), t.desc]);
			}),
			el(
				"div",
				{ class: "fh-row", style: { flexWrap: "wrap", gap: "5px", marginTop: "6px" } },
				st.members.map(m => {
					const got = st.ownedMemberIds.includes(m.id);
					return el("span", {
						class: "fh-tag",
						text: `${got ? "✓" : ""}${m.name}`,
						style: { color: got ? "#fde68a" : "#78716c", opacity: got ? 1 : 0.65 },
					});
				})
			),
		])
	);
	openModal({
		title: `套装收集进度（共 ${SETS.length} 套）`,
		subtitle: hasDabing ? "已持有【大饼】：所有套装技能所需部件数 -1！失去或替换部件不减少计数。" : "规则：只要本局获得过该部件即永久计入套装进度，替换主动或木牛流马重铸不会掉套装。",
		body,
	});
}

/** 打开私人牌堆预览面板 */
export function openDeckModal(run) {
	let filter = "all";
	const wrap = el("div");
	function render() {
		wrap.innerHTML = "";
		const suitCnt = { spade: 0, heart: 0, club: 0, diamond: 0 };
		for (const c of run.deck) if (suitCnt[c.suit] != null) suitCnt[c.suit]++;
		wrap.appendChild(
			el("div", { class: "fh-row-between", style: { marginBottom: "10px", flexWrap: "wrap" } }, [
				el("div", { class: "fh-tabs" }, [
					...["all", "spade", "heart", "club", "diamond"].map(k =>
						el("button", {
							class: `fh-tab${filter === k ? " active" : ""}`,
							text: k === "all" ? `全部 (${run.deck.length})` : `${{ spade: "♠", heart: "♥", club: "♣", diamond: "♦" }[k]} (${suitCnt[k]})`,
							onClick: () => {
								filter = k;
								render();
							},
						})
					),
				]),
				el("span", { class: "fh-muted", text: "四花色齐全可稳定触发【孔明灯】" }),
			])
		);
		const grid = el("div", { class: "fh-card-grid tight" });
		const list = filter === "all" ? run.deck : run.deck.filter(c => c.suit === filter);
		for (const c of list) grid.appendChild(renderDeckCard(c));
		wrap.appendChild(grid);
	}
	render();
	openModal({ title: `私人牌堆（共 ${run.deck.length} 张）`, subtitle: "牌局内你的摸牌均从私人牌堆随机抽取", body: wrap });
}

/** 打开阵容管理面板（切换出战主将 + 选择 AI 副将 + 查看将灵） */
export function openRosterModal(run, onRefresh, { onClose } = {}) {
	const wrap = el("div");
	function render() {
		wrap.innerHTML = "";
		const sp = SPIRIT_MAP[run.spiritId] || SPIRIT_MAP.none;
		const snap = run.spiritSnapshot;
		const qLabel = snap?.quality ? SPIRIT_QUALITY_MAP[snap.quality]?.label || "普通" : "";
		const attrSummary =
			snap?.enabled && sp.id !== "none"
				? SPIRIT_ATTR_DEFS.filter(a => (snap.attrPoints?.[a.key] || 0) > 0)
						.map(a => `${a.name}+${snap.attrPoints[a.key]}`)
						.join(" · ")
				: "";
		const equipSummaryNodes =
			snap?.enabled && snap.equips?.length
				? [
						el(
							"div",
							{ class: "fh-row", style: { flexWrap: "wrap", gap: "6px", marginTop: "6px" } },
							snap.equips.map(eq => {
								const qm = EQUIP_QUALITY_META[eq.quality] || EQUIP_QUALITY_META.common;
								const afTxt = (eq.affixes || []).map(a => `[${AFFIX_TIER_META[a.tier]?.label || ""}]${formatEquipAffix(a)}`).join(" / ");
								return el("span", { class: "fh-tag", style: { color: qm.color, borderColor: qm.border }, title: `${eq.desc}${afTxt ? ` ｜ ${afTxt}` : ""}`, text: `${eq.name}${afTxt ? ` (${afTxt})` : ""}` });
							})
						),
					]
				: [];
		wrap.appendChild(
			el("div", { class: "fh-side-card", style: { marginBottom: "12px" } }, [
				el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "6px" } }, [
					el("strong", {
						text: sp.id === "none" ? `当前将灵：${sp.name}（纯净挑战）` : `当前将灵：${sp.name}（${snap?.badge || `${sp.grade}级`} · Lv.${snap?.level || 1} ${qLabel}）`,
						style: { color: "#f6c94c" },
					}),
					el("span", { class: "fh-muted", text: `冒险体力 ${run.hp}/${run.maxHp}` }),
				]),
				el("div", { class: "fh-muted", style: { marginTop: "3px" }, text: sp.id === "none" ? sp.desc : `初始技【${sp.sk1Name}】(${snap?.probs?.sk1 ?? 50}%)${sp.sk1bName ? ` + 【${sp.sk1bName}】(${snap?.probs?.sk1b ?? 50}%)` : ""}${sp.sk2Name ? (snap?.stage >= 1 ? ` ｜ 二技能【${sp.sk2Name}】(${snap?.probs?.sk2 ?? 50}%)` : ` ｜ 二技能【${sp.sk2Name}】(未解锁)`) : ""}` }),
				attrSummary ? el("div", { style: { fontSize: "11.5px", color: "#86efac", marginTop: "3px" }, text: `五维加点：${attrSummary}` }) : sp.id !== "none" && snap && !snap.enabled ? el("div", { style: { fontSize: "11px", color: "#fca5a5", marginTop: "3px" }, text: "当前为纯净模式（局外属性与装备已关闭）" }) : null,
				...equipSummaryNodes,
			])
		);

		wrap.appendChild(el("div", { class: "fh-side-title", text: `主将列表（${run.generals.length} 名，点击切换出战主将）` }));
		const gGrid = el("div", { class: "fh-card-grid", style: { marginBottom: "14px" } });
		for (const gid of run.generals) {
			const sel = run.selectedGeneral === gid;
			gGrid.appendChild(
				renderGeneralChip(gid, {
					selected: sel,
					extra: sel ? el("span", { class: "fh-tag", text: "当前出战", style: { color: "#fbbf24", alignSelf: "flex-start" } }) : null,
					onClick: () => {
						run.selectedGeneral = gid;
						saveRun(run);
						onRefresh?.();
						render();
					},
				})
			);
		}
		wrap.appendChild(gGrid);

		wrap.appendChild(
			el("div", { class: "fh-side-title" }, [
				el("span", { text: `副将列表（${run.deputies.length} 名 · 独立友方单位，固定 AI 托管）` }),
				run.selectedDeputyUid
					? el("button", {
							class: "fh-btn sm ghost",
							text: "本战不带副将",
							onClick: () => {
								run.selectedDeputyUid = null;
								saveRun(run);
								onRefresh?.();
								render();
							},
						})
					: null,
			])
		);
		if (!run.deputies.length) {
			wrap.appendChild(el("div", { class: "fh-muted", text: "暂无副将（可在宝物商人、事件、【虎符】【征召令】【雄骑手册】中获取）。提示：面对铁索连环敌人时可选择暂不上阵副将。" }));
		} else {
			const dGrid = el("div", { class: "fh-card-grid" });
			for (const d of run.deputies) {
				const def = DEPUTY_MAP[d.id];
				if (!def) continue;
				const sel = run.selectedDeputyUid === d.uid;
				dGrid.appendChild(
					el(
						"div",
						{
							class: `fh-pick-card${sel ? " selected" : ""}`,
							onClick: () => {
								run.selectedDeputyUid = sel ? null : d.uid;
								saveRun(run);
								onRefresh?.();
								render();
							},
						},
						[el("div", { class: "fh-row", style: { alignItems: "flex-start", gap: "10px" } }, [renderAvatar(def.id, def.name), el("div", { style: { flex: "1", minWidth: "0" } }, [el("div", { class: "fh-row-between", style: { gap: "6px" } }, [el("strong", { text: def.name, style: { color: "#93c5fd" } }), el("span", { class: "fh-tag xs", text: `剩 ${d.usesLeft} 战`, style: { color: "#fde68a" } })]), el("div", { class: "fh-muted", style: { marginTop: "2px" }, text: `体力 ${def.hp} · ${def.isCavalry ? "骑兵副将" : "常规副将"} · AI托管` }), sel ? el("span", { class: "fh-tag xs", text: "下战随行", style: { color: "#86efac", marginTop: "4px", display: "inline-block" } }) : null])]), el("div", { style: { fontSize: "11.5px", color: "#e5d9c3", marginTop: "4px" }, text: def.desc })]
					)
				);
			}
			wrap.appendChild(dGrid);
		}
	}
	render();
	openModal({ title: "阵容编成", subtitle: "战前可随时切换主将与是否携带 AI 副将", body: wrap, onClose });
}

/** 打开全量图鉴与本地成就面板（157 道具 / 11 套装 / 24 境 / 全成就） */
export function openCodexModal() {
	const meta = loadMeta();
	let tab = "ach";
	let itemFilter = "全部";
	const wrap = el("div");

	function render() {
		wrap.innerHTML = "";
		wrap.appendChild(
			el("div", { class: "fh-tabs", style: { marginBottom: "12px" } }, [
				el("button", {
					class: `fh-tab${tab === "ach" ? " active" : ""}`,
					text: `成就 (${meta.unlocked.length}/${ACHIEVEMENTS.length})`,
					onClick: () => {
						tab = "ach";
						render();
					},
				}),
				el("button", {
					class: `fh-tab${tab === "items" ? " active" : ""}`,
					text: `道具图鉴 (${meta.codex.items.length}/${ITEMS.length})`,
					onClick: () => {
						tab = "items";
						render();
					},
				}),
				el("button", {
					class: `fh-tab${tab === "realms" ? " active" : ""}`,
					text: `二十四境 (${meta.codex.realms.length}/${REALMS.length})`,
					onClick: () => {
						tab = "realms";
						render();
					},
				}),
				el("button", {
					class: `fh-tab${tab === "stats" ? " active" : ""}`,
					text: "生涯统计",
					onClick: () => {
						tab = "stats";
						render();
					},
				}),
			])
		);

		if (tab === "ach") {
			const cats = ["里程碑", "挑战", "历练", "道具", "卡牌"];
			for (const cat of cats) {
				wrap.appendChild(el("div", { class: "fh-side-title", style: { marginTop: "8px" }, text: `${cat}成就` }));
				const grid = el("div", { class: "fh-card-grid wide" });
				for (const a of ACHIEVEMENTS.filter(x => x.category === cat)) {
					const done = meta.unlocked.includes(a.id);
					const progText = a.target ? `${Math.min(a.target, a.progress(meta))}/${a.target}` : done ? "已达成" : "未达成";
					grid.appendChild(el("div", { class: `fh-side-card${done ? " fh-ach-done" : ""}`, style: { borderColor: done ? "#fbbf24" : undefined, background: done ? "rgba(251,191,36,0.1)" : undefined } }, [el("div", { class: "fh-row-between", style: { gap: "6px" } }, [el("strong", { style: { color: done ? "#fde68a" : "#e5d8be" } }, [iconText("trophy", a.name, { size: 14, color: done ? "#fbbf24" : "#78716c" })]), el("span", { class: "fh-tag xs", text: progText, style: { color: done ? "#86efac" : "#a8a29e", flexShrink: "0" } })]), el("div", { class: "fh-muted", style: { marginTop: "4px" }, text: a.desc }), a.reward ? el("div", { style: { fontSize: "11px", color: "#f6c94c", marginTop: "3px" }, text: `奖励：${a.reward}` }) : null]));
				}
				wrap.appendChild(grid);
			}
			return;
		}

		if (tab === "items") {
			wrap.appendChild(
				el("div", { class: "fh-tabs", style: { marginBottom: "10px" } }, [
					...["全部", "主动", "被动", "消耗"].map(k =>
						el("button", {
							class: `fh-tab${itemFilter === k ? " active" : ""}`,
							text: k === "全部" ? `全部 (${ITEMS.length})` : `${k} (${ITEMS.filter(i => i.type === k).length})`,
							onClick: () => {
								itemFilter = k;
								render();
							},
						})
					),
				])
			);
			const grid = el("div", { class: "fh-card-grid" });
			const seen = new Set(meta.codex.items);
			const list = itemFilter === "全部" ? ITEMS : ITEMS.filter(i => i.type === itemFilter);
			for (const it of list) {
				grid.appendChild(renderItemCard(it, { badge: seen.has(it.id) ? "已收录" : "未遇", dim: !seen.has(it.id) }));
			}
			wrap.appendChild(grid);
			return;
		}

		if (tab === "realms") {
			const seen = new Set(meta.codex.realms);
			const grid = el("div", { class: "fh-card-grid wide" });
			for (const r of REALMS) {
				const met = seen.has(r.id);
				const rBg = getRealmBgUrl(r.id);
				const bCid = resolveCharacterId(r.boss?.candidates || [], r.boss?.name || "");
				grid.appendChild(el("div", { class: `fh-side-card fh-realm-card${rBg ? " has-bg" : ""}`, style: { borderColor: r.accent, opacity: met ? 1 : 0.72 } }, [rBg ? el("img", { class: "fh-card-bg-img", src: rBg, alt: "", loading: "lazy", onError: e => e.currentTarget.remove() }) : null, el("div", { class: "fh-card-fg" }, [el("div", { class: "fh-row", style: { gap: "10px", alignItems: "center" } }, [renderAvatar(bCid, r.boss.name, false, { size: "sm", borderColor: r.accent }), el("div", { style: { flex: "1", minWidth: "0" } }, [el("div", { class: "fh-row-between", style: { gap: "6px" } }, [el("strong", { text: `${r.name} · 「${r.plaque}」`, style: { color: "#f7d58b", fontSize: "13.5px" } }), el("span", { class: "fh-tag xs", text: `难度:${r.danger}`, style: { color: r.danger.includes("高") ? "#f87171" : "#86efac", flexShrink: "0" } })]), el("div", { class: "fh-muted", style: { marginTop: "2px" }, text: `首领：${r.boss.name} ${met ? "· 已踏足" : "· 未踏足"}` })])]), el("div", { style: { fontSize: "11.5px", color: "#efe4ce", marginTop: "6px", lineHeight: "1.48" }, text: `低层：${r.lowDesc}` }), el("div", { style: { fontSize: "11.5px", color: "#fca5a5", marginTop: "2px", lineHeight: "1.48" }, text: `高层：${r.highDesc}` })])]));
			}
			wrap.appendChild(grid);
			return;
		}

		const rows = [
			["总游玩局数", meta.runsPlayed],
			["简单通关（无败）", `${meta.wins.easy}（${meta.noLossWins.easy}）`],
			["普通通关（无败）", `${meta.wins.normal}（${meta.noLossWins.normal}）`],
			["困难通关（无败）", `${meta.wins.hard}（${meta.noLossWins.hard}）`],
			["累计胜场 / 首领击杀", `${meta.stats.battlesWon} / ${meta.stats.bossesDefeated}`],
			["累计破坏路障（普+）", meta.stats.roadblocksCleared],
			["累计遭遇事件（普+）", meta.stats.eventsVisited],
			["累计挑战商人/铁匠（普+）", meta.stats.npcRobbed],
			["累计铁匠锻造（普+）", meta.stats.forged],
			["累计消费碎银", meta.stats.silverSpent],
			["单局最多武将（胜）", meta.best.maxGeneralsWin],
			["困难结算最高碎银", meta.best.maxSilverHardWin],
			["已集齐套装数", `${meta.codex.completedSets.length} / ${SETS.length}`],
		];
		wrap.appendChild(
			el(
				"div",
				{ class: "fh-card-grid wide" },
				rows.map(([k, v]) => el("div", { class: "fh-side-card fh-row-between" }, [el("span", { class: "fh-muted", text: k }), el("strong", { text: String(v), style: { color: "#fde68a" } })]))
			)
		);
	}

	render();
	openModal({ title: "烽火博物志 · 图鉴与成就", subtitle: "完整收录 BWIKI 157 件道具、11 大套装与 24 个主题境域", body: wrap });
}
