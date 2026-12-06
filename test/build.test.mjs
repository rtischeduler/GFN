import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { gunzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../build.mjs";

const html = build();
const grab = (re) => { const m = re.exec(html); assert.ok(m, "missing " + re); return m[1]; };
const gunz = (id) => gunzipSync(Buffer.from(grab(new RegExp('id="' + id + '">([A-Za-z0-9+/=]+)<')), "base64")).toString("utf8");
const css = () => [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("");

test("single file, nothing local", () => {
  assert.equal(/<script[^>]+\bsrc=["'](?!https:)/.test(html), false);
  assert.equal(/<link[^>]+href=["'](?!https:|data:)/.test(html), false);
});
test("DeepAI proxy in, parent net hub out", () => {
  assert.equal(html.includes("kstuff-net:"), false);
  assert.ok(html.includes("const NetProxy") && html.includes("Singuloxy@main"));
});
test("sign-in is required: no embed/parent-driven path, email card is the default", () => {
  assert.equal(html.includes('"gfn:launch"'), false);
  assert.equal(html.includes("xmasHat"), false);
  assert.ok(html.includes('else show("email-card")'));
});
test("catalog and stream client are gzipped and decode", () => {
  const c = JSON.parse(gunz("gfn-catalog"));
  assert.ok(c.games.length > 1000 && c.count === c.games.length);
  assert.ok(gunz("stream-b64").includes("export async function startStream"));
});
test("no animations or transitions", () => {
  const s = css();
  assert.equal(/@keyframes|animation\s*:|animation-|transition\s*:|transition-/.test(s), false);
});
test("rotate screen maps touches back into the rotated player", () => {
  assert.ok(css().includes("html.rot #player{"));
  assert.ok(html.includes('id="set-rot"') && html.includes('id = "prot"'));
  const line = grab(/const lp = ([^\n]+);\n/);
  const lp = new Function("rotOn", "innerWidth", "return " + line);
  const W = 400;
  for (const [x, y] of [[0, 0], [10, 300], [700, 55]]) {
    const screen = { x: W - y, y: x }; // where a local point lands after translateX(W) rotate(90deg)
    assert.deepEqual(lp(() => true, W)(screen.x, screen.y), { x, y });
  }
  assert.deepEqual(lp(() => false, W)(5, 7), { x: 5, y: 7 });
  assert.equal(/e\.clientX/.test(grab(/(\(\(\) => \{\n  const pv = \$\("pv"\)[\s\S]*?)const vpad/).replace("P = (e) => lp(e.clientX, e.clientY)", "")), false);
});
test("portrait pad layout is class-scoped", () => {
  assert.equal(html.includes("@media (orientation:portrait)"), false);
  assert.ok(css().includes("html.pp #pgpad .gp-dpad"));
});
test("page module is valid syntax", () => {
  const f = join(tmpdir(), "gfn-page.mjs");
  writeFileSync(f, [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].pop()[1]);
  execFileSync(process.execPath, ["--check", f]);
});

test("anti close guard is installed and re-armed", () => {
  assert.ok(html.indexOf("beforeunload") < html.indexOf("<style>"));
  assert.ok(html.includes("window.onbeforeunload=g") && html.includes("setInterval"));
  assert.equal(/(?<!__gfnLeave=1,)location\.reload\(\)/.test(html), false);
});

test("page script runs top to bottom without a TDZ/initialization error (stubbed DOM)", async () => {
  const vm = await import("node:vm");
  const js = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].pop()[1];
  const mk = () => new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : k === "length" ? 0 : mk()),
    apply: () => mk(), construct: () => mk(), set: () => true, has: () => true,
  });
  const stub = mk();
  const g = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === "window" || k === "self" || k === "globalThis" ? g : ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Promise", "Math", "JSON", "Object", "Array", "String", "Number", "Date", "Map", "Set", "Error", "RegExp", "Symbol", "Boolean", "Uint8Array", "parseInt", "parseFloat", "isNaN", "Infinity", "NaN", "undefined"].includes(k) ? globalThis[k] : stub), has: () => true, set: (t, k, v) => ((t[k] = v), true) });
  const ctx = vm.createContext(g);
  const errs = [];
  ctx.setInterval = () => 0; ctx.setTimeout = () => 0;
  await vm.runInContext("(async()=>{" + js + "\n})().catch(e=>{globalThis.__err=String(e&&e.message||e)})", ctx);
  await new Promise((r) => setImmediate(r));
  const e = g.__err; if (e) errs.push(e);
  assert.equal(errs.filter((m) => /before initialization|is not defined/.test(m)).length, 0, errs.join("; "));
});

test("player goes live without the embed flag, so the touch cursor and on-screen gamepad can appear", () => {
  assert.ok(html.includes('if (gen !== launchGen) return;\n    if (!t) { pl.classList.add("live")'));
  assert.equal(html.includes("if (!EMBED || gen !== launchGen)"), false);
  assert.ok(html.includes('id="pgpad"') && html.includes('id="ptcur"') && html.includes('id="ptm"') && html.includes('id="pgp"'));
  assert.ok(css().includes("#player:not(.live) #pgpad{display:none}"));
});

test("slow-device profile and no-video watchdog", () => {
  assert.ok(html.includes('lite: { name: "Lite", w: 1280, h: 720, fps: 30, kbps: 6000 }'));
  assert.ok(html.includes('qualityGet() === "auto" && lowEnd() ? "lite"'));
  assert.ok(html.includes("onNoVideo: () =>"));
  const s = gunz("stream-b64");
  assert.ok(s.includes("o.onNoVideo") && s.includes("noVid >= 10") && !s.includes("jbMs < 500"));
});

test("laggy-stream step-down (Tiny profile, onSlow)", () => {
  assert.ok(html.includes('tiny: { name: "Tiny", w: 854, h: 480, fps: 30, kbps: 3500 }'));
  assert.ok(html.includes("onSlow: () =>") && gunz("stream-b64").includes("o.onSlow"));
});

test("quick taps register: minimum hold, immediate pad flush", () => {
  assert.ok(html.includes("110 - (performance.now() - hold.t)"));
  assert.ok(gunz("stream-b64").includes("clamp16(st.ry) } : null; try { pollPads(); } catch {} }"));
});
test("debug log is hidden while the player is open", () => {
  // <details> precedes #player in the DOM, so a `#player~details` sibling selector can never match: hide via an <html> class instead
  assert.ok(html.indexOf("<details>") < html.indexOf('id="player"'));
  assert.equal(css().includes("#player:not([hidden])~details"), false);
  assert.ok(css().includes("html.ingame details{display:none!important}"));
  assert.ok(html.includes('rootEl.classList.toggle("ingame", !pl.hidden)') && html.includes('attributeFilter: ["hidden"]'));
});
test("on-screen controls size: settings slider scales the pad via --gpz, persisted, reset to 100%", () => {
  assert.ok(html.includes('id="set-gpz"') && html.includes('type="range" min="50" max="150" step="5"'));
  assert.ok(css().includes("transform:scale(var(--gpz,1))") && css().includes("calc(.9 * var(--gpz,1))"));
  assert.ok(html.includes('"gfn.gpz"') && html.includes('$("set-reset").addEventListener("click", () => setGpz(100, true))'));
  assert.ok(html.includes("const rad = s.offsetWidth / 2;\n      knob.style.transform")); // knob travel stays correct under scaling
  const fn = grab(/(function setGpz\(v, save\) \{[\s\S]*?\n\})\n\$\("set-gpz"\)/);
  const st = {}, el = { value: "", textContent: "" };
  const run = new Function("rootEl", "$", "GPZ_KEY", "localStorage", "let gpz = 100;\n" + fn + "\nreturn setGpz;")(
    { style: { setProperty: (k, v) => { st[k] = v; } } }, () => el, "k", { setItem: (k, v) => { st.saved = v; } });
  run("130", true); assert.deepEqual([st["--gpz"], el.textContent, st.saved], ["1.3", "130%", "130"]);
  run("10", false); assert.equal(st["--gpz"], "0.5");
  run("999", false); assert.equal(st["--gpz"], "1.5");
  run("junk", false); assert.equal(st["--gpz"], "1");
});
test("look lock: drag sends relative movement, hides the cursor, taps still click", () => {
  assert.ok(html.includes('id = "plook"') && html.includes('"gfn.look"'));
  assert.ok(html.includes("if (lookLock) relBy(dx * 1.6, dy * 1.6);"));
  assert.ok(html.includes("tcur.x < 0 || lookLock"));
});

test("dragging never homes the cursor (camera snap) and is not limited by the screen edge", () => {
  const cb = grab(/(function cursorBy\(dx, dy\) \{[\s\S]*?\n\})/);
  assert.equal(cb.includes("home()"), false);
  assert.ok(cb.includes("relBy(dx, dy);") && !cb.includes("nx - tcur.x"));
  const look = grab(/(if \(lookLock\) relBy[^\n]*)/);
  assert.equal(look.includes("home") || look.includes("cursorTo"), false);
});

test("pill bar hides on any touch outside it (capture phase, so pad controls count)", () => {
  assert.ok(html.includes('$("player").addEventListener("pointerdown", (e) => {\n  const bar = $("ptools");'));
  assert.ok(html.includes('bar.classList.add("idle");') && html.includes("}, true);"));
  assert.ok(html.indexOf("let barTimer") < html.indexOf('const bar = $("ptools");'));
});
