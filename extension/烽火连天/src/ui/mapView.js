// 迷雾网格地图主界面（顶栏状态、锦旗悬停剩余统计、仁义/残暴双条、BFS 寻路、路障与节点交互）
import { DIFFICULTIES, getPriceFactor, NODE_TYPES } from "../constants.js";
import { ITEM_MAP } from "../data/items.js";
import { REALM_MAP } from "../data/realms.js";
import { SPIRIT_MAP } from "../data/spirits.js";
import { collectFloorDisplayedItemIds, getCharInfo, getSetStatus, pickWeightedItem, resolveCharacterId } from "../core/helpers.js";
import { findPathTo, getFloorBannerStats, revealAround } from "../core/mapGen.js";
import { addLog, changeSilver, consumeOne, enterFloor, grantItem, onRoadblockCleared } from "../core/runState.js";
import { cleanupDepartedShops, departShop, isShopNodeType, releaseActiveShopCell } from "../core/shop.js";
import { recordStat } from "../core/achievements.js";
import { saveRun } from "../core/storage.js";
import { getPortraitArtUrl, getRealmBgUrl } from "./art.js";
import { el, renderAvatar, renderItemIcon, showToast } from "./components.js";
import { createIcon, iconText } from "./icons.js";
import { openBagModal, openCodexModal, openDeckModal, openRosterModal, openSetsModal } from "./panelViews.js";
import { openBattlePrepModal, openBlacksmithModal, openCardShopModal, openEventModal, openItemShopModal, openRecruitModal, openRewardModal, openTreasureModal, processPendingPrompts } from "./buildingViews.js";

const CELL_STYLE = {
	[NODE_TYPES.START]: { icon: "flag", color: "#93c5fd", label: "起点", cls: "" },
	[NODE_TYPES.EMPTY]: { icon: "", color: "#8c7f6a", label: "", cls: "" },
	[NODE_TYPES.WALL]: { icon: "mountain", color: "#78716c", label: "山石", cls: "wall" },
	[NODE_TYPES.ROADBLOCK]: { icon: "roadblock", color: "#d97706", label: "路障", cls: "roadblock" },
	[NODE_TYPES.MINION]: { icon: "swords", color: "#f1d7a6", label: "敌军", cls: "" },
	[NODE_TYPES.ELITE]: { icon: "elite", color: "#fb923c", label: "精英", cls: "elite" },
	[NODE_TYPES.BOSS]: { icon: "boss", color: "#f87171", label: "首领", cls: "boss" },
	[NODE_TYPES.BLACKSMITH]: { icon: "anvil", color: "#93c5fd", label: "铁匠", cls: "building" },
	[NODE_TYPES.CARD_SHOP]: { icon: "cards", color: "#67e8f9", label: "卡牌商", cls: "building" },
	[NODE_TYPES.ITEM_SHOP]: { icon: "vase", color: "#7dd3fc", label: "宝物商", cls: "building" },
	[NODE_TYPES.RECRUIT]: { icon: "scroll", color: "#a5b4fc", label: "招募台", cls: "building" },
	[NODE_TYPES.TREASURE]: { icon: "gem", color: "#fbbf24", label: "宝物台", cls: "treasure" },
	[NODE_TYPES.EVENT]: { icon: "event", color: "#c084fc", label: "奇遇", cls: "event" },
	[NODE_TYPES.CHEST]: { icon: "chest", color: "#f59e0b", label: "宝箱", cls: "treasure" },
};

