
const PROD_HOST = "https://prod.cloudmatchbeta.nvidiagrid.net";
let goodTier = 0, extendedDone = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));

function putTs(dv, off, tsMs) {
  const us = Math.floor(tsMs * 1000);
  dv.setUint32(off, Math.floor(us / 4294967296), false);
  dv.setUint32(off + 4, us >>> 0, false);
}
export function encKey(down, vk, mods, scan, tsMs) {
  const dv = new DataView(new ArrayBuffer(18));
  dv.setUint32(0, down ? 3 : 4, true);
  dv.setUint16(4, vk, false);
  dv.setUint16(6, mods, false);
  dv.setUint16(8, scan, false);
  putTs(dv, 10, tsMs);
  return dv.buffer;
}
export function encMouseMove(dx, dy, tsMs) {
  const dv = new DataView(new ArrayBuffer(22));
  dv.setUint32(0, 7, true);
  dv.setInt16(4, dx, false);
  dv.setInt16(6, dy, false);
  dv.setUint16(8, 0, false);
  dv.setUint32(10, 0);
  putTs(dv, 14, tsMs);
  return dv.buffer;
}
export function encMouseButton(down, btn, tsMs) {
  const dv = new DataView(new ArrayBuffer(18));
  dv.setUint32(0, down ? 8 : 9, true);
  dv.setUint8(4, btn);
  dv.setUint8(5, 0);
  dv.setUint32(6, 0);
  putTs(dv, 10, tsMs);
  return dv.buffer;
}
export function encWheel(delta, tsMs) {
  const dv = new DataView(new ArrayBuffer(22));
  dv.setUint32(0, 10, true);
  dv.setUint16(4, 0, false);
  dv.setInt16(6, Math.max(-32768, Math.min(32767, -delta)), false);
  dv.setUint16(8, 0, false);
  dv.setUint32(10, 0);
  putTs(dv, 14, tsMs);
  return dv.buffer;
}
export function encGamepad(slot, bitmap, buttons, lt, rt, lx, ly, rx, ry, tsMs) {
  const dv = new DataView(new ArrayBuffer(38));
  dv.setUint32(0, 12, true);
  dv.setUint16(4, 26, true);
  dv.setUint16(6, slot, true);
  dv.setUint16(8, bitmap, true);
  dv.setUint16(10, 20, true);
  dv.setUint16(12, buttons, true);
  dv.setUint16(14, ((rt & 255) << 8) | (lt & 255), true);
  dv.setInt16(16, lx, true);
  dv.setInt16(18, ly, true);
  dv.setInt16(20, rx, true);
  dv.setInt16(22, ry, true);
  dv.setUint16(24, 0, true);
  dv.setUint16(26, 85, true);
  dv.setUint16(28, 0, true);
  const us = Math.floor(tsMs * 1000);
  dv.setUint32(30, us >>> 0, true);
  dv.setUint32(34, Math.floor(us / 4294967296), true);
  return dv.buffer;
}
const PAD_BTN = [0x1000, 0x2000, 0x4000, 0x8000, 0x100, 0x200, 0, 0, 0x20, 0x10, 0x40, 0x80, 0x1, 0x2, 0x4, 0x8, 0x400];
export function padState(gp, dead = 0.12) {
  let b = 0;
  for (let i = 0; i < PAD_BTN.length; i++) if (PAD_BTN[i] && gp.buttons[i] && gp.buttons[i].pressed) b |= PAD_BTN[i];
  const trig = (i) => { const x = gp.buttons[i]; const v = x ? (x.value > 0 ? x.value : x.pressed ? 1 : 0) : 0; return Math.max(0, Math.min(255, Math.round(v * 255))); };
  const ax = (i, inv) => {
    let v = gp.axes[i] || 0;
    if (Math.abs(v) < dead) return 0;
    v = Math.sign(v) * (Math.abs(v) - dead) / (1 - dead);
    return Math.max(-32768, Math.min(32767, Math.round((inv ? -v : v) * 32767)));
  };
  return { buttons: b, lt: trig(6), rt: trig(7), lx: ax(0, false), ly: ax(1, true), rx: ax(2, false), ry: ax(3, true) };
}
export function wrapV3(payload, tsMs) {
  const p = new Uint8Array(payload), out = new Uint8Array(10 + p.length), dv = new DataView(out.buffer);
  out[0] = 0x23;
  putTs(dv, 1, tsMs);
  out[9] = 0x22;
  out.set(p, 10);
  return out.buffer;
}

// Browsers cannot send WebRTC UDP through a wisp/HTTP proxy, so when UDP is blocked the media has to ride a TURN relay over TCP/TLS (port 443 style) instead.
export function tcpOnly(cfg) {
  const out = [];
  for (const sv of cfg.iceServers) {
    const list = [].concat(sv.urls || []);
    const keep = [];
    for (const u of list) {
      if (/^stuns?:/i.test(u)) continue;
      if (/^turns:/i.test(u)) keep.push(u);
      else if (/^turn:/i.test(u)) keep.push(/transport=/i.test(u) ? (/transport=tcp/i.test(u) ? u : null) : u + (u.includes("?") ? "&" : "?") + "transport=tcp");
    }
    const k = keep.filter(Boolean);
    if (k.length) out.push({ ...sv, urls: k });
  }
  return { ...cfg, iceServers: out, iceTransportPolicy: "relay" };
}
export async function udpWorks(stunUrl, ms) {
  let pc;
  try {
    pc = new RTCPeerConnection({ iceServers: [{ urls: stunUrl }] });
    pc.createDataChannel("p");
    const found = new Promise((res) => { pc.onicecandidate = (e) => { if (e.candidate && /typ srflx/.test(e.candidate.candidate)) res(true); }; });
    await pc.setLocalDescription(await pc.createOffer());
    return await Promise.race([found, new Promise((r) => setTimeout(() => r(false), ms || 3000))]);
  } catch { return false; } finally { try { pc && pc.close(); } catch {} }
}

