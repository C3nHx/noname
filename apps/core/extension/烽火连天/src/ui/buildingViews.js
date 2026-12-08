// 五大建筑弹窗、随机事件、战前备战、战后奖励与串行待处理提示队列
import { calcPrice, getPriceFactor } from "../constants.js";
import { DEPUTY_MAP, CAVALRY_DEPUTIES, ALL_DEPUTIES } from "../data/deputy.js";
import { EVENTS } from "../data/events.js";
import { ITEM_MAP } from "../data/items.js";
import { REALM_MAP } from "../data/realms.js";
import { SPIRIT_MAP } from "../data/spirits.js";
import { collectFloorDisplayedItemIds, getCardDisplayName, getCharInfo, getEligibleGeneralPool, isEquipCard, isMountCard, isTrickCard, makeDeckCard, pickOne, pickWeightedItem, randInt, rollCardChoices, rollCardTuple, sampleUnique } from "../core/helpers.js";
import { addCardToDeck, addDeputy, addGeneral, addLog, addMaxLife, changeAlignment, changeSilver, consumeOne, grantItem, grantRandomPill, healLife, loseLife, pushPrompt, removeCardFromDeck, removeGeneral, rollJiuweihu } from "../core/runState.js";
import { blacksmithDeleteCard, buyShopCard, buyShopItem, buyShopPickToken, departShop, ensureBlacksmithData, ensureCardShopData, ensureItemShopData, ensureRecruitData, ensureTreasureData, forgeCards, persuadeGeneral, pickTreasureItem, previewForgeChances, recruitByPickToken, recruitBySilver } from "../core/shop.js";
import { revealAllFog } from "../core/mapGen.js";
import { recordStat } from "../core/achievements.js";
import { getPickTokenCount, isSandboxGrowth } from "../core/spiritGrowth.js";
import { loadMeta, saveRun } from "../core/storage.js";
import { previewEnemySummary } from "../battle/controller.js";
import { getRealmBgUrl } from "./art.js";
import { el, openGeneralPickerModal, openModal, renderAvatar, renderDeckCard, renderGeneralChip, renderItemCard, showToast } from "./components.js";
import { iconText } from "./icons.js";

