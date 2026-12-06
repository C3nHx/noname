// 全部 11 大套装精确定义（含原版 9 大套装 + 「瀑雪狂风」新增雄骑套、伪装套）
// 数据来源：BWIKI [[分类:烽火连天套装]] 原始词条

export const SETS = [
	{
		id: "renai",
		name: "仁爱套",
		slogan: "存仁心，怀爱意",
		total: 6,
		color: "#5ed69c",
		hardOnly: false,
		tiers: [
			{ count: 2, skillId: "fh_set_renai_2", desc: "牌局内锁定技，当你使用【桃】时，此牌的回复值 +1~3。" },
			{ count: 4, skillId: "fh_set_renai_4", desc: "牌局内锁定技，当其他角色获得你的手牌后，本局游戏内你对其造成的伤害 +1。" },
			{ count: 6, skillId: "fh_set_renai_6", desc: "牌局内锁定技，当你受到伤害时，若此次伤害值大于1，你可以弃置一张手牌，令此伤害减至1点。" },
		],
	},
	{
		id: "canbao",
		name: "残暴套",
		slogan: "残忍凶暴，无恶不作",
		total: 6,
		color: "#ef6262",
		hardOnly: false,
		tiers: [
			{ count: 2, skillId: "fh_set_canbao_2", desc: "牌局内拥有技能「残暴1」：其他角色的准备阶段，你可以弃置四张不同花色的牌，令其本回合失去所有技能。" },
			{ count: 4, skillId: "fh_set_canbao_4", desc: "牌局内拥有技能「残暴2」：出牌阶段限一次，你可以弃置三张相同花色的牌，令一名其他角色本回合失去所有技能。" },
			{ count: 6, skillId: "fh_set_canbao_6", desc: "牌局内拥有技能「残暴3」：限定技，准备阶段，你可以选择一名其他角色，令该角色本局失去所有技能。" },
		],
	},
	{
		id: "taoyuan",
		name: "桃园套",
		slogan: "这就是桃园吗？",
		total: 6,
		color: "#f28cb1",
		hardOnly: false,
		tiers: [
			{ count: 2, skillId: null, mapEffect: true, desc: "每次战斗胜利后，50%概率获得一张【桃园结义】加入私人牌堆。" },
			{ count: 4, skillId: "fh_set_taoyuan_4", desc: "牌局内每次使用【桃园结义】获得1个标记，使用指定多目标的【杀】或锦囊指定目标后，摸标记个数张牌。" },
			{ count: 6, skillId: "fh_set_taoyuan_6", desc: "牌局内每次使用【桃园结义】获得1个标记，使用指定多目标的【杀】或锦囊造成伤害时，伤害值+标记个数。" },
		],
	},
	{
		id: "yuewu",
		name: "乐舞套",
		slogan: "接着奏乐接着舞",
		total: 5,
		color: "#b78bfa",
		hardOnly: true,
		tiers: [
			{ count: 3, skillId: null, probBonus: 10, desc: "（困难模式专属）你所有其他带生效概率的宝物全部提升 10%（最多 100%）。" },
			{ count: 5, skillId: null, probBonus: 40, desc: "（困难模式专属）你所有其他带生效概率的宝物全部提升 40%（最多 100%）。" },
		],
	},
	{
		id: "faming",
		name: "发明套",
		slogan: "大发明家孔明",
		total: 6,
		color: "#60c3f7",
		hardOnly: false,
		tiers: [
			{ count: 2, skillId: "fh_set_faming_2", desc: "牌局内获得技能「天匠」（游戏开始获得两张装备牌；装备牌可以给别人用）。" },
			{ count: 4, skillId: null, mapEffect: true, desc: "每次战斗胜利后，从三张装备牌中挑选一张加入私人牌堆。" },
			{ count: 6, skillId: null, mapEffect: true, desc: "每次战斗胜利后，从三件道具中挑选一件。" },
		],
	},
	{
		id: "xuexi",
		name: "学习套",
		slogan: "好好看好好学",
		total: 5,
		color: "#4fd1c5",
		hardOnly: false,
		tiers: [
			{ count: 2, skillId: "fh_set_xuexi_2", desc: "牌局内限定技，准备阶段，你可以选择一名其他角色，随机获得该角色身上一个技能。" },
			{ count: 5, skillId: "fh_set_xuexi_5", desc: "牌局内限定技，准备阶段，你可以选择一名其他角色，获得该角色的所有技能。" },
		],
	},
	{
		id: "nanman",
		name: "南蛮套",
		slogan: "七擒七纵战利品",
		total: 6,
		color: "#f59e42",
		hardOnly: false,
		tiers: [
			{ count: 2, skillId: null, mapEffect: true, desc: "每次战斗胜利后，50%概率获得一张【南蛮入侵】加入私人牌堆。" },
			{ count: 4, skillId: "fh_set_nanman_4", desc: "牌局内锁定技，当一张【南蛮入侵】造成的伤害超过4点，你本局游戏造成的伤害永久 +1。" },
			{ count: 6, skillId: "fh_set_nanman_6", desc: "牌局内锁定技，当有角色使用【南蛮入侵】时，你选择其中一个目标并对其造成其当前体力值的伤害。" },
		],
	},
	{
		id: "mobao",
		name: "墨宝套",
		slogan: "文豪们的墨宝",
		total: 6,
		color: "#94a3b8",
		hardOnly: false,
		tiers: [
			{ count: 2, skillId: "fh_set_mobao_2", desc: "牌局内拥有技能「怒袭」：出牌阶段限一次，弃置两张点数相同的牌，若点数不大于你的体力上限，对一名其他角色造成该点数点伤害。" },
			{ count: 4, skillId: "fh_set_mobao_4", desc: "牌局内锁定技，当你使用黑色牌造成伤害后，你的体力上限 +1。" },
			{ count: 6, skillId: "fh_set_mobao_6", desc: "牌局内锁定技，当你使用黑色牌造成伤害时，此伤害 +X（X为你的体力上限）。" },
		],
	},
	{
		id: "zhulu",
		name: "逐鹿套",
		slogan: "逐鹿天下秘宝",
		total: 9,
		color: "#f6c94c",
		hardOnly: false,
		tiers: [
			{ count: 3, skillId: null, mapEffect: true, desc: "每次战斗胜利后，从三张逐鹿天下牌中挑选一张加入私人牌堆。" },
			{ count: 6, skillId: "fh_set_zhulu_6", desc: "牌局内锁定技，你使用的所有卡牌都视为逐鹿天下牌堆的卡牌。" },
			{ count: 9, skillId: "fh_set_zhulu_9", desc: "牌局内锁定技，当你使用逐鹿天下的卡牌时，你可以对一名角色造成 2 点伤害。" },
		],
	},
	{
		id: "xiongqi",
		name: "雄骑套",
		slogan: "铁骑踏雪，势不可挡",
		total: 8,
		color: "#a7c957",
		hardOnly: false,
		expansion: "瀑雪狂风",
		tiers: [
			{ count: 2, skillId: "fh_set_xiongqi_2", desc: "牌局内回合结束时，若场上有角色已死亡，你可以令其换将为一个随机的骑兵副将重新登场（每个座位限一次）。" },
			{ count: 4, skillId: "fh_set_xiongqi_4", desc: "牌局内锁定技，你造成的伤害增加 X（X为场上友方角色数）。" },
			{ count: 8, skillId: "fh_set_xiongqi_8", desc: "牌局内锁定技，准备阶段，所有友方摸 X 张牌（X为场上友方角色数）。" },
		],
	},
	{
		id: "weizhuang",
		name: "伪装套",
		slogan: "千面密探，真假难辨",
		total: 6,
		color: "#c084fc",
		hardOnly: false,
		expansion: "瀑雪狂风",
		tiers: [
			{ count: 3, skillId: "fh_set_weizhuang_3", desc: "牌局内限定技，游戏开始时，你可以将自己的武将替换成密探，保留任意个技能，随机获得等同于失去技能个数的技能。" },
			{ count: 6, skillId: "fh_set_weizhuang_6", desc: "牌局内锁定技，游戏开始时，随机将一名其他角色的武将换成密探。" },
		],
	},
];

export const SET_MAP = Object.fromEntries(SETS.map(s => [s.id, s]));
export const SET_NAME_TO_ID = Object.fromEntries(SETS.map(s => [s.name, s.id]));