export function parseTurn(info, policy) {
  const iceServers = [];
  for (const part of String(info || "").split("|")) {
    const [urls, username, credential] = part.split(",").map((x) => x && x.trim());
    if (urls && username && credential) iceServers.push({ urls, username, credential });
  }
  return { iceServers, iceTransportPolicy: parseInt(policy) === 1 ? "relay" : "all" };
}
const attr = (sdp, k) => { const m = sdp.match(new RegExp("^a=" + k.replace(/\./g, "\\.") + ":(.*)$", "m")); return m ? m[1].trim() : ""; };
export function buildNvstSdp(serverNvst, answerSdp, o) {
  const text = (serverNvst || "").replace(/\r?\n/g, "\r\n");
  const cut = text.indexOf("\r\nm=");
  let head = cut < 0 ? text : text.slice(0, cut + 2);
  let rest = cut < 0 ? "" : text.slice(cut + 2);
  const set = (k, v) => {
    const re = new RegExp("^a=" + k.replace(/\./g, "\\.") + ":.*$", "m");
    if (re.test(rest)) { rest = rest.replace(re, "a=" + k + ":" + v); return true; }
    return false;
  };
  set("video.clientViewportWd", o.width);
  set("video.clientViewportHt", o.height);
  set("video.maxFPS", o.fps);
  if (o.maxKbps > 0) {
    set("vqos.bw.maximumBitrateKbps", o.maxKbps);
    set("video.initialBitrateKbps", Math.round(o.maxKbps * 0.6));
    set("video.initialPeakBitrateKbps", o.maxKbps);
    const mn = rest.match(/^a=vqos\.bw\.minimumBitrateKbps:(\d+)/m);
    if (mn && Number(mn[1]) > o.maxKbps) set("vqos.bw.minimumBitrateKbps", Math.round(o.maxKbps / 2));
  }
  const setHead = (k, v) => {
    const re = new RegExp("^a=" + k.replace(/\./g, "\\.") + ":.*\\r\\n", "m");
    head = head.replace(re, "");
    head += "a=" + k + ":" + v + "\r\n";
  };
  setHead("general.clientSupportsIntraRefresh", "1");
  setHead("general.clientCapture", "0");
  setHead("general.icePassword", attr(answerSdp, "ice-pwd"));
  setHead("general.iceUserNameFragment", attr(answerSdp, "ice-ufrag"));
  const fp = attr(answerSdp, "fingerprint");
  setHead("general.dtlsFingerprint", fp.includes(" ") ? fp.split(" ")[1] : fp);
  return head + rest;
}

export function planSessions(list, appId) {
  const alive = (list || []).filter((x) => x && x.sessionId && x.status !== 6 && x.status !== 7);
  const idOf = (x) => String(x.appId != null ? x.appId : x.sessionRequestData && x.sessionRequestData.appId);
  const same = alive.find((x) => idOf(x) === String(appId)) || null;
  return { same, others: alive.filter((x) => x !== same) };
}

export function orderCodecs(codecs, name) {
  const n = String(name || "auto").toLowerCase();
  if (n === "auto") return codecs;
  const want = "video/" + n;
  const first = codecs.filter((c) => String(c.mimeType).toLowerCase() === want);
  return first.length ? first.concat(codecs.filter((c) => !first.includes(c))) : codecs;
}
export function videoStatsDelta(prev, cur) {
  if (!prev || !cur) return null;
  const dt = (cur.t - prev.t) / 1000;
  if (!(dt > 0)) return null;
  const fr = cur.framesDecoded - prev.framesDecoded;
  const jb = cur.jbEmitted - prev.jbEmitted;
  return {
    fps: Math.round(fr / dt),
    decodeMs: fr > 0 ? Math.round(((cur.totalDecodeTime - prev.totalDecodeTime) / fr) * 1000) : 0,
    jitterBufMs: jb > 0 ? Math.round(((cur.jbDelay - prev.jbDelay) / jb) * 1000) : 0,
    lost: cur.packetsLost - prev.packetsLost,
    dropped: cur.framesDropped - prev.framesDropped,
    nack: cur.nackCount - prev.nackCount,
  };
}