/** 串行处理 run.pendingPrompts（主动替换 / 三选一 / 删牌 / 换宝 / 消耗品选目标等） */
export function processPendingPrompts(run, onDone) {
	if (!run.pendingPrompts || !run.pendingPrompts.length) {
		onDone?.();
		return;
	}
	const p = run.pendingPrompts.shift();
	saveRun(run);
	const next = () => {
		saveRun(run);
		onDone?.();
		if (run.pendingPrompts.length) processPendingPrompts(run, onDone);
	};

	if (p.type === "replace_active") {
		const oldIt = ITEM_MAP[p.oldItemId];
		const newIt = ITEM_MAP[p.newItemId];
		if (!newIt) return next();
		const m = openModal({
			title: p.title || "替换主动宝物",
			subtitle: p.desc,
			closable: false,
			body: el("div", { class: "fh-card-grid wide" }, [
				oldIt
					? renderItemCard(oldIt, {
							badge: "当前装备",
							footer: el("button", {
								class: "fh-btn sm ghost",
								style: { marginTop: "6px" },
								text: "保留当前",
								onClick: () => {
									m.close();
									next();
								},
							}),
						})
					: null,
				renderItemCard(newIt, {
					badge: "新发现（已计入套装）",
					footer: el("button", {
						class: "fh-btn sm primary",
						style: { marginTop: "6px" },
						text: "替换为新宝物",
						onClick: () => {
							run.activeItem = newIt.id;
							if (newIt.id === "jiuweihu") rollJiuweihu(run);
							addLog(run, `主动宝物替换为【${newIt.name}】`);
							showToast(`已装备【${newIt.name}】`);
							m.close();
							next();
						},
					}),
				}),
			]),
		});
		return;
	}

	if (p.type === "card_choice") {
		let left = p.maxPick || 1;
		const picked = new Set();
		const grid = el("div", { class: "fh-card-grid" });
		let m;
		const rebuild = () => {
			grid.innerHTML = "";
			for (const c of p.cards || []) {
				const isPicked = picked.has(c.uid);
				grid.appendChild(
					renderDeckCard(c, {
						selected: isPicked,
						extra: el("div", { class: "fh-muted", text: isPicked ? "已领取" : "点击领取" }),
						onClick: () => {
							if (isPicked || left <= 0) return;
							picked.add(c.uid);
							left--;
							addCardToDeck(run, c, { source: p.title });
							showToast(`获得【${getCardDisplayName(c)}】`);
							if (left <= 0) {
								m.close();
								next();
							} else rebuild();
						},
					})
				);
			}
		};
		rebuild();
		m = openModal({
			title: p.title || "选择卡牌",
			subtitle: `${p.desc || ""}（可选 ${left} 张）`,
			closable: false,
			body: grid,
			footer: el("button", {
				class: "fh-btn ghost",
				text: "跳过",
				onClick: () => {
					m.close();
					next();
				},
			}),
		});
		return;
	}

	if (p.type === "deputy_choice") {
		let m;
		const grid = el("div", { class: "fh-card-grid" });
		for (const d of p.deputies || []) {
			grid.appendChild(
				el(
					"div",
					{
						class: "fh-pick-card",
						onClick: () => {
							addDeputy(run, d.id, { source: p.title });
							showToast(`副将【${d.name}】加入！`);
							m.close();
							next();
						},
					},
					[el("strong", { text: d.name, style: { color: "#93c5fd" } }), el("div", { class: "fh-muted", text: `体力 ${d.hp} · 可出战 ${d.uses || 3} 次 · AI托管` }), el("div", { style: { fontSize: "12px" }, text: d.desc })]
				)
			);
		}
		m = openModal({
			title: p.title,
			subtitle: p.desc,
			closable: false,
			body: grid,
			footer: el("button", {
				class: "fh-btn ghost",
				text: "放弃",
				onClick: () => {
					m.close();
					next();
				},
			}),
		});
		return;
	}

	if (p.type === "general_choice") {
		let m;
		const grid = el("div", { class: "fh-card-grid" });
		for (const gid of p.generals || []) {
			grid.appendChild(
				renderGeneralChip(gid, {
					onClick: () => {
						addGeneral(run, gid, { source: p.title, fromRecruit: true });
						showToast(`招募【${getCharInfo(gid).name}】！`);
						m.close();
						next();
					},
				})
			);
		}
		m = openModal({
			title: p.title,
			subtitle: p.desc,
			closable: false,
			body: grid,
			footer: el("button", {
				class: "fh-btn ghost",
				text: "放弃",
				onClick: () => {
					m.close();
					next();
				},
			}),
		});
		return;
	}

	if (p.type === "stone_boat") {
		const sel = new Set();
		const sumEl = el("div", { class: "fh-muted" });
		const grid = el("div", { class: "fh-card-grid tight" });
		let m;
		const currentSum = () => (p.cards || []).filter(c => sel.has(c.uid)).reduce((s, c) => s + (c.number || 0), 0);
		const rebuild = () => {
			sumEl.textContent = `已选点数和：${currentSum()} / 13`;
			grid.innerHTML = "";
			for (const c of p.cards || []) {
				const on = sel.has(c.uid);
				grid.appendChild(
					renderDeckCard(c, {
						selected: on,
						onClick: () => {
							if (on) sel.delete(c.uid);
							else if (currentSum() + c.number <= 13) sel.add(c.uid);
							else showToast("所选点数之和不能超过 13");
							rebuild();
						},
					})
				);
			}
		};
		rebuild();
		m = openModal({
			title: p.title,
			subtitle: p.desc,
			closable: false,
			body: [sumEl, grid],
			footer: el("button", {
				class: "fh-btn primary",
				text: "确认领取",
				onClick: () => {
					for (const c of p.cards || []) if (sel.has(c.uid)) addCardToDeck(run, c, { source: "【曹冲的石头船】" });
					m.close();
					next();
				},
			}),
		});
		return;
	}

	if (p.type === "swap_passive") {
		let m;
		const grid = el("div", { class: "fh-card-grid" });
		for (const pid of run.passives) {
			const it = ITEM_MAP[pid];
			if (!it) continue;
			grid.appendChild(
				renderItemCard(it, {
					footer: el("button", {
						class: "fh-btn sm primary",
						style: { marginTop: "6px" },
						text: "重铸此宝物",
						onClick: () => {
							const candidate = pickWeightedItem(run, {
								type: "被动",
								excludeIds: [pid],
								excludeCollected: true,
								softExcludeIds: collectFloorDisplayedItemIds(run),
							});
							if (!candidate) {
								showToast("没有可替换的未持有被动宝物");
								return;
							}
							run.passives = run.passives.filter(x => x !== pid);
							grantItem(run, candidate.id, { source: "重铸" });
							showToast(`【${it.name}】重铸为【${candidate.name}】！`);
							m.close();
							next();
						},
					}),
				})
			);
		}
		m = openModal({
			title: p.title,
			subtitle: p.desc,
			closable: false,
			body: grid,
			footer: el("button", {
				class: "fh-btn ghost",
				text: "不更换",
				onClick: () => {
					m.close();
					next();
				},
			}),
		});
		return;
	}

	if (p.type === "remove_card" || p.type === "mata_feiyan" || p.type === "liuqi_tizi" || p.type === "copy_card") {
		const isCopy = p.type === "copy_card";
		const filterFn = p.type === "mata_feiyan" ? c => isMountCard(c.name) : p.type === "liuqi_tizi" ? c => isTrickCard(c.name) : () => true;
		const list = run.deck.filter(filterFn);
		if (!list.length) return next();
		let remaining = p.count || 1;
		const grid = el("div", { class: "fh-card-grid tight" });
		let m;
		const rebuild = () => {
			grid.innerHTML = "";
			for (const c of run.deck.filter(filterFn)) {
				grid.appendChild(
					renderDeckCard(c, {
						onClick: () => {
							if (p.consumeItem) consumeOne(run, p.consumeItem);
							if (isCopy) {
								addCardToDeck(run, [c.suit, c.number, c.name, c.nature], { source: p.title || "复制" });
								showToast(`已复制【${getCardDisplayName(c)}】！`);
								m.close();
								next();
								return;
							}
							if (run.deck.length <= 4) {
								showToast("私人牌堆至少保留 4 张");
								return;
							}
							removeCardFromDeck(run, c.uid);
							addLog(run, `${p.title} 删除了【${getCardDisplayName(c)}】`);
							if (p.type === "mata_feiyan" || p.type === "liuqi_tizi") {
								const primary = Math.random() < 0.25 ? "主动" : "被动";
								const alt = primary === "主动" ? "被动" : "主动";
								const softIds = collectFloorDisplayedItemIds(run);
								const rewardIt = pickWeightedItem(run, { type: primary, softExcludeIds: softIds }) || pickWeightedItem(run, { type: alt, softExcludeIds: softIds });
								if (rewardIt) {
									grantItem(run, rewardIt.id, { source: p.title });
									showToast(`获得【${rewardIt.name}】！`);
								}
								m.close();
								next();
								return;
							}
							remaining--;
							showToast(`已删除【${getCardDisplayName(c)}】`);
							if (remaining <= 0) {
								m.close();
								next();
							} else rebuild();
						},
					})
				);
			}
		};
		rebuild();
		m = openModal({
			title: p.title,
			subtitle: `${p.desc}${remaining > 1 ? `（还需选 ${remaining} 张）` : ""}`,
			closable: false,
			body: grid,
			footer: el("button", {
				class: "fh-btn ghost",
				text: "取消 / 跳过",
				onClick: () => {
					m.close();
					next();
				},
			}),
		});
		return;
	}

	if (p.type === "dengai_hongxin" || p.type === "sunce_hongjin" || p.type === "gaoshun_mianju") {
		const sel = new Set();
		const minPick = p.type === "sunce_hongjin" ? 2 : 1;
		const maxPick = p.type === "dengai_hongxin" ? 3 : p.type === "sunce_hongjin" ? 2 : 99;
		const filterFn = p.type === "dengai_hongxin" ? c => c.suit === "heart" : p.type === "sunce_hongjin" ? c => c.suit === "heart" || c.suit === "diamond" : c => c.name === "jiu";
		const grid = el("div", { class: "fh-card-grid tight" });
		let confirmBtn;
		let m;
		const rebuild = () => {
			grid.innerHTML = "";
			for (const c of run.deck.filter(filterFn)) {
				const on = sel.has(c.uid);
				grid.appendChild(
					renderDeckCard(c, {
						selected: on,
						onClick: () => {
							if (on) sel.delete(c.uid);
							else if (sel.size < maxPick) sel.add(c.uid);
							rebuild();
						},
					})
				);
			}
			if (confirmBtn) confirmBtn.disabled = sel.size < minPick;
		};
		confirmBtn = el("button", {
			class: "fh-btn primary",
			text: "确认转换",
			disabled: true,
			onClick: () => {
				if (p.consumeItem) consumeOne(run, p.consumeItem);
				const cnt = sel.size;
				for (const id of sel) removeCardFromDeck(run, id);
				if (p.type === "dengai_hongxin") {
					addCardToDeck(run, [pickOne(["spade", "diamond"]), pickOne([3, 4, 11]), "shunshou"], { source: "【邓艾的红心】" });
					showToast("获得【顺手牵羊】！");
				} else if (p.type === "sunce_hongjin") {
					addCardToDeck(run, [pickOne(["spade", "club", "diamond"]), 1, "juedou"], { source: "【孙策的红巾】" });
					showToast("获得【决斗】！");
				} else {
					for (let i = 0; i < cnt; i++) {
						addCardToDeck(run, [pickOne(["spade", "heart", "club", "diamond"]), randInt(2, 13), "sha"], { source: "【高顺的面具】" });
					}
					showToast(`已将 ${cnt} 张【酒】替换为【杀】！`);
				}
				m.close();
				next();
			},
		});
		rebuild();
		m = openModal({
			title: p.title,
			subtitle: p.desc,
			closable: false,
			body: grid,
			footer: [
				el("button", {
					class: "fh-btn ghost",
					text: "取消",
					onClick: () => {
						m.close();
						next();
					},
				}),
				confirmBtn,
			],
		});
		return;
	}

	if (p.type === "zhoufei_konghou") {
		let m;
		const btns = (p.numbers || []).map(num =>
			el(
				"button",
				{
					class: "fh-choice-btn",
					onClick: () => {
						const matches = run.deck.filter(c => c.number === num).slice(0, 2);
						if (matches.length < 2) return;
						for (const c of matches) removeCardFromDeck(run, c.uid);
						const t = rollCardTuple("rare");
						addCardToDeck(run, [t[0], num, t[2], t[3]], { source: "【周妃的箜篌】" });
						showToast(`合成点数 ${num} 的新卡牌！`);
						m.close();
						next();
					},
				},
				[el("span", { text: `删除 2 张点数 ${num} 的卡牌` }), el("span", { class: "fh-muted", text: `→ 随机获得 1 张点数 ${num} 高级牌` })]
			)
		);
		m = openModal({
			title: p.title,
			subtitle: p.desc,
			narrow: true,
			closable: false,
			body: btns,
			footer: el("button", {
				class: "fh-btn ghost",
				text: "跳过",
				onClick: () => {
					m.close();
					next();
				},
			}),
		});
		return;
	}

	if (p.type === "remove_general") {
		let m;
		const grid = el("div", { class: "fh-card-grid" });
		for (const gid of run.generals) {
			grid.appendChild(
				renderGeneralChip(gid, {
					onClick: () => {
						if (run.generals.length <= 1) return;
						if (p.consumeItem) consumeOne(run, p.consumeItem);
						const name = getCharInfo(gid).name;
						removeGeneral(run, gid);
						if (Array.isArray(p.rewardSilver)) {
							const s = randInt(p.rewardSilver[0], p.rewardSilver[1]);
							changeSilver(run, s, p.title);
							showToast(`移除【${name}】，获得 ${s} 碎银！`);
						} else if (typeof p.rewardSilver === "number") {
							changeSilver(run, p.rewardSilver, p.title);
							showToast(`移除【${name}】，获得 ${p.rewardSilver} 碎银！`);
						} else {
							showToast(`已移除【${name}】`);
						}
						m.close();
						next();
					},
				})
			);
		}
		m = openModal({
			title: p.title,
			subtitle: p.desc,
			closable: false,
			body: grid,
			footer: el("button", {
				class: "fh-btn ghost",
				text: "取消",
				onClick: () => {
					m.close();
					next();
				},
			}),
		});
		return;
	}

	next();
}

