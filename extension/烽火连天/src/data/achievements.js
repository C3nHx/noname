// 本地成就系统（完整对标 BWIKI 历练成就、挑战成就、道具成就、卡牌成就与 8 大皮肤成就 / 水到渠成）

export const ACHIEVEMENTS = [
	// === 八大核心里程碑皮肤成就 + 终极成就「水到渠成」 ===
	{ id: "skin_ganfuren", category: "里程碑", isCoreEight: true, name: "白璧无瑕", desc: "将灵满血通关普通难度", reward: "荣誉徽章·烽火连天*甘夫人", check: m => (m.fullHpWins?.normal || 0) >= 1 },
	{ id: "skin_caoxiu", category: "里程碑", isCoreEight: true, name: "披荆斩棘", desc: "（普通及以上）累计破坏 100 个路障", reward: "荣誉徽章·烽火连天*曹休", target: 100, progress: m => m.stats.roadblocksCleared || 0 },
	{ id: "skin_zhangrang", category: "里程碑", isCoreEight: true, name: "积水成渊", desc: "（普通及以上）累计获得 500 张稀有卡牌", reward: "荣誉徽章·烽火连天*张让", target: 500, progress: m => m.stats.rareCardsGained || 0 },
	{ id: "skin_liuhong", category: "里程碑", isCoreEight: true, name: "先声夺人", desc: "（普通及以上）累计获得 100 个主动道具", reward: "荣誉徽章·烽火连天*刘宏", target: 100, progress: m => m.stats.activeItemsGained || 0 },
	{ id: "skin_xushao", category: "里程碑", isCoreEight: true, name: "摩肩接踵", desc: "一局游戏中收集 20 名武将且胜利", reward: "荣誉徽章·烽火连天*许劭", check: m => (m.best.maxGeneralsWin || 0) >= 20 },
	{ id: "skin_tongyuan", category: "里程碑", isCoreEight: true, name: "命途多舛", desc: "（普通及以上）累计遭遇 1000 个事件", reward: "荣誉徽章·烽火连天*童渊", target: 1000, progress: m => m.stats.eventsVisited || 0 },
	{ id: "skin_nanhua", category: "里程碑", isCoreEight: true, name: "堆金积玉", desc: "困难难度胜利时存有 ≥ 1500 碎银", reward: "荣誉徽章·烽火连天*南华老仙", check: m => (m.best.maxSilverHardWin || 0) >= 1500 },
	{ id: "skin_zhangning", category: "里程碑", isCoreEight: true, name: "滴水穿石", desc: "累计通关困难难度 80 次", reward: "荣誉徽章·烽火连天*张宁", target: 80, progress: m => m.wins?.hard || 0 },
	{
		id: "shuidaoqucheng",
		category: "里程碑",
		name: "水到渠成",
		desc: "完成全部 8 个烽火连天里程碑成就",
		reward: "专属称号·大贤后人 张宁",
		target: 8,
		progress: m => ACHIEVEMENTS.filter(a => a.isCoreEight && m.unlocked?.includes(a.id)).length,
	},

	// === 挑战成就 ===
	{ id: "first_easy", category: "挑战", name: "初试烽火", desc: "首次通关简单（休闲）难度", reward: "解锁普通难度", check: m => (m.wins?.easy || 0) >= 1 },
	{ id: "first_normal", category: "挑战", name: "久经沙场", desc: "首次通关普通难度", reward: "解锁困难难度", check: m => (m.wins?.normal || 0) >= 1 },
	{ id: "first_hard", category: "挑战", name: "烽火连城", desc: "首次通关困难难度", reward: "困难通关勋章", check: m => (m.wins?.hard || 0) >= 1 },
	{ id: "flawless_easy", category: "挑战", name: "轻取三关", desc: "战斗未失败通关简单难度", check: m => (m.noLossWins?.easy || 0) >= 1 },
	{ id: "flawless_normal", category: "挑战", name: "势如破竹", desc: "战斗未失败通关普通难度", check: m => (m.noLossWins?.normal || 0) >= 1 },
	{ id: "flawless_hard", category: "挑战", name: "无伤平乱", desc: "战斗未失败通关困难难度", check: m => (m.noLossWins?.hard || 0) >= 1 },
	{ id: "spirit_c_easy", category: "挑战", name: "素手破阵", desc: "携带 C 级及以下将灵通关简单难度", check: m => !!m.flags?.spirit_c_easy },
	{ id: "spirit_b_normal", category: "挑战", name: "以弱胜强", desc: "携带 B 级及以下将灵通关普通难度", check: m => !!m.flags?.spirit_b_normal },
	{ id: "spirit_a_hard", category: "挑战", name: "逆天改命", desc: "携带 A 级及以下将灵通关困难难度", check: m => !!m.flags?.spirit_a_hard },
	{ id: "silver_300", category: "挑战", name: "小有积蓄", desc: "游戏结束时存有 ≥ 300 碎银", check: m => (m.best.maxSilverEnd || 0) >= 300 },
	{ id: "silver_900", category: "挑战", name: "腰缠万贯", desc: "游戏结束时存有 ≥ 900 碎银", check: m => (m.best.maxSilverEnd || 0) >= 900 },
	{ id: "silver_1500", category: "挑战", name: "富可敌国", desc: "游戏结束时存有 ≥ 1500 碎银", check: m => (m.best.maxSilverEnd || 0) >= 1500 },
	{ id: "items_20_win", category: "挑战", name: "满载而归", desc: "一局收集 ≥ 20 件道具且胜利", check: m => (m.best.maxItemsWin || 0) >= 20 },
	{ id: "items_30_win", category: "挑战", name: "琳琅满目", desc: "一局收集 ≥ 30 件道具且胜利", check: m => (m.best.maxItemsWin || 0) >= 30 },
	{ id: "generals_10_win", category: "挑战", name: "群英荟萃", desc: "一局收集 ≥ 10 名武将且胜利", check: m => (m.best.maxGeneralsWin || 0) >= 10 },
	{ id: "dadao_zhijian", category: "挑战", name: "大道至简", desc: "通关时私人牌堆 ≤ 10 张", check: m => (m.best.minDeckWin || 999) <= 10 },
	{ id: "dadao_zhifan", category: "挑战", name: "大道至繁", desc: "通关时私人牌堆 ≥ 140 张", check: m => (m.best.maxDeckWin || 0) >= 140 },

	// === 历练成就 ===
	{ id: "rob_10", category: "历练", name: "绿林好汉", desc: "（普通及以上）挑战商人/铁匠成功 10 次", target: 10, progress: m => m.stats.npcRobbed || 0 },
	{ id: "forge_20", category: "历练", name: "千锤百炼", desc: "（普通及以上）铁匠铺累计锻造 20 次", target: 20, progress: m => m.stats.forged || 0 },
	{ id: "deputy_50", category: "历练", name: "偏师奇兵", desc: "（普通及以上）累计出战副将 50 次", target: 50, progress: m => m.stats.deputyUsed || 0 },
	{ id: "spend_5000", category: "历练", name: "挥金如土", desc: "累计消费 5000 碎银", target: 5000, progress: m => m.stats.silverSpent || 0 },
	{ id: "hard_20", category: "历练", name: "九州河山", desc: "累计通关困难难度 20 次", target: 20, progress: m => m.wins?.hard || 0 },
	{ id: "renyi_end_5", category: "历练", name: "仁者无敌", desc: "结算时仁义 > 60 且残暴 < 40 达 5 次", target: 5, progress: m => m.stats.renyiEnds || 0 },
	{ id: "canbao_end_5", category: "历练", name: "暴戾恣睢", desc: "结算时残暴 > 60 且仁义 < 40 达 5 次", target: 5, progress: m => m.stats.canbaoEnds || 0 },
	{ id: "realms_24", category: "历练", name: "遍览二十四境", desc: "图鉴记录全部 24 个境域", target: 24, progress: m => (m.codex?.realms || []).length },

	// === 道具图鉴成就 ===
	{ id: "codex_active_22", category: "道具", name: "灵兽齐聚", desc: "收集全部 22 件主动道具图鉴", target: 22, progress: m => (m.codex?.active || []).length },
	{ id: "codex_passive_95", category: "道具", name: "百宝玲珑", desc: "收集全部 95 件被动道具图鉴", target: 95, progress: m => (m.codex?.passive || []).length },
	{ id: "codex_consumable_40", category: "道具", name: "丹药满囊", desc: "收集全部 40 件消耗道具图鉴", target: 40, progress: m => (m.codex?.consumable || []).length },
	{ id: "codex_all_157", category: "道具", name: "烽火博物志", desc: "收集全部 157 件道具图鉴", target: 157, progress: m => (m.codex?.items || []).length },
	{ id: "codex_sets_9", category: "道具", name: "九套大成", desc: "累计集齐 9 个不同套装", target: 9, progress: m => (m.codex?.completedSets || []).length },
	{ id: "codex_sets_11", category: "道具", name: "瀑雪全套", desc: "累计集齐全部 11 个套装", target: 11, progress: m => (m.codex?.completedSets || []).length },

	// === 卡牌成就 ===
	{ id: "card_minimal", category: "卡牌", name: "简约主义", desc: "一局同时持有【杀】【闪】【桃】【酒】", check: m => !!m.flags?.card_minimal },
	{ id: "card_zhulu", category: "卡牌", name: "逐鹿天下", desc: "一局同时持有逐鹿天下、树上开花、解甲归田、草船借箭", check: m => !!m.flags?.card_zhulu },
	{ id: "card_lirang", category: "卡牌", name: "礼让于人", desc: "一局同时持有女装、夜行衣、引蜂甲", check: m => !!m.flags?.card_lirang },
	{ id: "card_treasure", category: "卡牌", name: "宝物收集者", desc: "一局同时持有木牛流马、锦盒", check: m => !!m.flags?.card_treasure },
	{ id: "card_puyuan", category: "卡牌", name: "蒲元的助手", desc: "一局同时持有红缎枪、烈淬刀、混毒弯匕、天雷刃", check: m => !!m.flags?.card_puyuan },
];