export function renderMapView(root, run, { onLaunchBattle, onExitToLobby }) {
	// 清理已遭遇但未在交互中的残留商人格（如刷新重进或挑战商人战败返回地图），彻底从地图消失
	if (run.phase === "map" && !run.pendingBattle && !run.pendingReward) {
		cleanupDepartedShops(run);
	}
	const diffCfg = DIFFICULTIES[run.difficulty] || DIFFICULTIES.easy;
	const realm = REALM_MAP[run.currentRealmId] || REALM_MAP.huangjin;
	const map = run.map;
	const stats = getFloorBannerStats(map);
	const isHighTier = run.floor >= diffCfg.highTierFloor;
	const activeSets = getSetStatus(run).filter(s => s.activeTiers.length > 0);
	const roadClearQty = run.consumables?.jianshe_zhandao || 0;
	const totalCons = Object.values(run.consumables || {}).reduce((s, n) => s + n, 0);
	const refresh = () => renderMapView(root, run, { onLaunchBattle, onExitToLobby });
	const runPrompts = cb =>
		processPendingPrompts(run, () => {
			refresh();
			cb?.();
		});

	const startBattleWithPrep = battle => {
		const isShopRob = battle.kind === "rob" && isShopNodeType(battle.npcType);
		const robCell = isShopRob && battle.r != null && battle.c != null ? map.grid[battle.r]?.[battle.c] : null;
		openBattlePrepModal(run, battle, {
			onConfirmBattle: () => {
				if (robCell) releaseActiveShopCell(robCell);
				onLaunchBattle(battle);
			},
			onCancel: () => {
				if (robCell) {
					departShop(run, robCell, { keepStockForBattle: false });
					showToast("已放弃挑战，商人已收摊离去");
					refresh();
				}
			},
			onSkipBattle: () => {
				run.skipNextBattle = false;
				if (robCell) {
					departShop(run, robCell, { keepStockForBattle: false });
				} else if (battle.r != null && battle.c != null) {
					map.grid[battle.r][battle.c].cleared = true;
				}
				addLog(run, `发动【对敌计策】跳过了「${battle.label}」`);
				saveRun(run);
				showToast("已跳过该场战斗！");
				refresh();
			},
			onOpenRoster: () =>
				openRosterModal(run, refresh, {
					onClose: () => startBattleWithPrep(battle),
				}),
			onOpenBag: () =>
				openBagModal(run, {
					onRefresh: refresh,
					onTriggerBattle: nextBattle => {
						if (robCell) departShop(run, robCell, { keepStockForBattle: false });
						startBattleWithPrep(nextBattle);
					},
					onProcessPrompts: runPrompts,
					onClose: () => startBattleWithPrep(battle),
				}),
		});
	};

	root.innerHTML = "";

	// === 顶栏 ===
	const tooltipNode = el("div", { class: "fh-banner-tooltip" }, [el("strong", { text: `本层剩余信息（${realm.name}）`, style: { color: "#fbbf24" } }), el("div", { html: `首领 BOSS：<b>${stats.boss}</b> &nbsp;|&nbsp; 精英：<b>${stats.elite}</b> &nbsp;|&nbsp; 普通敌：<b>${stats.minion}</b>` }), el("div", { html: `铁匠铺：<b>${stats.blacksmith}</b> &nbsp;|&nbsp; 卡牌商：<b>${stats.cardShop}</b> &nbsp;|&nbsp; 宝物商：<b>${stats.itemShop}</b>` }), el("div", { html: `招募台：<b>${stats.recruit}</b> &nbsp;|&nbsp; 宝物台：<b>${stats.treasure}</b> &nbsp;|&nbsp; 宝箱：<b>${stats.chest}</b>` }), el("div", { html: `奇遇事件：<b>${stats.event}</b> &nbsp;|&nbsp; 路障：<b>${stats.roadblock}</b> &nbsp;|&nbsp; 未探迷雾：<b>${stats.fog}</b>` }), el("div", { class: "fh-muted", style: { marginTop: "4px" }, text: "提示：寻首领无需炸路障，缺失建筑可能藏在路障隔断房的迷雾中。" })]);
	const flagNode = el(
		"div",
		{
			class: "fh-banner-flag",
			onClick: e => {
				e.stopPropagation();
				const opened = flagNode.classList.toggle("open");
				if (opened) {
					// 顶栏在手机横屏横向可滚动，采用 fixed 定位避免被 overflow 裁切
					const fr = flagNode.getBoundingClientRect();
					tooltipNode.style.top = `${Math.min(window.innerHeight - 140, Math.round(fr.bottom + 6))}px`;
					tooltipNode.style.left = `${Math.max(8, Math.min(window.innerWidth - 280, Math.round(fr.left)))}px`;
					const closeOutside = ev => {
						if (!flagNode.isConnected) {
							document.removeEventListener("pointerdown", closeOutside);
							return;
						}
						if (!flagNode.contains(ev.target)) {
							flagNode.classList.remove("open");
							document.removeEventListener("pointerdown", closeOutside);
						}
					};
					setTimeout(() => document.addEventListener("pointerdown", closeOutside), 0);
				}
			},
		},
		[iconText("flag", `${diffCfg.name} · 第 ${run.floor}/${run.maxFloors} 层`, { size: 15, color: "#fde68a" }), el("span", { class: "fh-banner-realm", text: `${realm.name}「${realm.plaque}」`, style: { color: "#fde68a", fontSize: "12px" } }), tooltipNode]
	);

	const alignBox = el("div", { class: "fh-align-box", title: `当前商店价格倍率：${Math.round(getPriceFactor(run) * 100)}%（满100下层必进对应特殊境）` }, [el("span", { text: `仁 ${run.renyi}`, style: { color: run.renyi >= 100 ? "#6ee7b7" : "#a7f3d0", fontWeight: "700" } }), el("div", { class: "fh-align-bar" }, el("div", { class: "fh-align-fill ren", style: { width: `${run.renyi}%` } })), el("span", { text: `暴 ${run.canbao}`, style: { color: run.canbao >= 100 ? "#f87171" : "#fca5a5", fontWeight: "700" } }), el("div", { class: "fh-align-bar" }, el("div", { class: "fh-align-fill can", style: { width: `${run.canbao}%` } })), el("span", { class: "fh-muted", text: `价${Math.round(getPriceFactor(run) * 100)}%` })]);

	const topbar = el("div", { class: "fh-topbar fh-map-topbar" }, [el("div", { class: "fh-top-group fh-top-stats" }, [flagNode, el("div", { class: "fh-stat-pill hp" }, [iconText("heart", `体力 ${run.hp}/${run.maxHp}`, { size: 14, color: "#f87171" })]), el("div", { class: "fh-stat-pill silver" }, [iconText("ingot", `碎银 ${run.silver}`, { size: 14, color: "#fbbf24" })]), el("div", { class: "fh-stat-pill" }, [iconText("roadblock", `栈道 ×${roadClearQty}`, { size: 14, color: "#e5b869" })]), alignBox]), el("div", { class: "fh-top-group fh-top-actions" }, [el("button", { class: "fh-btn sm", onClick: () => openBagModal(run, { onRefresh: refresh, onTriggerBattle: startBattleWithPrep, onProcessPrompts: runPrompts }) }, [iconText("bag", `背包 (${totalCons}/${run.passives.length})`, { size: 13, color: "#f6c94c" })]), el("button", { class: "fh-btn sm", onClick: () => openSetsModal(run) }, [iconText("sparkle", `套装 (${activeSets.length})`, { size: 13, color: "#c4b5fd" })]), el("button", { class: "fh-btn sm", onClick: () => openDeckModal(run) }, [iconText("cards", `牌堆 (${run.deck.length})`, { size: 13, color: "#7dd3fc" })]), el("button", { class: "fh-btn sm", onClick: () => openRosterModal(run, refresh) }, [iconText("shield", `阵容 (${run.generals.length})`, { size: 13, color: "#86efac" })]), el("button", { class: "fh-btn sm ghost", onClick: () => openCodexModal() }, [iconText("book", "图鉴", { size: 13, color: "#d6c5a3" })]), el("button", { class: "fh-btn sm ghost", text: "大厅", onClick: onExitToLobby })])]);

	// === 地图主舞台 ===
	const bossCharId = resolveCharacterId(realm.boss?.candidates || [], realm.boss?.name || "");
	const bossArtUrl = getPortraitArtUrl(bossCharId);
	const playerArtUrl = getPortraitArtUrl(run.selectedGeneral);

	const gridEl = el("div", {
		class: "fh-grid",
		style: { gridTemplateColumns: `repeat(${map.cols}, auto)`, borderColor: realm.accent },
	});
	// 写入行列 CSS 变量，便于手机横屏按真实地图行数等比缩放，一屏完整可见
	gridEl.style.setProperty("--fh-map-rows", String(map.rows));
	gridEl.style.setProperty("--fh-map-cols", String(map.cols));

	for (let r = 0; r < map.rows; r++) {
		for (let c = 0; c < map.cols; c++) {
			const cell = map.grid[r][c];
			const isPlayer = r === map.playerR && c === map.playerC;
			if (!cell.revealed) {
				gridEl.appendChild(el("div", { class: "fh-cell fog", title: "未知迷雾" }, [el("span", { class: "fh-cell-icon" }, [createIcon("fog", { size: 22, color: "rgba(212,170,96,0.28)" })])]));
				continue;
			}
			const path = findPathTo(map, r, c);
			const reachable = !isPlayer && path !== null && cell.type !== NODE_TYPES.WALL;
			const meta = CELL_STYLE[cell.type] || CELL_STYLE[NODE_TYPES.EMPTY];
			// 铁匠铺、卡牌商人与宝物商人为一次性行商：仅在尚未进店/离店前可重开盲选决策窗，进店或离店后不可回头
			const canReopen = isPlayer && !cell.cleared && ([NODE_TYPES.RECRUIT, NODE_TYPES.TREASURE].includes(cell.type) || (isShopNodeType(cell.type) && !cell.data?.entered));
			const cls = ["fh-cell", meta.cls, cell.cleared ? "cleared" : "", reachable || canReopen ? "reachable" : "", isPlayer ? "player" : ""].filter(Boolean).join(" ");

			const labelText = cell.type === NODE_TYPES.BOSS && !cell.cleared ? realm.boss.name : cell.type === NODE_TYPES.TREASURE && cell.data?.special && !cell.cleared ? "高级宝台" : cell.cleared && cell.type !== NODE_TYPES.START && cell.type !== NODE_TYPES.EMPTY ? "已探" : meta.label;

			// 图标区：首领格优先展示 BOSS 圆形头像，当前玩家空/起点格展示主将迷你头像，其余使用暗金 SVG
			let iconNode = null;
			if (cell.type === NODE_TYPES.BOSS && !cell.cleared && bossArtUrl) {
				iconNode = el("div", { class: "fh-cell-portrait boss" }, [el("img", { src: bossArtUrl, alt: realm.boss.name, onError: e => e.currentTarget.parentElement?.replaceWith(createIcon("boss", { size: 24, color: "#f87171" })) })]);
			} else if (isPlayer && playerArtUrl && (cell.type === NODE_TYPES.START || cell.type === NODE_TYPES.EMPTY || cell.cleared)) {
				iconNode = el("div", { class: "fh-cell-portrait player" }, [el("img", { src: playerArtUrl, alt: "当前位置", onError: e => e.currentTarget.parentElement?.replaceWith(createIcon("flag", { size: 20, color: "#fde68a" })) })]);
			} else if (cell.type === NODE_TYPES.EMPTY) {
				iconNode = el("span", { class: "fh-cell-dot" });
			} else if (cell.cleared && cell.type !== NODE_TYPES.START) {
				iconNode = el("span", { class: "fh-cell-icon" }, [createIcon("check", { size: 17, color: "rgba(209,192,160,0.45)" })]);
			} else if (meta.icon) {
				iconNode = el("span", { class: "fh-cell-icon" }, [createIcon(meta.icon, { size: 21, color: meta.color })]);
			}

			const node = el(
				"div",
				{
					class: cls,
					onClick: () => {
						if (isPlayer) {
							if (canReopen) interactCell(cell);
							return;
						}
						if (!reachable) return;
						handleCellClick(cell, path);
					},
				},
				[cell.isolated && !cell.cleared && cell.type !== NODE_TYPES.EMPTY ? el("span", { class: "fh-cell-badge", text: "隔" }) : null, cell.type === NODE_TYPES.TREASURE && cell.data?.special && !cell.cleared ? el("span", { class: "fh-cell-badge", text: "★" }) : null, iconNode, labelText ? el("span", { class: "fh-cell-label", text: labelText }) : null, isPlayer ? el("span", { class: "fh-cell-player-pin", text: "你" }) : null]
			);
			gridEl.appendChild(node);
		}
	}

	function handleCellClick(cell, path) {
		// 路障交互：消耗 1 个【建设的栈道】
		if (cell.type === NODE_TYPES.ROADBLOCK) {
			if ((run.consumables?.jianshe_zhandao || 0) <= 0) {
				showToast("没有【建设的栈道】或【完工的栈道】清除路障！");
				return;
			}
			// 先移动到路障前一步
			if (path.length >= 2) {
				const [pr, pc] = path[path.length - 2];
				map.playerR = pr;
				map.playerC = pc;
			}
			consumeOne(run, "jianshe_zhandao");
			cell.type = NODE_TYPES.EMPTY;
			cell.cleared = true;
			revealAround(map, cell.r, cell.c, 1);
			onRoadblockCleared(run, 1);
			addLog(run, `消耗【建设的栈道】清除了 (${cell.r + 1},${cell.c + 1}) 处的路障`);
			saveRun(run);
			showToast("路障已清除！");
			runPrompts();
			return;
		}

		// 未清理敌人：先走到相邻格并弹出战前备战
		if (!cell.cleared && (cell.type === NODE_TYPES.MINION || cell.type === NODE_TYPES.ELITE || cell.type === NODE_TYPES.BOSS)) {
			if (path.length >= 2) {
				const [pr, pc] = path[path.length - 2];
				map.playerR = pr;
				map.playerC = pc;
				revealAround(map, pr, pc, 1);
				saveRun(run);
			}
			const kind = cell.type === NODE_TYPES.BOSS ? "boss" : cell.type === NODE_TYPES.ELITE ? "elite" : "minion";
			const label = kind === "boss" ? `首领·${realm.boss.name}` : kind === "elite" ? `${realm.name}精英` : `${realm.name}守军`;
			startBattleWithPrep({ kind, r: cell.r, c: cell.c, label });
			return;
		}

		// 正常沿途移动并揭示视野
		for (const [sr, sc] of path) {
			map.playerR = sr;
			map.playerC = sc;
			const stepCell = map.grid[sr][sc];
			if (!stepCell.visited) {
				stepCell.visited = true;
				if (stepCell.isolated) recordStat("isolatedEntered", 1, true, run.difficulty);
			}
			revealAround(map, sr, sc, 1);
		}
		saveRun(run);
		interactCell(cell);
	}

	function interactCell(cell) {
		if (cell.type === NODE_TYPES.CHEST && !cell.cleared) {
			cell.cleared = true;
			const s = cell.data?.silver || 60;
			changeSilver(run, s, "开启宝箱");
			let msg = `开启宝箱：碎银 +${s}`;
			if (cell.data?.hasItem) {
				const primary = Math.random() < 0.65 ? "消耗" : "被动";
				const softIds = collectFloorDisplayedItemIds(run, cell);
				const it = pickWeightedItem(run, { type: primary, softExcludeIds: softIds }) || pickWeightedItem(run, { type: primary === "消耗" ? "被动" : "消耗", softExcludeIds: softIds });
				if (it) {
					grantItem(run, it.id, { source: "宝箱" });
					msg += `，获【${it.name}】`;
				}
			}
			saveRun(run);
			showToast(msg);
			runPrompts();
			return;
		}
		if (cell.type === NODE_TYPES.BLACKSMITH && !cell.cleared) {
			refresh();
			openBlacksmithModal(run, cell, {
				onRefresh: refresh,
				onStartBattle: startBattleWithPrep,
				onProcessPrompts: runPrompts,
				onOpenSets: () => openSetsModal(run),
				onOpenDeck: () => openDeckModal(run),
				onOpenBag: opts =>
					openBagModal(run, {
						onRefresh: opts?.onRefresh || refresh,
						onTriggerBattle: opts?.onTriggerBattle || startBattleWithPrep,
						onProcessPrompts: runPrompts,
						onClose: opts?.onClose,
					}),
			});
			return;
		}
		if (cell.type === NODE_TYPES.CARD_SHOP && !cell.cleared) {
			refresh();
			openCardShopModal(run, cell, {
				onRefresh: refresh,
				onStartBattle: startBattleWithPrep,
				onOpenDeck: () => openDeckModal(run),
				onOpenBag: opts =>
					openBagModal(run, {
						onRefresh: opts?.onRefresh || refresh,
						onTriggerBattle: opts?.onTriggerBattle || startBattleWithPrep,
						onProcessPrompts: runPrompts,
						onClose: opts?.onClose,
					}),
			});
			return;
		}
		if (cell.type === NODE_TYPES.ITEM_SHOP && !cell.cleared) {
			refresh();
			openItemShopModal(run, cell, {
				onRefresh: refresh,
				onStartBattle: startBattleWithPrep,
				onProcessPrompts: runPrompts,
				onOpenSets: () => openSetsModal(run),
				onOpenDeck: () => openDeckModal(run),
				onOpenBag: opts =>
					openBagModal(run, {
						onRefresh: opts?.onRefresh || refresh,
						onTriggerBattle: opts?.onTriggerBattle || startBattleWithPrep,
						onProcessPrompts: runPrompts,
						onClose: opts?.onClose,
					}),
			});
			return;
		}
		if (cell.type === NODE_TYPES.RECRUIT && !cell.cleared) {
			refresh();
			openRecruitModal(run, cell, { onRefresh: refresh, onStartBattle: startBattleWithPrep, onProcessPrompts: runPrompts });
			return;
		}
		if (cell.type === NODE_TYPES.TREASURE && !cell.cleared) {
			refresh();
			openTreasureModal(run, cell, { onRefresh: refresh, onProcessPrompts: runPrompts });
			return;
		}
		if (cell.type === NODE_TYPES.EVENT && !cell.cleared) {
			refresh();
			openEventModal(run, cell, { onRefresh: refresh, onStartBattle: startBattleWithPrep, onProcessPrompts: runPrompts });
			return;
		}
		refresh();
	}

	const nextFloorBanner =
		map.bossDefeated && run.floor < run.maxFloors
			? el("div", { style: { marginTop: "12px", display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap", justifyContent: "center" } }, [
					el(
						"button",
						{
							class: "fh-btn primary",
							onClick: () => {
								enterFloor(run, run.floor + 1, false);
								runPrompts();
							},
						},
						[iconText("portal", `踏入第 ${run.floor + 1} 层${run.renyi >= 100 && !run.visitedRealms.includes("renyi") ? "（必进·仁义境）" : run.canbao >= 100 && !run.visitedRealms.includes("canbao_realm") ? "（必进·残暴境）" : ""}`, { size: 15, color: "#1c1306" })]
					),
					el("span", { class: "fh-muted", text: "也可先继续清扫本层剩余建筑与事件" }),
				])
			: null;

	const realmBgUrl = getRealmBgUrl(realm.id);
	const stageBg = realmBgUrl ? el("div", { class: "fh-scene-bg" }, [el("img", { src: realmBgUrl, alt: "", onError: e => e.currentTarget.parentElement?.remove() })]) : null;
	const stage = el("div", { class: `fh-map-stage${realmBgUrl ? " has-bg" : ""}` }, [stageBg, el("div", { class: "fh-realm-subtitle", style: { borderColor: realm.accent }, text: `${realm.tileFlavor} ｜ ${isHighTier ? `⚠ 高层词缀：${realm.highDesc}` : `本层词缀：${realm.lowDesc}`}` }), gridEl, nextFloorBanner]);

	// === 右侧栏 ===
	const mainInfo = getCharInfo(run.selectedGeneral);
	const sp = SPIRIT_MAP[run.spiritId] || SPIRIT_MAP.none;
	const activeIt = run.activeItem ? ITEM_MAP[run.activeItem] : null;
	const depInst = run.selectedDeputyUid ? run.deputies.find(d => d.uid === run.selectedDeputyUid) : null;

	const sidebar = el("div", { class: "fh-sidebar" }, [
		el("div", { class: "fh-side-card" }, [el("div", { class: "fh-side-title" }, [el("span", { text: "当前出战" }), el("button", { class: "fh-btn sm ghost", text: "更换", onClick: () => openRosterModal(run, refresh) })]), el("div", { class: "fh-row", style: { gap: "10px" } }, [el("div", { class: "fh-avatar-stack" }, [renderAvatar(run.selectedGeneral, mainInfo.name), sp.id !== "none" ? renderAvatar(sp.avatar, sp.shortName, false, { spiritId: sp.id, size: "xs", circle: true, borderColor: "#fbbf24" }) : null]), el("div", { style: { minWidth: "0", flex: "1" } }, [el("strong", { text: mainInfo.name, style: { color: "#fde68a" } }), el("div", { class: "fh-muted", text: sp.id === "none" ? "将灵：无将灵" : `将灵：${sp.name}（${run.spiritSnapshot?.badge || sp.grade} Lv.${run.spiritSnapshot?.level || 1}）` }), el("div", { class: "fh-muted", text: depInst ? `AI副将：${depInst.name}(${depInst.usesLeft})` : "AI副将：未携带" })])])]),
		el("div", { class: "fh-side-card" }, [el("div", { class: "fh-side-title", text: "主动宝物" }), activeIt ? el("div", { class: "fh-row", style: { alignItems: "flex-start", gap: "10px" } }, [renderItemIcon(activeIt, 40), el("div", { style: { minWidth: "0", flex: "1" } }, [el("strong", { text: activeIt.name, style: { color: "#fb923c", fontSize: "13px" } }), activeIt.id === "jiuweihu" && run.jiuweihuActiveId ? el("div", { class: "fh-muted", text: `本场幻化：${ITEM_MAP[run.jiuweihuActiveId]?.name}` }) : null, el("div", { class: "fh-muted", style: { marginTop: "2px" }, text: activeIt.effect })])]) : el("div", { class: "fh-muted", text: "空缺（最多装备 1 件）" })]),
		el("div", { class: "fh-side-card" }, [el("div", { class: "fh-side-title" }, [el("span", { text: "已激活套装" }), el("span", { class: "fh-muted", text: run.passives.includes("dabing") ? "大饼-1" : "" })]), ...(activeSets.length ? activeSets.map(s => el("div", { style: { fontSize: "12px", padding: "2px 0", color: s.color }, text: `★ ${s.name} (${s.activeTiers.map(t => `${t.count}件`).join("/")})` })) : [el("div", { class: "fh-muted", text: "尚未激活套装效果" })])]),
		run.nextBattleBuffs?.length || run.skipNextBattle ? el("div", { class: "fh-side-card" }, [el("div", { class: "fh-side-title", text: "下战生效丹药" }), el("div", { style: { fontSize: "11.5px", color: "#86efac" }, text: [...run.nextBattleBuffs.map(id => `【${ITEM_MAP[id]?.name}】`), ...(run.skipNextBattle ? ["【对敌计策】"] : [])].join(" ") })]) : null,
		el("div", { class: "fh-side-card", style: { flex: "1", minHeight: "100px" } }, [
			el("div", { class: "fh-side-title", text: "冒险日志" }),
			el(
				"div",
				{ class: "fh-log-list" },
				(run.logs || []).slice(0, 25).map(l => el("div", { text: l }))
			),
		]),
	]);

	root.appendChild(topbar);
	root.appendChild(el("div", { class: "fh-main" }, [stage, sidebar]));

	// 若刚战后回到地图且有待领战利品或待处理弹窗，自动弹出
	if (run.phase === "reward" && run.pendingReward) {
		setTimeout(() => openRewardModal(run, refresh), 40);
	} else if (run.pendingPrompts?.length) {
		setTimeout(() => runPrompts(), 40);
	}
}
