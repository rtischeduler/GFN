// Builds the single-file index.html. Run: node build.mjs
// UI: src/template.html + src/stream.js (from lotsacookie/singularity Assets/apps/now)
// Proxy: src/{health,wisps,proxy}.mjs (from rtischeduler/DeepAI)  Catalog: src/catalog.json (gzipped, loaded only when needed)
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const rd = (f) => readFileSync(new URL("./src/" + f, import.meta.url), "utf8");
const must = (html, s, what) => { if (!html.includes(s)) throw new Error("marker not found: " + what); return html; };
const swap = (html, a, b, what) => must(html, a, what).replace(a, () => b);
const gz64 = (s) => gzipSync(Buffer.from(s, "utf8"), { level: 9 }).toString("base64");

export function bundleProxy() {
  return ["health.mjs", "wisps.mjs", "proxy.mjs"].map(rd).join("\n")
    .replace(/^import .*$/gm, "")
    .replace(/^export (?=(async function|function|const|let|class)\b)/gm, "");
}

const NET = (proxy) => `const NetProxy = (() => {
${proxy}
return { createProxy, pickWisp, markWispBad };
})();
let catP = null;
const loadCatalog = () => (catP ||= window.__gunz("gfn-catalog").then((s) => JSON.parse(s)).catch((e) => { catP = null; throw e; }));
let pst = null, prdy = null, prot = null;
const hubObj = {
  getProxy: ({ log = () => {}, say = () => {} } = {}) => (prdy ||= (async () => {
    const p = await NetProxy.createProxy({ log, say });
    pst = { hub: hubObj, wisp: p.wisp, lastRotate: 0, viaParent: false, sandstone: p.sandstone, libcurl: p.sandstone.libcurl };
    return pst;
  })().catch((e) => { prdy = null; throw e; })),
  fetch: (u, i) => hubObj.getProxy().then((s) => s.libcurl.fetch(u, i)),
  ready: () => hubObj.getProxy().then((s) => s.wisp),
  wisp: () => (pst ? pst.wisp : ""),
  sandstone: async () => (await hubObj.getProxy()).sandstone,
  rotateProxy: async (log = () => {}, say = () => {}, { minGapMs = 0 } = {}) => {
    if (!pst) return hubObj.getProxy({ log, say });
    if (prot) return prot;
    if (minGapMs && Date.now() - pst.lastRotate < minGapMs) return pst;
    pst.lastRotate = Date.now();
    prot = (async () => {
      log("[proxy] switching wisp");
      NetProxy.markWispBad(pst.wisp);
      pst.wisp = String(await NetProxy.pickWisp(pst.sandstone.network, say));
      return pst;
    })().finally(() => { prot = null; });
    return prot;
  },
  proxyState: () => pst,
};
const findHub = () => hubObj;
const hubOf = async () => hubObj;
let proxyStarted = false;
async function getProxy(o = {}) {
  if (!proxyStarted) { proxyStarted = true; stepText("Connecting to the proxy…"); }
  return hubObj.getProxy(o);
}
const rotateProxy = async (log, say, o) => hubObj.rotateProxy(log, say, o);
window.__getProxy = getProxy;
window.__rotateProxy = rotateProxy;`;

