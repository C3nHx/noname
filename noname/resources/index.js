const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["../../_virtual/index2.js","../../_virtual/_commonjsHelpers.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/index.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/base64.js","../../_virtual/base64.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/object.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/support.js","../../_virtual/support.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/utils.js","../../_virtual/utils.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/compressions.js","../../_virtual/compressions.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/flate.js","../../_virtual/flate.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/index.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/utils/common.js","../../_virtual/common.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/deflate.js","../../_virtual/deflate.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/deflate.js","../../_virtual/deflate2.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/trees.js","../../_virtual/trees.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/adler32.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/crc32.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/messages.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/utils/strings.js","../../_virtual/strings.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/zstream.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/inflate.js","../../_virtual/inflate.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/inflate.js","../../_virtual/inflate2.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/inffast.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/inftrees.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/constants.js","../../node_modules/.pnpm/pako@1.0.11/node_modules/pako/lib/zlib/gzheader.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/nodeBuffer.js","../../_virtual/nodeBuffer.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/crc32.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/signature.js","../../_virtual/signature.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/defaults.js","../../_virtual/defaults.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/compressedObject.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/utf8.js","../../_virtual/utf8.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/stringWriter.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/uint8ArrayWriter.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/load.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/zipEntries.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/stringReader.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/dataReader.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/nodeBufferReader.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/uint8ArrayReader.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/arrayReader.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/zipEntry.js","../../node_modules/.pnpm/jszip@2.7.0/node_modules/jszip/lib/deprecatedPublicUtils.js","../../_virtual/deprecatedPublicUtils.js"])))=>i.map(i=>d[i]);
import { __vitePreload } from "../../_virtual/preload-helper.js";
import { RESOURCE_STATE, parseResourceManifest, createResourceIndex, resourceURL, RESOURCE_CACHE } from "./manifest.js";
import { desktopResourceStorage, nativeResourceStorage, browserResourceStorage, reconcileResourceState } from "./storage.js";
import { installResourcePack, downloadResourcePacks } from "./download.js";
import { createResourceDecryptor } from "./crypto.js";
import { hasBundledResources, bundledExtensions } from "../util/bundled-extensions.js";
import { recordClientError, exportClientDiagnostics } from "../util/client-diagnostics.js";
import { subscribeDiagnosticUpload } from "../util/client-diagnostics-upload.js";
async function resourceState() {
  const database = await new Promise((resolve, reject) => {
    const request = indexedDB.open(RESOURCE_STATE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("state");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const value = await new Promise((resolve, reject) => {
    const request = database.transaction("state").objectStore("state").get("resources");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const state = value && typeof value === "object" && value.files && typeof value.files === "object" ? { files: value.files, artwork: value.artwork === true, source: typeof value.source === "string" ? value.source : "" } : { files: {}, artwork: false, source: "" };
  return {
    state,
    save: () => new Promise((resolve, reject) => {
      const transaction = database.transaction("state", "readwrite");
      transaction.objectStore("state").put(state, "resources");
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    })
  };
}
async function prepareResourcePacks({ lib, game }) {
  if (document.documentElement.dataset.resourceProfile !== "lite") return null;
  const root = new URL("./", location.href).href;
  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = new URL("noname/resources/resource-packs.css", root).href;
  document.head.append(stylesheet);
  const response = await fetch(new URL("resource-manifest.json", root));
  if (!response.ok) throw new Error("轻量客户端缺少资源清单");
  const manifest = parseResourceManifest(await response.json());
  const { state, save } = await resourceState();
  const isDesktop = typeof window.require === "function";
  const isNative = !!window.Capacitor?.isNativePlatform?.() || !!window.webkit?.messageHandlers?.bridge;
  let storage;
  if (isDesktop) storage = desktopResourceStorage(window.nonameResourceRoot);
  else if (isNative) storage = nativeResourceStorage(game);
  else if ("caches" in window) {
    storage = await browserResourceStorage(root);
    if (await reconcileResourceState(manifest, state, storage)) await save();
  }
  const available = (file) => !!file && state.files[file.path] === file.sha256 && (!storage?.hasCached || storage.hasCached(file));
  const cards = manifest.packs.find((pack) => pack.id === "cards");
  let mode = state.artwork && cards?.files.every(available) ? "art" : "text";
  const index = createResourceIndex(manifest, available);
  const core = new Set(manifest.core);
  let decryptor;
  const manager = {
    manifest,
    state,
    index,
    root,
    get textMode() {
      return mode === "text";
    },
    allowsExtension(name) {
      return hasBundledResources(name, (extension) => {
        if (mode === "text") return false;
        const pack = manifest.packs.find((pack2) => pack2.id === `extension-${extension}`);
        return !pack || pack.files.every(available);
      });
    },
    isManaged(filename) {
      return core.has(filename) || index.files.has(filename) || index.stat(filename)?.type === "directory";
    },
    async read(filename) {
      const file = index.files.get(filename);
      if (file) {
        if (!available(file) || !storage) throw new Error(`资源尚未下载：${filename}`);
        return storage.read(file);
      }
      const response2 = await fetch(resourceURL(root, filename));
      if (!response2.ok) throw new Error(`文件读取失败：${filename}`);
      return new Uint8Array(await response2.arrayBuffer());
    },
    async download(id, options = {}) {
      if (!storage) throw new Error("此浏览器不支持持久资源缓存，请使用 HTTPS 或本地客户端");
      const pack = manifest.packs.find((pack2) => pack2.id === id);
      if (!pack) throw new Error("资源包不存在");
      const source = new URL(state.source || manifest.deliveryURL || manifest.baseURL, root);
      if (!["https:", "http:"].includes(source.protocol) || source.username || source.password) throw new Error("请填写有效的公开资源地址");
      await navigator.storage?.persist?.().catch(() => false);
      const decrypt = await (decryptor ??= (async () => {
        const response2 = await fetch(new URL("resource-key.json", root));
        if (!response2.ok) throw new Error("客户端缺少资源解密配置");
        return createResourceDecryptor(await response2.json(), manifest.encryption.keyId);
      })().catch((error) => {
        decryptor = void 0;
        throw error;
      }));
      const { default: JSZip } = await __vitePreload(async () => {
        const { default: JSZip2 } = await import("../../_virtual/index2.js").then((n) => n.i);
        return { default: JSZip2 };
      }, true ? __vite__mapDeps([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58]) : void 0, import.meta.url);
      await installResourcePack({ pack, storage, state, source: source.href, resolveURL: resourceURL, decrypt, unzip: (bytes) => new JSZip(bytes), persist: save, ...options });
      await save();
    },
    async attach() {
      if (storage && (isDesktop || isNative) && await reconcileResourceState(manifest, state, storage)) await save();
      mode = state.artwork && cards?.files.every(available) ? "art" : "text";
      document.documentElement.dataset.resourceMode = mode;
      if (isDesktop) attachDesktopFiles(game, manager);
      mountResourcePanel(manager, save, game);
    }
  };
  lib.resourcePacks = manager;
  document.documentElement.dataset.resourceMode = mode;
  if (!isNative && !isDesktop && "serviceWorker" in navigator && "caches" in window) {
    try {
      const cache = await caches.open(RESOURCE_CACHE);
      await cache.put(new URL("resource-manifest.json", root).href, new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/json" } }));
      const registration = await navigator.serviceWorker.register(new URL("resource-worker.js", root), { type: "module", scope: root, updateViaCache: "none" });
      if (!navigator.serviceWorker.controller || navigator.serviceWorker.controller.scriptURL !== new URL("resource-worker.js", root).href) {
        await new Promise((resolve) => {
          const done = () => {
            clearTimeout(timer);
            navigator.serviceWorker.removeEventListener("controllerchange", done);
            resolve();
          };
          const timer = setTimeout(done, 4e3);
          navigator.serviceWorker.addEventListener("controllerchange", done);
        });
      }
      registration.active?.postMessage({ type: "resource-manifest" });
      const shell = await caches.open(`noname-core-${manifest.buildId}`);
      await shell.put(new URL("resource-manifest.json", root).href, new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/json" } }));
      const html = await fetch(new URL("index.html", root));
      if (html.ok) await shell.put(new URL("index.html", root).href, html);
    } catch (error) {
      recordClientError({ kind: "resource", source: "worker-registration", error });
      console.warn("资源缓存未启用，继续文字模式", error);
    }
  }
  return manager;
}
function attachDesktopFiles(game, manager) {
  for (const name of ["readFile", "readFileAsText", "checkFile", "checkDir", "getFileList"]) {
    const original = game[name];
    game[name] = function(filename, success = () => {
    }, failure = console.error) {
      if (!manager.isManaged(filename)) return original.call(this, filename, success, failure);
      if (name === "getFileList") {
        const entries = manager.index.list(filename);
        const merge = (folders = [], files = []) => success([.../* @__PURE__ */ new Set([...folders, ...entries.filter((entry) => entry.type === "directory").map((entry) => entry.name)])], [.../* @__PURE__ */ new Set([...files, ...entries.filter((entry) => entry.type === "file").map((entry) => entry.name)])]);
        return original.call(this, filename, merge, () => merge());
      } else if (name === "checkDir") {
        const info = manager.index.stat(filename);
        if (info?.type === "directory") return success(1);
      } else if (manager.index.files.has(filename) && manager.index.stat(filename)?.type === "file") {
        if (name === "checkFile") return success(1);
        return manager.read(filename).then((bytes) => success(name === "readFileAsText" ? new TextDecoder().decode(bytes) : window.require("buffer").Buffer.from(bytes)), failure);
      }
      return original.call(this, filename, success, failure);
    };
  }
}
function mountResourcePanel(manager, save, game) {
  const button = document.createElement("button");
  button.id = "resource-packs-button";
  button.textContent = "资源";
  button.type = "button";
  const panel = document.createElement("section");
  panel.id = "resource-packs-panel";
  panel.hidden = true;
  panel.setAttribute("aria-label", "游戏资源");
  const heading = document.createElement("h2");
  heading.textContent = "游戏资源";
  const description = document.createElement("p");
  description.textContent = "文字模式可直接游玩。下载的资源保存在本机，下次启动继续使用。全部下载会复用已有内容，可随时暂停。";
  const close = document.createElement("button");
  close.textContent = "关闭";
  close.onclick = () => {
    panel.hidden = true;
  };
  const diagnostics = document.createElement("button");
  diagnostics.type = "button";
  diagnostics.textContent = "导出诊断记录";
  diagnostics.onclick = () => {
    void exportClientDiagnostics(game);
  };
  const uploadStatus = document.createElement("p");
  uploadStatus.id = "client-diagnostics-upload-status";
  const uploadDescription = (state) => {
    const phase = state.phase === "disabled" ? "仅保存在本机" : state.phase === "checking" ? "正在连接本站日志服务" : state.phase === "retry" ? "暂未上传，稍后重试" : state.phase === "sending" ? "正在上传到本站" : state.lastSuccess ? `已上传到本站，${state.pending}条待发送` : "自动上报至本站已开启";
    uploadStatus.textContent = `诊断记录：${phase}。当前会话：${state.session}`;
  };
  subscribeDiagnosticUpload(uploadDescription);
  const artwork = document.createElement("input");
  artwork.type = "checkbox";
  artwork.checked = manager.state.artwork;
  const label = document.createElement("label");
  label.append(artwork, " 使用已下载美术与界面扩展，下次启动生效");
  artwork.onchange = async () => {
    manager.state.artwork = artwork.checked;
    await save();
    status.textContent = "外观设置已保存，下次启动生效。";
  };
  const source = document.createElement("input");
  source.type = "url";
  source.value = manager.state.source || manager.manifest.deliveryURL || manager.manifest.baseURL;
  source.setAttribute("aria-label", "公开资源下载地址");
  source.onchange = async () => {
    manager.state.source = source.value.trim();
    await save();
  };
  const sourceLabel = document.createElement("label");
  sourceLabel.textContent = "资源下载地址";
  sourceLabel.append(source);
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const rows = document.createElement("div");
  let running;
  const order = ["cards", "portraits", "images", "fonts", "extension-十周年UI", "audio"];
  const packs = [...manager.manifest.packs].sort((a, b) => (order.includes(a.id) ? order.indexOf(a.id) : order.length) - (order.includes(b.id) ? order.indexOf(b.id) : order.length));
  const controls = /* @__PURE__ */ new Map();
  const downloadAll = document.createElement("button");
  downloadAll.id = "resource-packs-download-all";
  downloadAll.type = "button";
  const totalBytes = packs.reduce((sum, pack) => sum + pack.parts.reduce((bytes, part) => bytes + part.bytes, 0), 0);
  const totalSize = totalBytes >= 1073741824 ? `${(totalBytes / 1073741824).toFixed(2)} GiB` : `${(totalBytes / 1048576).toFixed(1)} MiB`;
  downloadAll.textContent = `全部下载（总计 ${totalSize}）`;
  const progressBar = document.createElement("progress");
  progressBar.id = "resource-packs-progress";
  progressBar.setAttribute("aria-label", "资源下载总进度");
  progressBar.hidden = true;
  const pause = document.createElement("button");
  pause.id = "resource-packs-pause";
  pause.type = "button";
  pause.textContent = "暂停下载";
  pause.disabled = true;
  pause.onclick = () => running?.abort();
  async function runDownloads(selected) {
    if (running) return;
    const controller = new AbortController();
    running = controller;
    downloadAll.disabled = true;
    source.disabled = true;
    pause.disabled = false;
    for (const { button: button2 } of controls.values()) button2.disabled = true;
    progressBar.max = selected.reduce((sum, pack) => sum + pack.files.length, 0) || 1;
    progressBar.value = 0;
    progressBar.hidden = false;
    status.textContent = "正在检查已保存的资源……";
    try {
      await downloadResourcePacks({
        packs: selected,
        download: (id, options) => manager.download(id, options),
        signal: controller.signal,
        onProgress: (progress) => {
          progressBar.value = progress.completed;
          status.textContent = `${selected.length > 1 ? `总进度 ${progress.packIndex}/${progress.packCount} 包，` : ""}${progress.pack.label}：${progress.completed}/${progress.total} 个文件${progress.partBytes ? `，当前分卷 ${Math.round(progress.received / progress.partBytes * 100)}%` : ""}`;
          if (progress.packCompleted === progress.pack.files.length) controls.get(progress.pack.id).update();
        }
      });
      const requires = selected.length === 1 ? bundledExtensions.find((extension) => selected[0].id === `extension-${extension.name}`)?.requires ?? [] : [];
      status.textContent = `${selected.length === packs.length ? "全部资源" : selected[0].label}已保存。${requires.length ? `此扩展还需${requires.join("、")}美术。` : ""}勾选美术选项后，重新启动即可使用。`;
    } catch (error) {
      recordClientError({ kind: "resource", source: "pack-download", error, url: source.value });
      status.textContent = controller.signal.aborted ? "下载已暂停，已保存的资源可继续复用。" : `下载未完成：${error.message}。已保存的资源会保留，可以重试或继续文字模式。`;
    } finally {
      running = null;
      downloadAll.disabled = false;
      source.disabled = false;
      pause.disabled = true;
      for (const { button: button2, update } of controls.values()) {
        button2.disabled = false;
        update();
      }
    }
  }
  downloadAll.onclick = () => runDownloads(packs);
  for (const pack of packs) {
    const row = document.createElement("div");
    row.className = "resource-pack-row";
    const text = document.createElement("span");
    const bytes = pack.parts.reduce((sum, part) => sum + part.bytes, 0);
    const requires = bundledExtensions.find((extension) => pack.id === `extension-${extension.name}`)?.requires ?? [];
    const done = () => pack.files.every((file) => manager.index.stat(file.path)?.type === "file");
    const update = () => {
      text.textContent = `${pack.label} · ${(bytes / 1048576).toFixed(1)} MiB${requires.length ? ` · 需${requires.join("、")}` : ""}${done() ? " · 已下载" : ""}`;
    };
    update();
    const download = document.createElement("button");
    download.type = "button";
    download.textContent = "下载 / 检查";
    download.onclick = () => runDownloads([pack]);
    controls.set(pack.id, { button: download, update });
    row.append(text, download);
    rows.append(row);
  }
  const actions = document.createElement("div");
  actions.className = "resource-pack-actions";
  actions.append(downloadAll, pause);
  panel.append(heading, description, label, actions, progressBar, status, rows, sourceLabel, uploadStatus, diagnostics, close);
  button.onclick = () => {
    panel.hidden = !panel.hidden;
  };
  document.body.append(button, panel);
}
export {
  prepareResourcePacks
};
