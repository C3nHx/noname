// 全部牌局内道具技能：22 主动 + 95 被动（牌局内部分）+ 14 战前消耗丹药 Buff
// 严格遵循 Async Content、Player 对象参数、乐舞套概率加成与本体技能优先复用
import { lib, game, ui, get, _status } from "noname";
import { getActiveSetSkillCount, getEffectiveProb, pickOne, randInt, resolveSkillId, rollProb } from "../core/helpers.js";
import { getPrivatePileState, isCardInPrivatePile, takeSpecificPrivateCard } from "./privatePile.js";
import { claimDiscardedCards, cleanRevivedPlayerState, hasDamageNature, isLinkedDamage, reduceDamage } from "./damageUtils.js";
import { markLimitedUsed } from "./setSkills.js";

function curRun() {
	return _status.fhRun || { passives: [], collectedItems: [], generals: [] };
}

function prob(base) {
	return rollProb(curRun(), base);
}

/** 与【张妈的作业本】不联动/禁重入的祖先事件集合（自身收回连锁及恒定手牌数强制调整技） */
const ZUOYE_EXCLUDED_PARENTS = new Set(["fh_pas_zuoye", "potwuyi", "potwuyi_gaoda", "boss_juejing", "boss_juejing2", "dclingxi", "dclingxi_effect"]);

/** 沿 GameEvent 父链检查是否位于指定技能/事件上下文内 */
function hasAncestorEvent(event, nameSet, maxDepth = 64) {
	let cur = event?.getParent?.();
	let depth = 0;
	while (cur && depth < maxDepth) {
		if ((cur.name && nameSet.has(cur.name)) || (cur.skill && nameSet.has(cur.skill)) || (cur._skill && nameSet.has(cur._skill))) {
			return true;
		}
		if (!cur.name) break;
		const next = cur.getParent?.();
		if (!next || next === cur) break;
		cur = next;
		depth++;
	}
	return false;
}

/** 道具 ID -> 牌局内技能映射（native 优先，缺失时走 fallback） */
export const ITEM_SKILL_BINDINGS = {
	// === 22 主动道具（xiaoxiongmao 在宝物台生效，jiuweihu 转发为 jiuweihuActiveId） ===
	zhanxiang: { custom: "fh_act_zhanxiang" },
	banwenhu: { custom: "fh_act_banwenhu" },
	doumuxie: { custom: "fh_act_doumuxie" },
	jiaomujiao: { custom: "fh_act_jiaomujiao" },
	kuimulang: { custom: "fh_act_kuimulang" },
	lv: { custom: "fh_act_lv" },
	qingniu: { custom: "fh_act_qingniu" },
	tiangou: { custom: "fh_act_tiangou" },
	tianlang: { custom: "fh_act_tianlang" },
	weiyueyan: { custom: "fh_act_weiyueyan" },
	shenshuiyuan: { custom: "fh_act_shenshuiyuan" },
	dujiaoshou: { custom: "fh_act_dujiaoshou" },
	fenghuang: { custom: "fh_act_fenghuang" },
	kangjinlong: { custom: "fh_act_kangjinlong" },
	lu: { custom: "fh_act_lu" },
	qilin: { custom: "fh_act_qilin" },
	wolong: { custom: "fh_act_wolong" },
	xingrima: { custom: "fh_act_xingrima" },
	yihuoshe: { custom: "fh_act_yihuoshe" },
	yutu: { custom: "fh_act_yutu" },

	// === 被动道具（复用本体技能 + 兜底） ===
	fengmingguan: { native: ["xinfu_lingren", "ollingren"], custom: "fh_fb_lingren" },
	xionghuo_item: { native: ["xinfu_xionghuo"], custom: "fh_fb_xionghuo" },
	sanniang_meirenjian: { native: ["xinfu_zhennan", "rezhennan", "zhennan"], custom: "fh_fb_zhennan" },
	changbanpo_xunzhang: { native: ["xinjuejing", "juejing"], custom: "fh_fb_juejing" },
	zhuilie_chui: { native: ["spzhuilie"], custom: "fh_fb_zhuilie" },
	baguazhen_item: { native: ["bazhen"], custom: "fh_fb_bazhen" },
	caiwenji_changdi: { native: ["mozhi"], custom: "fh_fb_mozhi" },
	mingjiang_zhongjiejian: { native: ["reanjian", "anjian"], custom: "fh_fb_anjian" },
	lvbu_zupu: { native: ["lianpo", "xinlianpo"], custom: "fh_fb_lianpo" },
	menghuo_bingfashu: { native: ["rezaiqi", "zaiqi"], custom: "fh_fb_zaiqi" },
	luoshenfu: { native: ["reluoshen", "luoshen"], custom: "fh_fb_luoshen" },
	xuyou_chuanhuji: { native: ["nzry_chenglve"], custom: "fh_fb_chenglue" },

	// === 被动道具（专属牌局内技能） ===
	guanyu_lvmaozi: { custom: "fh_pas_guanmao" },
	lvshi_chunqiu: { custom: "fh_pas_chunqiu" },
	qixingdeng: { custom: "fh_pas_dengxu" },
	zhanglu_budaofan: { custom: "fh_pas_daofan" },
	zhangqiying_falu: { custom: "fh_pas_falu" },
	adou_qiangbao: { custom: "fh_pas_qiangbao" },
	caochuan_item: { custom: "fh_pas_caochuan" },
	fuchen: { custom: "fh_pas_fuchen" },
	hudieyi: { custom: "fh_pas_qiangsuo" },
	huaman_gudao: { custom: "fh_pas_gudao" },
	mengde_xinshu: { custom: "fh_pas_nengchen" },
	qingshejian: { custom: "fh_pas_qingshe" },
	shenzhouyu_qin: { custom: "fh_pas_fuqin" },
	xingdaorong_dafu: { custom: "fh_pas_dafu" },
	yajiaoqiang_item: { custom: "fh_pas_yajiao" },
	zhangfei_bianzi: { custom: "fh_pas_bianzi" },
	zhanggong_xin: { custom: "fh_pas_xinjian" },
	zhangxiu_pifeng: { custom: "fh_pas_pifeng" },
	beimihu_mianju: { custom: "fh_pas_mianju" },
	bintie_dakandao: { custom: "fh_pas_huchi" },
	caocao_xupao: { custom: "fh_pas_xupao" },
	chenlin_bi: { custom: "fh_pas_bigan" },
	fanjiangzhangda_dao: { custom: "fh_pas_duandao" },
	ganning_lingdang: { custom: "fh_pas_lingdang" },
	guansuo_meiguihua: { custom: "fh_pas_meigui" },
	jiaoweiqin: { custom: "fh_pas_jiaoweiqin" },
	junlingzhuang: { custom: "fh_pas_junlingzhuang" },
	leitong_dadun: { custom: "fh_pas_dadun" },
	liubian_mianliu: { custom: "fh_pas_mianliu" },
	liuyan_zhaoling: { custom: "fh_pas_zhaoling" },
	liuzan_kuoyinqi: { custom: "fh_pas_kuoyin" },
	longfengyin_feng: { custom: "fh_pas_fengyin" },
	longfengyin_long: { custom: "fh_pas_longyin" },
	luxun_huoba: { custom: "fh_pas_huoba" },
	luopan: { custom: "fh_pas_luopan" },
	maan: { custom: "fh_pas_maan" },
	makai: { custom: "fh_pas_makai" },
	mangyachang_maozi: { custom: "fh_pas_langmao" },
	sunhao_yupao: { custom: "fh_pas_yupao" },
	wenyuan_zhitisan: { custom: "fh_pas_zhiti" },
	wulan_changmao: { custom: "fh_pas_changmao" },
	wutugu_tengjia: { custom: "fh_pas_tengjia" },
	xiahoudun_yanzhao: { custom: "fh_pas_yanzhao" },
	xugong_hue: { custom: "fh_pas_hue" },
	xunyu_xianglu: { custom: "fh_pas_xianglu" },
	yueying_miansha: { custom: "fh_pas_miansha" },
	zhangjiao_tianshu: { custom: "fh_pas_tianshu" },
	zhangma_zuoyeben: { custom: "fh_pas_zuoye" },
	zhenji_hudiejie: { custom: "fh_pas_hudiejie" },
	zhongyao_zitie: { custom: "fh_pas_zitie" },

	// === 战前消耗丹药 Buff（mafeisan 在战败扣命时生效） ===
	ganlu: { custom: "fh_buf_ganlu" },
	gaochundu_hanshisan: { custom: "fh_buf_hanshisan_hi" },
	putong_hanshisan: { custom: "fh_buf_hanshisan_lo" },
	gaochundu_wushisan: { custom: "fh_buf_wushisan_hi" },
	putong_wushisan: { custom: "fh_buf_wushisan_lo" },
	jinglian_jiudingdan: { custom: "fh_buf_jiuding_hi" },
	putong_jiudingdan: { custom: "fh_buf_jiuding_lo" },
	jinglian_taiqingdan: { custom: "fh_buf_taiqing_hi" },
	putong_taiqingdan: { custom: "fh_buf_taiqing_lo" },
	jinglian_yuyedan: { custom: "fh_buf_yuye_hi" },
	putong_yuyedan: { custom: "fh_buf_yuye_lo" },
	guojia_zhikeyao: { custom: "fh_buf_zhikeyao" },
	qingmeijiu: { custom: "fh_buf_jinjiu" },
};

