import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../build.mjs";

const html = build();
const between = (re) => { const m = re.exec(html); assert.ok(m, "missing " + re); return m[1]; };

test("single file: no local script/link references", () => {
  assert.equal(/<script[^>]+\bsrc=["'](?!https:)/.test(html), false);
  assert.equal(/<link[^>]+href=["'](?!https:|data:)/.test(html), false);
});
test("old parent net hub is gone, DeepAI proxy is in", () => {
  assert.equal(html.includes("kstuff-net:"), false);
  assert.ok(html.includes("const NetProxy"));
  assert.ok(html.includes("Singuloxy@main"));
});
test("embedded catalog parses", () => {
  const c = JSON.parse(between(/<script type="application\/json" id="gfn-catalog">([\s\S]*?)<\/script>/));
  assert.ok(c.games.length > 1000);
  assert.equal(c.count, c.games.length);
});
test("embedded stream client decodes", () => {
  const s = Buffer.from(between(/id="stream-b64">([A-Za-z0-9+/=]+)</), "base64").toString("utf8");
  assert.ok(s.includes("export async function startStream"));
});
test("page module script is valid syntax", () => {
  const m = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].pop();
  const f = join(tmpdir(), "gfn-page.mjs");
  writeFileSync(f, m[1]);
  execFileSync(process.execPath, ["--check", f]);
});
