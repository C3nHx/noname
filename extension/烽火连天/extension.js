// 「烽火连天」独立扩展入口：通过 game.addMode 零侵入注册模式
import { lib, game } from "noname";
import { EXTENSION_NAME, MODE_NAME } from "./src/constants.js";
import { clearRun } from "./src/core/storage.js";
import { createFenghuoModeConfig } from "./src/mode.js";

const extensionInfo = await lib.init.promises.json(`${lib.assetURL}extension/${EXTENSION_NAME}/info.json`).catch(() => ({
	name: EXTENSION_NAME,
	author: "C3nHx",
	version: "1.0.0",
	intro: "三国杀十周年（一将成名）Roguelike PVE「烽火连天」模式全量复刻。",
}));

const extensionPackage = {
	name: EXTENSION_NAME,
	editable: false,
	connect: false,
	precontent() {
		if (!lib.config[`extension_${EXTENSION_NAME}_enable`]) return;
		if (lib.mode[MODE_NAME]) return;

		const modeConfig = createFenghuoModeConfig();
		game.addMode(MODE_NAME, modeConfig, {
			translate: EXTENSION_NAME,
			extension: EXTENSION_NAME,
			config: {
				dierestart: {
					name: "战败快速返回",
					init: false,
				},
			},
		});
	},
	content() {},
	config: {
		enter_mode: {
			name: "立即进入「烽火连天」",
			clear: true,
			onclick() {
				if (!lib.config[`extension_${EXTENSION_NAME}_enable`]) {
					alert("请先启用【烽火连天】扩展并重启游戏。");
					return;
				}
				game.saveConfig("mode", MODE_NAME);
				localStorage.setItem("show_splash_off", "true");
				localStorage.setItem(`${lib.configprefix}directstart`, "true");
				game.reload();
			},
		},
		unlock_all_diff: {
			name: "直接解锁全部三档难度",
			intro: "开启后无需依次通关即可直接挑战简单/普通/困难；关闭则按原版规则依次解锁。",
			init: true,
		},
		inherit_identity_ban: {
			name: "将池继承身份场/斗转星移禁将",
			intro: "开启后自动继承身份模式与斗转星移禁将方案（未单独为烽火连天设置禁将时同样生效）。",
			init: true,
		},
		disable_countdown: {
			name: "牌局禁用出牌倒计时",
			intro: "仅在「烽火连天」牌局内生效（不修改其他模式或十周年 UI 持久化配置），方便从容理牌与阅读技能。",
			init: true,
		},
		compact_passive_skills: {
			name: "自动收纳纯被动烽火技能",
			intro: "将不需要手动点击的被动宝物/套装/装备/属性技收纳至顶部「技能/宝物」速查面板，保留主将技、将灵招牌技与全部主动技在技能栏（不改变技能触发）。",
			init: true,
		},
		auto_trigger_passive_skills: {
			name: "无选择技能自动发动",
			intro: "开启后，同一时机多个无需额外选择的锁定/纯被动烽火技能将按对玩家最有利的优先级自动依次结算，不再弹出「选择下一个触发的技能」确认框（仍保留战报日志与所有含抉择技能的手动操作）。",
			init: true,
		},
		adaptive_growth_scale: {
			name: "将灵威压（动态难度平衡）",
			intro: "开启后，根据出战将灵的等级、品质、阶数、属性加点与穿戴装备强度，按难度权重适度提升敌方血量、护甲与起手牌，并同步提高战后结算的灵韵与锻造材料（华容道五虎将始终保持固定 4 血）。",
			init: true,
		},
		boss_turn_order: {
			name: "首领战先手规则（玩家中间顺位）",
			intro: "首领先手时：首领居正对面 1 号位率先行动，随从分列两侧，玩家居中间顺位（常规 6 人局为 4 号位，眷侣境 5 号位，慈母境 2 号位），兼顾生存与反打博弈。",
			init: "hard",
			item: {
				hard: "仅困难（官方原版）",
				normal_hard: "普通 + 困难",
				all: "全难度首领先手",
			},
		},
		enemy_deck_mode: {
			name: "敌方公共牌堆规则",
			intro: "烽火专属牌库将屏蔽无关扩展杂牌稀释，按难度/层数与境域梯度提升【乐不思蜀】【兵粮寸断】【拆顺】【无懈】等压制牌密度，更贴合十周年原版体验；也可切回无名杀全局公共牌堆。",
			init: "fenghuo",
			item: {
				fenghuo: "烽火专属压制牌库（推荐）",
				vanilla: "无名杀全局牌堆",
			},
		},
		yuewu_all_diff: {
			name: "全难度开放「乐舞套」",
			intro: "原版规则「乐舞套」仅在困难模式出现；开启后简单与普通模式也可刷出。",
			init: false,
		},
		sandbox_growth: {
			name: "沙盒自由养成（将灵/装备免材料）",
			intro: "开启后将灵升级、品质进化、SA/SS/SSA 升阶、转生、装备锻造与双红洗练全部免材料且无穿戴阶级限制。",
			init: false,
		},
		reset_run: {
			name: "清除当前单局存档",
			intro: "仅删除进行中的单局进度，保留图鉴、生涯统计与成就。",
			clear: true,
			onclick() {
				if (confirm("确定清除当前进行中的「烽火连天」单局存档？（图鉴与成就保留）")) {
					clearRun();
					alert("单局存档已清除。");
				}
			},
		},
	},
	help: {
		烽火连天: "在模式选择界面点击【烽火连天】（或在本扩展设置中点击「立即进入」）即可开始简单（3层）/普通（5层）/困难（7层）Roguelike PVE 冒险。",
	},
	package: {
		character: { character: {}, translate: {} },
		card: { card: {}, translate: {}, list: [] },
		skill: { skill: {}, translate: {} },
		author: extensionInfo.author || "C3nHx",
		version: extensionInfo.version || "1.0.0",
		intro: extensionInfo.intro || "",
		diskURL: extensionInfo.diskURL || "",
		forumURL: extensionInfo.forumURL || "",
	},
	files: { character: [], card: [], skill: [], audio: [] },
};

export const type = "extension";
export default extensionPackage;
