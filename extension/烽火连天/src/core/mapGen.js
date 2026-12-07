// 迷雾网格地图生成器、BFS 寻路、隔断房/路障与顶部锦旗残余信息统计
import { DIFFICULTIES, NODE_TYPES } from "../constants.js";
import { pickOne, randInt, shuffle } from "./helpers.js";
import { EVENTS } from "../data/events.js";

const DIRS = [
	[-1, 0],
	[1, 0],
	[0, -1],
	[0, 1],
];

function keyOf(r, c) {
	return `${r},${c}`;
}

function inBounds(rows, cols, r, c) {
	return r >= 0 && r < rows && c >= 0 && c < cols;
}

/**
 * 生成单层迷雾网格地图
 * 严格还原 BWIKI 设定：
 * - 每层必刷：铁匠铺、卡牌商人、宝物商人、招募台、宝物台 各 1 个
 * - 起点到 BOSS 存在不依赖炸路障的可达路径（可能经过小怪/商人/招募台）
 * - 路障形成部分隔断房（仁义境额外生成更多路障）
 * - 事件房数量：1–3 层约 3 个，4–7 层 4–5 个，加【三国演义】等最多 7 个
 */
export function generateFloorMap(run, realm, { extraEvents = 0 } = {}) {
	const diffCfg = DIFFICULTIES[run.difficulty] || DIFFICULTIES.easy;
	const size = diffCfg.mapSizes[Math.min(run.floor - 1, diffCfg.mapSizes.length - 1)] || { rows: 6, cols: 7 };
	const { rows, cols } = size;

	const grid = Array.from({ length: rows }, (_, r) =>
		Array.from({ length: cols }, (_, c) => ({
			r,
			c,
			type: NODE_TYPES.EMPTY,
			revealed: false,
			visited: false,
			cleared: false,
			isolated: false,
			data: null,
		}))
	);

	// 起点与首领放置在较远两端
	const startR = randInt(0, rows - 1);
	const startC = 0;
	const bossR = randInt(0, rows - 1);
	const bossC = cols - 1;

	grid[startR][startC].type = NODE_TYPES.START;
	grid[startR][startC].visited = true;
	grid[startR][startC].cleared = true;
	grid[bossR][bossC].type = NODE_TYPES.BOSS;

	// 随机凿出一条从起点到 BOSS 的保底主干道（不放墙与路障）
	const spine = new Set([keyOf(startR, startC), keyOf(bossR, bossC)]);
	let cr = startR;
	let cc = startC;
	while (cr !== bossR || cc !== bossC) {
		const moves = [];
		if (cc < bossC) moves.push([cr, cc + 1], [cr, cc + 1]);
		if (cr < bossR) moves.push([cr + 1, cc]);
		if (cr > bossR) moves.push([cr - 1, cc]);
		if (Math.random() < 0.2) {
			if (cr > 0) moves.push([cr - 1, cc]);
			if (cr < rows - 1) moves.push([cr + 1, cc]);
		}
		const [nr, nc] = pickOne(moves);
		cr = nr;
		cc = nc;
		spine.add(keyOf(cr, cc));
	}

	// 放置少量不可通行山石/墙壁（保持整体连通性）
	const wallTarget = Math.floor(rows * cols * 0.1);
	const allNonSpine = [];
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			if (!spine.has(keyOf(r, c))) allNonSpine.push([r, c]);
		}
	}
	const shuffledCells = shuffle(allNonSpine);
	let wallsPlaced = 0;
	for (const [r, c] of shuffledCells) {
		if (wallsPlaced >= wallTarget) break;
		grid[r][c].type = NODE_TYPES.WALL;
		if (!isAllNonWallConnected(grid, rows, cols, startR, startC)) {
			grid[r][c].type = NODE_TYPES.EMPTY;
		} else {
			wallsPlaced++;
		}
	}

	// 放置路障（可被【建设的栈道】/【完工的栈道】清除；仁义境额外增多以形成隔断房）
	const roadblockTarget = 3 + Math.min(4, Math.floor(run.floor / 2)) + (realm.extraRoadblocks || 0);
	const rbCandidates = shuffle(allNonSpine.filter(([r, c]) => grid[r][c].type === NODE_TYPES.EMPTY));
	let rbPlaced = 0;
	for (const [r, c] of rbCandidates) {
		if (rbPlaced >= roadblockTarget) break;
		// 避免堵住起点全部出口
		if (Math.abs(r - startR) + Math.abs(c - startC) <= 1) continue;
		grid[r][c].type = NODE_TYPES.ROADBLOCK;
		// 确保 BOSS 不被路障完全封死
		if (!canReach(grid, rows, cols, startR, startC, bossR, bossC, false)) {
			grid[r][c].type = NODE_TYPES.EMPTY;
		} else {
			rbPlaced++;
		}
	}

	// 标记被路障隔离出的隔断房（忽略路障可达，但绕开路障不可达）
	const freeReach = getReachableSet(grid, rows, cols, startR, startC, false);
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const cell = grid[r][c];
			if (cell.type === NODE_TYPES.EMPTY && !freeReach.has(keyOf(r, c))) {
				cell.isolated = true;
			}
		}
	}

	const emptyFree = [];
	const emptyIso = [];
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			if (grid[r][c].type !== NODE_TYPES.EMPTY) continue;
			if (grid[r][c].isolated) emptyIso.push(grid[r][c]);
			else emptyFree.push(grid[r][c]);
		}
	}
	const freePool = shuffle(emptyFree);
	const isoPool = shuffle(emptyIso);

	const takeCell = (preferIso = false) => {
		if (preferIso && isoPool.length) return isoPool.pop();
		if (freePool.length) return freePool.pop();
		if (isoPool.length) return isoPool.pop();
		return null;
	};

	// 每层必刷 5 大建筑（少量概率藏在隔断房中，还原原版）
	const mustBuildings = [NODE_TYPES.BLACKSMITH, NODE_TYPES.CARD_SHOP, NODE_TYPES.ITEM_SHOP, NODE_TYPES.RECRUIT, NODE_TYPES.TREASURE];
	for (const bType of shuffle(mustBuildings)) {
		const preferIso = isoPool.length > 0 && Math.random() < 0.2;
		const cell = takeCell(preferIso);
		if (!cell) continue;
		cell.type = bType;
		if (bType === NODE_TYPES.TREASURE) {
			// 特殊高级宝物台概率随仁义/残暴总值提升
			const highChance = 0.18 + Math.min(0.45, ((run.renyi || 0) + (run.canbao || 0)) * 0.003);
			cell.data = { special: Math.random() < highChance };
		}
	}

	// 随机事件房数量：前 3 层 3 个，后 4 层 4–5 个，含道具加成上限 7 个
	const baseEvents = run.floor <= 3 ? 3 : randInt(4, 5);
	const eventCount = Math.min(7, baseEvents + extraEvents);
	const pickedEvents = shuffle(EVENTS);
	for (let i = 0; i < eventCount; i++) {
		const cell = takeCell(i === eventCount - 1 && isoPool.length > 0 && Math.random() < 0.35);
		if (!cell) break;
		cell.type = NODE_TYPES.EVENT;
		cell.data = { eventId: pickedEvents[i % pickedEvents.length].id };
	}

	// 宝箱（优先放隔断房奖励破障玩家）
	const chestCount = randInt(1, 2) + (isoPool.length > 0 ? 1 : 0);
	for (let i = 0; i < chestCount; i++) {
		const cell = takeCell(true);
		if (!cell) break;
		cell.type = NODE_TYPES.CHEST;
		cell.data = { silver: randInt(45, 85), hasItem: Math.random() < 0.45 || cell.isolated };
	}

	// 普通敌人 & 精英敌人
	const eliteCount = run.floor >= 2 ? randInt(1, 2) : 1;
	for (let i = 0; i < eliteCount; i++) {
		const cell = takeCell(false);
		if (!cell) break;
		cell.type = NODE_TYPES.ELITE;
	}
	const minionCount = Math.min(freePool.length, 4 + Math.min(4, run.floor));
	for (let i = 0; i < minionCount; i++) {
		const cell = takeCell(false);
		if (!cell) break;
		cell.type = NODE_TYPES.MINION;
	}

	const map = {
		rows,
		cols,
		playerR: startR,
		playerC: startC,
		bossR,
		bossC,
		bossDefeated: false,
		grid,
	};

	revealAround(map, startR, startC, 1);
	return map;
}