/** 1. 铁匠铺弹窗 */
export function openBlacksmithModal(run, cell, { onRefresh, onStartBattle }) {
	const data = ensureBlacksmithData(run, cell);
	let mode = "forge";
	const selected = new Set();
	const wrap = el("div");
	let m;

	function render() {
		wrap.innerHTML = "";
		wrap.appendChild(
			el("div", { class: "fh-row-between", style: { marginBottom: "10px", flexWrap: "wrap" } }, [
				el("div", { class: "fh-tabs" }, [
					el("button", {
						class: `fh-tab${mode === "forge" ? " active" : ""}`,
						text: `锻造卡牌 (剩 ${data.forgesLeft} 次)`,
						onClick: () => {
							mode = "forge";
							selected.clear();
							render();
						},
					}),
					el("button", {
						class: `fh-tab${mode === "delete" ? " active" : ""}`,
						text: `精简删牌 (免费 ${data.freeDeletes} 次)`,
						onClick: () => {
							mode = "delete";
							selected.clear();
							render();
						},
					}),
				]),
				!data.robbed
					? el("button", {
							class: "fh-btn sm danger",
							text: "⚔ 挑战铁匠（彩蛋）",
							onClick: () => {
								m.close();
								onStartBattle({
									kind: "rob",
									npcType: "blacksmith",
									r: cell.r,
									c: cell.c,
									label: "挑战·隐世铁匠",
									desc: "彩蛋首领战：铁匠披挂蒲元神兵与重甲，拥有【神铸】【淬火】【震甲】（拆其装备可大幅削弱输出）。胜出：残暴 +10、140 碎银、宝物三选一、直夺 1 把随机【蒲元神兵】+ 装备三选一！",
									rewardSilver: 140,
									rewardItem: true,
								});
							},
						})
					: null,
			])
		);

		if (mode === "forge") {
			const cost = selected.size ? calcPrice([0, 30, 50, 75][selected.size], run) : 0;
			const selCards = [...selected].map(id => run.deck.find(c => c.uid === id)).filter(Boolean);
			const fc = previewForgeChances(selCards);
			const chanceHint = selected.size ? `当前预计概率：蒲元神兵 ${Math.round(fc.puyuan * 100)}% · 高级/逐鹿 ${Math.round(fc.rare * 100)}% · 常规 ${Math.round(fc.common * 100)}%` : "选择 1–3 张材料牌锻造成 1 张新牌（已选 0/3）。材料越多/越稀有，出高级牌或蒲元神兵概率越高！";
			wrap.appendChild(
				el("div", { class: "fh-side-card fh-row-between", style: { marginBottom: "10px" } }, [
					el("div", { class: "fh-muted", text: chanceHint }),
					el("button", {
						class: "fh-btn primary",
						text: selected.size ? `锻造 (${cost} 碎银)` : "选择材料",
						disabled: !selected.size || data.forgesLeft <= 0 || run.silver < cost,
						onClick: () => {
							const res = forgeCards(run, cell, [...selected]);
							showToast(res.msg);
							if (res.ok) {
								selected.clear();
								onRefresh?.();
								render();
							}
						},
					}),
				])
			);
		} else {
			const delCost = data.freeDeletes > 0 ? 0 : calcPrice(45 + data.paidDeletesUsed * 25, run);
			wrap.appendChild(el("div", { class: "fh-side-card", style: { marginBottom: "10px", fontSize: "12px", color: "#d8c8aa" }, text: delCost === 0 ? `点击下方卡牌免费删除（剩余 ${data.freeDeletes} 次，持有【蒲元的锻锤】+1 次）` : `点击下方卡牌删除（本次费用：${delCost} 碎银，碎银余额：${run.silver}）` }));
		}

		const grid = el("div", { class: "fh-card-grid tight" });
		for (const c of run.deck) {
			const on = selected.has(c.uid);
			grid.appendChild(
				renderDeckCard(c, {
					selected: on,
					onClick: () => {
						if (mode === "forge") {
							if (on) selected.delete(c.uid);
							else if (selected.size < 3) selected.add(c.uid);
							render();
						} else {
							const res = blacksmithDeleteCard(run, cell, c.uid);
							showToast(res.msg);
							if (res.ok) {
								onRefresh?.();
								render();
							}
						}
					},
				})
			);
		}
		wrap.appendChild(grid);
	}
	render();
	onRefresh?.();
	m = openModal({
		title: el("span", { class: "fh-ico-text", style: { gap: "8px" } }, [renderAvatar("fh_npc_smith", "铁匠", false, { size: "sm", borderColor: "#f59e0b" }), iconText("anvil", "铁匠铺 · 隐世铁匠", { size: 16, color: "#fbbf24" })]),
		subtitle: `当前碎银：${run.silver} · 价格倍率 ${Math.round(getPriceFactor(run) * 100)}%`,
		body: wrap,
	});
}

/** 2. 卡牌商人弹窗（上 3 高级 + 下 5 普通；Roguelike 一次性遭遇，离开后商人消失不可回头购买） */
export function openCardShopModal(run, cell, { onRefresh, onStartBattle, onOpenDeck, onOpenBag } = {}) {
	const data = ensureCardShopData(run, cell);
	const wrap = el("div");
	let m;
	let closed = false;

	const leaveShop = ({ silent = false } = {}) => {
		if (closed) return;
		closed = true;
		departShop(run, cell, { keepStockForBattle: false, silent });
		m?.close();
		if (!silent) showToast("卡牌商人已收摊离去");
		onRefresh?.();
	};

	function render() {
		wrap.innerHTML = "";
		wrap.appendChild(
			el("div", { class: "fh-row-between", style: { marginBottom: "8px", flexWrap: "wrap", gap: "6px" } }, [
				el("span", { class: "fh-muted", text: `碎银余额：${run.silver}${run.passives.includes("hucheer_mianzhao") ? " · 【胡车儿的面罩】装备免费！" : ""}${run.passives.includes("mizhu_zhangben") ? ` · 【糜竺的账本】8折 & 补货(${data.refilled}/5)` : ""}` }),
				el("div", { class: "fh-row", style: { gap: "6px", flexWrap: "wrap" } }, [
					onOpenDeck
						? el("button", {
								class: "fh-btn sm ghost",
								text: `牌堆 (${run.deck.length})`,
								onClick: () => onOpenDeck(),
							})
						: null,
					onOpenBag
						? el("button", {
								class: "fh-btn sm ghost",
								text: "背包",
								onClick: () =>
									onOpenBag({
										onRefresh: () => {
											onRefresh?.();
											if (!closed) render();
										},
										onTriggerBattle: trigBattle => {
											leaveShop({ silent: true });
											onStartBattle?.(trigBattle);
										},
										onClose: () => {
											onRefresh?.();
											if (!closed) render();
										},
									}),
							})
						: null,
					!data.robbed
						? el("button", {
								class: "fh-btn sm danger",
								text: "⚔ 挑战商人",
								onClick: () => {
									if (closed) return;
									closed = true;
									departShop(run, cell, { keepStockForBattle: true });
									m.close();
									onRefresh?.();
									onStartBattle({
										kind: "rob",
										npcType: "card_shop",
										r: cell.r,
										c: cell.c,
										label: "挑战·卡牌商人",
										desc: "彩蛋首领战：商人拥有【货架】【移花】【奇货】，每回合直接从本店未售存货抽牌作战！胜出：残暴 +10、130 碎银、宝物三选一、白嫖 1 张本店未售高级牌 + 黑市三选一！",
										rewardSilver: 130,
										rewardItem: true,
									});
								},
							})
						: null,
				]),
			])
		);

		const renderRow = (title, slots) => {
			wrap.appendChild(el("div", { class: "fh-side-title", style: { marginTop: "6px" }, text: title }));
			const grid = el("div", { class: "fh-card-grid tight" });
			for (const slot of slots) {
				const price = calcPrice(slot.basePrice, run, { isShopItem: true, isEquipCard: isEquipCard(slot.card.name) });
				const btn = el("button", {
					class: `fh-btn sm ${slot.sold ? "ghost" : run.silver >= price ? "primary" : "ghost"}`,
					style: { marginTop: "6px" },
					text: slot.sold ? "已售罄" : price === 0 ? "免费领取" : `${price} 碎银`,
					disabled: slot.sold || run.silver < price,
					onClick: () => {
						const res = buyShopCard(run, cell, slot);
						showToast(res.msg);
						if (res.ok) {
							onRefresh?.();
							render();
						}
					},
				});
				grid.appendChild(renderDeckCard(slot.card, { extra: btn }));
			}
			wrap.appendChild(grid);
		};
		renderRow("高级卡牌栏（3 格）", data.high);
		renderRow("普通卡牌栏（5 格）", data.low);
	}
	render();
	onRefresh?.();
	m = openModal({
		title: el("span", { class: "fh-ico-text", style: { gap: "8px" } }, [renderAvatar("fh_npc_merchant", "商贾", false, { size: "sm", borderColor: "#67e8f9" }), iconText("cards", "卡牌商人 · 黑市大商", { size: 16, color: "#67e8f9" })]),
		subtitle: "购买的卡牌直接加入私人牌堆 · 行商过客，离店后即消失不可回头购买",
		closable: false,
		body: wrap,
		footer: [
			el("span", { class: "fh-muted", style: { marginRight: "auto", color: "#fcd34d", fontSize: "12px" }, text: "⚠ 离开商铺后卡牌商人即刻收摊离去，无法回头再购" }),
			el("button", {
				class: "fh-btn ghost",
				text: "离开商铺（商人离去）",
				onClick: () => leaveShop(),
			}),
		],
	});
}