// Rotate screen: for devices locked to portrait, #player is turned 90deg and every touch is mapped back into its own coordinates.
const ROT_JS = `const ROT_KEY = "gfn.rot";
let rotMode = (() => { try { const v = localStorage.getItem(ROT_KEY); if (v === "on" || v === "off" || v === "auto") return v; } catch {} return IS_MOBILE ? "auto" : "off"; })();
const rootEl = document.documentElement;
const rotOn = () => rootEl.classList.contains("rot");
const lp = (cx, cy) => (rotOn() ? { x: cy, y: innerWidth - cx } : { x: cx, y: cy });
function applyRot() {
  const w = innerWidth, h = innerHeight, on = rotMode === "on" || (rotMode === "auto" && h > w);
  rootEl.style.setProperty("--rw", w + "px"); rootEl.style.setProperty("--rh", h + "px");
  rootEl.classList.toggle("rot", on); rootEl.classList.toggle("pp", !on && h > w);
  if (tcur.x >= 0) paintCursor(true);
}
function setRot(v) {
  rotMode = v; try { localStorage.setItem(ROT_KEY, v); } catch {}
  $("set-rot").value = v; applyRot();
}
addEventListener("resize", applyRot); addEventListener("orientationchange", applyRot);
$("set-rot").addEventListener("change", () => setRot($("set-rot").value));
{
  const b = document.createElement("button");
  b.className = "sf-btn"; b.id = "prot"; b.type = "button"; b.title = "Rotate screen"; b.setAttribute("aria-label", "Rotate screen");
  b.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/></svg>';
  b.style.display = IS_MOBILE ? "" : "none";
  $("ptm").after(b);
  b.addEventListener("click", () => setRot(rotOn() ? "off" : "on"));
}
{ // debug log is hidden whenever the player is open (a sibling selector cannot reach it: <details> comes before #player)
  const pl = $("player"), sync = () => rootEl.classList.toggle("ingame", !pl.hidden);
  new MutationObserver(sync).observe(pl, { attributes: true, attributeFilter: ["hidden"] }); sync();
}
const GPZ_KEY = "gfn.gpz";
let gpz = (() => { try { const v = Number(localStorage.getItem(GPZ_KEY)); if (v >= 50 && v <= 150) return v; } catch {} return 100; })();
function setGpz(v, save) {
  gpz = Math.max(50, Math.min(150, Math.round(Number(v) / 5) * 5 || 100));
  rootEl.style.setProperty("--gpz", String(gpz / 100));
  $("set-gpz").value = String(gpz); $("set-gpz-v").textContent = gpz + "%";
  if (save) { try { localStorage.setItem(GPZ_KEY, String(gpz)); } catch {} }
}
$("set-gpz").addEventListener("input", () => setGpz($("set-gpz").value, true));
$("set-reset").addEventListener("click", () => setGpz(100, true));
$("set-gpz").closest("label").style.display = IS_MOBILE ? "" : "none";
setGpz(gpz, false);
// the pill bar hides the moment anything else is touched (pad controls, keyboard, stream); capture phase because the pad stops propagation
$("player").addEventListener("pointerdown", (e) => {
  const bar = $("ptools");
  if (bar.contains(e.target) || $("phandle").contains(e.target)) return;
  clearTimeout(barTimer); bar.classList.add("idle");
  if (bar.contains(document.activeElement)) document.activeElement.blur();
}, true);
const relRem = { x: 0, y: 0 };
function relBy(dx, dy) { // unbounded relative mouse movement: never clamped to the screen, never homes the cursor
  const a = nowIn(); if (!a) return;
  const sx = dx + relRem.x, sy = dy + relRem.y, ix = Math.round(sx), iy = Math.round(sy);
  relRem.x = sx - ix; relRem.y = sy - iy;
  if (ix || iy) a.move(ix, iy, 24);
}
let lookLock = false; try { lookLock = localStorage.getItem("gfn.look") === "1"; } catch {}
{
  const b = document.createElement("button");
  b.className = "sf-btn"; b.id = "plook"; b.type = "button"; b.title = "Look lock: drag on the stream to look around"; b.setAttribute("aria-label", "Look lock");
  b.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg><span class="sf-label">Look</span>';
  b.style.display = IS_MOBILE ? "" : "none";
  const paint = () => { b.classList.toggle("on", lookLock); b.setAttribute("aria-pressed", lookLock ? "true" : "false"); if (lookLock) $("ptcur").hidden = true; else if (tcur.x >= 0) paintCursor(true); };
  $("prot").after(b);
  b.addEventListener("click", () => {
    lookLock = !lookLock; try { localStorage.setItem("gfn.look", lookLock ? "1" : "0"); } catch {}
    paint(); toolMsg(lookLock ? "Look lock on: drag to look, tap to click" : "Look lock off: cursor modes");
  });
  paint();
}
applyRot();
`;
const GP_CSS = "html #pgpad .gp-sh,html #pgpad .gp-stick,html #pgpad .gp-abxy,html #pgpad .gp-dpad{transform:scale(var(--gpz,1))}html #pgpad .gp-ls,html #pgpad .gp-dpad{transform-origin:left bottom}html #pgpad .gp-sh.gp-l{transform-origin:top left}html #pgpad .gp-sh.gp-r{transform-origin:top right}html #pgpad .gp-rs,html #pgpad .gp-abxy{transform-origin:right bottom}html #pgpad .gp-mid,html #pgpad .gp-thumbs{transform:translateX(-50%) scale(var(--gpz,1));transform-origin:center bottom}@media (max-height:420px){html #pgpad .gp-dpad{transform:scale(calc(.9 * var(--gpz,1)))}}#settings input[type=range]{padding:0;border:0;background:transparent;accent-color:var(--green,#76b900)}";
const ROT_CSS = "html.ingame details{display:none!important}html.rot #player{inset:auto;top:0;left:0;width:var(--rh);height:var(--rw);transform-origin:0 0;transform:translateX(var(--rw)) rotate(90deg)}";

