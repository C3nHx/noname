// 统一美术资源注册与零 404 回退层
// 同时兼容：full 完整包、lite 已下载图包、lite 部分下载图包、lite 轻量文字模式
import { lib } from "noname";

const EXT_IMG = "extension/烽火连天/image";

/** 检查相对资源路径在当前运行时是否已下载可用（绝不向未下载资源发 404 请求） */
export function isArtAvailable(relPath) {
	if (!relPath) return false;
	const rp = lib?.resourcePacks;
	if (!rp) return true; // full 构建本地全量存在
	if (rp.textMode) return false; // 轻量文字模式不加载任何位图
	try {
		if (rp.index && typeof rp.index.stat === "function") {
			return !!rp.index.stat(relPath);
		}
	} catch {
		return false;
	}
	return true;
}

/** 将相对路径解析为安全可访问 URL（未就绪时返回空串，调用方回退至内联 SVG / 渐变） */
export function resolveArtUrl(relPath) {
	if (!relPath || !isArtAvailable(relPath)) return "";
	try {
		const base = lib?.assetURL || "";
		return encodeURI(`${base}${relPath}`);
	} catch {
		return "";
	}
}

/** 按优先级返回第一个可用的资源 URL */
export function resolveFirstArtUrl(candidates = []) {
	for (const rel of candidates) {
		const url = resolveArtUrl(rel);
		if (url) return url;
	}
	return "";
}

/** 扩展原创核心背景与封面 */
export const SCENE_ART = {
	splash: `${EXT_IMG}/splash.jpg`,
	lobby: [`${EXT_IMG}/bg_lobby.jpg`, "image/background/zhanhuo_bg.jpg"],
	workshop: [`${EXT_IMG}/bg_workshop.jpg`, "image/background/wuming_bg.jpg"],
	snowStorm: [`${EXT_IMG}/bg_snow_storm.jpg`, "image/background/zhanyun_bg.jpg"],
	diffEasy: ["image/background/taoyuan_bg.jpg", "image/background/zhulin_bg.jpg"],
	diffNormal: ["image/background/zhanhuo_bg.jpg", `${EXT_IMG}/bg_lobby.jpg`],
	diffHard: [`${EXT_IMG}/bg_snow_storm.jpg`, "image/background/beipan_bg.jpg"],
};

/** 专属原创将灵立绘（覆盖原版缺图与共用头像将灵） */
export const SPIRIT_CUSTOM_ART = {
	wuliuqi: `${EXT_IMG}/spirit_wuliuqi.jpg`,
	wu_wuliuqi: `${EXT_IMG}/spirit_wuliuqi.jpg`,
	jidabao: `${EXT_IMG}/spirit_jidabao.jpg`,
	zhuzhuxia: `${EXT_IMG}/spirit_zhuzhuxia.jpg`,
	dc_zhuzhuxia: `${EXT_IMG}/spirit_zhuzhuxia.jpg`,
	chaorenqiang: `${EXT_IMG}/spirit_chaorenqiang.jpg`,
	guoxiaoye: `${EXT_IMG}/spirit_guoxiaoye.jpg`,
	sima_yiyi: `${EXT_IMG}/spirit_sima_yiyi.jpg`,
};

/** PVE 专属 NPC 原创牌局立绘（及未下载扩展美术包时的安全兜底） */
export const NPC_CUSTOM_ART = {
	fh_npc_smith: `${EXT_IMG}/npc_smith.jpg`,
	fh_npc_merchant: `${EXT_IMG}/npc_merchant.jpg`,
	fh_npc_shiba: `${EXT_IMG}/npc_shiba.jpg`,
	fh_npc_ding: `${EXT_IMG}/npc_ding.jpg`,
};