/** 局外生效道具清单（用于审计脚本确认 157/157 零遗漏） */
export const MAP_ONLY_ITEM_IDS = [
	// 主动
	"xiaoxiongmao",
	"jiuweihu",
	// 被动
	"dabing",
	"jubaopen",
	"kongcheng_juechang",
	"puyuan_jixieshou",
	"sanguo_yanyi",
	"caochong_shitouchuan",
	"huatuo_yaoxiang",
	"kongmingdeng",
	"tiejili_guduo",
	"xushao_mingdan",
	"zhouyu_toukui",
	"zhuque_yushan_item",
	"zhuge_liannu_item",
	"zhurong_ling",
	"caoli",
	"chushibiao",
	"gongsunyuan_zhubao",
	"hejin_tudao",
	"hucheer_mianzhao",
	"liubei_caoxie",
	"lvkai_sinan",
	"lvmeng_baiyi",
	"mashu_baodian",
	"mata_feiyan",
	"mizhu_zhangben",
	"muniuliuma_item",
	"puyuan_duanchui",
	"shiji",
	"weiwenzhugezhi_fan",
	"xiongqi_shouce",
	"zhoufei_konghou",
	"zhoutai_shabu",
	"zuoji_kabao",
	// 消耗
	"mafeisan",
	"shuzhong_ditu",
	"dengai_hongxin",
	"fanyufeng_jiubei",
	"hufu",
	"huarongdao",
	"lisu_jinzhu",
	"liuqi_tizi",
	"longzhongdui",
	"shangrenfu",
	"sunce_hongjin",
	"tiancaidibao",
	"tianshifu",
	"tiejiangfu",
	"wangong_zhandao",
	"yuxi",
	"zhengzhaoling",
	"chunyuqiong_jiuhu",
	"duidi_jice",
	"gaoshun_mianju",
	"guanlu_luopan",
	"jiashuxin",
	"jianshe_zhandao",
	"junzheng_kabao",
	"longban_sgs",
	"putong_yaocai",
	"shier_qice",
];

/** 给玩家挂载道具对应的战斗技能 */
export function resolveBattleSkillForItem(itemId) {
	const bind = ITEM_SKILL_BINDINGS[itemId];
	if (!bind) return null;
	if (bind.native) {
		return resolveSkillId(bind.native, bind.custom);
	}
	return bind.custom;
}

/** 辅助：判断判定区是否有牌（兼容【刘焉的诏令】始终视为有【乐不思蜀】） */
export function hasJudgeCardOrEdict(player) {
	return player.countCards("j") > 0 || player.hasSkill("fh_pas_zhaoling");
}

