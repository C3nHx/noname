// 组装 game.addMode("fenghuo", ...) 所需的完整模式配置
import { lib, game, ui, get, ai, _status } from "noname";
import { MODE_NAME } from "./constants.js";
import { syncFenghuoBannedConfig } from "./core/helpers.js";
import { directReload, loadRun, saveRun } from "./core/storage.js";
import { buildAllSkillsAndTranslate, buildCustomCharacters, registerFenghuoRuntime } from "./battle/register.js";
import { calcFenghuoAttitude } from "./battle/enemyAi.js";
import { buildEnemySpecs, checkFenghuoResult, launchBattle, resetArenaForNextBattle, teardownBattleToOverlay, unwindPreviousBattleLoop } from "./battle/controller.js";
import { resolveArtUrl, SCENE_ART } from "./ui/art.js";
import { ensureStyleLoaded, getOverlayHost, isolateOverlayFromEngineGestures, leaveFenghuoViewportMode } from "./ui/components.js";
import { renderLobbyView, renderRunEndView } from "./ui/lobbyView.js";
import { renderMapView } from "./ui/mapView.js";

/** 内联古风 SVG 封面图（供无名杀启动页 splash 兜底展示，不依赖外部 jpg 文件） */
export const SPLASH_DATA_URL =
	"data:image/svg+xml;charset=utf-8," +
	encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900">
			<defs>
				<linearGradient id="bg" x1="0" y1="0" x2="0.6" y2="1">
					<stop offset="0%" stop-color="#31130c"/>
					<stop offset="45%" stop-color="#1b130e"/>
					<stop offset="100%" stop-color="#0c0908"/>
				</linearGradient>
				<radialGradient id="glow" cx="50%" cy="38%" r="48%">
					<stop offset="0%" stop-color="#f59e0b" stop-opacity="0.48"/>
					<stop offset="55%" stop-color="#b91c1c" stop-opacity="0.22"/>
					<stop offset="100%" stop-color="#0c0908" stop-opacity="0"/>
				</radialGradient>
				<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stop-color="#fef08a"/>
					<stop offset="50%" stop-color="#f59e0b"/>
					<stop offset="100%" stop-color="#b45309"/>
				</linearGradient>
			</defs>
			<rect width="600" height="900" fill="url(#bg)"/>
			<rect width="600" height="900" fill="url(#glow)"/>
			<path d="M0 720 L110 640 L210 680 L330 600 L440 660 L540 610 L600 650 L600 900 L0 900 Z" fill="#120c09" opacity="0.85"/>
			<path d="M250 610 L250 565 L235 565 L300 520 L365 565 L350 565 L350 610 Z" fill="#1f140e" stroke="#d4aa60" stroke-opacity="0.35"/>
			<circle cx="300" cy="390" r="190" fill="none" stroke="#d4aa60" stroke-opacity="0.18" stroke-width="2" stroke-dasharray="10 8"/>
			<rect x="22" y="22" width="556" height="856" rx="16" fill="none" stroke="#d4aa60" stroke-opacity="0.62" stroke-width="3"/>
			<rect x="34" y="34" width="532" height="832" rx="10" fill="none" stroke="#d4aa60" stroke-opacity="0.26" stroke-width="1.5"/>
			<path d="M34 90 H78 V34 M566 90 H522 V34 M34 810 H78 V866 M566 810 H522 V866" fill="none" stroke="#f5c96a" stroke-opacity="0.7" stroke-width="2.5"/>
			<rect x="195" y="135" width="210" height="36" rx="18" fill="#7c231c" fill-opacity="0.72" stroke="#f5c96a" stroke-opacity="0.65"/>
			<text x="300" y="160" text-anchor="middle" font-size="18" fill="#fde68a" font-family="serif" letter-spacing="6">瀑雪狂风</text>
			<text x="300" y="335" text-anchor="middle" font-size="108" font-weight="bold" fill="url(#gold)" font-family="serif" letter-spacing="18">烽火</text>
			<text x="300" y="465" text-anchor="middle" font-size="108" font-weight="bold" fill="url(#gold)" font-family="serif" letter-spacing="18">连天</text>
			<line x1="140" y1="510" x2="460" y2="510" stroke="#d4aa60" stroke-opacity="0.5" stroke-width="1.5"/>
			<text x="300" y="552" text-anchor="middle" font-size="22" fill="#f3dfb6" font-family="serif" letter-spacing="8">二十四重幻境</text>
			<text x="300" y="740" text-anchor="middle" font-size="21" fill="#d4be96" font-family="serif" letter-spacing="4">将灵随行 · 奇宝百炼</text>
			<text x="300" y="782" text-anchor="middle" font-size="18" fill="#a89068" font-family="serif" letter-spacing="4">闻香入梦 · 纵横烽烟</text>
		</svg>`
	);

export function createFenghuoModeConfig() {
	const { pack, trans: charTrans } = buildCustomCharacters();
	const { skill, translate: skillTrans, dynamicTranslate } = buildAllSkillsAndTranslate();

	return {
		name: MODE_NAME,
		splash: resolveArtUrl(SCENE_ART.splash) || SPLASH_DATA_URL,
		// 注意：包名刻意不命名为 mode_fenghuo，避免 polyfill.ts 中 modeimage 逻辑跳过角色自定义 img 字段导致 404
		characterPack: {
			fenghuo_custom: pack,
		},
		skill,
		dynamicTranslate,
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
			_status.fhStartEvent = event;
			lib.init.onfree?.();

			let currentRun = loadRun();

			// 主循环：探索/领奖/养成与牌局之间全程无刷新原地切换，异常时自动保存并跳过 splash 重载续战
			while (true) {
				let selected = null;

				// 若来自极端异常兜底重载，自动直进冻结的待开战斗，无需玩家重走地图
				if (currentRun?.autoResumeBattle && currentRun?.pendingBattle) {
					const resumeBattle = currentRun.pendingBattle;
					delete currentRun.autoResumeBattle;
					currentRun.phase = "battle";
					saveRun(currentRun);
					selected = { run: currentRun, battle: resumeBattle };
				} else {
					// 探索/大厅/领奖阶段隐藏原生战场与战斗顶栏，并启用 1:1 移动视口
					teardownBattleToOverlay();

					let root = document.getElementById("fh-root");
					if (root) root.remove();
					root = document.createElement("div");
					root.id = "fh-root";
					root.className = "fh-root";
					isolateOverlayFromEngineGestures(root);
					getOverlayHost().appendChild(root);

					selected = await new Promise(resolveBattle => {
						const enterBattle = (run, battle) => {
							// 优先保留战前侦察已冻结的敌方阵容，避免侦察与实际开战敌将不一致
							if (!battle._frozenSpecs) {
								battle._frozenSpecs = buildEnemySpecs(run, battle);
							}
							run.phase = "battle";
							run.pendingBattle = battle;
							delete run.autoResumeBattle;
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

						const existing = currentRun || loadRun();
						if (existing) {
							// 若上次战斗中途异常退出（phase === "battle"），安全回退至地图，不丢失存档
							if (existing.phase === "battle") {
								existing.phase = "map";
								existing.pendingBattle = null;
								delete existing.autoResumeBattle;
								saveRun(existing);
							}
							showMap(existing);
						} else {
							showLobby();
						}
					});
				}

				const { run, battle } = selected;

				// 第 2 场及以上：等待上一场 phaseLoop 退栈并彻底重置战场 DOM/触发器/牌堆
				if ((_status.fhBattleCount || 0) > 0) {
					const clean = await (_status.fhUnwindPromise || unwindPreviousBattleLoop(600));
					_status.fhUnwindPromise = null;
					let resetOk = false;
					if (clean) {
						try {
							resetArenaForNextBattle();
							resetOk = true;
						} catch (err) {
							console.warn("[烽火连天] 原地重置战场失败，自动切换为无缝重载续战", err);
						}
					}
					if (!resetOk) {
						run.phase = "battle";
						run.pendingBattle = battle;
						run.autoResumeBattle = true;
						saveRun(run);
						directReload();
						return;
					}
				}

				currentRun = await launchBattle(run, battle, event);
			}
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
				return calcFenghuoAttitude(from, to);
			},
			rawAttitude(from, to) {
				return calcFenghuoAttitude(from, to);
			},
			zhu(player, skill) {
				if (typeof player === "string") {
					skill = player;
					player = null;
				}
				if (!game.zhu || !game.zhu.isZhu) return null;
				if (skill && !game.zhu.hasSkill(skill)) return null;
				if (player && player.side !== undefined && game.zhu.side !== undefined && player.side !== game.zhu.side) {
					return null;
				}
				return game.zhu;
			},
		},
		element: {
			player: {
				isZhu2() {
					return Boolean(this.isZhu);
				},
				hasZhuSkill(skill, player) {
					if (!this.hasSkill(skill)) return false;
					if (player && this.side !== undefined && player.side !== undefined && this.side !== player.side) {
						return false;
					}
					return true;
				},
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
				<li><b>五大固定建筑</b>：每层必刷铁匠铺、卡牌商人、宝物商人、招募台与宝物台（商人离店即消失，不可回头购买）；悬停顶部锦旗可查看本层剩余未探信息。</li>
				<li><b>套装与道具</b>：收录 BWIKI 全量 157 件道具（22 主动 + 95 被动 + 40 消耗）与 11 大套装；替换/重铸部件不减少已收集套装计数。</li>
				<li><b>AI 副将</b>：副将作为独立友方单位登场，固定由 AI 托管。</li>
			</ul>`,
		},
	};
}