export const NPC_FALLBACK_CHAR = {
	fh_npc_smith: "image/character/puyuan.jpg",
	fh_npc_merchant: "image/character/mizhu.jpg",
	fh_npc_shiba: "image/character/zhangjiao.jpg",
	fh_npc_ding: "image/card/jiuzhouding.png",
	fh_npc_drum: "image/zhanfa/zf_wendingshiqi.png",
	fh_npc_maid: "image/character/fuhuanghou.jpg",
	fh_npc_guard: "image/character/shibing1.jpg",
	fh_npc_bride: "image/character/xiaoqiao.jpg",
	fh_npc_nvbing: "image/character/huangyueying.jpg",
	fh_npc_tengjia: "image/character/wutugu.jpg",
	fh_npc_assassin: "image/character/sunluban.jpg",
	fh_npc_qinglong: "image/zhanfa/zf_shenlongbaiwei.png",
	fh_npc_zhuque: "image/card/zhuque.png",
	fh_npc_dog: "image/card/yinglang.png",
	fh_npc_nianshou: "image/card/wuqinxi_hu.png",
};

/** 12 位 AI 副将立绘映射（复用本体武将立绘） */
export const DEPUTY_AVATAR_MAP = {
	fh_dep_baima: "gongsunzan",
	fh_dep_hubao: "caochun",
	fh_dep_langqi: "lvbu",
	fh_dep_xianzhen: "gaoshun",
	fh_dep_qingzhou: "caocao",
	fh_dep_wudang: "wangping",
	fh_dep_danyang: "ganning",
	fh_dep_yishi: "huatuo",
	fh_dep_junshi: "zhugeliang",
	fh_dep_xiandeng: "quyi",
	fh_dep_jieyi: "handang",
	fh_dep_tengjia: "wutugu",
};

/** 24 重境域氛围背景映射（全部复用本体 27 张古风背景 + 原创瀑雪狂风图） */
export const REALM_BG_MAP = {
	shuoke: "image/background/lanting_bg.jpg",
	luanwu: "image/background/zhanhuo_bg.jpg",
	diwang: "image/background/shengshi_bg.jpg",
	juanlv: "image/background/taoyuan_bg.jpg",
	renyi: "image/background/taoyuan_bg.jpg",
	xiyuan: "image/background/wangshi_bg.jpg",
	haoshou: "image/background/zhulin_bg.jpg",
	cimu: "image/background/xiaowu_bg.jpg",
	shenyi: "image/background/zhulin_bg.jpg",
	yinlv: "image/background/lanting_bg.jpg",
	zhulu_realm: "image/background/zhanyun_bg.jpg",
	huanghou: "image/background/lingju_bg.jpg",
	qiren: "image/background/heaven_bg.jpg",
	jingbing: "image/background/xiongxin_bg.jpg",
	cike: "image/background/beipan_bg.jpg",
	shangjiang: "image/background/sanying_bg.jpg",
	moke: "image/background/yinxiang_bg.jpg",
	qiangwang: `${EXT_IMG}/bg_snow_storm.jpg`,
	danqing: "image/background/ol_bg.jpg",
	canbao_realm: "image/background/beipan_bg.jpg",
	nanman_realm: "image/background/xinsha_bg.jpg",
	mouding: "image/background/wuming_bg.jpg",
	huangjin: "image/background/huangtian_bg.jpg",
	huanguan: "image/background/noname_bg.jpg",
};

/** 24 件将灵装备原画映射（精准对应弓/刀/袍/盔/符/书四档品质） */
export const EQUIP_ART_MAP = {
	// 武器 · 弓
	wp_bow_common: "image/card/qilin.png",
	wp_bow_rare: "image/zhanfa/zf_yuanjiji.png",
	wp_bow_epic: "image/card/liulongcanjia.png",
	wp_bow_legend: "image/mode/boss/card/jinwuluorigong.png",
	// 武器 · 刀
	wp_blade_common: "image/card/baipidao.png",
	wp_blade_rare: "image/card/liuyedao.png",
	wp_blade_epic: "image/card/qibaodao.png",
	wp_blade_legend: "image/mode/boss/card/guilongzhanyuedao.png",
	// 防具 · 袍
	ar_robe_common: "image/card/yexingyi.png",
	ar_robe_rare: "image/mode/boss/card/guofengyupao.png",
	ar_robe_epic: "image/card/cuilingyi_huashang.png",
	ar_robe_legend: "image/mode/boss/card/hongmianbaihuapao.png",
	// 防具 · 盔甲
	ar_helm_common: "image/card/tengjia.png",
	ar_helm_rare: "image/card/heiguangkai.png",
	ar_helm_epic: "image/card/baiyin.png",
	ar_helm_legend: "image/mode/boss/card/shufazijinguan.png",
	// 宝物 · 符
	tr_talisman_common: "image/card/chiling.png",
	tr_talisman_rare: "image/card/danqi_hufu.png",
	tr_talisman_epic: "image/card/gx_chongyingshenfu.png",
	tr_talisman_legend: "image/card/taigongyinfu.png",
	// 宝物 · 书
	tr_book_common: "image/card/zhaoshu.png",
	tr_book_rare: "image/card/chunqiubi.png",
	tr_book_epic: "image/card/sanlve.png",
	tr_book_legend: "image/mode/boss/card/shanrangzhaoshu.png",
};

