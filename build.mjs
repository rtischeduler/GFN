// Builds the single-file index.html: UI from src/template.html, proxy from src/{health,wisps,proxy}.mjs,
// stream client from src/stream.js and the GeForce NOW game list from src/catalog.json. Run: node build.mjs
import { readFileSync, writeFileSync } from "node:fs";

const rd = (f) => readFileSync(new URL("./src/" + f, import.meta.url), "utf8");

export function bundleProxy() {
  const code = ["health.mjs", "wisps.mjs", "proxy.mjs"].map(rd).join("\n")
    .replace(/^import .*$/gm, "")
    .replace(/^export (?=(async function|function|const|let|class)\b)/gm, "");
  return code;
}

const NET = (proxy) => `// Proxy: DeepAI's sandstone + wisp loader, bundled in place of the old parent net hub.
const NetProxy = (() => {
${proxy}
return { createProxy, pickWisp, markWispBad };
})();
const EMBEDDED_CATALOG = (() => { try { return JSON.parse(document.getElementById("gfn-catalog").textContent); } catch { return null; } })();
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

export function build() {
  let html = rd("template.html");
  const a = html.indexOf("// Isolated shell:");
  const endMark = "window.__rotateProxy = rotateProxy;";
  const b = html.indexOf(endMark);
  if (a < 0 || b < a) throw new Error("hub block markers not found in template");
  html = html.slice(0, a) + NET(bundleProxy()) + html.slice(b + endMark.length);

  const pubMark = "  if (!lib.pub) {\n    const r = await http(PUBLIC_LIST,";
  if (!html.includes(pubMark)) throw new Error("publicApps marker not found");
  html = html.replace(pubMark,
    "  if (!lib.pub && EMBEDDED_CATALOG && EMBEDDED_CATALOG.games) {\n" +
    "    lib.pub = EMBEDDED_CATALOG.games.map((g) => ({ id: g[0], title: g[1], img: g[4], store: g[2] }));\n" +
    '    log("[lib] bundled catalog", lib.pub.length);\n  }\n' + pubMark);

  html = html.replace('content="width=device-width,initial-scale=1"', 'content="width=device-width,initial-scale=1,viewport-fit=cover"').replace("<title>SingularityNOW</title>", "<title>GFN</title>");
  html = html.replace("Couldn’t reach the net hub: ", "Couldn’t reach the proxy: ")
            .replace("waiting for the parent net hub (proxy) to connect.", "waiting for the proxy to connect.");

  const b64 = Buffer.from(rd("stream.js"), "utf8").toString("base64");
  const cat = JSON.stringify(JSON.parse(rd("catalog.json"))).replace(/<\//g, "<\\/");
  const data =
    `<script type="text/plain" id="stream-b64">${b64}</script>\n` +
    `<script type="application/json" id="gfn-catalog">${cat}</script>\n` +
    `<script>try{var b=atob(document.getElementById("stream-b64").textContent),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);window.__NOW_STREAM_SRC=new TextDecoder().decode(u)}catch(e){}</script>\n`;
  const m = html.indexOf('<script type="module">');
  if (m < 0) throw new Error("module script not found");
  html = html.slice(0, m) + data + html.slice(m);
  return html;
}

if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  const out = build();
  writeFileSync(new URL("./index.html", import.meta.url), out);
  console.log("wrote index.html", out.length, "bytes");
}
