// 组装 game.addMode("fenghuo", ...) 所需的完整模式配置
import { lib, game, ui, get, ai, _status } from "noname";
import { MODE_NAME } from "./constants.js";
import { syncFenghuoBannedConfig } from "./core/helpers.js";
import { loadRun, saveRun } from "./core/storage.js";
import { buildAllSkillsAndTranslate, buildCustomCharacters, registerFenghuoRuntime } from "./battle/register.js";
import { buildEnemySpecs, checkFenghuoResult, launchBattle } from "./battle/controller.js";
import { ensureStyleLoaded, enterFenghuoViewportMode, getOverlayHost, leaveFenghuoViewportMode } from "./ui/components.js";
import { renderLobbyView, renderRunEndView } from "./ui/lobbyView.js";
import { renderMapView } from "./ui/mapView.js";

/** 内联古风 SVG 封面图（供无名杀启动页 splash 展示，不依赖外部 jpg 文件） */
export const SPLASH_DATA_URL =
	"data:image/svg+xml;charset=utf-8," +
	encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900">
			<defs>
				<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
					<stop offset="0%" stop-color="#2a120d"/>
					<stop offset="50%" stop-color="#18120e"/>
					<stop offset="100%" stop-color="#0e0b09"/>
				</linearGradient>
				<radialGradient id="glow" cx="50%" cy="35%" r="50%">
					<stop offset="0%" stop-color="#e88a2e" stop-opacity="0.55"/>
					<stop offset="100%" stop-color="#e88a2e" stop-opacity="0"/>
				</radialGradient>
			</defs>
			<rect width="600" height="900" fill="url(#bg)"/>
			<rect width="600" height="900" fill="url(#glow)"/>
			<rect x="24" y="24" width="552" height="852" rx="18" fill="none" stroke="#d4aa60" stroke-opacity="0.55" stroke-width="3"/>
			<text x="300" y="340" text-anchor="middle" font-size="96" font-weight="bold" fill="#f7d58b" font-family="serif" letter-spacing="14">烽火</text>
			<text x="300" y="460" text-anchor="middle" font-size="96" font-weight="bold" fill="#e6a947" font-family="serif" letter-spacing="14">连天</text>
			<text x="300" y="545" text-anchor="middle" font-size="26" fill="#d8c39a" font-family="sans-serif" letter-spacing="6">DBG · ROGUELIKE · PVE</text>
			<text x="300" y="610" text-anchor="middle" font-size="22" fill="#a89068" font-family="sans-serif">简单 3 层 · 普通 5 层 · 困难 7 层</text>
			<text x="300" y="655" text-anchor="middle" font-size="19" fill="#8f7854" font-family="sans-serif">157 道具 · 11 套装 · 24 境域</text>
		</svg>`
	);

export function createFenghuoModeConfig() {
	const { pack, trans: charTrans } = buildCustomCharacters();
	const { skill, translate: skillTrans } = buildAllSkillsAndTranslate();

	return {
		name: MODE_NAME,
		splash: SPLASH_DATA_URL,
		characterPack: {
			mode_fenghuo: pack,
		},
		skill,
		translate: {
			...charTrans,
			...skillTrans,
			zhu: "主",
			zhong: "副",
			fan: "敌",
			zhu2: "主将",
			zhong2: "副将",
			fan2: "敌将",
		},
		startBefore() {
			syncFenghuoBannedConfig();
			registerFenghuoRuntime();
		},
		async start(event) {
			syncFenghuoBannedConfig();
			registerFenghuoRuntime();
			await ensureStyleLoaded();

			// 大厅与地图探索阶段隐藏原生战场与战斗顶栏，并启用 1:1 移动视口，进入牌局前自动恢复
			enterFenghuoViewportMode();
			if (ui.arena) ui.arena.style.display = "none";
			if (ui.system) ui.system.style.display = "none";
			const resBtn = document.getElementById("resource-packs-button");
			if (resBtn) resBtn.style.top = "auto";
			if (resBtn) resBtn.style.bottom = "12px";
			lib.init.onfree?.();

			let root = document.getElementById("fh-root");
			if (root) root.remove();
			root = document.createElement("div");
			root.id = "fh-root";
			root.className = "fh-root";
			getOverlayHost().appendChild(root);

			const battlePromise = new Promise(resolveBattle => {
				const enterBattle = (run, battle) => {
					// 优先保留战前侦察已冻结的敌方阵容，避免侦察与实际开战敌将不一致
					if (!battle._frozenSpecs) {
						battle._frozenSpecs = buildEnemySpecs(run, battle);
					}
					run.phase = "battle";
					run.pendingBattle = battle;
					saveRun(run);
					root.remove();
					leaveFenghuoViewportMode();
					if (ui.system) ui.system.style.display = "";
					const rb = document.getElementById("resource-packs-button");
					if (rb) {
						rb.style.top = "";
						rb.style.bottom = "";
					}
					resolveBattle({ run, battle });
				};

				const showLobby = () => {
					renderLobbyView(root, {
						onStartRun: run => showMap(run),
						onResumeRun: run => showMap(run),
					});
				};

				const showMap = run => {
					if (run.phase === "victory" || run.phase === "defeat") {
						renderRunEndView(root, run, showLobby);
						return;
					}
					renderMapView(root, run, {
						onLaunchBattle: battle => enterBattle(run, battle),
						onExitToLobby: showLobby,
					});
				};

				const existing = loadRun();
				if (existing) {
					// 若上次战斗中途异常退出（phase === "battle"），安全回退至地图，不丢失存档
					if (existing.phase === "battle") {
						existing.phase = "map";
						existing.pendingBattle = null;
						saveRun(existing);
					}
					showMap(existing);
				} else {
					showLobby();
				}
			});

			const { run, battle } = await battlePromise;
			await launchBattle(run, battle, event);
		},
		game: {
			checkResult() {
				checkFenghuoResult();
			},
			showIdentity() {
				for (const p of game.players) {
					p.identityShown = true;
					if (p.ai) p.ai.shown = 1;
				}
			},
		},
		get: {
			attitude(from, to) {
				if (!from || !to) return 0;
				if (from.side === to.side) return 6;
				return -6;
			},
			rawAttitude(from, to) {
				if (!from || !to) return 0;
				if (from.side === to.side) return 6;
				return -6;
			},
		},
		element: {
			player: {
				isFriendOf(target) {
					return !!target && this.side === target.side;
				},
				isEnemyOf(target) {
					return !!target && this.side !== target.side;
				},
				dieAfter() {
					game.checkResult();
				},
			},
		},
		help: {
			烽火连天: `<ul>
				<li><b>玩法概述</b>：复刻《三国杀十周年（一将成名）》单人 DBG + Roguelike PVE 模式（含「瀑雪狂风」资料片）。</li>
				<li><b>三档难度</b>：简单（休闲 3 层）、普通（5 层）、困难（7 层，首领 BOSS 率先行动，6–7 层激活高层境域词缀，解锁「乐舞套」）。</li>
				<li><b>私人牌堆（烽火）</b>：玩家摸牌替换为从私人牌堆随机抽取，弃牌回收至私人弃牌堆并在摸空后自动洗回。</li>
				<li><b>反拖延规则</b>：对局超过 10 轮后，每名角色回合结束时失去 1 点体力（兵尽）；公共牌堆洗牌超过 10 次判定失败。</li>
				<li><b>五大固定建筑</b>：每层必刷铁匠铺、卡牌商人、宝物商人、招募台与宝物台；悬停顶部锦旗可查看本层剩余未探信息。</li>
				<li><b>套装与道具</b>：收录 BWIKI 全量 157 件道具（22 主动 + 95 被动 + 40 消耗）与 11 大套装；替换/重铸部件不减少已收集套装计数。</li>
				<li><b>AI 副将</b>：副将作为独立友方单位登场，固定由 AI 托管。</li>
			</ul>`,
		},
	};
}