/** 157 件道具逐件语义图标映射（复用 image/card、image/mode/boss/card 与 image/zhanfa） */
export const ITEM_ART_MAP = {
	// === 主动道具（22 件 · 灵兽/星宿） ===
	zhanxiang: "image/card/zhanxiang.png",
	banwenhu: "image/card/wuqinxi_hu.png",
	doumuxie: "image/zhanfa/zf_cangtaohu.png",
	jiaomujiao: "image/zhanfa/zf_shenlongbaiwei.png",
	kuimulang: "image/card/yinglang.png",
	lv: "image/card/yonglv.png",
	qingniu: "image/card/muniu.png",
	tiangou: "image/zhanfa/zf_shixue.png",
	tianlang: "image/zhanfa/zf_kuangbao.png",
	weiyueyan: "image/card/wuqinxi_he.png",
	xiaoxiongmao: "image/card/wuqinxi_xiong.png",
	shenshuiyuan: "image/card/wuqinxi_yuan.png",
	dujiaoshou: "image/mode/boss/card/qicaishenlu.png",
	fenghuang: "image/card/fengchu_card.png",
	jiuweihu: "image/mode/boss/card/yihuajiemu.png",
	kangjinlong: "image/card/feilongduofeng.png",
	lu: "image/card/wuqinxi_lu.png",
	qilin: "image/card/baiqilin.png",
	wolong: "image/card/wolong_card.png",
	xingrima: "image/card/jingfanma.png",
	yihuoshe: "image/mode/boss/card/lingsheji.png",
	yutu: "image/card/ol_cailian.png",

	// === 被动道具 · 传说（12 件） ===
	dabing: "image/zhanfa/zf_fengshounian.png",
	fengmingguan: "image/mode/boss/card/shufazijinguan.png",
	guanyu_lvmaozi: "image/zhanfa/zf_guangongren.png",
	jubaopen: "image/card/fugui.png",
	kongcheng_juechang: "image/mode/boss/card/chiyanzhenhunqin.png",
	lvshi_chunqiu: "image/card/chunqiubi.png",
	puyuan_jixieshou: "image/card/majun_gongqiao.png",
	qixingdeng: "image/card/qixingbaodao.png",
	sanguo_yanyi: "image/mode/boss/card/shanrangzhaoshu.png",
	xionghuo_item: "image/card/liehuo.png",
	zhanglu_budaofan: "image/card/gz_haolingtianxia.png",
	zhangqiying_falu: "image/card/gx_chongyingshenfu.png",

	// === 被动道具 · 稀有（27 件） ===
	adou_qiangbao: "image/card/yifu.png",
	caochong_shitouchuan: "image/card/mengchong.png",
	caochuan_item: "image/zhanfa/zf_caochuanjiejian.png",
	fuchen: "image/card/gx_taijifuchen.png",
	hudieyi: "image/card/jilinqianyi.png",
	huaman_gudao: "image/card/guding.png",
	huatuo_yaoxiang: "image/card/mb_qingnangshu.png",
	kongmingdeng: "image/card/dinglanyemingzhu.png",
	mengde_xinshu: "image/card/sanlve.png",
	qingshejian: "image/card/zhanshejian.png",
	sanniang_meirenjian: "image/mode/boss/card/longfenghemingjian.png",
	shenzhouyu_qin: "image/mode/boss/card/chiyanzhenhunqin.png",
	tiejili_guduo: "image/card/tiejili.png",
	xingdaorong_dafu: "image/card/xuanhuafu.png",
	xushao_mingdan: "image/card/zhaoshu.png",
	yajiaoqiang_item: "image/card/yajiaoqiang.png",
	zhangfei_bianzi: "image/card/sm_mabian.png",
	zhanggong_xin: "image/card/xinge.png",
	zhangxiu_pifeng: "image/mode/boss/card/juechenjinge.png",
	changbanpo_xunzhang: "image/zhanfa/zf_yongzhan.png",
	zhouyu_toukui: "image/card/minguangkai.png",
	zhuque_yushan_item: "image/card/zhuque.png",
	zhuge_liannu_item: "image/card/zhuge.png",
	zhurong_ling: "image/card/wuxinghelingshan.png",
	zhuilie_chui: "image/mode/boss/card/xingtianpojunfu.png",

	// === 被动道具 · 普通（58 件） ===
	baguazhen_item: "image/card/bagua.png",
	beimihu_mianju: "image/mode/boss/card/xuwangzhimian.png",
	bintie_dakandao: "image/card/bintieshuangji.png",
	caiwenji_changdi: "image/card/yinfengyi.png",
	caocao_xupao: "image/mode/boss/card/hongmianbaihuapao.png",
	caoli: "image/zhanfa/zf_wendinghouqin.png",
	chenlin_bi: "image/zhanfa/zf_bowen.png",
	chushibiao: "image/card/diqi.png",
	fanjiangzhangda_dao: "image/card/wy_xiaolicangdao.png",
	ganning_lingdang: "image/card/zc26_lingling.png",
	gongsunyuan_zhubao: "image/card/bachiqionggouyu.png",
	guansuo_meiguihua: "image/card/kaihua.png",
	hejin_tudao: "image/card/chadao.png",
	hucheer_mianzhao: "image/card/yexingyi.png",
	jiaoweiqin: "image/zhanfa/zf_jiyi.png",
	junlingzhuang: "image/card/chiling.png",
	leitong_dadun: "image/card/renwang.png",
	liubei_caoxie: "image/zhanfa/zf_haoshenfa.png",
	liubian_mianliu: "image/card/xietianzi.png",
	liuyan_zhaoling: "image/card/gz_guguoanbang.png",
	liuzan_kuoyinqi: "image/zhanfa/zf_wendingshiqi.png",
	longfengyin_feng: "image/card/huhaibi.png",
	longfengyin_long: "image/card/mb_chuanguoyuxi.png",
	luxun_huoba: "image/card/huoshaolianying.png",
	lvbu_zupu: "image/mode/boss/card/wushuangfangtianji.png",
	lvkai_sinan: "image/card/huntianyi.png",
	lvmeng_baiyi: "image/card/baiyidujiang.png",
	luopan: "image/mode/boss/card/qimenbagua.png",
	luoshenfu: "image/card/jinnao.png",
	maan: "image/card/chitu.png",
	makai: "image/card/dilu.png",
	mashu_baodian: "image/card/zhuahuang.png",
	mata_feiyan: "image/card/jueying.png",
	mangyachang_maozi: "image/card/qijia.png",
	menghuo_bingfashu: "image/card/nanman.png",
	mizhu_zhangben: "image/zhanfa/zf_tianjianghengcai.png",
	mingjiang_zhongjiejian: "image/zhanfa/zf_zhongjiji.png",
	muniuliuma_item: "image/zhanfa/zf_muniuliuma.png",
	puyuan_duanchui: "image/card/guanshi.png",
	shiji: "image/card/tianshu1.png",
	sunhao_yupao: "image/mode/boss/card/guofengyupao.png",
	weiwenzhugezhi_fan: "image/zhanfa/zf_dongfeng.png",
	wenyuan_zhitisan: "image/zhanfa/zf_shiqiboduo.png",
	wulan_changmao: "image/card/zhangba.png",
	wutugu_tengjia: "image/card/tengjia.png",
	xiahoudun_yanzhao: "image/zhanfa/zf_fanci.png",
	xiongqi_shouce: "image/card/zixin.png",
	xugong_hue: "image/card/nvzhuang.png",
	xuyou_chuanhuji: "image/card/tongque.png",
	xunyu_xianglu: "image/card/gx_lingbaoxianhu.png",
	yueying_miansha: "image/mode/boss/card/linglongshimandai.png",
	zhangjiao_tianshu: "image/card/taipingyaoshu.png",
	zhangma_zuoyeben: "image/zhanfa/zf_dushu.png",
	zhenji_hudiejie: "image/card/wy_meirenji.png",
	zhongyao_zitie: "image/zhanfa/zf_dushu2.png",
	zhoufei_konghou: "image/card/mb_jinshangtianhua.png",
	zhoutai_shabu: "image/card/guaguliaodu.png",
	zuoji_kabao: "image/card/hualiu.png",

	// === 消耗道具（40 件） ===
	shuzhong_ditu: "image/card/tianjitu.png",
	dengai_hongxin: "image/card/gz_aozhantao.png",
	fanyufeng_jiubei: "image/card/yingwubei.png",
	ganlu: "image/zhanfa/zf_jishiyu.png",
	gaochundu_hanshisan: "image/zhanfa/zf_cuixue.png",
	gaochundu_wushisan: "image/zhanfa/zf_tipo.png",
	hufu: "image/card/danqi_hufu.png",
	huarongdao: "image/card/zhulu_card.png",
	jinglian_jiudingdan: "image/card/jiuzhouding.png",
	jinglian_taiqingdan: "image/card/taoyuan.png",
	jinglian_yuyedan: "image/card/liuxiaxianniang.png",
	lisu_jinzhu: "image/card/hongyun.png",
	liuqi_tizi: "image/card/jintuiziru.png",
	longzhongdui: "image/zhanfa/zf_cedingtianxia.png",
	shangrenfu: "image/zhanfa/zf_zengshou.png",
	sunce_hongjin: "image/zhanfa/zf_hanzhan.png",
	tiancaidibao: "image/card/haoyun.png",
	tianshifu: "image/card/hhsg_tianshu.png",
	tiejiangfu: "image/zhanfa/zf_laoguzhuangbei.png",
	wangong_zhandao: "image/zhanfa/zf_banyun.png",
	yuxi: "image/card/yuxi.png",
	zhengzhaoling: "image/card/yuanjun.png",
	chunyuqiong_jiuhu: "image/card/jiu.png",
	duidi_jice: "image/zhanfa/zf_miaoji.png",
	gaoshun_mianju: "image/card/huxinjing.png",
	guanlu_luopan: "image/card/zhaogujing.png",
	guojia_zhikeyao: "image/zhanfa/zf_yaoli.png",
	jiashuxin: "image/card/jinhe.png",
	jianshe_zhandao: "image/card/luoyangchan.png",
	junzheng_kabao: "image/zhanfa/zf_tianjiangkapai.png",
	longban_sgs: "image/card/jingxiangshengshi.png",
	mafeisan: "image/card/jinchan.png",
	putong_hanshisan: "image/card/yidugongdu.png",
	putong_jiudingdan: "image/card/tao.png",
	putong_taiqingdan: "image/card/wangmei.png",
	putong_wushisan: "image/zhanfa/zf_hujia.png",
	putong_yaocai: "image/card/caomu.png",
	putong_yuyedan: "image/zhanfa/zf_hugujiu.png",
	qingmeijiu: "image/card/xionghuangjiu.png",
	shier_qice: "image/zhanfa/zf_jingyumoulve.png",
};

