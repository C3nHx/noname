// 30 个「烽火连天」随机事件（含仁义/残暴双倾向值增减、倾向门槛选项、宝物/卡牌/删牌/招将/副将/碎银/战斗）

export const EVENTS = [
	{
		id: "ev_refugees",
		title: "流民乞粮",
		desc: "荒村道旁聚着数十名战乱流民，面黄肌瘦，见你旌旗便跪地求赐些许盘缠。",
		choices: [
			{ label: "施舍 60 碎银救济流民", req: { minSilver: 60 }, effect: { silver: -60, renyi: 20, randomItem: { type: "消耗" } }, hint: "仁义 +20，随机消耗品 ×1" },
			{ label: "赠予少许干粮安抚（25 碎银）", req: { minSilver: 25 }, effect: { silver: -25, renyi: 10 }, hint: "仁义 +10" },
			{ label: "强征壮丁充军搜刮财物", effect: { silver: 75, canbao: 20, randomDeputy: true }, hint: "残暴 +20，碎银 +75，随机副将 ×1" },
			{ label: "默然策马离去", effect: {}, hint: "无事发生" },
		],
	},
	{
		id: "ev_burning_granary",
		title: "火烧粮仓",
		desc: "夜探敌军前营，发现一座守备松懈的粮草大营，旁侧还关押着被俘百姓。",
		choices: [
			{ label: "先救百姓再撤退", effect: { renyi: 18, healLife: 1, cardChoice: "standard" }, hint: "仁义 +18，回复 1 点将灵体力，选牌" },
			{ label: "纵火焚仓劫掠军饷", effect: { canbao: 22, silver: 110, addCard: ["heart", 7, "sha", "fire"] }, hint: "残暴 +22，碎银 +110，获【火杀】" },
			{ label: "顺走几坛军酒", effect: { addCard: ["club", 9, "jiu"], silver: 35 }, hint: "碎银 +35，获【酒】" },
		],
	},
	{
		id: "ev_old_smith",
		title: "隐世铸剑师",
		desc: "山谷茅庐炉火通明，一位白须老匠正擦拭寒光凛凛的兵器。",
		choices: [
			{ label: "以礼请教铸兵之道（需仁义 ≥ 20）", req: { minRenyi: 20 }, effect: { renyi: 8, addPuyuanWeapon: true }, hint: "仁义 +8，随机蒲元神兵 ×1" },
			{ label: "出资 80 碎银请其精简牌库", req: { minSilver: 80 }, effect: { silver: -80, removeCardCount: 2 }, hint: "删除 2 张私人牌堆卡牌" },
			{ label: "持刃逼其交出私藏（需残暴 ≥ 20）", req: { minCanbao: 20 }, effect: { canbao: 15, randomItem: { type: "被动" } }, hint: "残暴 +15，随机被动宝物 ×1" },
			{ label: "辞别离去", effect: {}, hint: "无事发生" },
		],
	},
	{
		id: "ev_taoist_shrine",
		title: "破败道观",
		desc: "香案残缺的太平道观内，一枚古铜香炉犹有余烟袅袅。",
		choices: [
			{ label: "焚香礼拜捐香火 40 碎银", req: { minSilver: 40 }, effect: { silver: -40, renyi: 12, randomPill: 1 }, hint: "仁义 +12，随机丹药 ×1" },
			{ label: "研读案头残卷（删 1 牌）", effect: { removeCardCount: 1, renyi: 6 }, hint: "仁义 +6，删除 1 张卡牌" },
			{ label: "砸毁神像搜寻密匣", effect: { canbao: 18, silver: 90, addCard: ["spade", 5, "sha", "thunder"] }, hint: "残暴 +18，碎银 +90，获【雷杀】" },
		],
	},
	{
		id: "ev_wanderer_scholar",
		title: "游学名士",
		desc: "亭中一青衫文士独自对弈，抬头见你气度不凡，邀你论断天下大势。",
		choices: [
			{ label: "谈仁政爱民之道", effect: { renyi: 15, cardChoice: "trick" }, hint: "仁义 +15，锦囊牌三选一" },
			{ label: "论霸道兼并之策", effect: { canbao: 15, silver: 65, addCard: ["spade", 1, "juedou"] }, hint: "残暴 +15，碎银 +65，获【决斗】" },
			{ label: "诚邀入幕效力（90 碎银）", req: { minSilver: 90 }, effect: { silver: -90, renyi: 10, recruitGeneral: true }, hint: "仁义 +10，随机招募 1 名主将" },
		],
	},
	{
		id: "ev_ancient_tomb",
		title: "古将冢墓",
		desc: "荒草丛生处现出一座汉初将军墓，石门微启。",
		choices: [
			{ label: "整顿衣冠祭拜封门", effect: { renyi: 20, healLife: 1, giveItem: "jianshe_zhandao" }, hint: "仁义 +20，回 1 命，获【建设的栈道】" },
			{ label: "发丘掘墓盗取陪葬", effect: { canbao: 28, randomItem: { minQuality: "稀有" } }, hint: "残暴 +28，随机稀有/传说宝物 ×1" },
			{ label: "只取墓道散落铜钱", effect: { canbao: 8, silver: 60 }, hint: "残暴 +8，碎银 +60" },
		],
	},
	{
		id: "ev_merchant_ambush",
		title: "商队遇劫",
		desc: "山贼正围攻一支西域商队，车马散落，箱笼中隐约露出珍奇器物。",
		choices: [
			{ label: "拔刀相助击退山贼（触发战斗）", effect: { renyi: 22, battle: { label: "护商剿匪", eventBattleKind: "bandit", desc: "劫匪头目披挂【古锭刀】【赤兔】并带词缀【劫掠】；胜出额外获赠商队谢礼消耗品 ×1！", rewardSilver: 95, rewardItem: true } }, hint: "仁义 +22，匪首持神兵，胜得 95 银+宝物+谢礼" },
			{ label: "趁乱与山贼分赃", effect: { canbao: 22, silver: 100, randomItem: { type: "消耗" } }, hint: "残暴 +22，碎银 +100，随机消耗品 ×1" },
			{ label: "暗中绕行拾遗", effect: { silver: 40 }, hint: "碎银 +40" },
		],
	},
	{
		id: "ev_alchemy_furnace",
		title: "丹炉奇遇",
		desc: "林间石室摆着一尊微温的八卦丹炉，似是方士匆忙遗落。",
		choices: [
			{ label: "文火收丹（得 1 枚丹药）", effect: { randomPill: 1, renyi: 5 }, hint: "仁义 +5，随机丹药 ×1" },
			{ label: "强行开炉（得 2 枚丹药，50% 损 1 命）", effect: { riskyPill: 2, canbao: 10 }, hint: "残暴 +10，得 2 丹药，可能失 1 命（不致死）" },
			{ label: "只收集炉底炭灰换钱", effect: { silver: 55 }, hint: "碎银 +55" },
		],
	},
	{
		id: "ev_mysterious_chest",
		title: "陈寿残简",
		desc: "一卷散发檀香的竹简悬于梦境半空，字迹正是陈寿手书的《三国志》草稿。",
		choices: [
			{ label: "细读列传补益阵营", effect: { recruitChoice: true, renyi: 8 }, hint: "仁义 +8，三选一招募主将" },
			{ label: "抄录兵策复制一张牌", effect: { copyCard: true }, hint: "复制私人牌堆中 1 张已有卡牌" },
			{ label: "删去赘文精简牌堆", effect: { removeCardCount: 1, silver: 40 }, hint: "删除 1 张卡牌，碎银 +40" },
		],
	},
	{
		id: "ev_broken_bridge",
		title: "断桥工兵",
		desc: "几名随军工匠正在修筑木质栈道，见你军容整肃上前行礼。",
		choices: [
			{ label: "赠银犒赏（50 碎银）", req: { minSilver: 50 }, effect: { silver: -50, renyi: 12, giveItem: "wangong_zhandao" }, hint: "仁义 +12，获【完工的栈道】" },
			{ label: "免费领 2 个简易栈道", effect: { giveItem: "jianshe_zhandao", giveItem2: "jianshe_zhandao" }, hint: "获【建设的栈道】×2" },
			{ label: "强夺工匠钱粮", effect: { canbao: 16, silver: 85 }, hint: "残暴 +16，碎银 +85" },
		],
	},
	{
		id: "ev_wine_tavern",
		title: "乱世酒肆",
		desc: "酒旗招展，三五游侠推杯换盏，掌柜端出陈年杜康。",
		choices: [
			{ label: "请满座豪饮（45 碎银）", req: { minSilver: 45 }, effect: { silver: -45, renyi: 15, randomDeputy: true }, hint: "仁义 +15，随机副将 ×1" },
			{ label: "独酌一杯休整", effect: { healLife: 1, addCard: ["spade", 3, "jiu"] }, hint: "回 1 命，获【酒】" },
			{ label: "砸场白嫖酒水", effect: { canbao: 14, giveItem: "qingmeijiu", giveItem2: "chunyuqiong_jiuhu" }, hint: "残暴 +14，获【青梅酒】【淳于琼的酒壶】" },
		],
	},
	{
		id: "ev_horse_market",
		title: "塞外马市",
		desc: "几匹神骏战马在木栏中嘶鸣，马贩热情招揽。",
		choices: [
			{ label: "购买良驹（70 碎银）", req: { minSilver: 70 }, effect: { silver: -70, cardChoice: "mount" }, hint: "坐骑牌三选一加入牌堆" },
			{ label: "招募骑兵副将（80 碎银）", req: { minSilver: 80 }, effect: { silver: -80, randomCavalry: true }, hint: "随机获得白马义从/虎豹骑/狼骑兵" },
			{ label: "夜盗战马", effect: { canbao: 20, addRandomMount: true }, hint: "残暴 +20，随机坐骑牌 ×1" },
			{ label: "看看便走", effect: {}, hint: "无事发生" },
		],
	},
	{
		id: "ev_huarong_scroll",
		title: "神秘残卷",
		desc: "一名盲眼说书人递来一张绘着华容小道的泛黄古图。",
		choices: [
			{ label: "收下古图（获【华容道】）", effect: { giveItem: "huarongdao", renyi: 5 }, hint: "仁义 +5，获消耗品【华容道】" },
			{ label: "换取 60 碎银打赏情报", effect: { giveItem: "guanlu_luopan", silver: 25 }, hint: "获【管辂的罗盘】，碎银 +25" },
			{ label: "借阅【蜀中地图】（需仁义 ≥ 50）", req: { minRenyi: 50 }, effect: { giveItem: "shuzhong_ditu" }, hint: "获传说消耗品【蜀中地图】" },
		],
	},
	{
		id: "ev_zhulu_altar",
		title: "逐鹿古坛",
		desc: "荒原石坛上刻着“逐鹿天下”四字，供奉着昔日诸侯遗物。",
		choices: [
			{ label: "献上 50 碎银祈福", req: { minSilver: 50 }, effect: { silver: -50, cardChoice: "zhulu" }, hint: "逐鹿天下卡牌三选一" },
			{ label: "以残暴之威震碎石碑（需残暴 ≥ 40）", req: { minCanbao: 40 }, effect: { canbao: 15, randomItem: { set: "zhulu" } }, hint: "残暴 +15，随机逐鹿套部件 ×1" },
			{ label: "静观离去", effect: { renyi: 8, silver: 30 }, hint: "仁义 +8，碎银 +30" },
		],
	},
	{
		id: "ev_treasure_gamble",
		title: "博戏摊位",
		desc: "市井奇人摆下三只扣碗，笑称只要敢赌便能一夜暴富。",
		choices: [
			{ label: "押注 50 碎银（60% 赢 130 碎银）", req: { minSilver: 50 }, effect: { gambleSilver: { bet: 50, win: 130, chance: 0.6 } }, hint: "高赔率博戏" },
			{ label: "押注 100 碎银搏随机宝物（70%）", req: { minSilver: 100 }, effect: { gambleItem: { bet: 100, chance: 0.7 } }, hint: "70% 得随机主/被动宝物" },
			{ label: "掀翻赌摊没收筹码", effect: { canbao: 18, silver: 75 }, hint: "残暴 +18，碎银 +75" },
			{ label: "正色斥责离去", effect: { renyi: 12 }, hint: "仁义 +12" },
		],
	},
	{
		id: "ev_wounded_general",
		title: "落难名将",
		desc: "竹林中一名身负重伤的武将倚树喘息，战袍已被鲜血浸透。",
		choices: [
			{ label: "悉心救治（失 1 张【桃】或 60 碎银）", req: { minSilver: 60 }, effect: { silver: -60, renyi: 25, recruitGeneral: true }, hint: "仁义 +25，该武将加入队伍" },
			{ label: "包扎伤口赠予盘缠（20 碎银）", req: { minSilver: 20 }, effect: { silver: -20, renyi: 15, randomItem: { type: "消耗" } }, hint: "仁义 +15，随机消耗品 ×1" },
			{ label: "落井下石夺其宝物", effect: { canbao: 28, randomItem: { type: "被动" } }, hint: "残暴 +28，随机被动宝物 ×1" },
		],
	},
	{
		id: "ev_secret_exchange",
		title: "黑市易宝",
		desc: "戴着青铜面具的商客在暗巷招手：“旧宝换新珍，童叟无欺。”",
		choices: [
			{ label: "将 1 件被动宝物重铸为随机新宝物", req: { minPassives: 1 }, effect: { swapPassive: true }, hint: "不减少已收集套装计数" },
			{ label: "用 100 碎银换随机主动宝物", req: { minSilver: 100 }, effect: { silver: -100, randomItem: { type: "主动" } }, hint: "随机主动道具 ×1" },
			{ label: "强买强卖", effect: { canbao: 16, silver: 60, giveItem: "shangrenfu" }, hint: "残暴 +16，碎银 +60，获【商人符】" },
		],
	},
	{
		id: "ev_imperial_decree",
		title: "伪造诏书",
		desc: "你在驿站截获一封盖有半枚残印的密诏，不知该上呈还是私用。",
		choices: [
			{ label: "封存呈报朝廷", effect: { renyi: 22, silver: 70 }, hint: "仁义 +22，碎银 +70" },
			{ label: "假传圣旨征调府库", effect: { canbao: 25, silver: 150 }, hint: "残暴 +25，碎银 +150" },
			{ label: "焚毁诏书换得清净", effect: { removeCardCount: 1, renyi: 8 }, hint: "仁义 +8，删除 1 张卡牌" },
		],
	},
	{
		id: "ev_music_pavilion",
		title: "临江琴台",
		desc: "江风徐来，琴台上一曲《广陵散》余音绕梁。",
		choices: [
			{ label: "静心聆听洗去浮躁", effect: { renyi: 14, removeCardCount: 1, healLife: 1 }, hint: "仁义 +14，删 1 牌，回 1 命" },
			{ label: "挥毫和诗（获随机锦囊）", effect: { renyi: 8, cardChoice: "trick" }, hint: "仁义 +8，锦囊三选一" },
			{ label: "夺琴换银", effect: { canbao: 18, silver: 110 }, hint: "残暴 +18，碎银 +110" },
		],
	},
	{
		id: "ev_nanman_totem",
		title: "蛮族图腾",
		desc: "藤蔓缠绕着一座兽首木雕，祭坛前散落着赤铜令牌。",
		choices: [
			{ label: "以礼敬奉（获【南蛮入侵】）", effect: { addCard: ["spade", 13, "nanman"], renyi: 6 }, hint: "仁义 +6，获【南蛮入侵】" },
			{ label: "血祭图腾（失 1 命换稀有/传说宝物）", req: { minLife: 2 }, effect: { loseLife: 1, canbao: 20, randomItem: { minQuality: "稀有" } }, hint: "残暴 +20，失 1 命，获稀有/传说宝物" },
			{ label: "劈碎木雕（获 65 碎银）", effect: { canbao: 12, silver: 65 }, hint: "残暴 +12，碎银 +65" },
		],
	},
	{
		id: "ev_clinic",
		title: "仁心医馆",
		desc: "门匾写着“青囊济世”，郎中正在免费为百姓熬药。",
		choices: [
			{ label: "请郎中调理（回复 1 命，40 碎银）", req: { minSilver: 40 }, effect: { silver: -40, healLife: 1, renyi: 8 }, hint: "仁义 +8，回 1 命" },
			{ label: "捐资扩建医馆（100 碎银，命上限+1）", req: { minSilver: 100 }, effect: { silver: -100, renyi: 25, addMaxLife: 1 }, hint: "仁义 +25，将灵体力上限 +1 并回复 1" },
			{ label: "获赠一剂【桃】（需仁义 ≥ 35）", req: { minRenyi: 35 }, effect: { addCard: ["heart", 6, "tao"], randomPill: 1 }, hint: "获【桃】与随机丹药 ×1" },
			{ label: "劫走药柜", effect: { canbao: 24, randomPill: 2 }, hint: "残暴 +24，随机丹药 ×2" },
		],
	},
	{
		id: "ev_arena_duel",
		title: "校场演武",
		desc: "地方太守广邀天下豪杰比武夺彩，胜者可得稀世奇珍。",
		choices: [
			{ label: "登台迎战（触发精英切磋）", effect: { battle: { label: "校场演武", elite: true, eventBattleKind: "arena", desc: "演武擂主自带 2 点护甲、【方天画戟】【仁王盾】与词缀【较艺】；胜出额外获「逐鹿卡牌三选一」！", rewardSilver: 120, rewardItem: true } }, hint: "精英擂台战，胜得 120 银+宝物+逐鹿三选一" },
			{ label: "场边观摩习武", effect: { cardChoice: "extra", renyi: 5 }, hint: "仁义 +5，军争卡牌三选一" },
			{ label: "悄然离开", effect: {}, hint: "无事发生" },
		],
	},
	{
		id: "ev_flooded_village",
		title: "决堤水患",
		desc: "连日暴雨冲毁堤坝，下游村落岌岌可危。",
		choices: [
			{ label: "率军修堤护民", effect: { renyi: 26, randomItem: { set: "renai" } }, hint: "仁义 +26，随机仁爱套部件 ×1（若已满改送丹药）" },
			{ label: "引水灌敌营（残暴大增）", effect: { canbao: 26, addCard: ["club", 7, "shuiyanqijunx"], silver: 60 }, hint: "残暴 +26，获【水淹七军】与 60 碎银" },
			{ label: "高地避水休整", effect: { silver: 25 }, hint: "碎银 +25" },
		],
	},
	{
		id: "ev_spy_network",
		title: "暗探密报",
		desc: "一名黑衣密探潜入帐中，愿出售本层敌军布防图。",
		choices: [
			{ label: "买下全图（55 碎银）", req: { minSilver: 55 }, effect: { silver: -55, revealAllFog: true }, hint: "清除本层全部迷雾" },
			{ label: "仅问宝物与招募台位置", effect: { giveItem: "guanlu_luopan" }, hint: "获【管辂的罗盘】" },
			{ label: "严刑拷打榨取情报", effect: { canbao: 20, revealAllFog: true, randomItem: { set: "weizhuang" } }, hint: "残暴 +20，清迷雾 + 随机伪装套部件（满改碎银）" },
		],
	},
	{
		id: "ev_library",
		title: "兰台书阁",
		desc: "藏书阁内竹简浩如烟海，唯有少量珍本尚未遭战火。",
		choices: [
			{ label: "抢救经典（需仁义 ≥ 30）", req: { minRenyi: 30 }, effect: { renyi: 12, randomItem: { set: "xuexi" } }, hint: "仁义 +12，随机学习套部件" },
			{ label: "挑选兵法手札", effect: { giveItem: "shier_qice", giveItem2: "junzheng_kabao" }, hint: "获【十二奇策】【军争卡包】" },
			{ label: "纵火焚书掠金", effect: { canbao: 22, silver: 120 }, hint: "残暴 +22，碎银 +120" },
		],
	},
	{
		id: "ev_calligraphy",
		title: "墨池遗韵",
		desc: "清泉漆黑如墨，池畔石碑镌刻名家真迹。",
		choices: [
			{ label: "临摹碑文（60 碎银）", req: { minSilver: 60 }, effect: { silver: -60, renyi: 10, randomItem: { set: "mobao" } }, hint: "仁义 +10，随机墨宝套部件" },
			{ label: "拓印一张黑色锦囊", effect: { addCard: ["spade", 3, "guohe"], addCard2: ["spade", 4, "shunshou"] }, hint: "获【过河拆桥】【顺手牵羊】" },
			{ label: "洗剑离去", effect: { removeCardCount: 1 }, hint: "删除 1 张卡牌" },
		],
	},
	{
		id: "ev_workshop",
		title: "奇巧工坊",
		desc: "院中木马自走，铜雀振翅，显然是名匠留下的机关。",
		choices: [
			{ label: "拆解研究（70 碎银）", req: { minSilver: 70 }, effect: { silver: -70, randomItem: { set: "faming" } }, hint: "随机发明套部件 ×1" },
			{ label: "请工匠打造【铁匠符】", effect: { giveItem: "tiejiangfu", silver: 30 }, hint: "获【铁匠符】与 30 碎银" },
			{ label: "带走现成装备", effect: { cardChoice: "equip" }, hint: "装备牌三选一" },
		],
	},
	{
		id: "ev_brutal_altar",
		title: "修罗血碑",
		desc: "焦土中央竖着一座漆黑血碑，散发令人心悸的杀气。",
		choices: [
			{ label: "以杀止杀（需残暴 ≥ 30）", req: { minCanbao: 30 }, effect: { canbao: 18, randomItem: { set: "canbao" } }, hint: "残暴 +18，随机残暴套部件 ×1" },
			{ label: "立誓不滥杀无辜", effect: { renyi: 20, canbao: -15 }, hint: "仁义 +20，残暴 -15" },
			{ label: "献祭 1 名冗余武将换 180 碎银", req: { minGenerals: 2 }, effect: { removeGeneralSilver: 180, canbao: 15 }, hint: "残暴 +15，删 1 武将得 180 碎银" },
		],
	},
	{
		id: "ev_peach_garden",
		title: "十里桃林",
		desc: "落英缤纷，三位义士正于桃树下焚香结拜。",
		choices: [
			{ label: "举杯同贺（获【桃园结义】）", effect: { renyi: 15, addCard: ["heart", 1, "taoyuan"] }, hint: "仁义 +15，获【桃园结义】" },
			{ label: "义结金兰（80 碎银）", req: { minSilver: 80 }, effect: { silver: -80, renyi: 18, randomItem: { set: "taoyuan" } }, hint: "仁义 +18，随机桃园套部件 ×1" },
			{ label: "摘桃疗伤", effect: { healLife: 1, addCard: ["heart", 9, "tao"] }, hint: "回 1 命，获【桃】" },
		],
	},
	{
		id: "ev_snow_storm",
		title: "瀑雪狂风",
		desc: "漫天飞雪突至，一队迷路的铁骑正在风雪中艰难前行。",
		choices: [
			{ label: "开营生火收留铁骑", effect: { renyi: 15, randomCavalry: true }, hint: "仁义 +15，随机骑兵副将 ×1" },
			{ label: "以 75 碎银收购军备", req: { minSilver: 75 }, effect: { silver: -75, randomItem: { set: "xiongqi" } }, hint: "随机雄骑套部件 ×1" },
			{ label: "伏击落单骑兵", effect: { canbao: 20, silver: 110, addRandomMount: true }, hint: "残暴 +20，碎银 +110，随机坐骑 ×1" },
		],
	},
];