/** 3. 宝物商人弹窗（上 3 高级 + 下 5 普通含副将；Roguelike 一次性遭遇，离开后商人消失不可回头购买） */
export function openItemShopModal(run, cell, { onRefresh, onStartBattle, onProcessPrompts, onOpenSets, onOpenDeck, onOpenBag } = {}) {
	const data = ensureItemShopData(run, cell);
	const wrap = el("div");
	let m;
	let closed = false;

	const leaveShop = ({ silent = false } = {}) => {
		if (closed) return;
		closed = true;
		departShop(run, cell, { keepStockForBattle: false, silent });
		m?.close();
		if (!silent) showToast("宝物商人已收摊离去");
		onRefresh?.();
		if (run.pendingPrompts.length) onProcessPrompts?.();
	};

	function render() {
		wrap.innerHTML = "";
		wrap.appendChild(
			el("div", { class: "fh-row-between", style: { marginBottom: "8px", flexWrap: "wrap", gap: "6px" } }, [
				el("span", { class: "fh-muted", text: `碎银余额：${run.silver}${run.passives.includes("mizhu_zhangben") ? ` · 【糜竺的账本】8折 & 补货(${data.refilled}/5)` : ""}` }),
				el("div", { class: "fh-row", style: { gap: "6px", flexWrap: "wrap" } }, [
					onOpenSets
						? el("button", {
								class: "fh-btn sm ghost",
								text: "套装",
								onClick: () => onOpenSets(),
							})
						: null,
					onOpenDeck
						? el("button", {
								class: "fh-btn sm ghost",
								text: `牌堆 (${run.deck.length})`,
								onClick: () => onOpenDeck(),
							})
						: null,
					onOpenBag
						? el("button", {
								class: "fh-btn sm ghost",
								text: "背包",
								onClick: () =>
									onOpenBag({
										onRefresh: () => {
											onRefresh?.();
											if (!closed) render();
										},
										onTriggerBattle: trigBattle => {
											leaveShop({ silent: true });
											onStartBattle?.(trigBattle);
										},
										onClose: () => {
											onRefresh?.();
											if (!closed) render();
										},
									}),
							})
						: null,
					!data.robbed
						? el("button", {
								class: "fh-btn sm danger",
								text: "⚔ 挑战商人",
								onClick: () => {
									if (closed) return;
									closed = true;
									departShop(run, cell, { keepStockForBattle: true });
									m.close();
									onRefresh?.();
									onStartBattle({
										kind: "rob",
										npcType: "item_shop",
										r: cell.r,
										c: cell.c,
										label: "挑战·宝物商人",
										desc: "彩蛋首领战：商人持有 3 枚【散财】金印与 1~2 件随机镇店秘宝，每击落 1 枚金印战后额外 +25 碎银！胜出：残暴 +10、150 碎银、宝物三选一、白嫖 1 件本店未售宝物！",
										rewardSilver: 150,
										rewardItem: true,
									});
								},
							})
						: null,
				]),
			])
		);

		const renderRow = (title, slots) => {
			wrap.appendChild(el("div", { class: "fh-side-title", style: { marginTop: "8px" }, text: title }));
			const grid = el("div", { class: "fh-card-grid" });
			for (const slot of slots) {
				const price = calcPrice(slot.basePrice, run, { isShopItem: true });
				const btn = el("button", {
					class: `fh-btn sm ${slot.sold ? "ghost" : run.silver >= price ? "primary" : "ghost"}`,
					style: { marginTop: "6px" },
					text: slot.sold ? "已售罄" : `${price} 碎银`,
					disabled: slot.sold || run.silver < price,
					onClick: () => {
						const res = buyShopItem(run, cell, slot);
						showToast(res.msg);
						if (res.ok) {
							onRefresh?.();
							if (run.pendingPrompts.length) {
								onProcessPrompts?.(() => {
									onRefresh?.();
									if (!closed) render();
								});
							} else render();
						}
					},
				});
				if (slot.kind === "deputy") {
					const dep = DEPUTY_MAP[slot.deputyId];
					grid.appendChild(el("div", { class: `fh-pick-card${slot.sold ? " sold" : ""}` }, [el("div", { class: "fh-row", style: { alignItems: "flex-start", gap: "10px" } }, [renderAvatar(dep.id, dep.name, false, { size: "sm", borderColor: "#60a5fa" }), el("div", { style: { flex: "1", minWidth: "0" } }, [el("div", { class: "fh-row-between", style: { gap: "6px" } }, [el("strong", { text: dep.name, style: { color: "#93c5fd" } }), el("span", { class: "fh-tag xs", text: "AI副将", style: { color: "#86efac", flexShrink: "0" } })]), el("div", { class: "fh-muted", style: { marginTop: "2px" }, text: `体力 ${dep.hp} · 可出战 ${dep.uses} 次` })])]), el("div", { style: { fontSize: "11.5px", color: "#e8dcc4", marginTop: "3px" }, text: dep.desc }), btn]));
				} else {
					const it = ITEM_MAP[slot.itemId];
					if (it) grid.appendChild(renderItemCard(it, { sold: slot.sold, footer: btn }));
				}
			}
			wrap.appendChild(grid);
		};
		renderRow("高级宝物栏（3 格）", data.high);
		renderRow("普通宝物与副将栏（5 格）", data.low);

		// 限购 1 枚跨局【点将令】
		const tokenPrice = calcPrice(140, run, { isShopItem: true });
		const metaNow = loadMeta();
		wrap.appendChild(el("div", { class: "fh-side-title", style: { marginTop: "8px" }, text: "秘宝专柜（每层限购 1 枚）" }));
		wrap.appendChild(
			el("div", { class: "fh-side-card fh-row-between", style: { flexWrap: "wrap", gap: "8px" } }, [
				el("div", {}, [el("strong", { style: { color: "#facc15" } }, [iconText("token", "点将令 ×1", { size: 15, color: "#facc15" })]), el("div", { class: "fh-muted", text: `可在开局向导或招募台自定义指定任意武将（跨局保存，当前持有 ${getPickTokenCount(metaNow)} 枚）` })]),
				el("button", {
					class: `fh-btn sm ${data.pickTokenSold ? "ghost" : run.silver >= tokenPrice ? "primary" : "ghost"}`,
					disabled: !!data.pickTokenSold || run.silver < tokenPrice,
					text: data.pickTokenSold ? "已售罄" : `${tokenPrice} 碎银`,
					onClick: () => {
						const r = buyShopPickToken(run, cell);
						showToast(r.msg);
						if (r.ok) {
							onRefresh?.();
							render();
						}
					},
				}),
			])
		);
	}
	render();
	onRefresh?.();
	m = openModal({
		title: el("span", { class: "fh-ico-text", style: { gap: "8px" } }, [renderAvatar("fh_npc_merchant", "商贾", false, { size: "sm", borderColor: "#fbbf24" }), iconText("vase", "宝物商人 · 黑市大商", { size: 16, color: "#fbbf24" })]),
		subtitle: "纯碎银交易（仁义降价、残暴涨价）· 行商过客，离店后即消失不可回头购买",
		closable: false,
		body: wrap,
		footer: [
			el("span", { class: "fh-muted", style: { marginRight: "auto", color: "#fcd34d", fontSize: "12px" }, text: "⚠ 离开商铺后宝物商人即刻收摊离去，无法回头再购" }),
			el("button", {
				class: "fh-btn ghost",
				text: "离开商铺（商人离去）",
				onClick: () => leaveShop(),
			}),
		],
	});
	// 若遭遇触发了【木牛流马】，先弹出提示
	if (run.pendingPrompts.length) {
		onProcessPrompts?.(() => {
			onRefresh?.();
			if (!closed) render();
		});
	}
}