/** 道具类型回退 SVG 图标（用于文字模式或未下载图包时） */
export function getItemFallbackIcon(item) {
	if (!item) return "gem";
	if (item.type === "主动") return "spirit";
	if (item.type === "消耗") {
		if (/dan|san|yao|ganlu|mafeisan|jiu|hongxin|dibao/.test(item.id)) return "pill";
		if (/zhandao/.test(item.id)) return "roadblock";
		if (/fu|ling|yuxi|hufu/.test(item.id)) return "token";
		if (/kabao|sgs/.test(item.id)) return "cards";
		return "scroll";
	}
	if (/dao|jian|qiang|fu|chui|bianzi|liannu|guduo|mao|zhongjiejian/.test(item.id)) return "swords";
	if (/jia|pao|dun|toukui|guan|mianju|mianzhao|miansha|pifeng|hue|maozi|yanzhao/.test(item.id)) return "shield";
	if (/shu|chunqiu|yanyi|shiji|biao|zitie|bi|fu$|xin$|zuoyeben|shouce|baodian|zhangben|mingdan/.test(item.id)) return "book";
	if (/qin|changdi|konghou|juechang/.test(item.id)) return "sparkle";
	return "gem";
}

/** 获取道具图标 URL（自动校验是否已下载，绝不 404） */
export function getItemArtUrl(itemId) {
	const rel = ITEM_ART_MAP[itemId];
	return rel ? resolveArtUrl(rel) : "";
}