export async function startStream(o) {
  const { appId, vpcId, headers, http, getLibcurl, log, status, video, deviceId } = o;
  const width = o.width || 1920, height = o.height || 1080, fps = o.fps || 60;
  let stopped = false, ready = false, ws = null, pc = null, sessionId = null, base = null, stage = "starting";
  const cleanups = [];
  const micApi = { setMic: async () => { throw new Error("Microphone isn’t ready yet"); }, micOn: () => false, hasMic: () => false };

  const hdr = (extra) => ({ ...headers(), "x-device-id": deviceId, "Content-Type": "application/json", ...(extra || {}) });
  const call = async (method, path, body) => {
    let lastErr;
    const zoneHost = `https://${String(vpcId).toLowerCase()}.cloudmatchbeta.nvidiagrid.net`;
    for (const b of base ? [base] : o.baseUrl ? [o.baseUrl] : o.strict ? [zoneHost] : [zoneHost, PROD_HOST]) {
      try {
        const r = await http(b + path, { method, headers: hdr(), body: body ? JSON.stringify(body) : undefined, follow: false });
        let j = {};
        try { j = JSON.parse(r.text); } catch {}
        if (r.status === 0 || r.status >= 500 && !j.requestStatus) { lastErr = new Error("HTTP " + r.status); continue; }
        base = b;
        return { status: r.status, json: j, text: r.text };
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error("CloudMatch unreachable");
  };

  async function stop(opts) {
    if (stopped) return;
    const keep = !!(opts && opts.keep && ready);
    stopped = true;
    try { o.stopAd && o.stopAd(); } catch {}
    cleanups.forEach((f) => { try { f(); } catch {} });
    try { ws && ws.close(); } catch {}
    try { pc && pc.close(); } catch {}
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch {}
    video.srcObject = null;
    if (keep) log("[stream] left the session running");
    else if (sessionId && base) {
      try { await http(base + "/v2/session/" + sessionId, { method: "DELETE", headers: hdr(), follow: false }); log("[stream] session deleted"); } catch (e) { log("[stream] delete failed", e.message); }
    }
  }

  try { o.registerStop && o.registerStop(stop); } catch {}
  try {
    log("[stream] build 2026-11-27f-relaysave");
    stage = "creating session";
    status("Requesting a gaming rig…");
    const sub = uuid();
    const req = {
      sessionRequestData: {
        appId: /^\d+$/.test(String(appId)) ? Number(appId) : String(appId),
        internalTitle: null, availableSupportedControllers: [], networkTestSessionId: null, parentSessionId: null,
        clientIdentification: "GFN-PC", deviceHashId: deviceId, clientVersion: "30.0", sdkVersion: "1.0", streamerVersion: 1,
        clientPlatformName: "browser", audioMode: 2, remoteControllersBitmap: 0, sdrHdrMode: 0, surroundAudioInfo: 0,
        clientRequestMonitorSettings: [{ widthInPixels: width, heightInPixels: height, framesPerSecond: fps, sdrHdrMode: 0, dpi: 0 }],
        metaData: [{ key: "SubSessionId", value: sub }, { key: "wssignaling", value: "1" }, { key: "GSStreamerType", value: "WebRTC" }, { key: "networkType", value: "Unknown" }, { key: "ClientImeSupport", value: "0" }],
        clientTimezoneOffset: -new Date().getTimezoneOffset() * 60000, appLaunchMode: 1, enhancedStreamMode: 1, useOps: true,
        clientDisplayHdrCapabilities: null, accountLinked: true, partnerCustomData: "", enablePersistingInGameSettings: true,
        secureRTSPSupported: false, userAge: 26,
        requestedStreamingFeatures: { reflex: false, bitDepth: 0, cloudGsync: false, enabledL4S: false, profile: 0, fallbackToLogicalResolution: false, chromaFormat: 0, prefilterMode: 0, prefilterSharpness: 0, prefilterNoiseReduction: 0, hudStreamingMode: 0, dlssOverrides: { srMode: 0, srModel: 0, srScale: 0, rrModel: 0, fgMode: 0, fgModel: 0, fgMultiplier: 0 } },
      },
    };
    let c;
    try {
      const a = await call("GET", "/v2/session");
      const { same, others } = planSessions(a.json.sessions || a.json.activeSessions, appId);
      const endOne = async (x) => {
        const host = (x.sessionControlInfo && x.sessionControlInfo.ip) || new URL(base).host;
        try { const d = await http("https://" + host + "/v2/session/" + x.sessionId, { method: "DELETE", headers: hdr(), follow: false }); log("[stream] ended other session", x.sessionId, d.status); }
        catch (e) { log("[stream] couldn't end other session", x.sessionId, e.message || e); }
      };
      if (others.length) { status("Ending your old session…"); for (const x of others) await endOne(x); await sleep(2500); }
      if (same) {
        status("Reconnecting to your game…");
        const body = { action: 2, data: "RESUME", sessionRequestData: req.sessionRequestData, metaData: [] };
        const r = await call("PUT", "/v2/session/" + same.sessionId + "?keyboardLayout=en-US&languageCode=en_US", body);
        log("[stream] resume", r.status, r.text.slice(0, 500));
        const rq = r.json.requestStatus || {};
        if (r.json.session && (!rq.statusCode || rq.statusCode === 1)) c = r;
      }
    } catch (e) { log("[stream] resume check failed", e.message || e); }
    let tier = 0;
    const applyLite = () => {
      tier = Math.max(tier, 1);
      const d = req.sessionRequestData;
      d.accountLinked = false; d.userAge = 0; d.enablePersistingInGameSettings = false;
      if (!d.metaData.some((m) => m.key === "clientTimezone")) d.metaData.push({ key: "clientTimezone", value: Intl.DateTimeFormat().resolvedOptions().timeZone });
    };
    const clearAll = async () => {
      const a = await call("GET", "/v2/session");
      const all = (a.json.sessions || a.json.activeSessions || []).filter((x) => x && x.sessionId);
      for (const x of all) {
        const host = (x.sessionControlInfo && x.sessionControlInfo.ip) || new URL(base).host;
        try { const d = await http("https://" + host + "/v2/session/" + x.sessionId, { method: "DELETE", headers: hdr(), follow: false }); log("[stream] cleared session", x.sessionId, "status", x.status, d.status); }
        catch (e) { log("[stream] couldn't clear session", x.sessionId, e.message || e); }
      }
      if (all.length) await sleep(2500);
      return all.length;
    };
    if (goodTier >= 1) applyLite();
    for (let attempt = 0; attempt < 5 && !c; attempt++) {
      c = await call("POST", "/v2/session?keyboardLayout=en-US&languageCode=en_US", req);
      log("[stream] create", c.status, "tier", tier, c.text.slice(0, attempt ? 600 : 1500));
      const r0 = c.json.requestStatus || {};
      const created = !!c.json.session && (!r0.statusCode || r0.statusCode === 1);
      if (created) { goodTier = tier; extendedDone = false; }
      if (r0.statusCode === 4 && !created) {
        if (tier < 1) {
          applyLite();
          log("[stream] NVIDIA returned an internal error, retrying with the plain browser request");
          await sleep(800);
          c = null;
          continue;
        }
        if (!extendedDone) {
          extendedDone = true;
          status("Clearing old sessions…");
          let n = 0;
          try { n = await clearAll(); } catch (e) { log("[stream] couldn't list sessions to clear", e.message || e); }
          tier = 2;
          log("[stream] still an internal error; cleared", n, "session(s) and retrying");
          c = null;
          continue;
        }
      }
      if (attempt === 0 && (r0.statusCode === 11 || /SESSION_LIMIT/.test(r0.statusDescription || ""))) {
        status("Ending your old session…");
        let old = (c.json.otherUserSessions || []).map((x) => ({ host: x.sessionControlInfo && x.sessionControlInfo.ip, id: x.sessionId }));
        if (!old.length) {
          const a = await call("GET", "/v2/session");
          old = (a.json.sessions || a.json.activeSessions || []).map((x) => ({ host: x.sessionControlInfo && x.sessionControlInfo.ip, id: x.sessionId }));
        }
        for (const x of old) {
          if (!x.id) continue;
          const url = "https://" + (x.host || new URL(base).host) + "/v2/session/" + x.id;
          try { const d = await http(url, { method: "DELETE", headers: hdr(), follow: false }); log("[stream] ended old session", x.id, d.status); }
          catch (e) { log("[stream] couldn't end old session", x.id, e.message || e); }
        }
        await sleep(3000);
        c = null;
        continue;
      }
      break;
    }
    const rs = c.json.requestStatus || {};
    if (!c.json.session || (rs.statusCode && rs.statusCode !== 1)) log("[stream] session rejected", "zone", (typeof base === "string" ? base : ""), "http", c.status, "requestStatus", JSON.stringify(rs), "body", String(c.text || JSON.stringify(c.json) || "").slice(0, 700));
    if (!c.json.session || (rs.statusCode && rs.statusCode !== 1)) throw new Error("GeForce NOW refused the session: " + (rs.statusDescription || c.status) + (rs.unifiedErrorCode ? " (" + rs.unifiedErrorCode + " / 0x" + (Number(rs.unifiedErrorCode) >>> 0).toString(16).toUpperCase() + ")" : ""));
    sessionId = c.json.session.sessionId;

    stage = "waiting for rig";
    let sess = c.json.session, lastSig = "", t0 = Date.now();
    const adDone = new Set(); let adBusy = false;
    const adReport = async (adId, adAction, extra) => {
      try {
        const r = await call("PUT", "/v2/session/" + sessionId, { action: 6, adUpdates: [{ adId, adAction, clientTimestamp: Math.round(Date.now() / 1000), ...(extra || {}) }] });
        log("[ads] report", adAction, r.status, r.text.slice(0, 160));
      } catch (e) { log("[ads] report failed", e.message || e); }
    };
    const runAd = async (ad) => {
      adDone.add(ad.adId);
      let watched = 0, startedAt = 0;
      await new Promise((resolve) => {
        const ev = (name, d) => {
          if (name === "start") { startedAt = Date.now(); adReport(ad.adId, 1); }
          else if (name === "pause") { watched += Date.now() - startedAt; adReport(ad.adId, 2, { watchedTimeInMs: watched }); }
          else if (name === "resume") { startedAt = Date.now(); adReport(ad.adId, 3, { watchedTimeInMs: watched }); }
          else if (name === "finish") { watched += startedAt ? Date.now() - startedAt : 0; adReport(ad.adId, 4, { watchedTimeInMs: watched }).then(resolve); }
          else if (name === "error") { adReport(ad.adId, 5, { cancelReason: (d && d.reason) || "AD_PLAYBACK_ERROR", watchedTimeInMs: watched }).then(resolve); }
        };
        try { o.playAd(ad, ev); } catch (e) { ev("error", { reason: String(e.message || e) }); }
      });
    };
    for (let i = 0; i < 400 && !stopped; i++) {
      if (sess.sessionAdsRequired && Array.isArray(sess.sessionAds) && o.playAd && !adBusy) {
        const ad = sess.sessionAds.find((a) => a && a.adState !== 5 && a.adState !== 6 && !adDone.has(a.adId));
        if (ad) { adBusy = true; log("[ads] playing", ad.adId, ad.adLengthInSeconds + "s"); runAd(ad).finally(() => { adBusy = false; }); }
      } else if (sess.sessionAdsRequired && !adBusy && i % 10 === 0) log("[ads] required but none listed yet");
      const q = sess.seatSetupInfo && sess.seatSetupInfo.queuePosition;
      if (sess.status === 2 || sess.status === 3) break;
      if (sess.status === 6 || sess.status === 7) throw new Error("Session ended while starting (status " + sess.status + ")");
      const sig = sess.status + "/" + JSON.stringify(sess.seatSetupInfo || {});
      if (sig !== lastSig) { lastSig = sig; log("[stream] poll status", sess.status, "seat", JSON.stringify(sess.seatSetupInfo || {}), "errorCode", sess.errorCode); }
      if (!adBusy) status(q > 0 ? "In queue — position " + q : "Setting up your rig… (" + Math.round((Date.now() - t0) / 1000) + "s)");
      await sleep(sess.sessionAdsRequired ? 3000 : 2000);
      const p = await call("GET", "/v2/session/" + sessionId);
      const rq = p.json.requestStatus || {};
      if (p.json.session) sess = p.json.session;
      else log("[stream] poll", p.status, p.text.slice(0, 400));
      if (rq.statusCode && rq.statusCode !== 1) throw new Error("GeForce NOW: " + (rq.statusDescription || rq.statusCode) + (rq.unifiedErrorCode ? " (" + rq.unifiedErrorCode + ")" : ""));
    }
    if (stopped) return { stop };
    if (sess.status !== 2 && sess.status !== 3) throw new Error("Timed out waiting for a rig");
    ready = true;
    log("[stream] ready", JSON.stringify({ ctl: sess.sessionControlInfo, conn: sess.connectionInfo }).slice(0, 600));

    const ci = (sess.connectionInfo || []).find((x) => x.usage === 14) || (sess.connectionInfo || []).find((x) => x.usage === 2) || {};
    let address = ci.ip || ci.hostName;
    if (!address || address[0] === ".") address = sess.sessionControlInfo && sess.sessionControlInfo.ip;
    const port = ci.port || 443;
    let rp = ci.resourcePath || "/nvst/";
    if (rp[0] !== "/") rp = "/" + rp;
    const peerName = "peer-" + String(Math.floor(Math.random() * 1e9)).padEnd(10, "0");
    const url = "wss://" + address + ":" + port + rp.replace(/\/$/, "") + "/sign_in?peer_id=" + peerName + "&version=3.0&peer_role=1&pairing_id=" + sessionId;
    stage = "connecting to rig";
    status("Connecting to your rig…");
    log("[stream] signaling", url);

    const withLimit = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(what + " timed out")), ms); })]).finally(() => clearTimeout(t)); };
    const newWs = async (reconnect) => {
      const libcurl = await withLimit(getLibcurl(), 30000, "Net hub");
      return new libcurl.WebSocket(reconnect ? url + "&reconnect=1" : url, ["x-nv-sessionid." + sessionId]);
    };
    ws = await newWs();
    let myId = 2, ack = 0, serverId = 1, answered = false;
    // Like NVIDIA's own client: numbered messages are kept until the server acks them, so they can be resent after a signaling reconnect.
    const unacked = [];
    let maxRecvAck = 0;
    const send = (obj) => {
      if (obj && obj.ackid !== undefined) unacked.push(obj);
      try { ws.send(JSON.stringify(obj)); } catch (e) { log("[stream] ws send", e.message); }
    };
    const peerSend = (to, msg) => send({ peer_msg: { from: myId, to, msg: JSON.stringify(msg) }, ackid: ++ack });

    let inputCh = null, inputVer = 0, inputReady = false;
    const pushInput = (buf, ts) => {
      if (!inputReady || !inputCh || inputCh.readyState !== "open") return;
      inputCh.send(inputVer > 2 ? wrapV3(buf, ts) : buf);
    };
    const wireInput = () => {
      const kmods = (e) => (e.shiftKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0);
      const on = (t, tgt, f, opt) => { tgt.addEventListener(t, f, opt); cleanups.push(() => tgt.removeEventListener(t, f, opt)); };
      const locked = () => document.pointerLockElement === video;
      const open = () => (o.inputOpen ? o.inputOpen() : true);
      const pressed = new Map();
      const releaseAll = () => { const t = performance.now(); for (const kc of pressed.values()) pushInput(encKey(false, kc, 0, 0, t), t); pressed.clear(); };
      on("click", video, () => { if (window.__nowTouchAt && performance.now() - window.__nowTouchAt < 800) return; if (open() && !locked()) { try { const r = video.requestPointerLock && video.requestPointerLock(); r && r.catch && r.catch(() => {}); } catch {} } video.muted = false; video.play().catch(() => {}); });
      on("mousemove", document, (e) => { if (locked() && open() && (e.movementX || e.movementY)) pushInput(encMouseMove(e.movementX | 0, e.movementY | 0, e.timeStamp), e.timeStamp); });
      on("mousedown", document, (e) => { if (locked() && open()) { pushInput(encMouseButton(true, e.button + 1, e.timeStamp), e.timeStamp); e.preventDefault(); } });
      on("mouseup", document, (e) => { if (locked() && open()) { pushInput(encMouseButton(false, e.button + 1, e.timeStamp), e.timeStamp); e.preventDefault(); } });
      on("wheel", document, (e) => { if (locked() && open()) { pushInput(encWheel(e.deltaY, e.timeStamp), e.timeStamp); e.preventDefault(); } }, { passive: false });
      on("contextmenu", video, (e) => e.preventDefault());
      const key = (down) => (e) => {
        if (!open()) { if (!down) pressed.delete(e.code); return; }
        if (down) pressed.set(e.code, e.keyCode); else pressed.delete(e.code);
        pushInput(encKey(down, e.keyCode, kmods(e), 0, e.timeStamp), e.timeStamp);
        e.preventDefault();
      };
      on("keydown", window, key(true), true);
      on("keyup", window, key(false), true);
      const slots = new Map(), sent = new Map();
      const zero = { buttons: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 };
      let vpad = null, vslot = -1;
      const mask = () => { let m = 0; for (const sl of slots.values()) m |= (1 << sl) | (1 << (sl + 8)); if (vslot >= 0) m |= (1 << vslot) | (1 << (vslot + 8)); return m; };
      const sendPad = (sl, st, force) => {
        const k = st.buttons + "," + st.lt + "," + st.rt + "," + st.lx + "," + st.ly + "," + st.rx + "," + st.ry + "," + mask();
        const now = performance.now(), prev = sent.get(sl);
        if (!force && prev && prev.k === k && now - prev.t < 1000) return;
        sent.set(sl, { k, t: now });
        pushInput(encGamepad(sl, mask(), st.buttons, st.lt, st.rt, st.lx, st.ly, st.rx, st.ry, now), now);
      };
      const pollPads = () => {
        let pads = [];
        try { pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : []; } catch {}
        const seen = new Set();
        for (const gp of pads) {
          if (!gp || !gp.connected) continue;
          seen.add(gp.index);
          if (!slots.has(gp.index)) { let sl = 0; const used = new Set(slots.values()); if (vslot >= 0) used.add(vslot); while (used.has(sl)) sl++; if (sl > 3) continue; slots.set(gp.index, sl); sent.delete(sl); }
          sendPad(slots.get(gp.index), open() ? padState(gp) : zero);
        }
        for (const [gi, sl] of [...slots]) if (!seen.has(gi)) { slots.delete(gi); sendPad(sl, zero, true); sent.delete(sl); }
        if (vpad) {
          if (vslot < 0) { const used = new Set(slots.values()); let sl = 0; while (used.has(sl)) sl++; if (sl > 3) return; vslot = sl; sent.delete(sl); }
          sendPad(vslot, open() ? vpad : zero);
        } else if (vslot >= 0) { const sl = vslot; vslot = -1; sendPad(sl, zero, true); sent.delete(sl); }
      };
      const clamp16 = (v) => Math.max(-32767, Math.min(32767, v | 0));
      const relMove = (dx, dy, step) => {
        const t = performance.now(), m = step || 48;
        dx = Math.round(dx) || 0; dy = Math.round(dy) || 0;
        let n = 0;
        while ((dx || dy) && n++ < 4000) {
          const sx = Math.max(-m, Math.min(m, dx)), sy = Math.max(-m, Math.min(m, dy));
          pushInput(encMouseMove(sx, sy, t), t);
          dx -= sx; dy -= sy;
        }
      };
      const touchApi = {
        ready: () => inputReady && !!inputCh && inputCh.readyState === "open",
        size: () => [video.videoWidth || o.width || 1920, video.videoHeight || o.height || 1080],
        move: (dx, dy, step) => { if (open()) relMove(dx, dy, step); },
        home: () => { if (!open()) return; const t = performance.now(); for (let i = 0; i < 4; i++) pushInput(encMouseMove(-32000, -32000, t), t); },
        button: (down, b) => { if (!open() && down) return; const t = performance.now(); pushInput(encMouseButton(!!down, b || 1, t), t); },
        wheel: (d) => { if (!open()) return; const t = performance.now(); pushInput(encWheel(d, t), t); },
        pad: (st) => { vpad = st ? { buttons: st.buttons & 0xffff, lt: Math.max(0, Math.min(255, st.lt | 0)), rt: Math.max(0, Math.min(255, st.rt | 0)), lx: clamp16(st.lx), ly: clamp16(st.ly), rx: clamp16(st.rx), ry: clamp16(st.ry) } : null; try { pollPads(); } catch {} },
      };
      window.__nowInput = touchApi;
      cleanups.push(() => { if (window.__nowInput === touchApi) window.__nowInput = null; });
      const padTimer = setInterval(pollPads, 8);
      cleanups.push(() => clearInterval(padTimer));
      on("gamepadconnected", window, () => { try { video.muted = false; } catch {} });
      on("blur", window, releaseAll);
      on("pointerlockchange", document, () => { if (!locked()) { releaseAll(); } });
    };

    // A zero jitter buffer leaves no room for NACK retransmits or reordering, so on a slow tablet or a lossy path frames get
