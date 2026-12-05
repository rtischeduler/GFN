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
applyRot();
`;
const ROT_CSS = "html.rot #player{inset:auto;top:0;left:0;width:var(--rh);height:var(--rw);transform-origin:0 0;transform:translateX(var(--rw)) rotate(90deg)}";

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
  html = swap(html, '<div class="srow"><label>Server', '<div class="sgrid"><label>Rotate screen<select id="set-rot"><option value="auto">Auto (rotate when portrait)</option><option value="on">Always rotate</option><option value="off">Off</option></select></label></div>\n<div class="srow"><label>Server', "settings markup");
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

  // 6. portrait-only pad layout follows the real (unrotated) portrait state
  html = html.replace(/@media \(orientation:portrait\)\{((?:[^{}]*\{[^{}]*\})+)\}/, (_, body) =>
    body.replace(/([^{}]+)\{([^{}]*)\}/g, (_m, sel, d) => sel.split(",").map((x) => "html.pp " + x.trim()).join(",") + "{" + d + "}"));

  // 7. no animations, lean CSS/JS
  html = html.replace(/<style>([\s\S]*?)<\/style>/g, (_, css) => "<style>" + cssPass(css) + "</style>");
  html = html.replace("</style>", ROT_CSS + "</style>");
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
