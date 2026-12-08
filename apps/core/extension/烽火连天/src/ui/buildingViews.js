// 五大建筑弹窗、随机事件、战前备战、战后奖励与串行待处理提示队列
import { calcPrice, getPriceFactor } from "../constants.js";
import { DEPUTY_MAP, CAVALRY_DEPUTIES, ALL_DEPUTIES } from "../data/deputy.js";
import { EVENTS } from "../data/events.js";
import { ITEM_MAP } from "../data/items.js";
import { REALM_MAP } from "../data/realms.js";
import { SET_MAP } from "../data/sets.js";
import { SPIRIT_MAP } from "../data/spirits.js";
import { collectFloorDisplayedItemIds, getCardDisplayName, getCharInfo, getEligibleGeneralPool, getSetStatus, isEquipCard, isMountCard, isTrickCard, makeDeckCard, pickOne, pickWeightedItem, randInt, rollCardChoices, rollCardTuple, sampleUnique } from "../core/helpers.js";
import { addCardToDeck, addDeputy, addGeneral, addLog, addMaxLife, changeAlignment, changeSilver, consumeOne, grantItem, grantRandomPill, healLife, loseLife, pushPrompt, removeCardFromDeck, removeGeneral, rollJiuweihu } from "../core/runState.js";
import { blacksmithDeleteCard, buyShopCard, buyShopItem, buyShopPickToken, calcShopLeaveReward, departShop, ensureBlacksmithData, ensureCardShopData, ensureItemShopData, ensureRecruitData, ensureTreasureData, forgeCards, leaveShopWithReward, persuadeGeneral, pickTreasureItem, previewForgeChances, recruitByPickToken, recruitBySilver } from "../core/shop.js";
import { revealAllFog } from "../core/mapGen.js";
import { recordStat } from "../core/achievements.js";
import { getPickTokenCount, isSandboxGrowth } from "../core/spiritGrowth.js";
import { loadMeta, saveRun } from "../core/storage.js";
import { previewEnemySummary } from "../battle/controller.js";
import { getRealmBgUrl } from "./art.js";
import { bindLongPress, el, openConfirmModal, openEnemyDetailModal, openGeneralPickerModal, openModal, renderAvatar, renderDeckCard, renderGeneralChip, renderItemCard, showToast } from "./components.js";
import { iconText } from "./icons.js";

/** 生成宝物所属套装收集进度提示（用于奖励二次确认弹窗展示） */
export function formatItemSetConfirmHint(run, item) {
	if (!item?.set || !SET_MAP[item.set]) return "";
	const status = getSetStatus(run || {}).find(s => s.id === item.set);
	if (!status) return "";
	const total = status.total || status.members.length;
	const ownedCnt = status.count;
	const collected = new Set(run?.collectedItems || []);
	if (collected.has(item.id)) {
		return `\n所属套装【${status.name}】：当前已收集 ${ownedCnt}/${total} 件（本件已在套装记录中）。`;
	}
	const nextCnt = ownedCnt + 1;
	const hitTier = (status.tiers || []).find(t => Math.max(1, t.count - status.reduction) === nextCnt);
	const tierTip = hitTier ? `，将立即激活「${hitTier.count}件套」效果！` : "。";
	return `\n所属套装【${status.name}】：当前 ${ownedCnt}/${total} 件，领取后增至 ${nextCnt} 件${tierTip}`;
}