/** 4. 招募台弹窗（财力招募 / 武力降伏 / 名士游说） */
export function openRecruitModal(run, cell, { onRefresh, onStartBattle, onProcessPrompts }) {
	const data = ensureRecruitData(run, cell);
	const wrap = el("div");
	let m;

	function render() {
		wrap.innerHTML = "";
		if (data.done) {
			wrap.appendChild(el("div", { class: "fh-muted", text: "本层招募台已完成招募。" }));
			return;
		}
		wrap.appendChild(el("div", { class: "fh-side-title", text: "方式一：三选一招募（财力招募 或 武力降伏）" }));
		const grid = el("div", { class: "fh-card-grid wide", style: { marginBottom: "14px" } });
		for (const c of data.candidates) {
			const cost = calcPrice(c.basePrice, run);
			const btns = el("div", { class: "fh-row", style: { marginTop: "6px" } }, [
				el("button", {
					class: "fh-btn sm primary",
					text: `财力 (${cost})`,
					disabled: run.silver < cost,
					onClick: () => {
						const res = recruitBySilver(run, cell, c.id);
						showToast(res.msg);
						if (res.ok) {
							m.close();
							onRefresh?.();
							onProcessPrompts?.();
						}
					},
				}),
				el("button", {
					class: "fh-btn sm danger",
					text: "⚔ 武力降伏",
					onClick: () => {
						m.close();
						onStartBattle({
							kind: "recruit",
							recruitCharId: c.id,
							r: cell.r,
							c: cell.c,
							label: `降伏·${getCharInfo(c.id).name}`,
							desc: "以武服人：目标名将披挂护甲与 1 件随机装备，并拥有【试炼】（每回合首受 ≥2 伤害时 -1 并摸 1 牌）。胜出即可免费招入麾下！",
							rewardSilver: 50,
						});
					},
				}),
			]);
			grid.appendChild(renderGeneralChip(c.id, { extra: btns }));
		}
		wrap.appendChild(grid);

		const pCost = calcPrice(95, run);
		wrap.appendChild(el("div", { class: "fh-side-title", text: `方式二：名士游说（${pCost} 碎银定向招募${run.passives.includes("xushao_mingdan") ? " · 【许劭的名单】额外 +1 名！" : ""}）` }));
		const conds = [
			["wei", "魏国名士"],
			["shu", "蜀国英杰"],
			["wu", "吴国俊才"],
			["qun", "群雄豪侠"],
			["female", "巾帼红颜"],
			["tank", "高血盾将 (≥4血)"],
		];
		wrap.appendChild(
			el(
				"div",
				{ class: "fh-row", style: { flexWrap: "wrap", gap: "8px" } },
				conds.map(([key, label]) =>
					el("button", {
						class: "fh-btn sm",
						text: `${label} (${pCost})`,
						disabled: run.silver < pCost,
						onClick: () => {
							const res = persuadeGeneral(run, cell, key);
							showToast(res.msg);
							if (res.ok) {
								m.close();
								onRefresh?.();
								onProcessPrompts?.();
							}
						},
					})
				)
			)
		);

		const metaNow = loadMeta();
		const sandboxOn = isSandboxGrowth(metaNow);
		const tokens = getPickTokenCount(metaNow);
		wrap.appendChild(el("div", { class: "fh-side-title", style: { marginTop: "14px" }, text: `方式三：点将令定向招募（${sandboxOn ? "沙盒免消耗" : `当前持有 ${tokens} 枚`}）` }));
		wrap.appendChild(
			el("div", { class: "fh-side-card fh-row-between", style: { flexWrap: "wrap", gap: "8px" } }, [
				el("div", { class: "fh-muted", text: "消耗 1 枚【点将令】从完整武将池中搜索并直接招募指定主将入队（自动跳过已有同名武将）。" }),
				el(
					"button",
					{
						class: `fh-btn sm ${sandboxOn || tokens > 0 ? "primary" : "ghost"}`,
						disabled: !sandboxOn && tokens <= 0,
						onClick: () => {
							openGeneralPickerModal({
								title: iconText("token", "招募台 · 点将令定向招募", { size: 16, color: "#fbbf24" }),
								subtitle: sandboxOn ? "沙盒模式已开启：免费招募任意武将。" : `确认后将消耗 1 枚【点将令】（当前 ${tokens} 枚）并完成本层招募。`,
								owned: run.generals,
								isInitial: false,
								confirmLabel: sandboxOn ? "免费招募" : "消耗1令招募",
								onPick: gid => {
									const res = recruitByPickToken(run, cell, gid);
									showToast(res.msg);
									if (res.ok) {
										m.close();
										onRefresh?.();
										onProcessPrompts?.();
									}
								},
							});
						},
					},
					[iconText("token", sandboxOn ? "自由点将招募" : `使用点将令 (${tokens})`, { size: 13, color: sandboxOn || tokens > 0 ? "#1c1306" : "#d4aa60" })]
				),
			])
		);
	}
	render();
	m = openModal({ title: "招募台", subtitle: `当前碎银：${run.silver} · 已有主将：${run.generals.length} 名`, body: wrap });
}

/** 5. 宝物台弹窗 */
export function openTreasureModal(run, cell, { onRefresh, onProcessPrompts }) {
	const data = ensureTreasureData(run, cell);
	if (data.picked) {
		showToast("此宝物台已领取完毕");
		return;
	}
	const hasPanda = run.activeItem === "xiaoxiongmao" || (run.activeItem === "jiuweihu" && run.jiuweihuActiveId === "xiaoxiongmao");
	let m;
	const grid = el("div", { class: "fh-card-grid wide" });
	for (const id of data.choices) {
		const it = ITEM_MAP[id];
		if (!it) continue;
		grid.appendChild(
			renderItemCard(it, {
				footer: el("button", {
					class: "fh-btn sm primary",
					style: { marginTop: "8px" },
					text: "领取此宝物",
					onClick: () => {
						const res = pickTreasureItem(run, cell, id);
						showToast(res.msg);
						m.close();
						onRefresh?.();
						onProcessPrompts?.();
					},
				}),
			})
		);
	}
	m = openModal({
		title: data.special ? "★ 特殊高级宝物台 ★" : "宝物台",
		subtitle: hasPanda ? "已装备【小熊猫】：选择后还将随机附赠 1 件未选宝物！" : "从三件宝物中免费挑选一件",
		body: grid,
	});
}