function isAllNonWallConnected(grid, rows, cols, sr, sc) {
	let total = 0;
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			if (grid[r][c].type !== NODE_TYPES.WALL) total++;
		}
	}
	const reached = getReachableSet(grid, rows, cols, sr, sc, true);
	return reached.size === total;
}

function getReachableSet(grid, rows, cols, sr, sc, throughRoadblock) {
	const visited = new Set([keyOf(sr, sc)]);
	const q = [[sr, sc]];
	while (q.length) {
		const [r, c] = q.shift();
		for (const [dr, dc] of DIRS) {
			const nr = r + dr;
			const nc = c + dc;
			if (!inBounds(rows, cols, nr, nc)) continue;
			const k = keyOf(nr, nc);
			if (visited.has(k)) continue;
			const t = grid[nr][nc].type;
			if (t === NODE_TYPES.WALL) continue;
			if (!throughRoadblock && t === NODE_TYPES.ROADBLOCK) continue;
			visited.add(k);
			q.push([nr, nc]);
		}
	}
	return visited;
}

function canReach(grid, rows, cols, sr, sc, tr, tc, throughRoadblock) {
	return getReachableSet(grid, rows, cols, sr, sc, throughRoadblock).has(keyOf(tr, tc));
}

/** 揭示指定坐标及上下左右（含斜向 1 格内按距离 <= 1 揭示十字 + 自身） */
export function revealAround(map, r, c, radius = 1) {
	for (let dr = -radius; dr <= radius; dr++) {
		for (let dc = -radius; dc <= radius; dc++) {
			if (Math.abs(dr) + Math.abs(dc) > radius) continue;
			const nr = r + dr;
			const nc = c + dc;
			if (inBounds(map.rows, map.cols, nr, nc)) {
				map.grid[nr][nc].revealed = true;
			}
		}
	}
}