export const itemSkills = {
	// ======================== 主动道具 (20) ========================
	fh_act_zhanxiang: {
		charlotte: true,
		enable: "phaseUse",
		viewAs: { name: "nanman" },
		position: "h",
		selectCard: 2,
		complexCard: true,
		filterCard(card, player) {
			const suit = get.suit(card);
			if (player.getStorage("fh_zhanxiang_used").includes(suit)) return false;
			if (!ui.selected.cards.length) return true;
			return suit === get.suit(ui.selected.cards[0]);
		},
		onuse(result, player) {
			const suit = get.suit(result.cards[0]);
			player.storage.fh_zhanxiang_used ??= [];
			if (!player.storage.fh_zhanxiang_used.includes(suit)) player.storage.fh_zhanxiang_used.push(suit);
		},
		group: "fh_act_zhanxiang_clear",
		subSkill: {
			clear: {
				charlotte: true,
				forced: true,
				silent: true,
				trigger: { player: "phaseUseAfter" },
				async content(_e, _t, player) {
					player.storage.fh_zhanxiang_used = [];
				},
			},
		},
	},
	fh_act_banwenhu: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const pool = ["qinggang", "guanshi", "fangtian", "qinglong", "zhuge", "bagua", "renwang", "baiyin", "chitu", "dilu", "jueying", "dayuan", "dawan"].filter(n => lib.card[n]);
			const name = pickOne(pool);
			if (!name) return;
			const card = game.createCard(name, pickOne(["spade", "heart", "club", "diamond"]), randInt(1, 13));
			await player.equip(card);
			game.log(player, "触发【斑纹虎】，装备了", card);
		},
	},
	fh_act_doumuxie: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			const enemies = game.filterPlayer(p => p.side !== player.side);
			for (const t of enemies) {
				if (t.isAlive()) await t.damage({ num: 1, source: player, nature: "thunder" });
			}
		},
	},
	fh_act_jiaomujiao: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageSource" },
		filter(event) {
			return event.num > 0 && event.card && (get.type(event.card) === "trick" || get.type(event.card) === "delay");
		},
		async content(_e, _t, player) {
			await player.gainMaxHp(1);
		},
	},
	fh_act_kuimulang: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { global: "loseHpEnd", source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "loseHpEnd") return event.player !== player && event.num > 0;
			return event.num > 0 && (player.storage.fh_kuimulang?.[event.player?.playerid] || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "loseHpEnd") {
				player.storage.fh_kuimulang ??= {};
				const pid = trigger.player.playerid;
				player.storage.fh_kuimulang[pid] = (player.storage.fh_kuimulang[pid] || 0) + 1;
			} else {
				player.logSkill("fh_act_kuimulang", trigger.player);
				trigger.num += player.storage.fh_kuimulang[trigger.player.playerid] || 0;
			}
		},
	},
	fh_act_lv: {
		charlotte: true,
		limited: true,
		skillAnimation: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter(_e, player) {
			return player.awakenedSkills.some(sk => sk !== "fh_act_lv" && lib.skill[sk]?.limited);
		},
		async cost(event, _t, player) {
			event.result = await player.chooseBool({ prompt: "【驴·鸣驴（限定技）】是否重置你所有已发动的限定技？" }).forResult();
		},
		async content(_e, _t, player) {
			for (const sk of Array.from(player.awakenedSkills)) {
				if (sk !== "fh_act_lv" && lib.skill[sk]?.limited) {
					player.restoreSkill(sk);
				}
			}
			markLimitedUsed(player, "fh_act_lv");
			game.log(player, "发动【驴·鸣驴】，重置了所有其他限定技！");
		},
	},
	fh_act_qingniu: {
		charlotte: true,
		trigger: { player: "phaseDrawEnd" },
		filter(_e, player) {
			return player.countCards("h") > 0;
		},
		async cost(event, _t, player) {
			event.result = await player
				.chooseCardTarget({
					position: "h",
					selectCard: [1, player.countCards("h")],
					filterTarget: (_c, p, t) => t !== p,
					prompt: "【青牛】可交给一名其他角色任意张手牌；若给出数多于剩余手牌数，可对一名角色造成差值伤害",
				})
				.forResult();
		},
		async content(event, _t, player) {
			const target = event.targets[0];
			const cards = event.cards;
			await target.gain({ cards, source: player, animate: "giveAuto" });
			const diff = cards.length - player.countCards("h");
			if (diff > 0) {
				const res = await player
					.chooseTarget({
						prompt: `【青牛】选择一名角色，对其造成 ${diff} 点伤害`,
						filterTarget: (_c, _p, t) => t.isAlive(),
						ai: t => (t.side !== player.side ? 5 : -5),
					})
					.forResult();
				if (res?.bool && res.targets?.[0]) {
					await res.targets[0].damage({ num: diff, source: player });
				}
			}
		},
	},
	fh_act_tiangou: {
		charlotte: true,
		enable: "phaseUse",
		usable: 1,
		position: "h",
		selectCard: 2,
		filterCard: card => card.name === "tao",
		selectTarget: [2, 3],
		filterTarget: (_c, p, t) => (t === p ? t.countCards("h") > 2 : t.countCards("h") > 0),
		async content(event, _t, player) {
			const ts = event.targets.filter(t => t.isAlive() && t.countCards("h") > 0);
			if (ts.length < 2) return;
			const picks = [];
			for (const t of ts) {
				const res = await t
					.chooseCard({
						forced: true,
						position: "h",
						prompt: "【天狗】选择一张拼点牌",
						ai: c => get.number(c),
					})
					.forResult();
				const c = res?.cards?.[0] || t.getCards("h")[0];
				if (c) {
					picks.push({ t, c, num: get.number(c) });
					await t.showCards(c, `${get.translation(t)} 拼点牌`);
				}
			}
			picks.sort((a, b) => a.num - b.num);
			if (picks.length >= 2 && picks[0].num < picks[1].num) {
				const loser = picks[0].t;
				await loser.damage({ num: Math.max(1, loser.hp), source: player });
			}
		},
	},
	fh_act_tianlang: {
		charlotte: true,
		trigger: { player: "gainAfter" },
		filter(event, player) {
			return event.source && event.source !== player && event.source.isAlive() && event.cards?.length > 0;
		},
		async cost(event, trigger, player) {
			const res = await player
				.chooseControl(["造成2点伤害", "摸1张牌", "cancel2"])
				.set("prompt", `【天狼】你获得了 ${get.translation(trigger.source)} 的牌`)
				.set("ai", () => (trigger.source.side !== player.side ? "造成2点伤害" : "摸1张牌"))
				.forResult();
			if (res.control && res.control !== "cancel2") {
				event.result = { bool: true, cost_data: res.control };
			}
		},
		async content(event, trigger, player) {
			if (event.cost_data === "造成2点伤害") {
				await trigger.source.damage({ num: 2, source: player });
			} else {
				await player.draw(1);
			}
		},
	},
	fh_act_weiyueyan: {
		charlotte: true,
		usable: 2,
		trigger: { player: "judge" },
		filter() {
			return getPrivatePileState().pile.length > 0;
		},
		async cost(event, trigger, player) {
			const pile = getPrivatePileState().pile;
			const res = await player
				.chooseButton({
					createDialog: [`【危月燕】选择代替判定牌 ${get.translation(trigger.player.judging?.[0])} 的私人牌堆卡牌`, pile.slice(0, 24)],
					forced: false,
				})
				.forResult();
			if (res?.bool && res.links?.[0]) {
				event.result = { bool: true, cards: [res.links[0]] };
			}
		},
		async content(event, trigger, player) {
			const card = event.cards[0];
			if (!takeSpecificPrivateCard(card)) return;
			const old = trigger.player.judging[0];
			if (old) {
				old.clone?.classList?.remove("thrownhighlight");
				await game.cardsDiscard(old);
			}
			// 将替代判定牌移入处理区 ui.ordering，确保判定结算完成后 orderingDiscard 能正常送入弃牌堆并回归私人弃牌堆
			await game.cardsGotoOrdering(card);
			trigger.player.judging[0] = card;
			if (Array.isArray(trigger.orderingCards)) trigger.orderingCards.add(card);
			game.log(player, "发动【危月燕】，用私人牌堆的", card, "代替了判定牌");
			await game.delay(1);
		},
	},
	fh_act_shenshuiyuan: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		filter(event) {
			return event.num > 0 && event.card?.name === "sha";
		},
		async content(_e, _t, player) {
			if (player.isDamaged()) await player.recover(1);
		},
	},
	fh_act_dujiaoshou: {
		charlotte: true,
		forced: true,
		trigger: { global: "gameStart" },
		async content(_e, _t, player) {
			player.maxHp += 4;
			player.hp += 2;
			player.update();
			game.log(player, "触发【独角兽】，体力上限 +4，体力 +2");
		},
	},
	fh_act_fenghuang: {
		charlotte: true,
		forced: true,
		trigger: { player: ["dying", "dyingAfter"] },
		filter(event, player, name) {
			if (name === "dying") return player.storage.fh_fenghuang_round !== game.roundNumber;
			return player.isAlive();
		},
		async content(event, _t, player) {
			if (event.triggername === "dying") {
				player.storage.fh_fenghuang_round = game.roundNumber;
				await player.recover(1);
				game.log(player, "触发【凤凰】，浴火回复 1 点体力！");
			} else {
				const enemies = game.filterPlayer(p => p.side !== player.side);
				for (const t of enemies) {
					if (t.isAlive()) await t.damage({ num: 1, source: player, nature: "fire" });
				}
			}
		},
	},
	fh_act_kangjinlong: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCardToPlayered" },
		filter(event) {
			return event.card?.name === "sha" && event.isFirstTarget;
		},
		async content(_e, trigger, player) {
			const x = trigger.targets.length;
			for (const t of trigger.targets) {
				if (t.isAlive()) await t.damage({ num: x, source: player, nature: "thunder" });
			}
		},
	},
	fh_act_lu: {
		charlotte: true,
		forced: true,
		priority: 2, // 无限次免费 -1：在限伤(4)之后、有限次减伤(1)与代价转化(-2)之前
		trigger: { player: "damageBegin4" },
		filter(event, player) {
			return player.countCards("h") < player.hp && event.num > 0;
		},
		async content(_e, trigger) {
			reduceDamage(trigger, 1);
		},
	},
	fh_act_qilin: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { global: "gainAfter", source: "damageBegin2", player: "phaseAfter" },
		filter(event, player, name) {
			if (name === "phaseAfter") return Boolean(player.storage.fh_qilin_turn && Object.keys(player.storage.fh_qilin_turn).length > 0);
			if (name === "gainAfter") return _status.currentPhase === player && event.player !== player && event.cards?.length > 0;
			return event.num > 0 && (player.storage.fh_qilin_turn?.[event.player?.playerid] || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") {
				player.storage.fh_qilin_turn = {};
			} else if (event.triggername === "gainAfter") {
				player.storage.fh_qilin_turn ??= {};
				const pid = trigger.player.playerid;
				player.storage.fh_qilin_turn[pid] = (player.storage.fh_qilin_turn[pid] || 0) + trigger.cards.length;
			} else {
				player.logSkill("fh_act_qilin", trigger.player);
				trigger.num += player.storage.fh_qilin_turn[trigger.player.playerid] || 0;
			}
		},
	},
	fh_act_wolong: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { player: ["useCard", "respond"], source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "damageBegin2") return event.num > 0 && (player.storage.fh_wolong_bonus || 0) > 0;
			return event.card && get.color(event.card) === "none";
		},
		async content(event, trigger, player) {
			if (event.triggername === "damageBegin2") {
				player.logSkill("fh_act_wolong", trigger.player);
				trigger.num += player.storage.fh_wolong_bonus || 0;
			} else {
				player.storage.fh_wolong_bonus = (player.storage.fh_wolong_bonus || 0) + 1;
			}
		},
	},
	fh_act_xingrima: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard" },
		filter(event) {
			return event.card?.name === "sha" && event.addCount !== false;
		},
		async content(_e, trigger, player) {
			const res = await player.judge(card => (get.color(card) === "red" ? 2 : 0)).forResult();
			if (res.color === "red") {
				trigger.addCount = false;
				const stat = player.getStat()?.card;
				if (stat && stat.sha > 0) stat.sha--;
				game.log(player, "触发【星日马】，此【杀】不计入次数！");
			}
		},
	},
	fh_act_yihuoshe: {
		charlotte: true,
		forced: true,
		priority: 5, // damageBegin1 先转火焰属性，便于后续火伤增伤吃满
		trigger: { source: "damageBegin1" },
		filter: e => e.nature !== "fire",
		async content(_e, trigger) {
			trigger.nature = "fire";
		},
	},
	fh_act_yutu: {
		charlotte: true,
		forced: true,
		trigger: { global: "damageBegin2" },
		filter(event, player) {
			return event.source && event.source !== player && event.player !== player && event.num > 0;
		},
		async content(_e, trigger, player) {
			player.storage.fh_yutu_count = (player.storage.fh_yutu_count || 0) + 1;
			// 还原“伤害值增加 X 倍”，并限制极端连环下的数值上限防引擎文本溢出
			trigger.num = Math.min(999, trigger.num * (1 + player.storage.fh_yutu_count));
		},
	},

	// ======================== 被动道具专属技能 ========================
	fh_pas_guanmao: {
		charlotte: true,
		limited: true,
		skillAnimation: true,
		enable: "phaseUse",
		filterTarget: (_c, p, t) => t !== p && t.countCards("h") > 0,
		async content(event, _t, player) {
			markLimitedUsed(player, "fh_pas_guanmao");
			const target = event.targets[0];
			const reds = target.getCards("h", c => get.color(c) === "red");
			if (reds.length) {
				await player.gain({ cards: reds, source: target, animate: "gain2" });
				game.log(player, "发动【关帽】，获得了", target, `全部 ${reds.length} 张红色手牌`);
			} else {
				game.log(target, "没有红色手牌");
			}
		},
	},
	fh_pas_chunqiu: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => e.card && (get.type(e.card) === "trick" || get.type(e.card) === "delay"),
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	fh_pas_dengxu: {
		charlotte: true,
		limited: true,
		skillAnimation: true,
		enable: "phaseUse",
		filter(_e, player) {
			return game.dead.some(d => d.side === player.side);
		},
		async content(_e, _t, player) {
			markLimitedUsed(player, "fh_pas_dengxu");
			const allies = game.dead.filter(d => d.side === player.side);
			for (const d of allies) {
				d.revive(Math.min(Math.max(1, d.maxHp || 3), 3));
				cleanRevivedPlayerState(d);
				await d.draw(3);
				game.log(player, "发动【七星灯·灯续】，令", d, "重新登场！");
			}
		},
	},
	fh_pas_daofan: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => e.card?.name === "sha",
		async content(_e, trigger) {
			const count = curRun().generals?.length || 1;
			trigger.num += count;
		},
	},
	fh_pas_falu: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => e.num > 0 && getActiveSetSkillCount(curRun()) > 0,
		async content(_e, trigger) {
			const count = getActiveSetSkillCount(curRun());
			if (count > 0) trigger.num += count;
		},
	},
	fh_pas_qiangbao: {
		charlotte: true,
		usable: 1,
		trigger: { target: "useCardToTarget" },
		filter(event, player) {
			return event.player && event.player !== player;
		},
		async cost(event, trigger, player) {
			const opts = ["摸1牌令此牌无效", "弃置使用者至多2牌", "cancel2"];
			const res = await player
				.chooseControl(opts)
				.set("prompt", `【阿斗的襁褓】${get.translation(trigger.player)} 对你使用了 ${get.translation(trigger.card)}`)
				.set("ai", () => (["lebu", "bingliang", "juedou", "huogong", "sha", "nanman", "wanjian"].includes(trigger.card?.name) ? "摸1牌令此牌无效" : "cancel2"))
				.forResult();
			if (res.control && res.control !== "cancel2") {
				event.result = { bool: true, cost_data: res.control };
			}
		},
		async content(event, trigger, player) {
			if (event.cost_data === "摸1牌令此牌无效") {
				await player.draw(1);
				trigger.getParent().excluded.add(player);
				game.log(player, "发动【襁褓】，令", trigger.card, "对自己无效");
			} else if (trigger.player?.isAlive() && trigger.player.countCards("he") > 0) {
				await player.discardPlayerCard(trigger.player, "he", [1, 2], false);
			}
		},
	},
	fh_pas_caochuan: {
		charlotte: true,
		enable: "phaseUse",
		viewAs: { name: "wanjian" },
		filterCard: card => card.name === "caochuan",
	},
	fh_pas_fuchen: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (e, p) => e.card && get.color(e.card) === "none" && p.getDamagedHp() > 0,
		async content(_e, trigger, player) {
			trigger.num += player.getDamagedHp();
		},
	},
	fh_pas_qiangsuo: {
		charlotte: true,
		enable: "phaseUse",
		usable: 1,
		position: "h",
		selectCard: [1, Infinity],
		selectTarget() {
			return [1, Math.max(1, ui.selected.cards.length)];
		},
		filterTarget: (_c, _p, t) => !t.isLinked(),
		async content(event) {
			for (const t of event.targets) {
				await t.link(true);
			}
		},
	},
	fh_pas_gudao: {
		charlotte: true,
		trigger: { source: "damageBegin2" },
		filter: (e, p) => e.card?.name === "nanman" && p.countCards("h") > 0,
		async cost(event, trigger, player) {
			event.result = await player
				.chooseCard({
					position: "h",
					prompt: `【花鬘的骨刀】是否弃置 1 张手牌，令【南蛮入侵】对 ${get.translation(trigger.player)} 伤害 +1？`,
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await player.discard({ cards: event.cards });
			trigger.num++;
		},
	},
	fh_pas_nengchen: {
		charlotte: true,
		trigger: { player: "useCardAfter" },
		filter(event, player) {
			const phase = event.getParent("phaseUse", true);
			if (phase?.player !== player || phase._fhNengchenUsed || !event.cards?.some(card => get.position(card, true) === "o")) return false;
			return game.hasPlayer2(target => target.hasHistory("damage", damage => damage.num > 0 && damage.card === event.card && damage.getParent("useCard", true) === event), true);
		},
		async cost(event, trigger, player) {
			event.result = await player.chooseBool({ prompt: `【孟德新书·能臣】是否收回 ${get.translation(trigger.card)} 并摸 1 张牌？` }).forResult();
		},
		async content(event, trigger, player) {
			// useCardAfter 时尚未执行 orderingDiscard，已被【奸雄】等取走的牌不可收回。
			const cards = trigger.cards.filter(card => get.position(card, true) === "o");
			if (!cards.length) return;
			trigger.getParent("phaseUse")._fhNengchenUsed = true;
			await player.gain({ cards, animate: "gain2" });
			await player.draw(1);
		},
	},
	fh_pas_qingshe: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (_e, p) => p.maxHp > p.countCards("h"),
		async content(_e, trigger, player) {
			trigger.num += player.maxHp - player.countCards("h");
		},
	},
	fh_pas_fuqin: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { source: "damageSource" },
		filter: e => e.num > 0 && hasDamageNature(e, "fire"),
		async content(_e, _t, player) {
			const hits = game.filterPlayer(p => p.side !== player.side && p.isAlive() && prob(50));
			if (!hits.length) return;
			player.logSkill("fh_pas_fuqin", hits);
			for (const t of hits) {
				if (t.isAlive()) await t.loseHp(1);
			}
		},
	},
	fh_pas_dafu: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseUseEnd" },
		filter: (_e, p) => game.hasPlayer(t => t.maxHp > p.maxHp),
		async content(_e, _t, player) {
			await player.gainMaxHp(2);
		},
	},
	fh_pas_yajiao: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => e.card?.name === "sha" && get.color(e.card) === "red",
		async content(_e, trigger, player) {
			const res = await player.judge().forResult();
			if (res.color === "red") trigger.num++;
			else await player.draw(2);
		},
	},
	fh_pas_bianzi: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (e, p) => e.player && e.player.countCards("h") < p.countCards("h"),
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	fh_pas_xinjian: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { global: "phaseDiscardBegin" },
		filter: (e, p) => e.player !== p && e.player.side !== p.side && e.player.isAlive(),
		async content(_e, trigger, player) {
			if (!prob(60)) return;
			player.logSkill("fh_pas_xinjian", trigger.player);
			trigger.player.storage.fh_xinjian_debuff = (trigger.player.storage.fh_xinjian_debuff || 0) + 2;
			trigger.player.addSkill("fh_xinjian_mod");
			game.log(trigger.player, "受【张恭的信】影响，手牌上限永久 -2");
		},
	},
	fh_xinjian_mod: {
		charlotte: true,
		mod: {
			maxHandcard(player, num) {
				return Math.max(0, num - (player.storage.fh_xinjian_debuff || 0));
			},
		},
	},
	fh_pas_pifeng: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (_e, p) => (p.storage.fh_limited_count || 0) > 0,
		async content(_e, trigger, player) {
			trigger.num += player.storage.fh_limited_count || 0;
		},
	},
	fh_pas_mianju: {
		charlotte: true,
		forced: true,
		trigger: { global: "gameStart", source: "damageSource" },
		filter(event, player, name) {
			if (name === "gameStart") return true;
			return event.num > 0 && event.player?.storage?.fh_kui_mark > 0 && event.player.isAlive();
		},
		async content(event, trigger, player) {
			if (event.triggername === "gameStart") {
				for (const t of game.filterPlayer(p => p.side !== player.side)) {
					t.storage.fh_kui_mark = 1;
					t.addSkill("fh_kui_tag");
				}
			} else {
				trigger.player.storage.fh_kui_mark = 0;
				trigger.player.removeSkill("fh_kui_tag");
				await trigger.player.damage({ num: 1, source: player });
			}
		},
	},
	fh_kui_tag: {
		charlotte: true,
		mark: true,
		marktext: "傀",
		intro: { name: "傀", content: "下次受到玩家伤害后移除标记并额外受到 1 点伤害" },
	},
	fh_pas_huchi: {
		charlotte: true,
		limited: true,
		trigger: { global: ["drawAfter", "gainAfter"] },
		filter(e, p, name) {
			if (!e.player || e.player === p || !e.player.isAlive()) return false;
			if (name === "drawAfter") return Boolean(e.bottom);
			// 兼容部分武将通过 get.bottomCards() 直接 gain 牌堆底卡牌（非 draw("bottom") 事件）
			if (e.getParent?.("draw")?.bottom) return false;
			return Boolean(e.cards?.some(c => c && c._fhDrawnFromBottomBy === e.player.playerid && c._fhDrawnFromBottomTurn === (game.phaseNumber || 0)));
		},
		async cost(event, trigger, player) {
			event.result = await player.chooseBool({ prompt: `【虎痴（限定技）】对从牌堆底摸牌的 ${get.translation(trigger.player)} 造成 ${trigger.player.hp} 点伤害？` }).forResult();
		},
		async content(_e, trigger, player) {
			markLimitedUsed(player, "fh_pas_huchi");
			for (const c of trigger.cards || []) {
				if (c) delete c._fhDrawnFromBottomBy;
			}
			if (trigger.player?.isAlive()) {
				await trigger.player.damage({ num: Math.max(1, trigger.player.hp), source: player });
			}
		},
	},
	fh_pas_xupao: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		priority: -2, // 掉血转化最后判定，前面已免伤/减至0时绝不白掉体力
		trigger: { player: "damageBegin4" },
		filter: e => e.num > 0,
		async content(_e, trigger, player) {
			if (!prob(50)) return;
			player.logSkill("fh_pas_xupao");
			trigger.cancel();
			await player.loseHp(1);
			game.log(player, "触发【曹操的须袍】，防止伤害改为失去 1 点体力");
		},
	},
	fh_pas_bigan: {
		charlotte: true,
		forced: true,
		trigger: { player: "loseHpEnd" },
		async content(_e, _t, player) {
			await player.gainMaxHp(1);
		},
	},
	fh_pas_duandao: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { global: ["useCardToTargeted", "phaseJieshuBegin", "phaseBegin"] },
		filter(event, player, name) {
			if (name === "phaseBegin") return (event.player?.storage?.fh_used_on_me || 0) > 0;
			if (name === "useCardToTargeted") return event.target === player && event.player !== player && _status.currentPhase === event.player;
			return event.player !== player && event.player?.isAlive() && (event.player.storage.fh_used_on_me || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseBegin") {
				trigger.player.storage.fh_used_on_me = 0;
			} else if (event.triggername === "useCardToTargeted") {
				trigger.player.storage.fh_used_on_me = (trigger.player.storage.fh_used_on_me || 0) + 1;
			} else {
				const x = trigger.player.storage.fh_used_on_me || 0;
				trigger.player.storage.fh_used_on_me = 0;
				if (x > 0 && trigger.player.isAlive()) {
					player.logSkill("fh_pas_duandao", trigger.player);
					await trigger.player.damage({ num: x, source: player });
				}
			}
		},
	},
	fh_pas_lingdang: {
		charlotte: true,
		forced: true,
		trigger: { global: "loseAfter" },
		filter(event, player) {
			const parent = event.getParent("useCard");
			return parent && parent.card?.name === "guohe" && parent.player === player && event.player !== player && event.type === "discard" && event.cards?.length > 0;
		},
		async content(_e, trigger, player) {
			const parent = trigger.getParent("useCard");
			const gSuit = get.suit(parent.card);
			const gNum = get.number(parent.card);
			for (const c of trigger.cards) {
				if (get.suit(c) === gSuit) {
					const live = claimDiscardedCards([c]);
					if (live.length) await player.gain({ cards: live, animate: "gain2" });
					if (trigger.player.isAlive()) await trigger.player.damage({ num: 1, source: player });
				}
				if (get.number(c) === gNum) {
					for (const sk of Array.from(player.awakenedSkills)) {
						if (lib.skill[sk]?.limited) player.restoreSkill(sk);
					}
					game.log(player, "触发【甘宁的铃铛】，所有限定技已重置！");
				}
			}
		},
	},
	fh_pas_meigui: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		priority: -2, // 概率反伤减伤在免费限伤/减伤之后触发
		trigger: { player: "damageBegin4" },
		// 排除自伤与本技能自身造成的反伤，杜绝女性主将自伤或双玫瑰花无限递归
		filter: (e, p) => e.source && e.source !== p && e.source.sex === "female" && e.num > 0 && e.getParent?.()?.name !== "fh_pas_meigui",
		async content(_e, trigger, player) {
			if (!prob(50)) return;
			player.logSkill("fh_pas_meigui", trigger.source);
			reduceDamage(trigger, 1);
			if (trigger.source.isAlive()) await trigger.source.damage({ num: 1, source: player });
		},
	},
	fh_pas_jiaoweiqin: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { player: "useCard" },
		filter: (e, p) => e.card && get.suit(e.card) === "spade" && e.targets?.some(t => t !== p && t.isAlive() && t.countCards("h") > 0),
		async content(_e, trigger, player) {
			if (!prob(50)) return;
			const ts = trigger.targets.filter(t => t !== player && t.isAlive() && t.countCards("h") > 0);
			const target = pickOne(ts);
			if (!target) return;
			const c = pickOne(target.getCards("h"));
			if (c) {
				player.logSkill("fh_pas_jiaoweiqin", target);
				await player.gain({ cards: [c], source: target, animate: "gain2" });
			}
		},
	},
	fh_pas_junlingzhuang: {
		charlotte: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter: (_e, p) => game.hasPlayer(t => t.side !== p.side && !t._fhIsBoss),
		async cost(event, _t, player) {
			const rate = Math.min(100, 5 + (player.storage.fh_jlz_bonus || 0));
			const effRate = getEffectiveProb(curRun(), rate);
			const yuewuBonus = getEffectiveProb(curRun(), 0);
			const rateText = yuewuBonus > 0 ? `实际概率 ${effRate}%（基础 ${rate}% + 乐舞 +${yuewuBonus}%）` : `当前概率 ${effRate}%`;
			event.result = await player
				.chooseTarget({
					prompt: `【军令状】选择一名敌方非首领角色劝降（${rateText}，失败流失 1 体力且基础概率 +5%）`,
					filterTarget: (_c, p, t) => t.side !== p.side && !t._fhIsBoss,
				})
				.forResult();
		},
		async content(event, _t, player) {
			const rate = 5 + (player.storage.fh_jlz_bonus || 0);
			const effRate = getEffectiveProb(curRun(), rate);
			const target = event.targets[0];
			if (target?.isAlive() && prob(rate)) {
				target.side = player.side;
				target.identity = "zhong";
				target.setIdentity("降");
				game.log(player, `发动【军令状】（${effRate}%）成功劝降`, target, "！");
				if (typeof game.checkResult === "function") game.checkResult();
			} else {
				player.storage.fh_jlz_bonus = (player.storage.fh_jlz_bonus || 0) + 5;
				const nextEff = getEffectiveProb(curRun(), 5 + player.storage.fh_jlz_bonus);
				game.log(player, `发动【军令状】（${effRate}%）劝降失败，失去 1 点体力（下次概率 ${nextEff}%）`);
				await player.loseHp(1);
			}
		},
	},
	fh_pas_dadun: {
		charlotte: true,
		forced: true,
		priority: 2, // 无限次免费 -1
		trigger: { player: "damageBegin4" },
		filter: (e, p) => e.num > 0 && hasJudgeCardOrEdict(p),
		async content(_e, trigger) {
			reduceDamage(trigger, 1);
		},
	},
	fh_pas_mianliu: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseZhunbeiBegin" },
		filter: (_e, p) => !p.storage.fh_mianliu_done,
		async content(_e, _t, player) {
			player.storage.fh_mianliu_done = true;
			const res = await player
				.chooseTarget({
					forced: true,
					prompt: "【冕旒】选择一名其他角色，令其获得技能【毒逝】",
					filterTarget: (_c, p, t) => t !== p,
				})
				.forResult();
			const t = res?.targets?.[0];
			if (t) {
				const sk = resolveSkillId(["dushi"], "wansha");
				if (sk && lib.skill[sk]) t.addSkill(sk);
			}
		},
	},
	fh_pas_zhaoling: {
		charlotte: true,
		forced: true,
		mark: true,
		marktext: "诏",
		intro: { name: "刘焉的诏令", content: "判定区始终视为有【乐不思蜀】（免疫敌方再贴【乐不思蜀】）" },
		mod: {
			targetEnabled(card) {
				if (card?.name === "lebu") return false;
			},
		},
	},
	fh_pas_kuoyin: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => !e.card,
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	fh_pas_fengyin: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => e.num > 0 && isLinkedDamage(e),
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	fh_pas_longyin: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => e.num > 0 && hasDamageNature(e, "fire"),
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	fh_pas_huoba: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => e.num > 0 && e.player?.isLinked?.(),
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	fh_pas_luopan: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { global: "gameStart" },
		filter: () => getPrivatePileState().pile.length > 0,
		async content(_e, _t, player) {
			if (!prob(50)) return;
			const pile = getPrivatePileState().pile;
			if (!pile.length) return;
			player.logSkill("fh_pas_luopan");
			const res = await player
				.chooseButton({
					createDialog: ["【罗盘】触发！从私人牌堆选择至多 2 张牌加入手牌", pile.slice(0, 30)],
					selectButton: [1, Math.min(2, pile.length)],
					forced: false,
				})
				.forResult();
			if (res?.bool && res.links?.length) {
				const chosen = res.links.filter(isCardInPrivatePile);
				if (chosen.length) await player.gain({ cards: chosen, animate: "gain2" });
			}
		},
	},
	fh_pas_maan: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter(e, player) {
			if (e.num <= 0) return false;
			return game.hasPlayer(x => x.side === player.side && x.countCards("e", c => ["equip3", "equip4", "equip6"].includes(get.subtype(c))) > 0);
		},
		async content(_e, trigger, player) {
			let mounts = 0;
			for (const p of game.filterPlayer(x => x.side === player.side)) {
				mounts += p.countCards("e", c => ["equip3", "equip4", "equip6"].includes(get.subtype(c)));
			}
			if (mounts > 0) trigger.num += mounts;
		},
	},
	fh_pas_makai: {
		charlotte: true,
		mod: {
			canBeDiscarded(card, source, target) {
				if (source !== target && get.position(card) === "e" && ["equip3", "equip4", "equip6"].includes(get.subtype(card))) {
					return false;
				}
			},
		},
	},
	fh_pas_langmao: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseUseBegin", "phaseEnd"] },
		filter(_e, player, name) {
			if (name === "phaseUseBegin") return player.hp > 1;
			return (player.storage.fh_langmao_lost || 0) > 0 && player.isAlive();
		},
		async content(event, _t, player) {
			if (event.triggername === "phaseUseBegin") {
				const lose = Math.max(0, player.hp - 1);
				player.storage.fh_langmao_lost = lose;
				if (lose > 0) await player.loseHp(lose);
			} else {
				const rec = player.storage.fh_langmao_lost || 0;
				player.storage.fh_langmao_lost = 0;
				if (rec > 0 && player.isAlive()) await player.recover(rec);
			}
		},
	},
	fh_pas_yupao: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { player: ["loseAfter", "phaseAfter"], source: "damageBegin2" },
		filter(event, player, name) {
			if (name === "phaseAfter") return (player.storage.fh_yupao_turn || 0) > 0;
			if (name === "loseAfter") return _status.currentPhase === player && event.getParent("phaseUse")?.player === player && event.type === "discard" && event.cards?.length > 0;
			return event.num > 0 && (player.storage.fh_yupao_turn || 0) > 0;
		},
		async content(event, trigger, player) {
			if (event.triggername === "phaseAfter") player.storage.fh_yupao_turn = 0;
			else if (event.triggername === "loseAfter") player.storage.fh_yupao_turn = (player.storage.fh_yupao_turn || 0) + 1;
			else {
				player.logSkill("fh_pas_yupao", trigger.player);
				trigger.num += player.storage.fh_yupao_turn || 0;
			}
		},
	},
	fh_pas_zhiti: {
		charlotte: true,
		forced: true,
		trigger: { player: "gainAfter" },
		filter: (e, p) => _status.currentPhase === p && e.source && e.source !== p && e.source.isAlive() && e.cards?.length > 0,
		async content(_e, trigger) {
			trigger.source.addTempSkill("fh_no_tao", "phaseAfter");
		},
	},
	fh_no_tao: {
		charlotte: true,
		mark: true,
		marktext: "啼",
		intro: { name: "止啼", content: "本回合不能使用【桃】" },
		mod: {
			cardEnabled: card => (card?.name === "tao" ? false : undefined),
			cardSavable: card => (card?.name === "tao" ? false : undefined),
		},
	},
	fh_pas_changmao: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (_e, p) => hasJudgeCardOrEdict(p),
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	fh_pas_tengjia: {
		charlotte: true,
		forced: true,
		priority: 2, // damageBegin3 先于乘伤(-5)加火伤，damageBegin4 作为无限次免费 -1 先于有限次减伤(1)
		// 火伤增伤置入 damageBegin3（与本体 tengjia2 对齐），普通杀减伤保留在 damageBegin4
		trigger: { player: ["damageBegin3", "damageBegin4"] },
		filter(e, _p, name) {
			if (name === "damageBegin3") return hasDamageNature(e, "fire");
			return e.card?.name === "sha" && !hasDamageNature(e) && e.num > 0;
		},
		async content(event, trigger) {
			if (event.triggername === "damageBegin3") trigger.num++;
			else reduceDamage(trigger, 1);
		},
	},
	fh_pas_yanzhao: {
		charlotte: true,
		forced: true,
		trigger: { player: "judgeAfter" },
		async content(_e, _t, player) {
			const t = pickOne(game.filterPlayer(p => p.side !== player.side));
			if (t) await t.damage({ num: 1, source: player });
		},
	},
	fh_pas_hue: {
		charlotte: true,
		silent: true,
		popup: false,
		trigger: { global: "dieAfter" },
		filter: (_e, p) => game.hasPlayer(t => t.side !== p.side && t.isAlive()),
		async cost(event, _t, player) {
			// 先掷骰，命中再询问玩家选目标，避免空点
			if (!prob(50)) return;
			event.result = await player
				.chooseTarget({
					prompt: "【许贡的护额】触发！选择一名敌方角色进入业仇状态（每回合结束失去 1 点体力）",
					filterTarget: (_c, p, t) => t.side !== p.side && t.isAlive(),
				})
				.forResult();
		},
		async content(event, _t, player) {
			const target = event.targets?.[0];
			if (target?.isAlive()) {
				player.logSkill("fh_pas_hue", target);
				target.addSkill("fh_yechou_debuff");
			}
		},
	},
	fh_yechou_debuff: {
		charlotte: true,
		forced: true,
		mark: true,
		marktext: "仇",
		intro: { name: "业仇", content: "每个回合结束时失去 1 点体力" },
		trigger: { global: "phaseEnd" },
		async content(_e, _t, player) {
			if (player.isAlive()) await player.loseHp(1);
		},
	},
	fh_pas_xianglu: {
		charlotte: true,
		forced: true,
		trigger: { target: "useCardToTargeted" },
		filter(event, player) {
			if (!event.player || event.player.hp <= player.hp) return false;
			return event.card?.name === "sha" || get.tag(event.card, "damage");
		},
		async content(_e, trigger, player) {
			const others = game.filterPlayer(p => p.side === trigger.player.side && p !== trigger.player);
			const t = pickOne(others);
			if (t) await t.damage({ num: 1, source: trigger.player });
		},
	},
	fh_pas_miansha: {
		charlotte: true,
		forced: true,
		trigger: { global: "gameStart" },
		async content(_e, _t, player) {
			const res = await player.chooseControl(["集智", "机巧", "玲珑"]).set("prompt", "【月英的面纱】选择一个技能获得").forResult();
			const map = {
				集智: resolveSkillId(["rejizhi", "jizhi"], "fh_fb_jizhi"),
				机巧: resolveSkillId(["rejiqiao", "jiqiao"], "fh_fb_jizhi"),
				玲珑: resolveSkillId(["relinglong", "linglong"], "fh_fb_bazhen"),
			};
			const sk = map[res.control || "集智"];
			if (sk && lib.skill[sk]) player.addSkill(sk);
		},
	},
	fh_pas_tianshu: {
		charlotte: true,
		forced: true,
		priority: -5, // 在基础加伤后翻倍，还原 BWIKI“吃所有增伤加成”
		trigger: { source: "damageBegin3" },
		filter: e => hasDamageNature(e, "thunder") && e.num > 0,
		async content(_e, trigger) {
			trigger.num *= 2;
		},
	},
	fh_pas_zuoye: {
		charlotte: true,
		forced: true,
		trigger: { player: "loseAfter" },
		filter(event, player) {
			if (event.type !== "discard" || !event.cards || event.cards.length < 3) return false;
			if (event.discarder && event.discarder !== player) return false;
			const parent = event.getParent("discard");
			if (!parent || parent.name !== "discard") return false;
			// 精确排除弃牌阶段规则弃牌（phaseDiscard -> chooseToDiscard -> discard），同时不误伤弃牌阶段内由技能触发的弃牌
			const discardOwner = parent.getParent();
			if (discardOwner?.name === "phaseDiscard" || (discardOwner?.name === "chooseToDiscard" && discardOwner.getParent()?.name === "phaseDiscard")) {
				return false;
			}
			// 排除自身收回引发的连锁弃牌，以及势赵云【武翊】/高达【绝境】/【灵犀】等恒定手牌数强弃，杜绝死循环
			if (hasAncestorEvent(parent, ZUOYE_EXCLUDED_PARENTS)) return false;
			return true;
		},
		async content(_e, trigger, player) {
			// 仅回收仍在弃牌堆/私人弃牌堆中的卡牌并同步标记，不强抢他人手牌
			const live = claimDiscardedCards(trigger.cards);
			if (!live.length) return;
			await player.gain({ cards: live, animate: "gain2" });
			game.log(player, "触发【张妈的作业本】，收回了弃置的 ", live.length, " 张牌！");
		},
	},
	fh_pas_hudiejie: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: e => e.card && get.color(e.card) === "black",
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	fh_pas_zitie: {
		charlotte: true,
		forced: true,
		silent: true,
		popup: false,
		trigger: { global: ["loseAfter", "judgeEnd"] },
		filter(event, player, name) {
			if (event.player === player) return false;
			if (name === "judgeEnd") {
				const pos = event.result?.card ? get.position(event.result.card, true) : "";
				return event.result?.card && get.suit(event.result.card) === "spade" && (pos === "o" || pos === "d");
			}
			return event.type === "discard" && event.cards?.some(c => get.suit(c) === "spade");
		},
		async content(event, trigger, player) {
			const rawSpades = event.triggername === "judgeEnd" ? [trigger.result.card] : trigger.cards.filter(c => get.suit(c) === "spade");
			// 逐张独立按 50%（+乐舞加成）判定，避免多张黑桃同弃时方差过大（全拿或全空）
			const hitCards = rawSpades.filter(() => prob(50));
			if (!hitCards.length) return;
			const live = claimDiscardedCards(hitCards, { allowOrdering: event.triggername === "judgeEnd" });
			if (live.length) {
				player.logSkill("fh_pas_zitie");
				await player.gain({ cards: live, animate: "gain2" });
			}
		},
	},

	// ======================== 战前丹药消耗 Buff ========================
	fh_buf_ganlu: {
		charlotte: true,
		forced: true,
		trigger: { player: "dying" },
		filter: (_e, p) => !p.storage.fh_ganlu_used,
		async content(_e, _t, player) {
			player.storage.fh_ganlu_used = true;
			const targetHp = Math.min(player.maxHp, 3);
			if (player.hp < targetHp) await player.recover(targetHp - player.hp);
			await player.draw(3);
			game.log(player, "触发【甘露】，重整旗鼓回复至 3 体力并摸 3 张牌！");
		},
	},
	fh_buf_hanshisan_hi: {
		charlotte: true,
		forced: true,
		trigger: { global: "gameStart" },
		async content(_e, _t, player) {
			await player.draw(5);
		},
	},
	fh_buf_hanshisan_lo: {
		charlotte: true,
		forced: true,
		trigger: { global: "gameStart" },
		async content(_e, _t, player) {
			await player.draw(3);
		},
	},
	fh_buf_wushisan_hi: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			await player.draw(3);
		},
	},
	fh_buf_wushisan_lo: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			await player.draw(randInt(1, 2));
		},
	},
	fh_buf_jiuding_hi: {
		charlotte: true,
		forced: true,
		priority: 2, // 无限次免费 -1
		trigger: { player: "damageBegin4" },
		filter: e => e.num > 0,
		async content(_e, trigger) {
			reduceDamage(trigger, 1);
		},
	},
	fh_buf_jiuding_lo: {
		charlotte: true,
		forced: true,
		priority: 1, // 每回合限 1 次免费 -1：排在无限次减伤(2)之后以节省次数
		usable: 1,
		trigger: { player: "damageBegin4" },
		filter: e => e.num > 0,
		async content(_e, trigger) {
			reduceDamage(trigger, 1);
		},
	},
	fh_buf_taiqing_hi: {
		charlotte: true,
		forced: true,
		trigger: { player: ["phaseZhunbeiBegin", "phaseJieshuBegin"] },
		filter: (_e, p) => p.isDamaged(),
		async content(_e, _t, player) {
			await player.recover(1);
		},
	},
	fh_buf_taiqing_lo: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter: (_e, p) => p.isDamaged(),
		async content(_e, _t, player) {
			await player.recover(1);
		},
	},
	fh_buf_yuye_hi: {
		charlotte: true,
		forced: true,
		trigger: { player: "recoverEnd" },
		async content(_e, _t, player) {
			await player.draw(2);
		},
	},
	fh_buf_yuye_lo: {
		charlotte: true,
		forced: true,
		trigger: { player: "recoverEnd" },
		async content(_e, _t, player) {
			await player.draw(1);
		},
	},
	fh_buf_zhikeyao: {
		charlotte: true,
		forced: true,
		trigger: { player: "damageEnd" },
		filter: (e, p) => e.num > 1 && p.hp > 0 && p.isDamaged(),
		async content(_e, _t, player) {
			await player.recover(1);
		},
	},
	fh_buf_jinjiu: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard" },
		filter: e => e.card?.name === "jiu",
		async content(_e, _t, player) {
			await player.draw(1);
		},
	},

	// ======================== 本体技能未加载时的兜底技能 ========================
	fh_fb_lingren: {
		charlotte: true,
		forced: true,
		usable: 1,
		trigger: { player: "useCardToPlayered" },
		filter: e => e.isFirstTarget && (e.card?.name === "sha" || get.tag(e.card, "damage")),
		async content(_e, trigger, player) {
			// 在 useCard 父事件打标记并由 damageBegin2 消费，确保兼容【火攻】等不读取 baseDamage 的牌
			const useEvt = trigger.getParent("useCard");
			if (useEvt) useEvt._fhFbLingrenBonus = (useEvt._fhFbLingrenBonus || 0) + 1;
			await player.draw(1);
		},
		group: "fh_fb_lingren_dmg",
		subSkill: {
			dmg: {
				charlotte: true,
				forced: true,
				silent: true,
				trigger: { source: "damageBegin2", player: "useCardAfter" },
				filter(e, _p, name) {
					if (name === "useCardAfter") return Boolean(e._fhFbLingrenBonus);
					return e.num > 0 && (e.getParent("useCard")?._fhFbLingrenBonus || 0) > 0;
				},
				async content(event, trigger) {
					if (event.triggername === "useCardAfter") {
						delete trigger._fhFbLingrenBonus;
					} else {
						trigger.num += trigger.getParent("useCard")._fhFbLingrenBonus || 0;
					}
				},
			},
		},
	},
	fh_fb_xionghuo: {
		charlotte: true,
		forced: true,
		usable: 3,
		trigger: { source: "damageBegin2" },
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	fh_fb_zhennan: {
		charlotte: true,
		forced: true,
		trigger: { global: "useCard" },
		filter: e => get.type(e.card) === "trick" && e.targets?.length >= 2,
		async content(_e, _t, player) {
			const t = pickOne(game.filterPlayer(p => p.side !== player.side));
			if (t) await t.damage({ num: 1, source: player });
		},
	},
	fh_fb_juejing: {
		charlotte: true,
		forced: true,
		trigger: { player: ["dying", "dyingAfter"] },
		async content(_e, _t, player) {
			if (player.isAlive()) await player.draw(1);
		},
	},
	fh_fb_zhuilie: {
		charlotte: true,
		forced: true,
		mod: { targetInRange: card => (card?.name === "sha" ? true : undefined) },
		trigger: { player: "useCard" },
		filter: e => e.card?.name === "sha",
		async content(_e, trigger) {
			trigger.baseDamage = (trigger.baseDamage || 1) + 1;
		},
	},
	fh_fb_bazhen: {
		charlotte: true,
		trigger: { player: ["chooseToRespondBegin", "chooseToUseBegin"] },
		filter: (e, p) => !e.responded && !e.fh_fb_bazhen && !p.getEquip(2) && typeof e.filterCard === "function" && e.filterCard({ name: "shan", isCard: true }, p, e),
		async cost(event, _t, player) {
			event.result = await player.chooseBool({ prompt: "【八阵】是否判定视为打出/使用【闪】？" }).forResult();
		},
		async content(_e, trigger, player) {
			trigger.fh_fb_bazhen = true;
			const res = await player.judge(c => (get.color(c) === "red" ? 2 : 0)).forResult();
			if (res.color === "red") {
				trigger.untrigger();
				trigger.set("responded", true);
				trigger.result = { bool: true, card: { name: "shan", isCard: true }, cards: [] };
			}
		},
	},
	fh_fb_mozhi: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		async content(_e, _t, player) {
			await player.draw(2);
		},
	},
	fh_fb_anjian: {
		charlotte: true,
		forced: true,
		trigger: { source: "damageBegin2" },
		filter: (e, p) => e.card?.name === "sha" && e.player && !e.player.inRange(p),
		async content(_e, trigger) {
			trigger.num++;
		},
	},
	fh_fb_lianpo: {
		charlotte: true,
		forced: true,
		trigger: { global: "dieAfter" },
		filter: (e, p) => e.source === p,
		async content(_e, _t, player) {
			player.insertPhase();
		},
	},
	fh_fb_zaiqi: {
		charlotte: true,
		forced: true,
		trigger: { player: "phaseJieshuBegin" },
		filter: (_e, p) => p.isDamaged(),
		async content(_e, _t, player) {
			await player.recover(1);
		},
	},
	fh_fb_luoshen: {
		charlotte: true,
		trigger: { player: "phaseZhunbeiBegin" },
		async content(_e, _t, player) {
			while (true) {
				const res = await player.judge(c => (get.color(c) === "black" ? 2 : 0)).forResult();
				if (res.color === "black" && res.card) {
					const live = claimDiscardedCards([res.card], { allowOrdering: true });
					if (live.length) await player.gain({ cards: live, animate: "gain2" });
					const again = await player.chooseBool({ prompt: "【洛神】是否继续判定？" }).forResult();
					if (!again.bool) break;
				} else break;
			}
		},
	},
	fh_fb_chenglue: {
		charlotte: true,
		enable: "phaseUse",
		usable: 1,
		async content(_e, _t, player) {
			await player.draw(2);
			if (player.countCards("h") > 0) await player.chooseToDiscard({ position: "h", forced: true });
		},
	},
	fh_fb_jizhi: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard" },
		filter: e => get.type(e.card) === "trick",
		async content(_e, _t, player) {
			await player.draw(1);
		},
	},
};