/** 获取将灵装备图标 URL */
export function getEquipArtUrl(templateId) {
	const rel = EQUIP_ART_MAP[templateId];
	return rel ? resolveArtUrl(rel) : "";
}

/** 获取境域氛围背景 URL */
export function getRealmBgUrl(realmId) {
	const rel = REALM_BG_MAP[realmId] || "image/background/zhanhuo_bg.jpg";
	if (rel.startsWith(EXT_IMG)) {
		return resolveFirstArtUrl([rel, "image/background/zhanyun_bg.jpg"]);
	}
	return resolveArtUrl(rel);
}

/** 卡牌文件名别名表（解决如大宛马 dayuan -> dawan.png） */
export const CARD_ART_ALIAS = {
	dayuan: "dawan",
};

/** 获取卡牌原画缩略图 URL */
export function getCardArtUrl(cardName) {
	if (!cardName) return "";
	const file = CARD_ART_ALIAS[cardName] || cardName;
	return resolveFirstArtUrl([`image/card/${file}.png`, `image/card/${file}.jpg`]);
}

/** 获取武将 / 将灵 / NPC / AI副将 统一头像 URL（优先专属原创立绘，自动零 404 回退） */
export function getPortraitArtUrl(id, { spiritId = null } = {}) {
	const candidates = [];
	if (spiritId && SPIRIT_CUSTOM_ART[spiritId]) {
		candidates.push(SPIRIT_CUSTOM_ART[spiritId]);
	}
	if (id && SPIRIT_CUSTOM_ART[id]) {
		candidates.push(SPIRIT_CUSTOM_ART[id]);
	}
	if (id && (NPC_CUSTOM_ART[id] || NPC_FALLBACK_CHAR[id])) {
		if (NPC_CUSTOM_ART[id]) candidates.push(NPC_CUSTOM_ART[id]);
		if (NPC_FALLBACK_CHAR[id]) candidates.push(NPC_FALLBACK_CHAR[id]);
		return resolveFirstArtUrl(candidates);
	}
	if (id && DEPUTY_AVATAR_MAP[id]) {
		candidates.push(`image/character/${DEPUTY_AVATAR_MAP[id]}.jpg`);
		return resolveFirstArtUrl(candidates);
	}
	if (id && id !== "wu_wuliuqi" && id !== "dc_zhuzhuxia" && !id.startsWith("fh_npc_")) {
		candidates.push(`image/character/${id}.jpg`);
	}
	return resolveFirstArtUrl(candidates);
}

/** 获取扩展自定义角色牌局 img 路径（用于 register.js） */
export function getCustomCharImg(charId) {
	if (NPC_CUSTOM_ART[charId]) {
		return isArtAvailable(NPC_CUSTOM_ART[charId]) ? NPC_CUSTOM_ART[charId] : NPC_FALLBACK_CHAR[charId] || "";
	}
	if (NPC_FALLBACK_CHAR[charId]) {
		return NPC_FALLBACK_CHAR[charId];
	}
	if (DEPUTY_AVATAR_MAP[charId]) {
		return `image/character/${DEPUTY_AVATAR_MAP[charId]}.jpg`;
	}
	return "";
}
