// 统一暗金国风内联 SVG 矢量图标库（替代系统 Emoji，兼顾完整图包与轻量文字模式，零 404 且高分屏锐利）

const SVG_PATHS = {
	// === 地图节点图标 ===
	flame: `<path d="M12 2.2c.4 3.4-2 5.4-2 8.1 0 1.4 1 2.4 2.2 2.4 1.5 0 2.3-1.4 2.1-3.2 2.3 1.7 3.7 4.2 3.7 6.8A6 6 0 0 1 6 16.3c0-4.2 3.1-7.4 6-14.1Z" fill="currentColor" opacity=".24"/><path d="M12 2.2c.4 3.4-2 5.4-2 8.1 0 1.4 1 2.4 2.2 2.4 1.5 0 2.3-1.4 2.1-3.2 2.3 1.7 3.7 4.2 3.7 6.8A6 6 0 0 1 6 16.3c0-4.2 3.1-7.4 6-14.1Z" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"/>`,
	flag: `<path d="M6 3v18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M6 4.5h11.5l-2.4 4.2 2.4 4.3H6z" fill="currentColor" opacity=".28" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="6" cy="3" r="1.2" fill="currentColor"/>`,
	fog: `<path d="M5.5 16.5h13a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 9.1 7.6 3.8 3.8 0 0 0 5.5 16.5Z" fill="currentColor" opacity=".2" stroke="currentColor" stroke-width="1.45" stroke-linejoin="round"/><path d="M8.5 13.2c1.2-.9 2.5-.9 3.7 0s2.5.9 3.7 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity=".65"/>`,
	mountain: `<path d="M2.5 19.5 9.2 7l4.1 6.8 2.4-3.6 5.8 9.3z" fill="currentColor" opacity=".25" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="m7.2 10.8 2 1.5 1.8-1.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>`,
	roadblock: `<path d="M4 19 8.5 5M12 19V4.5M20 19 15.5 5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M3 10.5h18M4 15.2h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M6.2 10.5l2.5 4.7M11.2 10.5l2.5 4.7M16.2 10.5l2.2 4.7" stroke="currentColor" stroke-width="1.2" opacity=".65"/>`,
	swords: `<path d="m5 19 11-11 3-3-1 4-10 10" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/><path d="m19 19-11-11-3-3 1 4 10 10" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/><path d="m7 14 3 3M17 14l-3 3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
	elite: `<path d="M12 2.5 14.2 8l5.3 1-3.8 4 .9 5.5L12 16l-4.6 2.5.9-5.5-3.8-4 5.3-1Z" fill="currentColor" opacity=".26" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 7v9M9 11.5h6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
	boss: `<path d="M3.5 17.5 5 8.5l4.2 3.8L12 5.5l2.8 6.8L19 8.5l1.5 9z" fill="currentColor" opacity=".32" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"/><path d="M4 20h16" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="4.2" r="1.3" fill="currentColor"/><circle cx="4.8" cy="7.4" r="1.1" fill="currentColor"/><circle cx="19.2" cy="7.4" r="1.1" fill="currentColor"/>`,
	anvil: `<path d="M3 10h14.5c1.8 0 3.2-1 3.5-2.5H16V6H7v2.5H3Z" fill="currentColor" opacity=".28" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"/><path d="M8.5 10 7.2 16H16l-1.3-6M5 19h13.5l-1-3H6Z" fill="currentColor" opacity=".22" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"/><path d="M12 2.5v2M15.2 3.4l-1.2 1.2M8.8 3.4l1.2 1.2" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>`,
	cards: `<rect x="4" y="5" width="10.5" height="14.5" rx="1.8" transform="rotate(-8 9.2 12.2)" fill="currentColor" opacity=".18" stroke="currentColor" stroke-width="1.5"/><rect x="9.5" y="4.5" width="10.5" height="14.5" rx="1.8" transform="rotate(6 14.8 11.8)" fill="currentColor" opacity=".28" stroke="currentColor" stroke-width="1.55"/><path d="M14.8 9.2 16.5 12l-1.7 2.8L13.1 12Z" fill="currentColor"/>`,
	vase: `<path d="M8.5 3.5h7l-1 3c2.8 1.5 4.2 4.3 3.7 7.6-.4 2.7-2 4.8-3.7 6.4h-5c-1.7-1.6-3.3-3.7-3.7-6.4-.5-3.3.9-6.1 3.7-7.6Z" fill="currentColor" opacity=".25" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7.5 12.5h9M9 15.8h6" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" opacity=".75"/>`,
	scroll: `<path d="M6.5 5.5h11a2 2 0 0 1 0 4H16v9a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2Z" fill="currentColor" opacity=".22" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 10.5h5M8 13.8h5M8 17h3.5" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/>`,
	gem: `<path d="M6.5 4.5h11L21 9.5l-9 11-9-11Z" fill="currentColor" opacity=".28" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M3 9.5h18M9 4.5l-1 5 4 11 4-11-1-5" stroke="currentColor" stroke-width="1.25" opacity=".75"/>`,
	event: `<circle cx="12" cy="12" r="8.8" fill="currentColor" opacity=".2" stroke="currentColor" stroke-width="1.6"/><path d="M9.6 9.4a2.6 2.6 0 1 1 3.9 2.2c-.9.5-1.5 1.1-1.5 2.1v.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.15" fill="currentColor"/>`,
	chest: `<rect x="3.5" y="7.5" width="17" height="12" rx="2" fill="currentColor" opacity=".25" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 11.8h17M5 7.5 6.8 4.8h10.4L19 7.5" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"/><rect x="10.2" y="10.1" width="3.6" height="3.8" rx=".8" fill="currentColor"/>`,
	portal: `<path d="M5 20V10a7 7 0 0 1 14 0v10" fill="currentColor" opacity=".2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M8.5 20v-9.5a3.5 3.5 0 0 1 7 0V20M3.5 20h17" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
	check: `<circle cx="12" cy="12" r="7.5" fill="currentColor" opacity=".16" stroke="currentColor" stroke-width="1.4"/><path d="m8.8 12.2 2.2 2.2 4.3-4.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`,

	// === 顶栏、功能与养成资源图标 ===
	heart: `<path d="M12 20s-7.5-4.8-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.2 12 20 12 20Z" fill="currentColor" opacity=".32" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"/>`,
	ingot: `<path d="M3.2 13.5c2.2 1.2 5.4 1.7 8.8 1.7s6.6-.5 8.8-1.7L19 18.2c-1.8.8-4.4 1.3-7 1.3s-5.2-.5-7-1.3Z" fill="currentColor" opacity=".3" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7.5 13.8c0-2.8 2-4.8 4.5-4.8s4.5 2 4.5 4.8" fill="currentColor" opacity=".35" stroke="currentColor" stroke-width="1.6"/><path d="M5.5 14c-1.3-1-2-2.2-2-3.5M18.5 14c1.3-1 2-2.2 2-3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
	bag: `<path d="M7.5 8.5h9l2.4 9.5a2.2 2.2 0 0 1-2.1 2.7H7.2a2.2 2.2 0 0 1-2.1-2.7Z" fill="currentColor" opacity=".26" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.5 8.5 8 4.5h8l-1.5 4M8.5 12h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`,
	sparkle: `<path d="M12 2.5 14.3 9.7 21.5 12l-7.2 2.3L12 21.5l-2.3-7.2L2.5 12l7.2-2.3Z" fill="currentColor" opacity=".32" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"/>`,
	shield: `<path d="M12 2.8 19.5 6v6.2c0 4.5-3.2 7.8-7.5 9.2-4.3-1.4-7.5-4.7-7.5-9.2V6Z" fill="currentColor" opacity=".26" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"/><path d="M12 7v9.5M8.5 10.5h7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".75"/>`,
	book: `<path d="M4.5 5.2A2.2 2.2 0 0 1 6.7 3H19.5v16H6.7a2.2 2.2 0 0 0-2.2 2Z" fill="currentColor" opacity=".22" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M4.5 18.8V5.2M9 7.5h6.5M9 11h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
	spirit: `<path d="M12 3c4 2.2 6.5 5.6 6.5 9.5a6.5 6.5 0 0 1-13 0C5.5 8.6 8 5.2 12 3Z" fill="currentColor" opacity=".24" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12.5" r="2.7" fill="currentColor" opacity=".55"/><path d="M4 7.5c2 0 3.2 1.2 4 2.8M20 7.5c-2 0-3.2 1.2-4 2.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`,
	token: `<rect x="6" y="3" width="12" height="18" rx="3" fill="currentColor" opacity=".28" stroke="currentColor" stroke-width="1.65"/><circle cx="12" cy="11.5" r="3.4" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="11.5" r="1.2" fill="currentColor"/><path d="M9.5 6h5M9.5 17.5h5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>`,
	bow: `<path d="M6.5 4.5c7.5 1.5 11.5 6 13 13" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M6.5 4.5 19.5 17.5" stroke="currentColor" stroke-width="1.2" opacity=".7"/><path d="M4.5 19.5 18 6M14.5 5.5l4 .2-.2 4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
	pill: `<ellipse cx="12" cy="12" rx="7.2" ry="7.2" fill="currentColor" opacity=".26" stroke="currentColor" stroke-width="1.6"/><path d="M7.5 12c1.5-2 3-2 4.5 0s3 2 4.5 0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="9.5" cy="9" r="1" fill="currentColor"/>`,
	ore: `<path d="M4.5 15.5 8 7.5l5.5-2.5L19.5 11l-2 7.5H7Z" fill="currentColor" opacity=".28" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="m8 7.5 5 5.5 6.5-2M13 13l-1 5.5" stroke="currentColor" stroke-width="1.25" opacity=".7"/>`,
	silk: `<path d="M5 7c3-2.5 5.5 2.5 8.5 0S18 4.5 19.5 7v10c-1.5-2.5-3 2.5-6 0s-5.5 2.5-8.5 0Z" fill="currentColor" opacity=".26" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M5 12c3-2.5 5.5 2.5 8.5 0s4.5-2.5 6 0" stroke="currentColor" stroke-width="1.3" opacity=".7"/>`,
	jade: `<circle cx="12" cy="12" r="7.8" fill="currentColor" opacity=".28" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M12 4.2v5.1M12 14.7v5.1" stroke="currentColor" stroke-width="1.15" opacity=".55"/>`,
	radar: `<polygon points="12,3 20,9 17,19 7,19 4,9" fill="currentColor" opacity=".2" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><polygon points="12,6.5 16.8,10.2 15,16 9,16 7.2,10.2" fill="currentColor" opacity=".32" stroke="currentColor" stroke-width="1.2"/>`,
	balance: `<path d="M12 4v16M7 20h10M5 8h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M5 8 2.8 13.5h4.4ZM19 8l-2.2 5.5h4.4Z" fill="currentColor" opacity=".28" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/>`,
	trophy: `<path d="M7 4.5h10v4.8a5 5 0 0 1-10 0Z" fill="currentColor" opacity=".3" stroke="currentColor" stroke-width="1.6"/><path d="M7 6H4.2a2.5 2.5 0 0 0 2.8 3.8M17 6h2.8A2.5 2.5 0 0 1 17 9.8M12 14.3V18.5M8.5 19.5h7" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/>`,
	lightning: `<path d="M13.2 2.5 5.5 13h5.5l-.8 8.5L18.5 11H13Z" fill="currentColor" opacity=".32" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`,
	soul: `<path d="M12 3.2c3.8 1.5 6.8 5.2 6.8 9.2 0 4-3 6.8-6.8 8.4-3.8-1.6-6.8-4.4-6.8-8.4 0-4 3-7.7 6.8-9.2Z" fill="currentColor" opacity=".25" stroke="currentColor" stroke-width="1.6"/><path d="M12 7.5 15 12l-3 4.5L9 12Z" fill="currentColor" opacity=".7"/>`,
};