function cssPass(css) {
  for (let i; (i = css.indexOf("@keyframes")) >= 0;) { // drop keyframes blocks
    let d = 0, j = css.indexOf("{", i);
    for (; j < css.length; j++) { if (css[j] === "{") d++; else if (css[j] === "}" && --d === 0) break; }
    css = css.slice(0, i) + css.slice(j + 1);
  }
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(?<![\w-])(?:-webkit-)?(?:animation|transition|will-change|scroll-behavior)(?:-[a-z-]+)?\s*:[^;}]*;?/g, "")
    .replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ").replace(/\s*([{};])\s*/g, "$1");
}

export function build() {
  let html = rd("template.html");

  // 1. proxy: DeepAI's instead of the parent net hub
  const a = html.indexOf("// Isolated shell:"), endMark = "window.__rotateProxy = rotateProxy;", b = html.indexOf(endMark);
  if (a < 0 || b < a) throw new Error("hub block markers not found");
  html = html.slice(0, a) + NET(bundleProxy()) + html.slice(b + endMark.length);

  // 2. bundled catalog: only after sign-in, only when the account list fails
  html = swap(html, "  if (!lib.pub) {\n    const r = await http(PUBLIC_LIST,",
    "  if (!lib.pub) {\n    try {\n      const c = await loadCatalog();\n      lib.pub = c.games.map((g) => ({ id: g[0], title: g[1], img: g[4], store: g[2] }));\n      log(\"[lib] bundled catalog\", lib.pub.length);\n    } catch (e) { log(\"[lib] bundled catalog unavailable\", (e && e.message) || e); }\n  }\n  if (!lib.pub) {\n    const r = await http(PUBLIC_LIST,", "publicApps");
  html = swap(html, "Showing the public GeForce NOW catalog", "Account list unavailable: showing the bundled GeForce NOW catalog", "catalog note");

  // 3. stream client comes from the embedded gzip
  const s0 = html.indexOf("    if (window.__NOW_STREAM_SRC) tries.push("), s1Mark = 'old copy)");', s1 = html.indexOf(s1Mark);
  if (s0 < 0 || s1 < s0) throw new Error("stream loader markers not found");
  html = html.slice(0, s0) + '    tries.push(async () => runModule(URL.createObjectURL(new Blob([await window.__gunz("stream-b64")], { type: "text/javascript" }))));' + html.slice(s1 + s1Mark.length);

  // 4. standalone only: no embedding code, sign-in is always required
  html = swap(html, "const EMBED = !!window.__NOW_EMBED;", "const EMBED = false;", "EMBED");
  const e0 = html.indexOf('\nif (EMBED) {\n  document.body.classList.add("embed");'), eMark = "} else {\n  const existing = loadStore();", e1 = html.indexOf(eMark);
  if (e0 < 0 || e1 < e0) throw new Error("embed block markers not found");
  html = html.slice(0, e0) + "\n{\n  const existing = loadStore();" + html.slice(e1 + eMark.length);
  // the player only goes "live" (touch cursor, on-screen gamepad, input) when the stream status clears; that was gated on EMBED
  html = swap(html, 'if (!EMBED || gen !== launchGen) return;\n    if (!t) { pl.classList.add("live")', 'if (gen !== launchGen) return;\n    if (!t) { pl.classList.add("live")', "live gate");
  html = html.replace("Couldn’t reach the net hub: ", "Couldn’t reach the proxy: ").replace("waiting for the parent net hub (proxy) to connect.", "waiting for the proxy to connect.");

  // 4b. slow devices: "Lite" profile (720p/30fps/6 Mbps) is the Auto choice on weak mobiles, and a no-video watchdog drops to it and retries once
  html = swap(html, 'const QUALITY_ORDER = ["auto", "medium", "low", "fastest"];', 'const QUALITY_ORDER = ["auto", "tiny", "lite", "medium", "low", "fastest"];\nconst lowEnd = () => IS_MOBILE && ((navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4);', "QUALITY_ORDER");
  html = swap(html, 'fastest: { name: "Fastest"', 'tiny: { name: "Tiny", w: 854, h: 480, fps: 30, kbps: 3500 }, lite: { name: "Lite", w: 1280, h: 720, fps: 30, kbps: 6000 }, fastest: { name: "Fastest"', "QUALITY lite");
  html = swap(html, "const qp = QUALITY[qualityGet()];", 'const qp = QUALITY[qualityGet() === "auto" && lowEnd() ? "lite" : qualityGet()];', "qp");
  html = swap(html, "      inputOpen,\n      headers: () => gfnHeaders(token),", `      inputOpen,
      onNoVideo: () => {
        if (gen !== launchGen) return;
        if (g.__lite || qualityGet() === "lite" || qp === QUALITY.lite) { st("No video is decoding on this device. Try Settings: lower resolution/FPS or another codec."); return; }
        try { localStorage.setItem(QUALITY_KEY, "lite"); } catch {}
        paintQuality();
        st("Video isn’t decoding on this device. Retrying at 720p 30fps…");
        setTimeout(() => { if (gen === launchGen) closePlayer().then(() => launch({ ...g, __lite: 1 })); }, 1500);
      },
      onSlow: () => {
        if (gen !== launchGen) return;
        const next = qp === QUALITY.tiny ? null : qp === QUALITY.lite ? "tiny" : "lite", n = (g.__n || 0) + 1;
        if (!next || n > 2) { st("Still laggy at the lightest settings. This device may be too slow for GeForce NOW."); setTimeout(() => { if (gen === launchGen && $("pstatus").textContent.startsWith("Still laggy")) st(""); }, 5000); return; }
        try { localStorage.setItem(QUALITY_KEY, next); } catch {}
        paintQuality();
        st("Too laggy for this device. Retrying at " + QUALITY[next].name + " (" + QUALITY[next].h + "p " + QUALITY[next].fps + "fps)…");
        setTimeout(() => { if (gen === launchGen) closePlayer().then(() => launch({ ...g, __n: n, __lite: 1 })); }, 1500);
      },
      headers: () => gfnHeaders(token),`, "onNoVideo");

  // 5. rotate screen
  html = swap(html, '<div class="srow"><label>Server', '<div class="sgrid"><label>Rotate screen<select id="set-rot"><option value="auto">Auto (rotate when portrait)</option><option value="on">Always rotate</option><option value="off">Off</option></select></label><label>On-screen controls size <span id="set-gpz-v">100%</span><input id="set-gpz" type="range" min="50" max="150" step="5" value="100"></label></div>\n<div class="srow"><label>Server', "settings markup");
  html = swap(html, "function openSettings() {\n  const c = loadSettings();", "function openSettings() {\n  const c = loadSettings(); $(\"set-rot\").value = rotMode;", "openSettings");
  html = swap(html, "function vidBox() {", ROT_JS + "function vidBox() {", "vidBox anchor"); // after tcur/IS_MOBILE/nowIn exist
  html = swap(html, 'const v = $("pv"), r = v.getBoundingClientRect(), api = nowIn();', 'const v = $("pv"), r = rotOn() ? { left: 0, top: 0, width: v.clientWidth, height: v.clientHeight } : v.getBoundingClientRect(), api = nowIn();', "vidBox");
  html = swap(html, 'pr = $("player").getBoundingClientRect();', 'pr = rotOn() ? { left: 0, top: 0 } : $("player").getBoundingClientRect();', "paintCursor");
  const t0 = html.indexOf('(() => {\n  const pv = $("pv"), pts = new Map();'), t1 = html.indexOf("const vpad =");
  if (t0 < 0 || t1 < t0) throw new Error("touch block markers not found");
  const touch = html.slice(t0, t1).replace(/e\.clientX/g, "P(e).x").replace(/e\.clientY/g, "P(e).y")
    .replace("const pv = $(\"pv\"), pts = new Map();", "const pv = $(\"pv\"), pts = new Map(), P = (e) => lp(e.clientX, e.clientY);");
  html = html.slice(0, t0) + touch + html.slice(t1);
  html = swap(html, "let dx = (e.clientX - (r.left + rad)) / (rad * 0.8), dy = (e.clientY - (r.top + rad)) / (rad * 0.8);",
    "const c = lp(r.left + rad, r.top + rad), q = lp(e.clientX, e.clientY); let dx = (q.x - c.x) / (rad * 0.8), dy = (q.y - c.y) / (rad * 0.8);", "stick");
  html = swap(html, "if (parentRotated()) {", "if (parentRotated() || rotOn()) {", "fullscreen rot");
  html = swap(html, 'try { if (typeof window.__coiCall === "function") window.__coiCall("toggle-fullscreen", {}, 3000).catch(() => {}); } catch {}', "document.documentElement.requestFullscreen().catch(() => {});", "fullscreen call");

  // 5b. look lock: drag = relative mouse movement (fake pointer lock), no cursor; quick taps on the pad always register
  html = swap(html, "if (!g.moved && dist < 10) return;", "if (!g.moved && dist < (lookLock ? 2 : 10)) return;", "look deadzone");
  html = swap(html, 'if (touchMode === "tap") { cursorTo(g.sx, g.sy); const a = nowIn(); if (a) { a.button(true, 1); g.held = true; } }', 'if (!lookLock && touchMode === "tap") { cursorTo(g.sx, g.sy); const a = nowIn(); if (a) { a.button(true, 1); g.held = true; } }', "look drag start");
  html = swap(html, 'if (touchMode === "pad") cursorBy(dx * 1.6, dy * 1.6); else cursorBy(dx, dy);', 'if (lookLock) relBy(dx * 1.6, dy * 1.6); else if (touchMode === "pad") cursorBy(dx * 1.6, dy * 1.6); else cursorBy(dx, dy);', "look move");
  html = swap(html, 'if (touchMode === "tap") cursorTo(g.sx, g.sy); else paintCursor(true);\n        clickBtn(1);', 'if (!lookLock) { if (touchMode === "tap") cursorTo(g.sx, g.sy); else paintCursor(true); }\n        clickBtn(1);', "look tap");
  html = swap(html, 'if (touchMode === "tap") cursorTo(g.sx, g.sy);\n        clickBtn(3);', 'if (!lookLock && touchMode === "tap") cursorTo(g.sx, g.sy);\n        clickBtn(3);', "look long press");
  html = swap(html, "if (tcur.x < 0) { el.hidden = true; return; }", "if (tcur.x < 0 || lookLock) { el.hidden = true; return; }", "look cursor");
  html = swap(html, "const k = b.dataset.b, held = new Set();", "const k = b.dataset.b, held = new Set(), hold = { t: 0 };", "pad hold state");
  html = swap(html, "held.add(e.pointerId); set(true);", "held.add(e.pointerId); hold.t = performance.now(); set(true);", "pad press");
  html = swap(html, "const rel = (e) => { if (!held.delete(e.pointerId)) return; e.preventDefault(); if (!held.size) set(false); };", "const rel = (e) => { if (!held.delete(e.pointerId)) return; e.preventDefault(); if (held.size) return; const w = 110 - (performance.now() - hold.t); if (w > 0) setTimeout(() => { if (!held.size) set(false); }, w); else set(false); };", "pad release");

  // 5c. the pad is scaled with transforms: pointer maths stays on the visual rect, the knob offset uses the local radius
  html = swap(html, "const r = s.getBoundingClientRect(), rad = r.width / 2;\n      knob.style.transform", "const rad = s.offsetWidth / 2;\n      knob.style.transform", "knob local radius");

  // 5d. dragging must not snap the camera or hit a wall: no home() on the first trackpad drag, and the full delta is sent even when the virtual cursor is clamped
  html = swap(html, "if (tcur.x < 0) { api.home(); api.move(vw / 2, vh / 2); tcur.x = vw / 2; tcur.y = vh / 2; }", "if (tcur.x < 0) { tcur.x = vw / 2; tcur.y = vh / 2; }", "no home on drag");
  html = swap(html, "api.move(nx - tcur.x, ny - tcur.y, 24);", "relBy(dx, dy);", "unbounded drag");

  // 6. portrait-only pad layout follows the real (unrotated) portrait state
  html = html.replace(/@media \(orientation:portrait\)\{((?:[^{}]*\{[^{}]*\})+)\}/, (_, body) =>
    body.replace(/([^{}]+)\{([^{}]*)\}/g, (_m, sel, d) => sel.split(",").map((x) => "html.pp " + x.trim()).join(",") + "{" + d + "}"));

  // 7. no animations, lean CSS/JS
  html = html.replace(/<style>([\s\S]*?)<\/style>/g, (_, css) => "<style>" + cssPass(css) + "</style>");
  html = html.replace("</style>", ROT_CSS + GP_CSS + "</style>");
  html = html.replace(/<script type="module">([\s\S]*?)<\/script>/, (_, js) => '<script type="module">' + js.replace(/^[ \t]*\/\/.*\n/gm, "").replace(/\n{2,}/g, "\n") + "</script>");
  html = html.replace('content="width=device-width,initial-scale=1"', 'content="width=device-width,initial-scale=1,viewport-fit=cover"').replace("<title>SingularityNOW</title>", "<title>GFN</title>");

  // 7b. anti close: prompt before the tab/window is closed or navigated away (same guard as singularity); deliberate reloads skip it
  html = html.replace(/\blocation\.reload\(\)/g, "(window.__gfnLeave=1,location.reload())");
  html = swap(html, "<head>", '<head>\n<script>(function(){var g=function(e){if(window.__gfnLeave)return;e.preventDefault();e.returnValue="";return ""};window.addEventListener("beforeunload",g);window.onbeforeunload=g;setInterval(function(){if(window.onbeforeunload!==g)window.onbeforeunload=g},300)})()</script>', "head");

  // 8. data: gzipped stream client and catalog, decoded on demand
  const data =
    `<script type="text/plain" id="stream-b64">${gz64(rd("stream.js"))}</script>\n` +
    `<script type="text/plain" id="gfn-catalog">${gz64(JSON.stringify(JSON.parse(rd("catalog.json"))))}</script>\n` +
    '<script>window.__gunz=async function(id){var b=atob(document.getElementById(id).textContent),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text()}</script>\n';
  const m = html.indexOf('<script type="module">');
  if (m < 0) throw new Error("module script not found");
  return html.slice(0, m) + data + html.slice(m);
}

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  const out = build();
  writeFileSync(new URL("./index.html", import.meta.url), out);
  console.log("wrote index.html", out.length, "bytes");
}