// dropped before the decoder ever sees a complete keyframe (0fps, "dropped" climbing, nack 0). Start small and widen it
// while nothing is decoding.
let jbMs = 40, stallTicks = 0, noVid = 0, noVidFired = false, slow = 0, slowFired = false;
const tuneRx = (r) => { try { if (r && "jitterBufferTarget" in r) r.jitterBufferTarget = jbMs; if (r && "playoutDelayHint" in r) r.playoutDelayHint = jbMs / 1000; } catch {} };
    let prevStats = null, statTick = 0;
    const statTimer = setInterval(async () => {
      if (!pc || stopped) return;
      try {
        for (const t of pc.getTransceivers()) tuneRx(t.receiver);
        const rep = await pc.getStats(), by = {};
        rep.forEach((r) => { by[r.id] = r; });
        let v = null, pair = null;
        rep.forEach((r) => {
          if (r.type === "inbound-rtp" && (r.kind === "video" || r.mediaType === "video")) v = r;
          if (r.type === "transport" && r.selectedCandidatePairId) pair = by[r.selectedCandidatePairId];
        });
        if (!v) return;
        const cur = { t: performance.now(), framesDecoded: v.framesDecoded || 0, totalDecodeTime: v.totalDecodeTime || 0, jbEmitted: v.jitterBufferEmittedCount || 0, jbDelay: v.jitterBufferDelay || 0, packetsLost: v.packetsLost || 0, framesDropped: v.framesDropped || 0, nackCount: v.nackCount || 0, framesReceived: v.framesReceived || 0, keyFrames: v.keyFramesDecoded || 0, pli: v.pliCount || 0 };
        const d = videoStatsDelta(prevStats, cur);
        prevStats = cur;
        if (d && o.onStats) { try { o.onStats(d); } catch {} }
        if (d && d.fps === 0 && d.lost > 0) {
          if (++stallTicks >= 2 && jbMs < 300) { jbMs = jbMs < 150 ? 150 : 300; stallTicks = 0; for (const t of pc.getTransceivers()) tuneRx(t.receiver); log("[stream] no frames decoding; widening the jitter buffer to " + jbMs + "ms"); }
        } else stallTicks = 0;
        // Heavy packet loss with a near-empty buffer (e.g. jitterbuf 2ms, lost 57): give NACK retransmits time to land.
        if (d && d.lost >= 20 && jbMs < 150) { jbMs = 150; for (const t of pc.getTransceivers()) tuneRx(t.receiver); log("[stream] heavy packet loss; jitter buffer set to " + jbMs + "ms"); }
        // Connected but nothing decodes for ~20s (slow tablet: decoder can't keep up, or no usable keyframe): let the page drop to a lighter profile and retry.
        const up = pc.connectionState === "connected" || pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed";
        if (d && up && d.fps === 0) {
          if (++noVid >= 10 && !noVidFired) {
            noVidFired = true;
            log("[stream] no video decoding for 20s: received " + cur.framesReceived + ", keyframes " + cur.keyFrames + ", dropped " + cur.framesDropped + ", pli " + cur.pli + ", decoder " + (v.decoderImplementation || "?"));
            if (o.onNoVideo) { try { o.onNoVideo(); } catch {} }
          }
        } else noVid = 0;
        // Decoding, but far below the target frame rate for ~20s (laggy): ask the page for a lighter profile.
        if (d && up && d.fps > 0 && d.fps < fps * 0.6) {
          if (++slow >= 10 && !slowFired) {
            slowFired = true;
            log("[stream] only " + d.fps + "fps of " + fps + " for 20s: decode " + d.decodeMs + "ms, dropped " + d.dropped + ", decoder " + (v.decoderImplementation || "?"));
            if (o.onSlow) { try { o.onSlow(d); } catch {} }
          }
        } else if (d && d.fps >= fps * 0.6) slow = 0;
        if (!d || ++statTick % 3) return;
        const codec = by[v.codecId] ? by[v.codecId].mimeType : "?";
        const lc = pair && by[pair.localCandidateId];
        log("[stream] video", d.fps + "fps", "decode " + d.decodeMs + "ms", "jitterbuf " + d.jitterBufMs + "ms", "lost " + d.lost, "dropped " + d.dropped, "nack " + d.nack, "recv " + cur.framesReceived, "key " + cur.keyFrames, "pli " + cur.pli, codec, v.decoderImplementation || "", lc ? (lc.candidateType + "/" + (lc.relayProtocol || lc.protocol)) : "", pair && pair.currentRoundTripTime != null ? "rtt " + Math.round(pair.currentRoundTripTime * 1000) + "ms" : "");
      } catch {}
    }, 2000);
    cleanups.push(() => clearInterval(statTimer));

    let micTx = null, micOn = false, micReal = null, micCtx = null, micDest = null;
    const micSections = (sdp) => String(sdp || "").split(/\r?\nm=/).slice(1).map((sec) => {
      const kind = sec.split(" ")[0], mid = (/a=mid:(\S+)/.exec(sec) || [])[1], dir = (/a=(sendrecv|recvonly|sendonly|inactive)/.exec(sec) || [])[1] || "sendrecv";
      return { kind, mid, dir };
    }).filter((x) => x.kind === "audio");
    const attachMic = async (sdp) => {
      try {
        const secs = micSections(sdp);
        const pick = secs.find((x) => x.dir === "recvonly") || secs.find((x) => x.dir === "sendrecv");
        log("[mic] offer audio lines", secs.map((x) => x.mid + ":" + x.dir).join(",") || "none");
        if (!pick) return;
        const tx = pc.getTransceivers().find((t) => t.mid === pick.mid);
        if (!tx || !tx.sender) return;
        const AC = window.AudioContext || window.webkitAudioContext;
        micCtx = new AC(); micDest = micCtx.createMediaStreamDestination();
        const ph = micDest.stream.getAudioTracks()[0]; ph.enabled = false;
        tx.direction = "sendrecv";
        await tx.sender.replaceTrack(ph);
        micTx = tx;
        log("[mic] ready on mid", pick.mid, "(offer " + pick.dir + ")");
      } catch (e) { log("[mic] setup failed", e.message || e); micTx = null; }
    };
    const setMic = async (on) => {
      if (!micTx) throw new Error("This stream has no microphone channel");
      if (on === micOn) return micOn;
      if (on) {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("Microphone isn't available in this browser");
        let ms;
        try { ms = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
        catch (e) { throw new Error(e && e.name === "NotAllowedError" ? "Microphone permission was denied" : "Couldn't open the microphone (" + ((e && e.name) || e) + ")"); }
        micReal = ms;
        try { await micCtx.resume(); } catch {}
        await micTx.sender.replaceTrack(ms.getAudioTracks()[0]);
      } else {
        const ph = micDest.stream.getAudioTracks()[0];
        try { await micTx.sender.replaceTrack(ph); } catch {}
        if (micReal) { micReal.getTracks().forEach((t) => t.stop()); micReal = null; }
      }
      micOn = on;
      log("[mic]", on ? "on" : "off");
      return micOn;
    };
    micApi.setMic = setMic; micApi.micOn = () => micOn; micApi.hasMic = () => !!micTx;
    cleanups.push(() => { try { if (micReal) micReal.getTracks().forEach((t) => t.stop()); if (micCtx) micCtx.close(); } catch {} });

    const onOffer = async (from, m) => {
      serverId = from || 1;
      const turn = attr(m.nvstSdp || "", "general.turnInfo");
      const cfg = parseTurn(turn, attr(m.nvstSdp || "", "general.iceTransportPolicy"));
      if (!cfg.iceServers.length) cfg.iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
      log("[stream] offer received; ice servers", cfg.iceServers.length, cfg.iceTransportPolicy);
      const relayFlag = () => { try { return !!(window.__NOW_RELAY || localStorage.getItem("now_force_relay") === "1"); } catch { return !!window.__NOW_RELAY; } };
      const saveRelay = (on) => { window.__NOW_RELAY = !!on; try { localStorage.setItem("now_force_relay", on ? "1" : "0"); } catch {} try { parent.postMessage({ type: "gfn:relay", k: window.__EMBED_KEY, on: !!on }, "*"); } catch {} };
      if (relayFlag()) {
        const tcp = tcpOnly(cfg);
        if (tcp.iceServers.length) { Object.assign(cfg, tcp); log("[stream] TCP relay forced (UDP failed on an earlier launch)"); }
        else log("[stream] TCP relay requested but the offer has no TCP TURN server");
      } else if (cfg.iceTransportPolicy !== "relay") {
        const stun = [].concat(...cfg.iceServers.map((x) => x.urls)).find((u) => /^stuns?:/i.test(u)) || "stun:stun.l.google.com:19302";
        if (!(await udpWorks(stun, 3000))) {
          const tcp = tcpOnly(cfg);
          if (tcp.iceServers.length) { log("[stream] UDP looks blocked; forcing TURN relay over TCP/TLS"); Object.assign(cfg, tcp); }
          else log("[stream] UDP looks blocked but the offer has no TCP TURN server");
        }
      } else Object.assign(cfg, tcpOnly(cfg).iceServers.length ? tcpOnly(cfg) : {});
      log("[stream] ice servers:", cfg.iceServers.map((x) => [].concat(x.urls).join(",")).join(" | "), "policy", cfg.iceTransportPolicy);
      pc = new RTCPeerConnection(cfg);
      pc.onicecandidateerror = (e) => log("[stream] ice candidate error", e.errorCode, e.url || "", e.errorText || "");
      pc.ontrack = (ev) => {
        tuneRx(ev.receiver);
        const ms = video.srcObject instanceof MediaStream ? video.srcObject : new MediaStream();
        ms.addTrack(ev.track);
        if (video.srcObject !== ms) video.srcObject = ms;
        video.muted = true;
        video.play().catch(() => {});
        log("[stream] track", ev.track.kind);
      };
      pc.onicecandidate = (ev) => { if (ev.candidate) peerSend(serverId, { candidate: ev.candidate.candidate, sdpMLineIndex: ev.candidate.sdpMLineIndex, sdpMid: ev.candidate.sdpMid }); };
      pc.oniceconnectionstatechange = () => {
        log("[stream] ice", pc.iceConnectionState, "conn", pc.connectionState, "| signaling", (typeof sigClosed !== "undefined" && sigClosed) ? "closed" : (ws ? ws.readyState : "?"), "last msg", (typeof lastSigAt !== "undefined" ? Math.round((performance.now() - lastSigAt) / 1000) + "s ago" : "?"), "hb", (typeof hbCount !== "undefined" ? hbCount : "?"));
        if (pc.iceConnectionState === "disconnected" || pc.iceConnectionState === "failed") pc.getStats().then((rep) => { const by = {}; rep.forEach((r) => { by[r.id] = r; }); rep.forEach((r) => { if (r.type === "transport") { const pr = by[r.selectedCandidatePairId]; log("[stream] transport", r.dtlsState, "bytesRecv", r.bytesReceived, "pair", pr ? (pr.state + " rtt " + pr.currentRoundTripTime + " lost-resp " + (pr.responsesReceived + "/" + pr.requestsSent)) : "none", pr && by[pr.localCandidateId] ? by[pr.localCandidateId].candidateType + "/" + (by[pr.localCandidateId].relayProtocol || by[pr.localCandidateId].protocol) : ""); } }); }).catch(() => {});
        if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") status("");
        if (pc.iceConnectionState === "failed") status("Connection failed (ICE). See the debug log.");
      };
      inputCh = pc.createDataChannel("input_channel_v1", { ordered: true });
      inputCh.binaryType = "arraybuffer";
      inputCh.onopen = () => log("[stream] input channel open");
      inputCh.onmessage = (ev) => {
        const dv = new DataView(ev.data);
        if (!inputVer) {
          const first = dv.getUint16(0, true);
          inputVer = first === 526 ? dv.getUint16(2, true) : first;
          log("[stream] input handshake, version", inputVer);
          try { inputCh.send(ev.data); } catch {}
          inputReady = true;
        }
      };
      wireInput();
      await pc.setRemoteDescription({ type: "offer", sdp: m.sdp });
      await attachMic(m.sdp);
      try {
        const vt = pc.getTransceivers().find((x) => x.receiver && x.receiver.track && x.receiver.track.kind === "video");
        if (vt && vt.setCodecPreferences && typeof RTCRtpReceiver !== "undefined" && RTCRtpReceiver.getCapabilities) vt.setCodecPreferences(orderCodecs(RTCRtpReceiver.getCapabilities("video").codecs, o.codec));
      } catch (e) { log("[stream] codec preference failed", e.message); }
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      const nvst = buildNvstSdp(m.nvstSdp, ans.sdp, { width, height, fps, maxKbps: Number(o.maxKbps) || 0 });
      peerSend(serverId, { type: "answer", sdp: ans.sdp, nvstSdp: nvst });
      answered = true;
      {
        const t = setTimeout(async () => {
          if (stopped || !pc) return;
          let bytes = 0;
          try { (await pc.getStats()).forEach((r) => { if (r.type === "inbound-rtp" && r.kind === "video") bytes += r.bytesReceived || 0; }); } catch {}
          const up = /connected|completed/.test(pc.iceConnectionState || "");
          log("[stream] watchdog: ice", pc.iceConnectionState, "video bytes", bytes);
          if (up && bytes > 0) return;
          if (relayFlag()) { saveRelay(false); status("No video even over the TCP relay. See the debug log."); log("[stream] watchdog: TCP relay did not help either; cleared the saved relay choice"); return; }
          saveRelay(true);
          status("No media over UDP. Relaunch and the TCP relay will be used.");
          log("[stream] watchdog: no media over UDP; the next launch forces the TCP relay");
        }, 18000);
        cleanups.push(() => clearTimeout(t));
      }
      log("[stream] answer sent");
    };
    const pendingCands = [];
    const onCandidate = async (m) => {
      const cand = String(m.candidate || "").replace(/^a=/, "");
      if (!cand) return;
      const ic = { candidate: cand, sdpMid: m.sdpMid, sdpMLineIndex: m.sdpMLineIndex };
      if (pc && pc.remoteDescription) { try { await pc.addIceCandidate(ic); } catch (e) { log("[stream] addIceCandidate", e.message); } } else pendingCands.push(ic);
    };

    const waitOpen = () => new Promise((resolve, reject) => {
      const sock = ws;
      const viaHub = !!(sock && sock.constructor && sock.constructor.hub);
      if (viaHub) log("[stream] signaling via net hub");
      const to = setTimeout(() => reject(new Error("Signaling timed out")), viaHub ? 40000 : 15000);
      sock.onopen = () => {
        clearTimeout(to);
        log("[stream] signaling open");
        send({ peer_info: { browser: "Chrome", browserVersion: "131", connected: true, id: myId, name: peerName, peerRole: 0, resolution: width + "x" + height, version: "2.0.0" }, ackid: ++ack });
        resolve();
      };
      sock.onerror = () => { clearTimeout(to); reject(new Error("Signaling connection failed")); };
      sock.onclose = () => { clearTimeout(to); reject(new Error("Signaling connection closed")); };
    });
    let opened = false, wsErr = null;
    for (let attempt = 1; attempt <= 3 && !opened && !stopped; attempt++) {
      if (attempt > 1) {
        status("Retrying the connection to your rig… (" + attempt + "/3)");
        log("[stream] signaling retry", attempt, wsErr && wsErr.message);
        if (stopped) break;
        try { ws = await newWs(); } catch (e) { wsErr = e; continue; }
      }
      try { await waitOpen(); opened = true; }
      catch (e) { wsErr = e; log("[stream] signaling attempt", attempt, "failed:", e.message); try { ws.onopen = ws.onerror = ws.onclose = null; ws.close(); } catch {} }
    }
    if (stopped) return { stop };
    if (!opened) throw wsErr || new Error("Signaling connection failed");
    let lastSigAt = performance.now(), hbCount = 0, sigClosed = false;
    let reconnecting = false, peerGone = false;
    const sigReconnect = async (why) => {
      if (stopped || reconnecting) return;
      // NVIDIA's own web client only retries a signaling socket that failed before it opened (with a fresh peer id). After that, a close or error is ignored and the stream keeps going; our same-peer reconnect is what made the rig answer peerRemoved.
      if (pc) { sigClosed = true; log("[stream] signaling socket dropped after the offer; keeping the stream, not reconnecting (same as NVIDIA's client)"); return; }
      // Once the server dropped our peer, reconnecting only churns (each attempt gets peerRemoved); the media path doesn't need signaling anymore.
      if (peerGone) { log("[stream] signaling gone after peerRemoved; keeping the stream"); return; }
      reconnecting = true;
      sigClosed = true;
      const dead = ws;
      try { dead.onopen = dead.onerror = dead.onclose = dead.onmessage = null; } catch {}
      // Drop the old socket first: a second live socket for the same peer makes the rig remove the peer (peerRemoved) right after we reconnect.
      try { dead.close(); } catch {}
      await new Promise((r) => setTimeout(r, 400));
      for (let i = 1; i <= 6 && !stopped; i++) {
        log("[stream] signaling reconnect", i, why);
        let nw = null;
        try {
          nw = await newWs(true);
          await new Promise((res, rej) => {
            const t = setTimeout(() => rej(new Error("timed out")), 20000);
            nw.onopen = () => { clearTimeout(t); res(); };
            nw.onerror = () => { clearTimeout(t); rej(new Error("socket error")); };
            nw.onclose = () => { clearTimeout(t); rej(new Error("closed")); };
          });
          if (stopped) { try { nw.close(); } catch {} break; }
          ws = nw;
          bindSig(ws);
          sigClosed = false;
          // Once the media is up the answer and candidates already did their job; replaying them makes the rig drop the peer.
          const up = pc && /connected|completed/.test(pc.iceConnectionState || "");
          if (up) { log("[stream] signaling reconnected, media is up so nothing resent"); unacked.length = 0; }
          else { for (const m of unacked.slice()) { try { ws.send(JSON.stringify(m)); } catch {} } log("[stream] signaling reconnected, resent", unacked.length); }
          reconnecting = false;
          return;
        } catch (e) {
          log("[stream] signaling reconnect failed:", e && e.message);
          try { if (nw) { nw.onopen = nw.onerror = nw.onclose = null; nw.close(); } } catch {}
          await new Promise((r) => setTimeout(r, Math.min(500 * i, 3000)));
        }
      }
      reconnecting = false;
      if (!stopped) log("[stream] signaling lost; the stream may drop");
    };
    const bindSig = (w) => {
      w.onclose = (e) => { if (w !== ws) return; sigClosed = true; log("[stream] signaling closed", e && e.code, (e && e.reason) || "", "after hb", hbCount); sigReconnect("closed " + (e && e.code)); };
      w.onerror = (ev) => { if (w !== ws) return; log("[stream] signaling socket error", (ev && ev.message) || ""); sigReconnect("error"); };
      w.onmessage = onSig;
    };
    const onSig = async (ev) => {
      lastSigAt = performance.now();
      let m;
      try { m = JSON.parse(typeof ev.data === "string" ? ev.data : new TextDecoder().decode(ev.data)); } catch { return; }
      if (m.hb) { hbCount++; send({ hb: 1 }); return; }
      if (m.ack !== undefined) {
        for (let i = unacked.length - 1; i >= 0; i--) if (unacked[i].ackid <= m.ack) unacked.splice(i, 1);
        if (m.ackid === undefined) return;
      }
      if (m.ackid) {
        send({ ack: m.ackid });
        if (m.ackid <= maxRecvAck) return;
        maxRecvAck = m.ackid;
      }
      if (m.peer_info) { if (m.peer_info.name === peerName) myId = m.peer_info.id; return; }
      if (m.error) { log("[stream] signaling error", m.error); if (m.error === "peerRemoved") { peerGone = true; if (!(pc && /connected|completed/.test(pc.iceConnectionState || ""))) status("The rig disconnected."); } return; }
      if (m.peer_msg) {
        let body;
        try { body = JSON.parse(m.peer_msg.msg); } catch { return; }
        if (body.type === "offer" || (body.sdp && body.type !== "answer")) {
          try {
            await onOffer(m.peer_msg.from, body);
            for (const ic of pendingCands.splice(0)) await pc.addIceCandidate(ic).catch(() => {});
          } catch (e) { log("[stream] offer failed", e.message); status("Streaming setup failed: " + e.message); }
        } else if (body.candidate !== undefined) await onCandidate(body);
      }
    };
    bindSig(ws);
    status("Waiting for the stream…");
  } catch (e) {
    if (e && typeof e === "object" && e.message && !/^\[/.test(e.message)) e.message = "[" + stage + "] " + e.message;
    log("[stream] failed", e.message || e, e && e.stack ? String(e.stack).split("\n").slice(0, 4).join(" | ") : "");
    await stop();
    throw e;
  }
  return { stop, ...micApi };
}
