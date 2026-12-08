// 汇总注册模式专属技能、副将与特殊 NPC 武将以及完整中文翻译
import { lib } from "noname";
import { ALL_DEPUTIES } from "../data/deputy.js";
import { ITEMS } from "../data/items.js";
import { privatePileSkills, privatePileTranslate } from "./privatePile.js";
import { setSkills, setTranslate } from "./setSkills.js";
import { ITEM_SKILL_BINDINGS, itemSkills, itemTranslate } from "./itemSkills.js";
import { realmSkills, realmTranslate } from "./realmSkills.js";
import { spiritSkills, spiritTranslate } from "./spiritSkills.js";
import { npcSkills, npcTranslate } from "./npcSkills.js";
import { enemyAiSkills, enemyAiTranslate } from "./enemyAi.js";
import { getCustomCharImg } from "../ui/art.js";

/** 构建副将与 PVE 专属 NPC 武将定义（附带专属原创立绘 / 本体立绘路径） */
export function buildCustomCharacters() {
	const withImg = (id, def) => {
		const img = getCustomCharImg(id);
		return img ? { ...def, img } : def;
	};
	const pack = {
		fh_npc_shiba: withImg("fh_npc_shiba", { sex: "male", group: "qun", hp: 4, maxHp: 4, skills: ["fh_boss_shiba_sk"], isUnseen: true }),
		fh_npc_ding: withImg("fh_npc_ding", { sex: "none", group: "qun", hp: 6, maxHp: 6, skills: ["fh_boss_ding"], isUnseen: true }),
		fh_npc_drum: withImg("fh_npc_drum", { sex: "none", group: "qun", hp: 4, maxHp: 4, skills: ["fh_boss_drum"], isUnseen: true }),
		fh_npc_maid: withImg("fh_npc_maid", { sex: "female", group: "qun", hp: 3, maxHp: 3, skills: ["fh_boss_shibi"], isUnseen: true }),
		fh_npc_guard: withImg("fh_npc_guard", { sex: "male", group: "qun", hp: 4, maxHp: 4, skills: ["fh_boss_yulin"], isUnseen: true }),
		fh_npc_bride: withImg("fh_npc_bride", { sex: "female", group: "qun", hp: 3, maxHp: 3, skills: ["fh_boss_chuchu"], isUnseen: true }),
		fh_npc_nvbing: withImg("fh_npc_nvbing", { sex: "female", group: "qun", hp: 3, maxHp: 3, skills: ["fh_npc_nvbing_sk"], isUnseen: true }),
		fh_npc_tengjia: withImg("fh_npc_tengjia", { sex: "male", group: "qun", hp: 5, maxHp: 5, skills: ["fh_npc_tengjia_guard"], isUnseen: true }),
		fh_npc_assassin: withImg("fh_npc_assassin", { sex: "female", group: "qun", hp: 3, maxHp: 3, skills: ["fh_npc_assassin_sk"], isUnseen: true }),
		fh_npc_qinglong: withImg("fh_npc_qinglong", { sex: "none", group: "shen", hp: 5, maxHp: 5, skills: ["fh_npc_qinglong_sk"], isUnseen: true }),
		fh_npc_zhuque: withImg("fh_npc_zhuque", { sex: "none", group: "shen", hp: 4, maxHp: 4, skills: ["fh_npc_zhuque_sk"], isUnseen: true }),
		fh_npc_dog: withImg("fh_npc_dog", { sex: "none", group: "qun", hp: 3, maxHp: 3, skills: ["fh_npc_dog_sk"], isUnseen: true }),
		fh_npc_nianshou: withImg("fh_npc_nianshou", { sex: "none", group: "qun", hp: 5, maxHp: 5, skills: ["fh_npc_nianshou_sk"], isUnseen: true }),
		fh_npc_smith: withImg("fh_npc_smith", { sex: "male", group: "shu", hp: 6, maxHp: 6, skills: ["fh_npc_zhubing", "fh_npc_cuihuo", "fh_npc_zhenjia"], isUnseen: true }),
		// 卡牌商人与宝物商人在开战时按 npcType 分别挂载专属技能组与压箱底秘宝
		fh_npc_merchant: withImg("fh_npc_merchant", { sex: "male", group: "qun", hp: 6, maxHp: 6, skills: [], isUnseen: true }),
	};
	const trans = {
		fh_npc_shiba: "黄天尸魃",
		fh_npc_ding: "镇国宝鼎",
		fh_npc_drum: "战鼓",
		fh_npc_maid: "女侍从",
		fh_npc_guard: "羽林精兵",
		fh_npc_bride: "新娘子",
		fh_npc_nvbing: "凤瑶女兵",
		fh_npc_tengjia: "藤甲护卫",
		fh_npc_assassin: "女刺客",
		fh_npc_qinglong: "青龙",
		fh_npc_zhuque: "朱雀",
		fh_npc_dog: "猎犬",
		fh_npc_nianshou: "年兽",
		fh_npc_smith: "隐世铁匠",
		fh_npc_merchant: "黑市大商",
	};
	for (const dep of ALL_DEPUTIES) {
		pack[dep.id] = withImg(dep.id, {
			sex: dep.sex || "male",
			group: dep.group || "qun",
			hp: dep.hp,
			maxHp: dep.maxHp,
			skills: dep.skills.slice(),
			isUnseen: true,
		});
		trans[dep.id] = dep.name;
	}
	return { pack, trans };
}

/** 汇总所有技能与翻译（含从 157 件道具原文自动补全 _info） */
export function buildAllSkillsAndTranslate() {
	const skill = {
		...privatePileSkills,
		...setSkills,
		...itemSkills,
		...realmSkills,
		...spiritSkills,
		...npcSkills,
		...enemyAiSkills,
	};
	const translate = {
		...privatePileTranslate,
		...setTranslate,
		...itemTranslate,
		...realmTranslate,
		...spiritTranslate,
		...npcTranslate,
		...enemyAiTranslate,
	};
	for (const sk of Object.values(skill)) {
		// 补齐限定技标准引擎元数据，确保动态注入路径也能正确显示标记与置灰状态
		if (sk?.limited) {
			sk.mark ??= true;
			sk.intro ??= {};
			sk.intro.content ??= "limited";
			sk.skillAnimation ??= true;
			sk.init ??= (player, skillId) => {
				player.storage[skillId] = false;
			};
		}
	}
	for (const item of ITEMS) {
		const bind = ITEM_SKILL_BINDINGS[item.id];
		if (bind?.custom && !translate[`${bind.custom}_info`]) {
			translate[`${bind.custom}_info`] = `【${item.name}】${item.effect}`;
		}
	}
	return { skill, translate };
}

/** 将自定义武将与技能注入 lib（仅在进入 fenghuo 模式时调用，不污染其他模式） */
export function registerFenghuoRuntime() {
	const { pack, trans } = buildCustomCharacters();
	for (const [id, info] of Object.entries(pack)) {
		lib.character[id] = info;
	}
	for (const [k, v] of Object.entries(trans)) {
		lib.translate[k] = v;
	}
	const { skill, translate } = buildAllSkillsAndTranslate();
	for (const [id, sk] of Object.entries(skill)) {
		if (!lib.skill[id]) lib.skill[id] = sk;
	}
	for (const [k, v] of Object.entries(translate)) {
		if (!lib.translate[k]) lib.translate[k] = v;
	}
}