export const itemTranslate = {
	fh_act_zhanxiang: "战象",
	fh_act_banwenhu: "斑纹虎",
	fh_act_doumuxie: "斗木獬",
	fh_act_jiaomujiao: "角木蛟",
	fh_act_kuimulang: "奎木狼",
	fh_act_lv: "鸣驴",
	fh_act_qingniu: "青牛",
	fh_act_tiangou: "天狗",
	fh_act_tianlang: "天狼",
	fh_act_weiyueyan: "危月燕",
	fh_act_shenshuiyuan: "参水猿",
	fh_act_dujiaoshou: "独角兽",
	fh_act_fenghuang: "凤凰",
	fh_act_kangjinlong: "亢金龙",
	fh_act_lu: "白鹿",
	fh_act_qilin: "麒麟",
	fh_act_wolong: "卧龙",
	fh_act_xingrima: "星日马",
	fh_act_yihuoshe: "翼火蛇",
	fh_act_yutu: "玉兔",
	fh_pas_guanmao: "关帽",
	fh_pas_chunqiu: "春秋",
	fh_pas_dengxu: "灯续",
	fh_pas_daofan: "道幡",
	fh_pas_falu: "法箓",
	fh_pas_qiangbao: "襁褓",
	fh_pas_caochuan: "草船",
	fh_pas_fuchen: "拂尘",
	fh_pas_qiangsuo: "强锁",
	fh_pas_gudao: "骨刀",
	fh_pas_nengchen: "能臣",
	fh_pas_qingshe: "青蛇",
	fh_pas_fuqin: "抚琴",
	fh_pas_dafu: "大斧",
	fh_pas_yajiao: "涯角",
	fh_pas_bianzi: "鞭击",
	fh_pas_xinjian: "信笺",
	fh_xinjian_mod: "信笺",
	fh_xinjian_mod_info: "受【张恭的信】影响，手牌上限永久减少。",
	fh_pas_pifeng: "披风",
	fh_pas_mianju: "傀面",
	fh_kui_tag: "傀",
	fh_pas_huchi: "虎痴",
	fh_pas_xupao: "须袍",
	fh_pas_bigan: "笔杆",
	fh_pas_duandao: "短刀",
	fh_pas_lingdang: "铃铛",
	fh_pas_meigui: "玫瑰",
	fh_pas_jiaoweiqin: "焦尾",
	fh_pas_junlingzhuang: "拱手",
	fh_pas_dadun: "大盾",
	fh_pas_mianliu: "冕旒",
	fh_pas_zhaoling: "诏令",
	fh_pas_kuoyin: "扩音",
	fh_pas_fengyin: "凤印",
	fh_pas_longyin: "龙印",
	fh_pas_huoba: "火把",
	fh_pas_luopan: "罗盘",
	fh_pas_maan: "马鞍",
	fh_pas_makai: "马铠",
	fh_pas_langmao: "狼帽",
	fh_pas_yupao: "浴袍",
	fh_pas_zhiti: "止啼",
	fh_no_tao: "止啼",
	fh_pas_changmao: "长矛",
	fh_pas_tengjia: "藤衣",
	fh_pas_yanzhao: "眼罩",
	fh_pas_hue: "护额",
	fh_yechou_debuff: "业仇",
	fh_pas_xianglu: "香炉",
	fh_pas_miansha: "面纱",
	fh_pas_tianshu: "天书",
	fh_pas_zuoye: "作业",
	fh_pas_hudiejie: "洛结",
	fh_pas_zitie: "字帖",
	fh_buf_ganlu: "甘露",
	fh_buf_hanshisan_hi: "高纯寒食",
	fh_buf_hanshisan_lo: "寒食散",
	fh_buf_wushisan_hi: "高纯五石",
	fh_buf_wushisan_lo: "五石散",
	fh_buf_jiuding_hi: "精炼九鼎",
	fh_buf_jiuding_lo: "九鼎丹",
	fh_buf_taiqing_hi: "精炼太清",
	fh_buf_taiqing_lo: "太清丹",
	fh_buf_yuye_hi: "精炼玉液",
	fh_buf_yuye_lo: "玉液丹",
	fh_buf_zhikeyao: "止咳药",
	fh_buf_jinjiu: "进酒",
	fh_fb_lingren: "凌人",
	fh_fb_xionghuo: "凶镬",
	fh_fb_zhennan: "镇南",
	fh_fb_juejing: "绝境",
	fh_fb_zhuilie: "追猎",
	fh_fb_bazhen: "八阵",
	fh_fb_mozhi: "默识",
	fh_fb_anjian: "暗箭",
	fh_fb_lianpo: "连破",
	fh_fb_zaiqi: "再起",
	fh_fb_luoshen: "洛神",
	fh_fb_chenglue: "成略",
	fh_fb_jizhi: "集智",
};