/** 6. 随机事件弹窗（联动【空城绝唱】） */
export function openEventModal(run, cell, { onRefresh, onStartBattle, onProcessPrompts }) {
	if (cell.cleared) return;
	const ev = EVENTS.find(e => e.id === cell.data?.eventId) || pickOne(EVENTS);
	run.stats.events++;
	recordStat("eventsVisited", 1, true, run.difficulty);

	// 【空城绝唱】：碰到事件房后，选择牌堆一张牌并删除
	if (run.passives.includes("kongcheng_juechang") && !cell.data?.kongchengDone) {
		cell.data = cell.data || {};
		cell.data.kongchengDone = true;
		pushPrompt(run, { type: "remove_card", count: 1, title: "【空城绝唱】触发", desc: "遭遇事件房，可选择删除私人牌堆中 1 张牌。" });
	}

	let m;
	const checkReq = req => {
		if (!req) return { ok: true };
		if (req.minSilver && run.silver < req.minSilver) return { ok: false, reason: `需碎银 ≥ ${req.minSilver}` };
		if (req.minRenyi && run.renyi < req.minRenyi) return { ok: false, reason: `需仁义 ≥ ${req.minRenyi}` };
		if (req.minCanbao && run.canbao < req.minCanbao) return { ok: false, reason: `需残暴 ≥ ${req.minCanbao}` };
		if (req.minPassives && run.passives.length < req.minPassives) return { ok: false, reason: `需被动宝物 ≥ ${req.minPassives}` };
		if (req.minLife && run.hp < req.minLife) return { ok: false, reason: `需体力 ≥ ${req.minLife}` };
		if (req.minGenerals && run.generals.length < req.minGenerals) return { ok: false, reason: `需主将 ≥ ${req.minGenerals}` };
		return { ok: true };
	};

	const choiceNodes = ev.choices.map(ch => {
		const chk = checkReq(ch.req);
		return el(
			"button",
			{
				class: "fh-choice-btn",
				disabled: !chk.ok,
				onClick: () => {
					cell.cleared = true;
					const ef = ch.effect || {};
					if (ef.silver) changeSilver(run, ef.silver, `事件·${ev.title}`);
					if (ef.renyi || ef.canbao) changeAlignment(run, { renyi: ef.renyi || 0, canbao: ef.canbao || 0 });
					if (ef.healLife) healLife(run, ef.healLife);
					if (ef.addMaxLife) addMaxLife(run, ef.addMaxLife);
					if (ef.loseLife) loseLife(run, ef.loseLife);
					if (ef.revealAllFog) revealAllFog(run.map);
					if (ef.addCard) addCardToDeck(run, ef.addCard, { source: ev.title });
					if (ef.addCard2) addCardToDeck(run, ef.addCard2, { source: ev.title });
					if (ef.addPuyuanWeapon) addCardToDeck(run, rollCardTuple("puyuan"), { source: ev.title });
					if (ef.addRandomMount) addCardToDeck(run, rollCardTuple("mount"), { source: ev.title });
					if (ef.giveItem) grantItem(run, ef.giveItem, { source: ev.title });
					if (ef.giveItem2) grantItem(run, ef.giveItem2, { source: ev.title });
					if (ef.randomPill) grantRandomPill(run, ef.randomPill, ev.title);
					if (ef.riskyPill) {
						grantRandomPill(run, ef.riskyPill, ev.title);
						if (Math.random() < 0.5 && run.hp > 1) {
							loseLife(run, 1);
							showToast("丹炉炸裂，失去 1 点将灵体力！");
						}
					}
					if (ef.randomDeputy) addDeputy(run, pickOne(ALL_DEPUTIES).id, { source: ev.title });
					if (ef.randomCavalry) addDeputy(run, pickOne(CAVALRY_DEPUTIES).id, { source: ev.title });
					if (ef.recruitGeneral) {
						const g = pickOne(getEligibleGeneralPool({ owned: run.generals }));
						if (g) addGeneral(run, g, { source: ev.title, fromRecruit: true });
					}
					if (ef.recruitChoice) {
						const gs = sampleUnique(getEligibleGeneralPool({ owned: run.generals }), 3);
						pushPrompt(run, { type: "general_choice", title: ev.title, desc: "选择一名武将加入队伍。", generals: gs });
					}
					if (ef.randomItem) {
						const softIds = collectFloorDisplayedItemIds(run, cell);
						const it = pickWeightedItem(run, { ...ef.randomItem, softExcludeIds: softIds });
						if (it) grantItem(run, it.id, { source: ev.title });
						else changeSilver(run, 80, `${ev.title} 宝物折算`);
					}
					if (ef.cardChoice) {
						pushPrompt(run, {
							type: "card_choice",
							title: ev.title,
							desc: "选择卡牌加入私人牌堆。",
							cards: rollCardChoices(ef.cardChoice, 3),
							maxPick: run.passives.includes("zhouyu_toukui") ? 2 : 1,
						});
					}
					if (ef.removeCardCount) {
						pushPrompt(run, { type: "remove_card", count: ef.removeCardCount, title: ev.title, desc: `选择删除 ${ef.removeCardCount} 张卡牌。` });
					}
					if (ef.copyCard) {
						pushPrompt(run, { type: "copy_card", title: ev.title, desc: "选择 1 张卡牌复制加入牌堆。" });
					}
					if (ef.swapPassive) {
						pushPrompt(run, { type: "swap_passive", title: ev.title, desc: "选择 1 件被动宝物重铸为新宝物。" });
					}
					if (ef.removeGeneralSilver) {
						pushPrompt(run, { type: "remove_general", rewardSilver: ef.removeGeneralSilver, title: ev.title, desc: `删除 1 名武将获得 ${ef.removeGeneralSilver} 碎银。` });
					}
					if (ef.gambleSilver) {
						changeSilver(run, -ef.gambleSilver.bet, "博戏押注");
						if (Math.random() < ef.gambleSilver.chance) {
							changeSilver(run, ef.gambleSilver.win, "博戏获胜");
							showToast(`大获全胜！赢得 ${ef.gambleSilver.win} 碎银！`);
						} else {
							showToast("手气欠佳，惜败离场……");
						}
					}
					if (ef.gambleItem) {
						changeSilver(run, -ef.gambleItem.bet, "博戏押注");
						if (Math.random() < ef.gambleItem.chance) {
							const primary = Math.random() < 0.25 ? "主动" : "被动";
							const alt = primary === "主动" ? "被动" : "主动";
							const softIds = collectFloorDisplayedItemIds(run, cell);
							const it = pickWeightedItem(run, { type: primary, softExcludeIds: softIds }) || pickWeightedItem(run, { type: alt, softExcludeIds: softIds });
							if (it) {
								grantItem(run, it.id, { source: "博戏获胜" });
								showToast(`中奖！获得【${it.name}】！`);
							}
						} else {
							showToast("空碗！未能中奖……");
						}
					}
					addLog(run, `事件【${ev.title}】：选择「${ch.label}」`);
					saveRun(run);
					m.close();
					onRefresh?.();
					if (ef.battle) {
						onStartBattle({ kind: ef.battle.elite ? "elite" : "minion", r: cell.r, c: cell.c, ...ef.battle });
					} else {
						onProcessPrompts?.();
					}
				},
			},
			[el("div", {}, [el("strong", { text: ch.label }), !chk.ok ? el("div", { style: { fontSize: "11px", color: "#f87171" }, text: chk.reason }) : null]), el("span", { class: "fh-muted", text: ch.hint || "" })]
		);
	});

	m = openModal({
		title: `奇遇事件 · ${ev.title}`,
		narrow: true,
		closable: false,
		body: [el("div", { style: { fontSize: "14px", lineHeight: "1.75", padding: "6px 2px", color: "#f3ead8" }, text: ev.desc }), ...choiceNodes],
	});
}