export function revealAllFog(map) {
	for (const row of map.grid) {
		for (const cell of row) cell.revealed = true;
	}
}

export function revealTreasuresAndRecruit(map) {
	let count = 0;
	for (const row of map.grid) {
		for (const cell of row) {
			if ((cell.type === NODE_TYPES.TREASURE || cell.type === NODE_TYPES.RECRUIT) && !cell.cleared) {
				if (!cell.revealed) count++;
				cell.revealed = true;
			}
		}
	}
	return count;
}

/** 判断某格是否阻挡继续穿过（未击败的敌人/路障/墙不可直接穿行，需先交互） */
function isBlockingTransit(cell) {
	if (cell.type === NODE_TYPES.WALL || cell.type === NODE_TYPES.ROADBLOCK) return true;
	if (!cell.cleared && (cell.type === NODE_TYPES.MINION || cell.type === NODE_TYPES.ELITE || cell.type === NODE_TYPES.BOSS)) {
		return true;
	}
	return false;
}

/**
 * 判断玩家当前是否可以移动到或交互目标格 (tr, tc)
 * 允许：从玩家当前位置出发，只穿过已揭示且未阻挡的格子，到达目标格（目标格自身可以是未清理敌人或路障，只要已揭示）
 */
export function findPathTo(map, tr, tc) {
	if (!inBounds(map.rows, map.cols, tr, tc)) return null;
	const target = map.grid[tr][tc];
	if (!target.revealed || target.type === NODE_TYPES.WALL) return null;
	if (tr === map.playerR && tc === map.playerC) return [];

	const visited = new Set([keyOf(map.playerR, map.playerC)]);
	const parent = new Map();
	const q = [[map.playerR, map.playerC]];

	while (q.length) {
		const [r, c] = q.shift();
		for (const [dr, dc] of DIRS) {
			const nr = r + dr;
			const nc = c + dc;
			if (!inBounds(map.rows, map.cols, nr, nc)) continue;
			const k = keyOf(nr, nc);
			if (visited.has(k)) continue;
			const cell = map.grid[nr][nc];
			if (!cell.revealed || cell.type === NODE_TYPES.WALL) continue;
			if (nr === tr && nc === tc) {
				const path = [[nr, nc]];
				let cur = keyOf(r, c);
				while (parent.has(cur)) {
					const [pr, pc] = cur.split(",").map(Number);
					path.unshift([pr, pc]);
					cur = parent.get(cur);
				}
				return path;
			}
			if (isBlockingTransit(cell)) continue;
			visited.add(k);
			parent.set(k, keyOf(r, c));
			q.push([nr, nc]);
		}
	}
	return null;
}

/** 在地图随机空格子上生成指定节点（供商人符/铁匠符/天师符/卫温诸葛直的帆） */
export function spawnNodeOnEmpty(map, nodeType) {
	const empties = [];
	for (const row of map.grid) {
		for (const cell of row) {
			if (cell.type === NODE_TYPES.EMPTY && !(cell.r === map.playerR && cell.c === map.playerC)) {
				empties.push(cell);
			}
		}
	}
	const chosen = pickOne(empties);
	if (!chosen) return false;
	chosen.type = nodeType;
	chosen.cleared = false;
	chosen.revealed = true;
	if (nodeType === NODE_TYPES.EVENT) {
		chosen.data = { eventId: pickOne(EVENTS).id };
	} else {
		chosen.data = null;
	}
	return true;
}

/** 顶部锦旗悬停统计：本层剩余未完成建筑、事件、敌人、宝箱、路障与迷雾数 */
export function getFloorBannerStats(map) {
	const s = {
		blacksmith: 0,
		cardShop: 0,
		itemShop: 0,
		recruit: 0,
		treasure: 0,
		event: 0,
		chest: 0,
		minion: 0,
		elite: 0,
		boss: 0,
		roadblock: 0,
		fog: 0,
	};
	for (const row of map.grid) {
		for (const cell of row) {
			if (!cell.revealed && cell.type !== NODE_TYPES.WALL) s.fog++;
			if (cell.cleared) continue;
			switch (cell.type) {
				case NODE_TYPES.BLACKSMITH:
					s.blacksmith++;
					break;
				case NODE_TYPES.CARD_SHOP:
					s.cardShop++;
					break;
				case NODE_TYPES.ITEM_SHOP:
					s.itemShop++;
					break;
				case NODE_TYPES.RECRUIT:
					s.recruit++;
					break;
				case NODE_TYPES.TREASURE:
					s.treasure++;
					break;
				case NODE_TYPES.EVENT:
					s.event++;
					break;
				case NODE_TYPES.CHEST:
					s.chest++;
					break;
				case NODE_TYPES.MINION:
					s.minion++;
					break;
				case NODE_TYPES.ELITE:
					s.elite++;
					break;
				case NODE_TYPES.BOSS:
					s.boss++;
					break;
				case NODE_TYPES.ROADBLOCK:
					s.roadblock++;
					break;
				default:
					break;
			}
		}
	}
	return s;
}