/** 统计战后战利品弹窗中仍未领完的奖励摘要（用于离开前二次确认防误触） */
export function getUnclaimedRewardItems(rw) {
	if (!rw) return [];
	const unclaimed = [];
	if (rw.cardChoices?.length && (rw.cardPicksLeft || 0) > 0) {
		const avail = rw.cardChoices.filter(c => !c._picked).length;
		const take = Math.min(rw.cardPicksLeft, avail);
		if (take > 0) unclaimed.push(`${rw.isBoss ? "高级卡牌" : "卡牌"}奖励（还可领 ${take} 张）`);
	}
	if (rw.itemChoices?.length && !rw.itemPicked) {
		unclaimed.push("宝物奖励（三选一）");
	}
	for (const g of rw.extraGroups || []) {
		if (g.kind === "card" && (g.picksLeft || 0) > 0) {
			const avail = (g.cards || []).filter(c => !c._picked).length;
			const take = Math.min(g.picksLeft, avail);
			if (take > 0) unclaimed.push(`${g.title || "额外卡牌"}（还可领 ${take} 张）`);
		} else if (g.kind === "item" && !g.picked && g.items?.length) {
			unclaimed.push(`${g.title || "额外宝物"}（未选）`);
		}
	}
	return unclaimed;
}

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
									openConfirmModal({
										title: "确认保留当前主动宝物？",
										preview: renderItemCard(oldIt, { badge: "继续保留" }),
										message: `确认保留【${oldIt.name}】并放弃装备新发现的【${newIt.name}】吗？（新宝物仍已计入套装收藏）`,
										confirmText: "确认保留当前",
										cancelText: "返回重选",
										onConfirm: () => {
											m.close();
											next();
										},
									});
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
							openConfirmModal({
								title: "确认替换主动宝物？",
								preview: renderItemCard(newIt, { badge: "即将装备" }),
								message: oldIt ? `确认用【${newIt.name}】替换当前装备的【${oldIt.name}】吗？（已计入的套装进度不会丢失）` : `确认装备主动宝物【${newIt.name}】吗？`,
								confirmText: "确认替换",
								cancelText: "返回重选",
								onConfirm: () => {
									run.activeItem = newIt.id;
									if (newIt.id === "jiuweihu") rollJiuweihu(run);
									addLog(run, `主动宝物替换为【${newIt.name}】`);
									showToast(`已装备【${newIt.name}】`);
									m.close();
									next();
								},
							});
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
							openConfirmModal({
								title: "确认领取此卡牌？",
								subtitle: p.title || "卡牌奖励",
								preview: renderDeckCard(c),
								message: `确认将【${getCardDisplayName(c)}】加入你的私人牌堆吗？（当前牌堆 ${run.deck.length} 张，本次还可领 ${left} 张）`,
								confirmText: "确认领取",
								cancelText: "返回重选",
								onConfirm: () => {
									if (picked.has(c.uid) || left <= 0) return;
									picked.add(c.uid);
									left--;
									addCardToDeck(run, c, { source: p.title });
									showToast(`获得【${getCardDisplayName(c)}】`);
									if (left <= 0) {
										m.close();
										next();
									} else rebuild();
								},
							});
						},
					})
				);
			}
		};
		rebuild();
		m = openModal({
			title: p.title || "选择卡牌",
			subtitle: `${p.desc ? `${p.desc} · ` : ""}可选 ${left} 张`,
			closable: false,
			body: grid,
			footer: el("button", {
				class: "fh-btn ghost",
				text: "跳过",
				onClick: () => {
					if (left > 0) {
						openConfirmModal({
							title: "确认跳过卡牌奖励？",
							message: `当前还可以领取 ${left} 张卡牌，确定放弃剩余名额直接跳过吗？`,
							confirmText: "确认跳过",
							cancelText: "返回选择",
							danger: true,
							onConfirm: () => {
								m.close();
								next();
							},
						});
						return;
					}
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
			const makeDeputyCard = clickable =>
				el(
					"div",
					{
						class: "fh-pick-card",
						onClick: clickable
							? () => {
									openConfirmModal({
										title: "确认招募此副将？",
										subtitle: p.title || "副将奖励",
										preview: makeDeputyCard(false),
										message: `确认招募副将【${d.name}】加入队列吗？（体力 ${d.hp} · 可出战 ${d.uses || 3} 次）`,
										confirmText: "确认招募",
										cancelText: "返回重选",
										onConfirm: () => {
											addDeputy(run, d.id, { source: p.title });
											showToast(`副将【${d.name}】加入！`);
											m.close();
											next();
										},
									});
								}
							: null,
					},
					[el("strong", { text: d.name, style: { color: "#93c5fd" } }), el("div", { class: "fh-muted", text: `体力 ${d.hp} · 可出战 ${d.uses || 3} 次 · AI托管` }), el("div", { style: { fontSize: "12px" }, text: d.desc })]
				);
			grid.appendChild(makeDeputyCard(true));
		}
		m = openModal({
			title: p.title,
			subtitle: p.desc || "",
			closable: false,
			body: grid,
			footer: el("button", {
				class: "fh-btn ghost",
				text: "放弃",
				onClick: () => {
					openConfirmModal({
						title: "确认放弃副将奖励？",
						message: "放弃后将不再获得本次副将，确定离开吗？",
						confirmText: "确认放弃",
						cancelText: "返回选择",
						danger: true,
						onConfirm: () => {
							m.close();
							next();
						},
					});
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
						const info = getCharInfo(gid);
						openConfirmModal({
							title: "确认招募此主将？",
							subtitle: p.title || "主将奖励",
							preview: renderGeneralChip(gid),
							message: `确认将【${info.name}】招入主将队列吗？`,
							confirmText: "确认招募",
							cancelText: "返回重选",
							onConfirm: () => {
								addGeneral(run, gid, { source: p.title, fromRecruit: true });
								showToast(`招募【${info.name}】！`);
								m.close();
								next();
							},
						});
					},
				})
			);
		}
		m = openModal({
			title: p.title,
			subtitle: p.desc || "",
			closable: false,
			body: grid,
			footer: el("button", {
				class: "fh-btn ghost",
				text: "放弃",
				onClick: () => {
					openConfirmModal({
						title: "确认放弃主将奖励？",
						message: "放弃后将不再获得本次免费主将，确定离开吗？",
						confirmText: "确认放弃",
						cancelText: "返回选择",
						danger: true,
						onConfirm: () => {
							m.close();
							next();
						},
					});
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
					const pickedCards = (p.cards || []).filter(c => sel.has(c.uid));
					if (!pickedCards.length) {
						openConfirmModal({
							title: "确认不领取任何卡牌？",
							message: "你当前未勾选任何卡牌，确定放弃【曹冲的石头船】本次领牌机会吗？",
							confirmText: "确认放弃",
							cancelText: "返回勾选",
							danger: true,
							onConfirm: () => {
								m.close();
								next();
							},
						});
						return;
					}
					const names = pickedCards.map(c => `【${getCardDisplayName(c)}】`).join("、");
					openConfirmModal({
						title: "确认领取已选卡牌？",
						subtitle: `总点数 ${currentSum()} / 13`,
						message: `确认将以下 ${pickedCards.length} 张牌加入私人牌堆吗？\n${names}`,
						confirmText: "确认领取",
						cancelText: "返回调整",
						onConfirm: () => {
							for (const c of pickedCards) addCardToDeck(run, c, { source: "【曹冲的石头船】" });
							showToast(`已领取 ${pickedCards.length} 张牌！`);
							m.close();
							next();
						},
					});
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

/** 1. 铁匠铺弹窗（行商标准二选一入口 → 进店锻造/删牌；一次性遭遇，离开后铁匠即刻消失） */
export function openBlacksmithModal(run, cell, opts = {}) {
	if (!cell.data?.entered) {
		openShopEncounterModal(run, cell, {
			...opts,
			shopKind: "blacksmith",
			onEnter: () => openBlacksmithShelfModal(run, cell, opts),
		});
		return;
	}
	openBlacksmithShelfModal(run, cell, opts);
}

function openBlacksmithShelfModal(run, cell, { onRefresh, onStartBattle, onOpenSets, onOpenDeck, onOpenBag } = {}) {
	const data = ensureBlacksmithData(run, cell);
	let mode = "forge";
	const selected = new Set();
	const wrap = el("div");
	let m;
	let closed = false;

	const leaveBlacksmith = ({ silent = false } = {}) => {
		if (closed) return;
		closed = true;
		departShop(run, cell, { keepStockForBattle: false, silent });
		m?.close();
		if (!silent) showToast("隐世铁匠已收摊离去");
		onRefresh?.();
	};

	function render() {
		wrap.innerHTML = "";
		wrap.appendChild(
			el("div", { class: "fh-row-between", style: { marginBottom: "10px", flexWrap: "wrap", gap: "6px" } }, [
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
											leaveBlacksmith({ silent: true });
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
								text: "⚔ 挑战铁匠（彩蛋）",
								onClick: () => {
									if (closed) return;
									closed = true;
									departShop(run, cell, { keepStockForBattle: true });
									m.close();
									onRefresh?.();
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
				]),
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
		subtitle: `碎银 ${run.silver} · 价格倍率 ${Math.round(getPriceFactor(run) * 100)}%`,
		closable: false,
		body: wrap,
		footer: [
			el("span", { class: "fh-muted", style: { marginRight: "auto", color: "#fcd34d", fontSize: "12px" }, text: "离开后隐世铁匠将离去" }),
			el("button", {
				class: "fh-btn ghost",
				text: "离开铁匠铺",
				onClick: () => leaveBlacksmith(),
			}),
		],
	});
}

/** 行商/铁匠遭遇标准二选一入口弹窗：1. 进店消费（未进店前不可见详细商品） / 2. 直接离开（领取碎银奖励并令行商消失） */
function openShopEncounterModal(run, cell, { shopKind = "card", onEnter, onRefresh, onStartBattle, onProcessPrompts, onOpenSets, onOpenDeck, onOpenBag } = {}) {
	const isItemShop = shopKind === "item";
	const isBlacksmith = shopKind === "blacksmith";
	const label = isBlacksmith ? "隐世铁匠" : isItemShop ? "宝物商人" : "卡牌商人";
	const titleLabel = isBlacksmith ? "铁匠铺 · 隐世铁匠" : isItemShop ? "宝物商人 · 秘宝行商" : "卡牌商人 · 黑市大商";
	const avatarId = isBlacksmith ? "fh_npc_smith" : "fh_npc_merchant";
	const avatarFallback = isBlacksmith ? "铁匠" : isItemShop ? "秘商" : "商贾";
	const accentColor = isBlacksmith ? "#f59e0b" : isItemShop ? "#fbbf24" : "#67e8f9";
	const iconKey = isBlacksmith ? "anvil" : isItemShop ? "vase" : "cards";
	const reward = calcShopLeaveReward(run, cell);

	const wrap = el("div", { style: { display: "flex", flexDirection: "column", gap: "12px" } });
	let m;
	let resolved = false;

	const render = () => {
		wrap.innerHTML = "";
		const passiveHints = [];
		if (!isItemShop && !isBlacksmith && run.passives.includes("hucheer_mianzhao")) passiveHints.push("【胡车儿的面罩】装备免费");
		if (!isBlacksmith && run.passives.includes("mizhu_zhangben")) passiveHints.push("【糜竺的账本】8折 & 购买补货");
		if (!isItemShop && !isBlacksmith && run.passives.includes("zhurong_ling")) passiveHints.push("【祝融令】遭遇赠送【南蛮入侵】");
		if (isItemShop && run.passives.includes("muniuliuma_item") && run.passives.length >= 2) passiveHints.push("【木牛流马】遭遇可重铸 1 件被动");
		if (isBlacksmith && run.passives.includes("puyuan_jixieshou")) passiveHints.push("【蒲元的机械手】遭遇赠送随机蒲元神兵");
		if (isBlacksmith && run.passives.includes("puyuan_duanchui")) passiveHints.push("【蒲元的锻锤】免费删牌 +1 次");

		wrap.appendChild(
			el("div", { class: "fh-row-between", style: { flexWrap: "wrap", gap: "8px" } }, [
				el("div", { class: "fh-muted", text: `当前碎银：${run.silver} · 价格倍率 ${Math.round(getPriceFactor(run) * 100)}%${passiveHints.length ? ` · ${passiveHints.join(" · ")}` : ""}` }),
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
											if (!resolved) render();
										},
										onTriggerBattle: trigBattle => {
											if (resolved) return;
											resolved = true;
											m?.close();
											onStartBattle?.(trigBattle);
										},
										onClose: () => {
											onRefresh?.();
											if (!resolved) render();
										},
									}),
							})
						: null,
				]),
			])
		);

		wrap.appendChild(
			el("div", { class: "fh-side-card fh-shop-blind-banner" }, [
				el("div", {
					style: { fontSize: "13px", color: "#fde68a", fontWeight: "600" },
					text: isBlacksmith ? "前方偶遇云游四方的隐世铁匠，炉火正旺。" : `前方偶遇一名${label}，行囊封缄，货架尚未揭晓。`,
				}),
			])
		);

		const buyCard = el(
			"div",
			{
				class: "fh-pick-card fh-shop-choice-card is-buy",
				onClick: () => {
					if (resolved) return;
					resolved = true;
					m.close();
					onEnter?.();
				},
			},
			[
				el("div", { class: "fh-row-between", style: { gap: "6px" } }, [
					el("strong", { style: { fontSize: "15px", color: "#fde68a" }, text: isBlacksmith ? "进店锻造 / 删牌" : "进店购买" }),
					el("span", { class: "fh-tag xs", text: isBlacksmith ? "锻造·精简" : "未知货架", style: { color: accentColor, borderColor: accentColor } }),
				]),
				el("div", {
					class: "fh-muted",
					style: { fontSize: "12px", lineHeight: "1.58", marginTop: "6px", flex: "1" },
					text: isBlacksmith ? "进铺锻造卡牌或精简牌堆。" : isItemShop ? "揭晓宝物、副将与点将令货架并选购。" : "揭晓黑市牌架并选购卡牌加入私人牌堆。",
				}),
				el("button", {
					class: "fh-btn primary",
					style: { marginTop: "10px", width: "100%" },
					text: isBlacksmith ? "进铺锻造 / 删牌" : "进店查看并购买",
					onClick: e => {
						e.stopPropagation();
						if (resolved) return;
						resolved = true;
						m.close();
						onEnter?.();
					},
				}),
			]
		);

		const askLeaveWithReward = () => {
			if (resolved) return;
			openConfirmModal({
				title: `确认直接离开${label}？`,
				subtitle: `获得 +${reward} 碎银`,
				message: `确认直接离开${label}并领取 +${reward} 碎银吗？离开后${label}将离去。`,
				confirmText: `确认离开 (+${reward} 碎银)`,
				cancelText: "返回",
				onConfirm: () => {
					if (resolved) return;
					resolved = true;
					const res = leaveShopWithReward(run, cell);
					m.close();
					showToast(res.msg);
					onRefresh?.();
					if (run.pendingPrompts.length) onProcessPrompts?.();
				},
			});
		};

		const leaveCard = el(
			"div",
			{
				class: "fh-pick-card fh-shop-choice-card is-leave",
				onClick: askLeaveWithReward,
			},
			[
				el("div", { class: "fh-row-between", style: { gap: "6px" } }, [
					el("strong", { style: { fontSize: "15px", color: "#86efac" }, text: "直接离开" }),
					el("span", { class: "fh-tag xs", text: `碎银 +${reward}`, style: { color: "#86efac", borderColor: "rgba(134,239,172,0.55)", background: "rgba(34,197,94,0.14)" } }),
				]),
				el("div", {
					class: "fh-muted",
					style: { fontSize: "12px", lineHeight: "1.58", marginTop: "6px", flex: "1" },
					text: `不进店消费，直接领取 +${reward} 碎银离开。`,
				}),
				el("button", {
					class: "fh-btn",
					style: { marginTop: "10px", width: "100%", borderColor: "rgba(134,239,172,0.6)", color: "#bbf7d0" },
					text: `直接离开（领取 +${reward} 碎银）`,
					onClick: e => {
						e.stopPropagation();
						askLeaveWithReward();
					},
				}),
			]
		);

		wrap.appendChild(el("div", { class: "fh-card-grid wide" }, [buyCard, leaveCard]));
	};

	const askDirectRob = () => {
		if (resolved) return;
		const battleCfg = isBlacksmith
			? {
					kind: "rob",
					npcType: "blacksmith",
					r: cell.r,
					c: cell.c,
					label: "挑战·隐世铁匠",
					desc: "彩蛋首领战：铁匠披挂蒲元神兵与重甲，拥有【神铸】【淬火】【震甲】（拆其装备可大幅削弱输出）。胜出：残暴 +10、140 碎银、宝物三选一、直夺 1 把随机【蒲元神兵】+ 装备三选一！",
					rewardSilver: 140,
					rewardItem: true,
				}
			: isItemShop
				? {
						kind: "rob",
						npcType: "item_shop",
						r: cell.r,
						c: cell.c,
						label: "挑战·宝物商人",
						desc: "彩蛋首领战：商人持有 3 枚【散财】金印与 1~2 件随机镇店秘宝，每击落 1 枚金印战后额外 +25 碎银！胜出：残暴 +10、150 碎银、宝物三选一、白嫖 1 件本店未售宝物！",
						rewardSilver: 150,
						rewardItem: true,
					}
				: {
						kind: "rob",
						npcType: "card_shop",
						r: cell.r,
						c: cell.c,
						label: "挑战·卡牌商人",
						desc: "彩蛋首领战：商人拥有【货架】【移花】【奇货】，每回合直接从本店未售存货抽牌作战！胜出：残暴 +10、130 碎银、宝物三选一、白嫖 1 张本店未售高级牌 + 黑市三选一！",
						rewardSilver: 130,
						rewardItem: true,
					};
		openConfirmModal({
			title: `确认直接挑战${label}？`,
			subtitle: "彩蛋首领战（放弃离店碎银）",
			message: `${battleCfg.desc}\n\n确认跳过逛店直接进入挑战备战吗？`,
			confirmText: "进入备战",
			cancelText: "返回重选",
			danger: true,
			onConfirm: () => {
				if (resolved) return;
				resolved = true;
				if (isBlacksmith) ensureBlacksmithData(run, cell);
				else if (isItemShop) ensureItemShopData(run, cell);
				else ensureCardShopData(run, cell);
				departShop(run, cell, { keepStockForBattle: true });
				m.close();
				onRefresh?.();
				onStartBattle?.(battleCfg);
			},
		});
	};

	render();
	m = openModal({
		title: el("span", { class: "fh-ico-text", style: { gap: "8px" } }, [renderAvatar(avatarId, avatarFallback, false, { size: "sm", borderColor: accentColor }), iconText(iconKey, `遭遇 · ${titleLabel}`, { size: 16, color: accentColor })]),
		subtitle: "离店后即消失",
		closable: false,
		body: wrap,
		footer: [
			el("button", {
				class: "fh-btn sm danger",
				text: isBlacksmith ? "⚔ 挑战铁匠" : "⚔ 挑战商人",
				onClick: askDirectRob,
			}),
		],
	});
}

/** 2. 卡牌商人弹窗（标准二选一入口 → 进店可见上 3 高级 + 下 5 普通；一次性遭遇，离开后商人消失） */
export function openCardShopModal(run, cell, opts = {}) {
	if (!cell.data?.entered) {
		openShopEncounterModal(run, cell, {
			...opts,
			shopKind: "card",
			onEnter: () => openCardShopShelfModal(run, cell, opts),
		});
		return;
	}
	openCardShopShelfModal(run, cell, opts);
}

function openCardShopShelfModal(run, cell, { onRefresh, onStartBattle, onOpenDeck, onOpenBag } = {}) {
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
		subtitle: "购买的卡牌直接加入私人牌堆",
		closable: false,
		body: wrap,
		footer: [
			el("span", { class: "fh-muted", style: { marginRight: "auto", color: "#fcd34d", fontSize: "12px" }, text: "离开后卡牌商人将离去" }),
			el("button", {
				class: "fh-btn ghost",
				text: "离开商铺",
				onClick: () => leaveShop(),
			}),
		],
	});
}

/** 3. 宝物商人弹窗（标准二选一入口 → 进店可见上 3 高级 + 下 5 普通含副将；一次性遭遇，离开后商人消失） */
export function openItemShopModal(run, cell, opts = {}) {
	if (!cell.data?.entered) {
		openShopEncounterModal(run, cell, {
			...opts,
			shopKind: "item",
			onEnter: () => openItemShopShelfModal(run, cell, opts),
		});
		return;
	}
	openItemShopShelfModal(run, cell, opts);
}

function openItemShopShelfModal(run, cell, { onRefresh, onStartBattle, onProcessPrompts, onOpenSets, onOpenDeck, onOpenBag } = {}) {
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
		subtitle: `价格倍率 ${Math.round(getPriceFactor(run) * 100)}%`,
		closable: false,
		body: wrap,
		footer: [
			el("span", { class: "fh-muted", style: { marginRight: "auto", color: "#fcd34d", fontSize: "12px" }, text: "离开后宝物商人将离去" }),
			el("button", {
				class: "fh-btn ghost",
				text: "离开商铺",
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
		const askClaim = () => {
			if (data.picked) return;
			const setHint = formatItemSetConfirmHint(run, it);
			const pandaHint = hasPanda ? "\n已触发【小熊猫】：确认后还将随机附赠 1 件其余未选宝物！" : "";
			openConfirmModal({
				title: "确认领取此宝物？",
				subtitle: data.special ? "特殊高级宝物台（三选一）" : "宝物台（三选一）",
				preview: renderItemCard(it),
				message: `确认从本座宝物台领取【${it.name}】吗？领取后本座宝物台即刻关闭。${setHint}${pandaHint}`,
				confirmText: "确认领取",
				cancelText: "返回重选",
				onConfirm: () => {
					if (data.picked) return;
					const res = pickTreasureItem(run, cell, id);
					showToast(res.msg);
					m.close();
					onRefresh?.();
					onProcessPrompts?.();
				},
			});
		};
		grid.appendChild(
			renderItemCard(it, {
				onClick: askClaim,
				footer: el("button", {
					class: "fh-btn sm primary",
					style: { marginTop: "8px" },
					text: "领取此宝物",
					onClick: e => {
						e.stopPropagation();
						askClaim();
					},
				}),
			})
		);
	}
	m = openModal({
		title: data.special ? "★ 特殊高级宝物台 ★" : "宝物台",
		subtitle: hasPanda ? "【小熊猫】生效：选择后随机附赠 1 件未选宝物" : "免费挑选 1 件宝物",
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
	const envSummary = battle._envSummary || null;
	const sharedTeamSkillSet = new Set((envSummary?.teamSkillDetails || []).map(sd => sd.id));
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
	const renderSkillTagStyle = sd => {
		if (sd.category === "realm_team" || sd.category === "realm_boss") {
			return { color: "#fde68a", borderColor: "rgba(251,191,36,0.55)", background: "rgba(251,191,36,0.12)" };
		}
		if (sd.category === "variant") {
			return { color: "#e9d5ff", borderColor: "rgba(192,132,252,0.55)", background: "rgba(126,34,206,0.16)" };
		}
		if (sd.category === "challenge") {
			return { color: "#7dd3fc", borderColor: "rgba(56,189,248,0.5)", background: "rgba(14,116,144,0.16)" };
		}
		if (sd.category === "pressure") {
			return { color: "#fdba74", borderColor: "rgba(251,146,60,0.5)", background: "rgba(194,65,12,0.14)" };
		}
		return { color: sd.isCustom ? "#fde68a" : "#e2e8f0", borderColor: sd.isCustom ? "rgba(235,190,108,0.45)" : "rgba(148,163,184,0.35)" };
	};
	const renderEnemyCard = (e, { showSkillNotes = true, skipSharedTeamNotes = true } = {}) => {
		const inlineNotes = showSkillNotes
			? (e.skillDetails || []).filter(sd => sd.desc && sd.isCustom && !(skipSharedTeamNotes && sharedTeamSkillSet.has(sd.id)))
			: [];
		const openDetail = () => openEnemyDetailModal(e, envSummary);
		const card = el(
			"div",
			{
				class: "fh-side-card fh-prep-card is-inspectable",
				title: "点击或长按查看该敌将全部环境技能与固有技能详情",
				style: { borderColor: e.isBoss ? "#f87171" : e.isVariant ? "#c084fc" : undefined },
				onClick: openDetail,
			},
			[
				el("div", { class: "fh-row", style: { gap: "10px", alignItems: "center" } }, [
					renderAvatar(e.charId, e.name, false, { borderColor: e.isBoss ? "#f87171" : e.isVariant ? "#c084fc" : undefined }),
					el("div", { style: { flex: "1", minWidth: "0" } }, [
						el("div", { class: "fh-row-between", style: { gap: "6px", flexWrap: "wrap" } }, [
							el("div", { class: "fh-row", style: { gap: "5px", alignItems: "center", minWidth: "0", flexWrap: "wrap" } }, [
								el("strong", { style: { color: e.isBoss ? "#fca5a5" : "#f3ead8", fontSize: "13.5px" } }, [e.isBoss ? iconText("boss", e.name, { size: 13, color: "#f87171" }) : e.name]),
								renderSeatBadge(e),
								e.isVariant ? el("span", { class: "fh-tag xs", text: "境域魔改", title: e.variantNote || "此角色在本境拥有专属魔改技能", style: { color: "#e9d5ff", borderColor: "rgba(192,132,252,0.55)", background: "rgba(126,34,206,0.22)" } }) : null,
							]),
							el("div", { class: "fh-row", style: { gap: "4px", flexShrink: "0", flexWrap: "wrap", alignItems: "center" } }, [
								el("span", { class: "fh-tag xs", text: `${e.hp} 血`, style: { color: "#f87171" } }),
								e.startArmor > 0 ? el("span", { class: "fh-tag xs", text: `+${e.startArmor} 甲`, style: { color: "#93c5fd", borderColor: "rgba(96,165,250,0.45)" } }) : null,
								el("span", { class: "fh-tag xs", text: `${e.startHand ?? 4} 牌`, title: `开局起手 ${e.startHand ?? 4} 张牌`, style: { color: (e.startHand ?? 4) > 4 ? "#fde68a" : "#cbd5e1", borderColor: (e.startHand ?? 4) > 4 ? "rgba(251,191,36,0.45)" : undefined } }),
								e.turnDraw > 0 ? el("span", { class: "fh-tag xs", text: `回+${e.turnDraw}牌`, title: `摸牌阶段额外摸 ${e.turnDraw} 张牌`, style: { color: "#6ee7b7", borderColor: "rgba(52,211,153,0.45)" } }) : null,
								e.extraSlash > 0 ? el("span", { class: "fh-tag xs", text: `杀+${e.extraSlash}`, title: `出牌阶段额外使用 ${e.extraSlash} 张【杀】`, style: { color: "#fdba74", borderColor: "rgba(251,146,60,0.45)" } }) : null,
								el("button", {
									class: "fh-gen-info-btn",
									type: "button",
									text: "技",
									title: "查看全部环境技能与武将固有技能",
									onClick: ev => {
										ev.stopPropagation();
										openDetail();
									},
								}),
							]),
						]),
						e.startEquips?.length ? el("div", { style: { marginTop: "3px", fontSize: "11.5px", color: "#fcd34d" }, text: `装备：${e.startEquips.map(n => `【${n}】`).join("")}` }) : null,
						e.shopStockCount != null ? el("div", { style: { marginTop: "2px", fontSize: "11px", color: "#67e8f9" }, text: `货架余牌：${e.shopStockCount} 张` }) : null,
						e.variantNote ? el("div", { style: { marginTop: "2px", fontSize: "11px", color: "#d8b4fe" }, text: `⚠ ${e.variantNote}` }) : null,
						e.skillDetails?.length
							? el(
									"div",
									{ class: "fh-row", style: { gap: "4px", flexWrap: "wrap", marginTop: "4px" } },
									e.skillDetails.map(sd =>
										el("span", {
											class: "fh-tag xs",
											text: sd.isEnv ? `${sd.category === "variant" ? "改·" : sd.category === "challenge" ? "秘·" : "境·"}${sd.name}` : sd.name,
											title: sd.desc ? `【${sd.name}】${sd.desc}` : sd.name,
											style: { ...renderSkillTagStyle(sd), cursor: "pointer" },
										})
									)
								)
							: el("div", { class: "fh-muted", style: { marginTop: "3px" }, text: "无个体环境技能" }),
					]),
				]),
				inlineNotes.length
					? el(
							"div",
							{ style: { marginTop: "7px", paddingTop: "6px", borderTop: "1px dashed rgba(212,170,96,0.28)", display: "flex", flexDirection: "column", gap: "3px" } },
							inlineNotes
								.slice(0, 6)
								.map(sd => el("div", { style: { fontSize: "11.5px", lineHeight: "1.45", color: "#d8cbb2" }, text: `•【${sd.name}】${sd.desc}` }))
						)
					: null,
			]
		);
		bindLongPress(card, openDetail);
		return card;
	};

	const isSharedEggTeam = battle.kind === "huarong" && preview.length >= 4;
	const bossItem = !isSharedEggTeam ? preview.find(e => e.isBoss && e.skillDetails?.some(sd => sd.desc)) : null;
	const otherItems = (bossItem ? preview.filter(e => e !== bossItem) : preview).slice().sort((a, b) => (a.seatNum || 99) - (b.seatNum || 99));
	const envBanner = envSummary
		? el("div", { class: "fh-side-card fh-env-rule-box" }, [
				el("div", { class: "fh-row-between", style: { gap: "6px", flexWrap: "wrap", alignItems: "center" } }, [
					el("strong", {
						style: { color: "#fde68a", fontSize: "12.5px" },
						text: `境域环境 · ${envSummary.realmName}${envSummary.plaque ? `（${envSummary.plaque}）` : ""}`,
					}),
					el("span", {
						class: "fh-tag xs",
						text: `第 ${envSummary.floor} 层 · ${envSummary.tierLabel}`,
						style: {
							color: envSummary.isHighTier ? "#fca5a5" : "#93c5fd",
							borderColor: envSummary.isHighTier ? "rgba(248,113,113,0.55)" : "rgba(147,197,253,0.45)",
							background: envSummary.isHighTier ? "rgba(185,28,28,0.18)" : "rgba(30,64,175,0.16)",
						},
					}),
				]),
				envSummary.envDesc ? el("div", { style: { marginTop: "4px", fontSize: "12px", color: "#e5d7be", lineHeight: "1.45" }, text: envSummary.envDesc }) : null,
				envSummary.teamSkillsNote ? el("div", { class: "fh-muted", style: { marginTop: "3px", fontSize: "11.5px" }, text: envSummary.teamSkillsNote }) : null,
				envSummary.teamSkillDetails?.length
					? el(
							"div",
							{ style: { marginTop: "6px", paddingTop: "6px", borderTop: "1px dashed rgba(251,191,36,0.3)", display: "flex", flexDirection: "column", gap: "3px" } },
							envSummary.teamSkillDetails.map(sd =>
								el("div", { style: { fontSize: "11.5px", lineHeight: "1.45", color: "#fde68a" }, text: `• 全队环境技【${sd.name}】：${sd.desc}` })
							)
						)
					: null,
				el("div", {
					class: "fh-muted",
					style: { marginTop: "5px", fontSize: "11px", color: "#fdba74" },
					text: `场景规则：【兵尽】超过 ${envSummary.bingjinRound} 轮后每回合结束失 1 体力 ｜ 公共牌堆洗牌超过 ${envSummary.maxPublicShuffles} 次判负`,
				}),
			])
		: null;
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
	const sharedSkillNotes = isSharedEggTeam && !envSummary?.teamSkillDetails?.length ? (preview[0]?.skillDetails || []).filter(sd => sd.desc) : [];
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
				text: `⚖ 将灵威压（战力分 ${adaptiveInfo.score}）：敌方 +${adaptiveInfo.hpBonusPct}% 血${adaptiveInfo.extraArmor > 0 ? ` / +${adaptiveInfo.extraArmor} 甲` : ""}${adaptiveInfo.extraStartDraw > 0 ? ` / +${adaptiveInfo.extraStartDraw} 起手牌` : ""}${adaptiveInfo.extraTurnDraw > 0 ? ` / 头目每回+${adaptiveInfo.extraTurnDraw}牌` : ""} · 结算奖励 +${adaptiveInfo.rewardBonusPct}%`,
			})
		: null;
	const enemySection = el("div", { class: "fh-prep-stack" }, [
		envBanner,
		turnOrderBanner,
		adaptiveBanner,
		bossItem ? renderEnemyCard(bossItem, { showSkillNotes: true, skipSharedTeamNotes: true }) : null,
		otherItems.length
			? el(
					"div",
					{ class: "fh-prep-grid" },
					otherItems.map(e => renderEnemyCard(e, { showSkillNotes: true, skipSharedTeamNotes: true }))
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
		subtitle: bossFirst && seating ? `⚠ 首领先手 · 我方 ${seating.meSeatNum}/${seating.totalSeats} 号位 · ${realm?.name || ""}` : `我方先手 · ${realm?.name || ""}`,
		closable: !isShopRob,
		sceneBg: realm ? getRealmBgUrl(realm.id) : "",
		body: [
			battle.desc ? el("div", { class: "fh-side-card", style: { fontSize: "12.5px", color: "#fde68a" }, text: battle.desc }) : null,
			el("div", { class: "fh-side-title", text: `敌方阵容（${preview.length} 名）` }),
			enemySection,
			el("div", { class: "fh-side-title", text: "我方出战配置" }),
			el("div", { class: "fh-side-card fh-row-between", style: { flexWrap: "wrap", gap: "10px" } }, [
				el("div", { class: "fh-row", style: { gap: "10px", alignItems: "center", minWidth: "0", flex: "1" } }, [el("div", { class: "fh-avatar-stack" }, [renderAvatar(run.selectedGeneral, mainInfo.name), sp.id !== "none" ? renderAvatar(sp.avatar, sp.shortName, false, { spiritId: sp.id, size: "xs", circle: true, borderColor: "#fbbf24" }) : null]), dep ? renderAvatar(dep.id, dep.name, false, { size: "sm", borderColor: "#60a5fa" }) : null, el("div", { style: { minWidth: "0" } }, [el("strong", { text: `主将：【${mainInfo.name}】 · 私人牌堆 ${run.deck.length} 张`, style: { color: "#fde68a", fontSize: "13.5px" } }), el("div", { class: "fh-muted", text: `${sp.id === "none" ? "将灵：无" : `将灵：${sp.name}`} ｜ ${dep ? `副将：${dep.name}(剩${dep.usesLeft}战)` : "副将：无"}` }), run.nextBattleBuffs?.length ? el("div", { style: { fontSize: "12px", color: "#86efac", marginTop: "2px" }, text: `已服丹药：${run.nextBattleBuffs.map(id => `【${ITEM_MAP[id]?.name}】`).join(" ")}` }) : null])]),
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
						extra: el("div", { class: "fh-muted", text: c._picked ? "已领取" : rw.cardPicksLeft > 0 ? "点击领取" : "—" }),
						onClick: () => {
							if (c._picked || rw.cardPicksLeft <= 0) return;
							openConfirmModal({
								title: "确认领取此卡牌？",
								subtitle: rw.isBoss ? "高级卡牌奖励" : "战利品卡牌奖励",
								preview: renderDeckCard(c),
								message: `确认将【${getCardDisplayName(c)}】加入你的私人牌堆吗？（当前牌堆 ${run.deck.length} 张，本次还可领 ${rw.cardPicksLeft} 张）`,
								confirmText: "确认加入牌堆",
								cancelText: "返回重选",
								onConfirm: () => {
									if (c._picked || rw.cardPicksLeft <= 0) return;
									c._picked = true;
									rw.cardPicksLeft--;
									addCardToDeck(run, c, { source: "战利品" });
									showToast(`已领取【${getCardDisplayName(c)}】`);
									saveRun(run);
									render();
								},
							});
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
							const setHint = formatItemSetConfirmHint(run, it);
							openConfirmModal({
								title: "确认领取此宝物？",
								subtitle: "战利品宝物（三选一）",
								preview: renderItemCard(it),
								message: `确认领取宝物【${it.name}】吗？三选一仅可领取 1 件，领取后其余两件将无法再选。${setHint}`,
								confirmText: "确认领取宝物",
								cancelText: "返回重选",
								onConfirm: () => {
									if (rw.itemPicked) return;
									rw.itemPicked = true;
									rw.pickedItemId = id;
									grantItem(run, id, { source: "首领/精英奖励" });
									showToast(`已领取【${it.name}】`);
									saveRun(run);
									render();
								},
							});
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
							extra: el("div", { class: "fh-muted", text: c._picked ? "已领取" : g.picksLeft > 0 ? "点击领取" : "—" }),
							onClick: () => {
								if (c._picked || g.picksLeft <= 0) return;
								openConfirmModal({
									title: "确认领取此卡牌？",
									subtitle: g.title || "额外卡牌奖励",
									preview: renderDeckCard(c),
									message: `确认将【${getCardDisplayName(c)}】加入你的私人牌堆吗？（当前牌堆 ${run.deck.length} 张，本组还可领 ${g.picksLeft} 张）`,
									confirmText: "确认加入牌堆",
									cancelText: "返回重选",
									onConfirm: () => {
										if (c._picked || g.picksLeft <= 0) return;
										c._picked = true;
										g.picksLeft--;
										addCardToDeck(run, c, { source: g.title });
										showToast(`已领取【${getCardDisplayName(c)}】`);
										saveRun(run);
										render();
									},
								});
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
								const setHint = formatItemSetConfirmHint(run, it);
								openConfirmModal({
									title: "确认领取此宝物？",
									subtitle: g.title || "额外宝物奖励",
									preview: renderItemCard(it),
									message: `确认领取宝物【${it.name}】吗？领取后本组其余宝物将无法再选。${setHint}`,
									confirmText: "确认领取宝物",
									cancelText: "返回重选",
									onConfirm: () => {
										if (g.picked) return;
										g.picked = true;
										g.pickedId = id;
										grantItem(run, id, { source: g.title });
										showToast(`已领取【${it.name}】`);
										saveRun(run);
										render();
									},
								});
							},
						})
					);
				}
				wrap.appendChild(grid);
			}
		}
	}

	const completeAndLeave = () => {
		run.pendingReward = null;
		run.phase = "map";
		saveRun(run);
		m.close();
		processPendingPrompts(run, onFinish);
	};

	render();
	m = openModal({
		title: `战利品 · ${rw.battleLabel}`,
		closable: false,
		body: wrap,
		footer: el("button", {
			class: "fh-btn primary",
			text: "完成领取，返回地图",
			onClick: () => {
				const unclaimed = getUnclaimedRewardItems(rw);
				if (unclaimed.length) {
					openConfirmModal({
						title: "仍有未领取的战利品",
						subtitle: rw.battleLabel,
						message: `当前以下奖励尚未领取：\n• ${unclaimed.join("\n• ")}\n\n确定放弃剩余奖励并返回地图吗？`,
						confirmText: "放弃并返回地图",
						cancelText: "继续领取",
						danger: true,
						onConfirm: completeAndLeave,
					});
					return;
				}
				completeAndLeave();
			},
		}),
	});
}