/** 7. 战前备战确认弹窗（可切换主将/AI副将、预览敌方词缀、使用【对敌计策】跳过） */
export function openBattlePrepModal(run, battle, { onConfirmBattle, onSkipBattle, onCancel, onOpenRoster, onOpenBag } = {}) {
	const isShopRob = battle.kind === "rob" && (battle.npcType === "card_shop" || battle.npcType === "item_shop");
	const realm = REALM_MAP[run.currentRealmId];
	const preview = previewEnemySummary(run, battle);
	const seating = battle._seatingPlan || null;
	const bossFirst = Boolean(seating?.bossFirst);
	const canSkip = run.skipNextBattle && battle.kind !== "boss";
	const dep = run.selectedDeputyUid ? run.deputies.find(d => d.uid === run.selectedDeputyUid) : null;

	const sp = SPIRIT_MAP[run.spiritId] || SPIRIT_MAP.none;
	const mainInfo = getCharInfo(run.selectedGeneral);
	const adaptiveInfo = preview.find(e => e.adaptiveInfo?.active)?.adaptiveInfo || battle._adaptiveMeta || null;
	const renderSeatBadge = e => {
		if (!seating || battle.kind !== "boss") return null;
		const label = e.isFirstActor ? `${e.seatNum}号·先手` : e.actsBeforeMe ? `${e.seatNum}号·先动` : `${e.seatNum}号·后动`;
		const color = e.isFirstActor ? "#fca5a5" : e.actsBeforeMe ? "#fdba74" : "#93c5fd";
		const borderColor = e.isFirstActor ? "rgba(248,113,113,0.6)" : e.actsBeforeMe ? "rgba(251,146,60,0.5)" : "rgba(96,165,250,0.45)";
		const bg = e.isFirstActor ? "rgba(185,28,28,0.25)" : e.actsBeforeMe ? "rgba(194,65,12,0.2)" : "rgba(30,64,175,0.2)";
		return el("span", {
			class: "fh-tag xs",
			text: label,
			title: e.actsBeforeMe ? "首轮将在我方之前行动，请优先准备防御/减伤" : "首轮将在我方之后行动，可抢先集火或控制",
			style: { color, borderColor, background: bg },
		});
	};
	const renderEnemyCard = (e, { showSkillNotes = false } = {}) =>
		el("div", { class: "fh-side-card fh-prep-card", style: { borderColor: e.isBoss ? "#f87171" : e.isVariant ? "#c084fc" : undefined } }, [
			el("div", { class: "fh-row", style: { gap: "10px", alignItems: "center" } }, [
				renderAvatar(e.charId, e.name, false, { borderColor: e.isBoss ? "#f87171" : e.isVariant ? "#c084fc" : undefined }),
				el("div", { style: { flex: "1", minWidth: "0" } }, [
					el("div", { class: "fh-row-between", style: { gap: "6px", flexWrap: "wrap" } }, [el("div", { class: "fh-row", style: { gap: "5px", alignItems: "center", minWidth: "0", flexWrap: "wrap" } }, [el("strong", { style: { color: e.isBoss ? "#fca5a5" : "#f3ead8", fontSize: "13.5px" } }, [e.isBoss ? iconText("boss", e.name, { size: 13, color: "#f87171" }) : e.name]), renderSeatBadge(e), e.isVariant ? el("span", { class: "fh-tag xs", text: "境域魔改", title: e.variantNote || "此角色在本境拥有专属魔改技能", style: { color: "#e9d5ff", borderColor: "rgba(192,132,252,0.55)", background: "rgba(126,34,206,0.22)" } }) : null]), el("div", { class: "fh-row", style: { gap: "4px", flexShrink: "0", flexWrap: "wrap" } }, [el("span", { class: "fh-tag xs", text: `${e.hp} 血`, style: { color: "#f87171" } }), e.startArmor > 0 ? el("span", { class: "fh-tag xs", text: `+${e.startArmor} 甲`, style: { color: "#93c5fd", borderColor: "rgba(96,165,250,0.45)" } }) : null, el("span", { class: "fh-tag xs", text: `${e.startHand ?? 4} 牌`, title: `开局起手 ${e.startHand ?? 4} 张牌`, style: { color: (e.startHand ?? 4) > 4 ? "#fde68a" : "#cbd5e1", borderColor: (e.startHand ?? 4) > 4 ? "rgba(251,191,36,0.45)" : undefined } }), e.turnDraw > 0 ? el("span", { class: "fh-tag xs", text: `回+${e.turnDraw}牌`, title: `摸牌阶段额外摸 ${e.turnDraw} 张牌`, style: { color: "#6ee7b7", borderColor: "rgba(52,211,153,0.45)" } }) : null, e.extraSlash > 0 ? el("span", { class: "fh-tag xs", text: `杀+${e.extraSlash}`, title: `出牌阶段额外使用 ${e.extraSlash} 张【杀】`, style: { color: "#fdba74", borderColor: "rgba(251,146,60,0.45)" } }) : null])]),
					e.startEquips?.length ? el("div", { style: { marginTop: "3px", fontSize: "11.5px", color: "#fcd34d" }, text: `装备：${e.startEquips.map(n => `【${n}】`).join("")}` }) : null,
					e.shopStockCount != null ? el("div", { style: { marginTop: "2px", fontSize: "11px", color: "#67e8f9" }, text: `货架余牌：${e.shopStockCount} 张（买空可削弱【货架】）` }) : null,
					e.variantNote ? el("div", { style: { marginTop: "2px", fontSize: "11px", color: "#d8b4fe" }, text: `⚠ ${e.variantNote}` }) : null,
					e.skillDetails?.length
						? el(
								"div",
								{ class: "fh-row", style: { gap: "4px", flexWrap: "wrap", marginTop: "4px" } },
								e.skillDetails.map(sd =>
									el("span", {
										class: "fh-tag xs",
										text: sd.name,
										title: sd.desc ? `【${sd.name}】${sd.desc}` : sd.name,
										style: { color: sd.isCustom ? "#fde68a" : "#e2e8f0", borderColor: sd.isCustom ? "rgba(235,190,108,0.45)" : "rgba(148,163,184,0.35)", cursor: sd.desc ? "help" : "default" },
									})
								)
							)
						: el("div", { class: "fh-muted", style: { marginTop: "3px" }, text: "无额外词缀" }),
				]),
			]),
			showSkillNotes && e.skillDetails?.some(sd => sd.desc && sd.isCustom)
				? el(
						"div",
						{ style: { marginTop: "7px", paddingTop: "6px", borderTop: "1px dashed rgba(212,170,96,0.28)", display: "flex", flexDirection: "column", gap: "3px" } },
						e.skillDetails
							.filter(sd => sd.desc && sd.isCustom)
							.slice(0, 6)
							.map(sd => el("div", { style: { fontSize: "11.5px", lineHeight: "1.45", color: "#d8cbb2" }, text: `•【${sd.name}】${sd.desc}` }))
					)
				: null,
		]);

	const isSharedEggTeam = battle.kind === "huarong" && preview.length >= 4;
	const bossItem = !isSharedEggTeam ? preview.find(e => e.isBoss && e.skillDetails?.some(sd => sd.desc)) : null;
	const otherItems = (bossItem ? preview.filter(e => e !== bossItem) : preview).slice().sort((a, b) => (a.seatNum || 99) - (b.seatNum || 99));
	const turnOrderBanner =
		battle.kind === "boss" && seating?.turnOrder?.length
			? el(
					"div",
					{
						class: "fh-side-card",
						style: {
							padding: "6px 10px",
							fontSize: "11.5px",
							borderColor: bossFirst ? "rgba(248,113,113,0.45)" : "rgba(147,197,253,0.35)",
							background: bossFirst ? "rgba(185,28,28,0.09)" : "rgba(30,58,138,0.1)",
						},
					},
					[
						el("div", { class: "fh-row", style: { gap: "4px", flexWrap: "wrap", alignItems: "center" } }, [
							el("span", { style: { color: "#e2e8f0", fontWeight: "600", marginRight: "2px" }, text: "行动顺位：" }),
							...seating.turnOrder.flatMap((t, idx) => {
								const isMe = t.kind === "me";
								const isDep = t.kind === "deputy";
								const chipColor = isMe ? "#fde047" : isDep ? "#86efac" : t.isFirstActor ? "#fca5a5" : t.actsBeforeMe ? "#fdba74" : "#93c5fd";
								const chipBg = isMe ? "rgba(234,179,8,0.22)" : isDep ? "rgba(22,163,74,0.18)" : t.actsBeforeMe ? "rgba(194,65,12,0.18)" : "rgba(30,64,175,0.16)";
								const chip = el("span", {
									class: "fh-tag xs",
									text: `${t.seatNum}.${isMe ? `★${t.label}` : t.isBoss ? `${t.label}(首)` : t.label}`,
									style: { color: chipColor, background: chipBg, borderColor: chipColor },
								});
								return idx === 0 ? [chip] : [el("span", { style: { color: "#94a3b8", fontSize: "10px" }, text: "→" }), chip];
							}),
						]),
					]
				)
			: null;
	const sharedSkillNotes = isSharedEggTeam ? (preview[0]?.skillDetails || []).filter(sd => sd.desc) : [];
	const adaptiveBanner = adaptiveInfo?.active
		? el("div", {
				class: "fh-side-card",
				style: {
					padding: "6px 10px",
					fontSize: "11.5px",
					color: "#fde68a",
					borderColor: "rgba(251,191,36,0.45)",
					background: "rgba(251,191,36,0.08)",
				},
				text: `⚖ 将灵威压已触发（战力分 ${adaptiveInfo.score}）：敌方动态补强 +${adaptiveInfo.hpBonusPct}% 血${adaptiveInfo.extraArmor > 0 ? ` / +${adaptiveInfo.extraArmor} 甲` : ""}${adaptiveInfo.extraStartDraw > 0 ? ` / +${adaptiveInfo.extraStartDraw} 起手牌` : ""}${adaptiveInfo.extraTurnDraw > 0 ? ` / 头目每回+${adaptiveInfo.extraTurnDraw}牌` : ""} · 结算灵韵与材料 +${adaptiveInfo.rewardBonusPct}%（可在大厅或扩展设置关闭）`,
			})
		: null;
	const enemySection = el("div", { class: "fh-prep-stack" }, [
		turnOrderBanner,
		adaptiveBanner,
		bossItem ? renderEnemyCard(bossItem, { showSkillNotes: true }) : null,
		otherItems.length
			? el(
					"div",
					{ class: "fh-prep-grid" },
					otherItems.map(e => renderEnemyCard(e, { showSkillNotes: Boolean(e.isVariant && e.skillDetails?.some(sd => sd.isCustom && sd.desc)) }))
				)
			: null,
		sharedSkillNotes.length
			? el(
					"div",
					{ class: "fh-side-card", style: { padding: "7px 10px", fontSize: "11.5px", color: "#d8cbb2", borderStyle: "dashed" } },
					sharedSkillNotes.map(sd => el("div", { style: { lineHeight: "1.45" }, text: `• 全员共享【${sd.name}】：${sd.desc}` }))
				)
			: null,
	]);

	const m = openModal({
		title: iconText("swords", `战前备战 · ${battle.label}`, { size: 17, color: "#fca5a5" }),
		subtitle: bossFirst && seating ? `⚠ 首领先手：我方居第 ${seating.meSeatNum}/${seating.totalSeats} 号位（先抗 ${seating.enemiesBeforeMe} 敌、后手 ${seating.enemiesAfterMe} 敌 · 所在境域：${realm?.name || ""}）` : battle.kind === "boss" ? `我方 1 号位先手 · 首领居正对面 C 位（可在扩展设置切换首领先手） · ${realm?.name || ""}` : `我方 1 号位先手 · 所在境域：${realm?.name || ""}`,
		closable: !isShopRob,
		sceneBg: realm ? getRealmBgUrl(realm.id) : "",
		body: [
			battle.desc ? el("div", { class: "fh-side-card", style: { fontSize: "12.5px", color: "#fde68a" }, text: battle.desc }) : null,
			el("div", { class: "fh-side-title", text: `敌方阵容侦察（共 ${preview.length} 名）` }),
			enemySection,
			el("div", { class: "fh-side-title", text: "我方出战配置" }),
			el("div", { class: "fh-side-card fh-row-between", style: { flexWrap: "wrap", gap: "10px" } }, [
				el("div", { class: "fh-row", style: { gap: "10px", alignItems: "center", minWidth: "0", flex: "1" } }, [el("div", { class: "fh-avatar-stack" }, [renderAvatar(run.selectedGeneral, mainInfo.name), sp.id !== "none" ? renderAvatar(sp.avatar, sp.shortName, false, { spiritId: sp.id, size: "xs", circle: true, borderColor: "#fbbf24" }) : null]), dep ? renderAvatar(dep.id, dep.name, false, { size: "sm", borderColor: "#60a5fa" }) : null, el("div", { style: { minWidth: "0" } }, [el("strong", { text: `主将：【${mainInfo.name}】 · 私人牌堆 ${run.deck.length} 张`, style: { color: "#fde68a", fontSize: "13.5px" } }), el("div", { class: "fh-muted", text: `${sp.id === "none" ? "将灵：无" : `将灵：${sp.name}`} ｜ ${dep ? `副将：${dep.name}(剩${dep.usesLeft}战)` : "副将：无（防铁索可不带）"}` }), run.nextBattleBuffs?.length ? el("div", { style: { fontSize: "12px", color: "#86efac", marginTop: "2px" }, text: `已服丹药：${run.nextBattleBuffs.map(id => `【${ITEM_MAP[id]?.name}】`).join(" ")}` }) : null])]),
				el("div", { class: "fh-row" }, [
					el("button", {
						class: "fh-btn sm",
						text: "切换阵容",
						onClick: () => {
							m.close();
							onOpenRoster?.();
						},
					}),
					el("button", {
						class: "fh-btn sm",
						text: "服用丹药",
						onClick: () => {
							m.close();
							onOpenBag?.();
						},
					}),
				]),
			]),
		],
		footer: [
			el("button", {
				class: "fh-btn ghost",
				text: isShopRob ? "放弃挑战（商人离去）" : "暂缓撤回",
				onClick: () => {
					m.close();
					onCancel?.();
				},
			}),
			canSkip
				? el("button", {
						class: "fh-btn success",
						text: "发动【对敌计策】直接跳过",
						onClick: () => {
							m.close();
							onSkipBattle?.();
						},
					})
				: null,
			el("button", {
				class: "fh-btn danger",
				text: "立即开战！",
				onClick: () => {
					m.close();
					onConfirmBattle?.();
				},
			}),
		],
	});
}