export const ICON_KEYS = Object.keys(SVG_PATHS);

/** 生成内联 SVG 字符串 */
export function svgIconHtml(name, { size = 15, color = "", cls = "" } = {}) {
	const body = SVG_PATHS[name] || SVG_PATHS.sparkle;
	const style = color ? ` style="width:${size}px;height:${size}px;color:${color}"` : ` style="width:${size}px;height:${size}px"`;
	return `<svg class="fh-svg-icon${cls ? ` ${cls}` : ""}" viewBox="0 0 24 24" fill="none" aria-hidden="true"${style}>${body}</svg>`;
}

/** 创建可复用的内联 SVG DOM 节点 */
export function createIcon(name, { size = 15, color = "", cls = "" } = {}) {
	const span = document.createElement("span");
	span.className = `fh-ico-wrap${cls ? ` ${cls}` : ""}`;
	span.innerHTML = svgIconHtml(name, { size, color });
	return span;
}

/** 构建“图标 + 文字”轻量内联元素数组，便于直接放入按钮或徽章 */
export function iconText(name, text, opts = {}) {
	const wrap = document.createElement("span");
	wrap.className = "fh-ico-text";
	wrap.appendChild(createIcon(name, opts));
	const label = document.createElement("span");
	label.textContent = String(text);
	wrap.appendChild(label);
	return wrap;
}
