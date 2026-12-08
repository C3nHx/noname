const bundledExtensions = [
  { name: "十周年UI", runtime: "web" },
  { name: "全能搜索", runtime: "web" },
  { name: "斗转星移", runtime: "web" },
  { name: "千幻聆音", runtime: "web" },
  { name: "皮肤切换", runtime: "web", requires: ["千幻聆音"] },
  { name: "自用美化", runtime: "web" },
  { name: "懒人包", runtime: "web" },
  { name: "应用配置", runtime: "electron" },
  { name: "拖拽读取", runtime: "electron" },
  { name: "烽火连天", runtime: "web", textSafe: true }
];
const electronExtensions = new Set(bundledExtensions.filter((extension) => extension.runtime === "electron").map((extension) => extension.name));
const retiredExtensions = /* @__PURE__ */ new Set(["天庭", "奇妙工具"]);
function supportsExtension(name, hasElectron) {
  return !retiredExtensions.has(name) && (hasElectron || !electronExtensions.has(name));
}
function hasBundledResources(name, isReady) {
  const extension = bundledExtensions.find((extension2) => extension2.name === name);
  if (!extension || extension.textSafe) return true;
  return isReady(name) && (extension.requires ?? []).every((dependency) => hasBundledResources(dependency, isReady));
}
export {
  bundledExtensions,
  hasBundledResources,
  supportsExtension
};