/** 8. 战后战利品领取弹窗 */
export function openRewardModal(run, onFinish) {
	const rw = run.pendingReward;
	if (!rw) {
		run.phase = "map";
		onFinish?.();
		return;
	}
	const wrap = el("div");
	let m;

	function render() {
		wrap.innerHTML = "";
		if (rw.notes?.length) {
			wrap.appendChild(el("div", { class: "fh-side-card" }, [el("div", { class: "fh-side-title", text: "战后自动结算" }), ...rw.notes.map(n => el("div", { style: { fontSize: "12px", padding: "2px 0", color: "#fde68a" }, text: `• ${n}` }))]));
		}

		if (rw.cardChoices?.length) {
			wrap.appendChild(el("div", { class: "fh-side-title", text: `${rw.isBoss ? "高级卡牌奖励" : "卡牌奖励"}（还可选 ${rw.cardPicksLeft} 张）` }));
			const grid = el("div", { class: "fh-card-grid" });
			for (const c of rw.cardChoices) {
				grid.appendChild(
					renderDeckCard(c, {
						selected: !!c._picked,
						extra: el("div", { class: "fh-muted", text: c._picked ? "已领取" : rw.cardPicksLeft > 0 ? "点击加入牌堆" : "—" }),
						onClick: () => {
							if (c._picked || rw.cardPicksLeft <= 0) return;
							c._picked = true;
							rw.cardPicksLeft--;
							addCardToDeck(run, c, { source: "战利品" });
							saveRun(run);
							render();
						},
					})
				);
			}
			wrap.appendChild(grid);
		}

		if (rw.itemChoices?.length) {
			wrap.appendChild(el("div", { class: "fh-side-title", text: `宝物奖励（${rw.itemPicked ? "已领取" : "三选一"}）` }));
			const grid = el("div", { class: "fh-card-grid wide" });
			for (const id of rw.itemChoices) {
				const it = ITEM_MAP[id];
				if (!it) continue;
				const isPicked = rw.pickedItemId === id;
				grid.appendChild(
					renderItemCard(it, {
						selected: isPicked,
						sold: rw.itemPicked && !isPicked,
						onClick: () => {
							if (rw.itemPicked) return;
							rw.itemPicked = true;
							rw.pickedItemId = id;
							grantItem(run, id, { source: "首领/精英奖励" });
							saveRun(run);
							render();
						},
					})
				);
			}
			wrap.appendChild(grid);
		}

		for (const g of rw.extraGroups || []) {
			if (g.kind === "card") {
				wrap.appendChild(el("div", { class: "fh-side-title", text: `${g.title}（可选 ${g.picksLeft} 张）` }));
				const grid = el("div", { class: "fh-card-grid" });
				for (const c of g.cards) {
					grid.appendChild(
						renderDeckCard(c, {
							selected: !!c._picked,
							onClick: () => {
								if (c._picked || g.picksLeft <= 0) return;
								c._picked = true;
								g.picksLeft--;
								addCardToDeck(run, c, { source: g.title });
								saveRun(run);
								render();
							},
						})
					);
				}
				wrap.appendChild(grid);
			} else if (g.kind === "item") {
				wrap.appendChild(el("div", { class: "fh-side-title", text: `${g.title}（${g.picked ? "已领取" : "三选一"}）` }));
				const grid = el("div", { class: "fh-card-grid wide" });
				for (const id of g.items) {
					const it = ITEM_MAP[id];
					if (!it) continue;
					grid.appendChild(
						renderItemCard(it, {
							selected: g.pickedId === id,
							sold: g.picked && g.pickedId !== id,
							onClick: () => {
								if (g.picked) return;
								g.picked = true;
								g.pickedId = id;
								grantItem(run, id, { source: g.title });
								saveRun(run);
								render();
							},
						})
					);
				}
				wrap.appendChild(grid);
			}
		}
	}

	render();
	m = openModal({
		title: `战利品 · ${rw.battleLabel}`,
		subtitle: "挑选所需卡牌与宝物（也可放弃冗余牌保持牌堆精简！）",
		closable: false,
		body: wrap,
		footer: el("button", {
			class: "fh-btn primary",
			text: "完成领取，返回地图",
			onClick: () => {
				run.pendingReward = null;
				run.phase = "map";
				saveRun(run);
				m.close();
				processPendingPrompts(run, onFinish);
			},
		}),
	});
}
