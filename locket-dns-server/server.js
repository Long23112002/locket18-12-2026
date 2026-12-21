import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import https from "node:https";
import http2 from "node:http2";
import dgram from "node:dgram";
import zlib from "node:zlib";
import { ensureRootCA, getOrCreateLeafCert, createSniCallback } from "./src/certs.js";
import { HIJACK_DOMAINS, resolveDnsWireQuery, resolveRealUpstreamIp } from "./src/dns.js";
import { clearRcCache, handleRcrt, patchBadge, patchGold, patchRemoteConfig } from "./src/patchers.js";
import { buildInstallHtml, buildMobileConfig, buildPasswordHtml } from "./src/mobileconfig.js";

// Load .env if present (zero dependencies)
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!(k in process.env)) process.env[k] = v;
    }
  }
}

const PUBLIC_IP = process.env.PUBLIC_IP || "127.0.0.1";
const DNS_HOST = process.env.DNS_HOST || PUBLIC_IP;
const WORKER_BASE_URL = (process.env.WORKER_BASE_URL || "https://locket-self-hosted.longjava2024.workers.dev").replace(/\/+$/, "");
const GOLD_PURCHASE_DATE = process.env.GOLD_PURCHASE_DATE || "2001-09-08T00:00:00Z";
const GOLD_EXPIRES_DATE = process.env.GOLD_EXPIRES_DATE || "2099-12-31T23:59:59Z";
const SELF_NICK = process.env.SELF_NICK || "longnh2311";
const HTTP_PORT = Number(process.env.HTTP_PORT || 80);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || 443);
const ENABLE_UDP_DNS = String(process.env.ENABLE_UDP_DNS || "false").toLowerCase() === "true";
const UDP_DNS_PORT = Number(process.env.UDP_DNS_PORT || 53);
const UPSTREAM_DOH = process.env.UPSTREAM_DOH || "https://1.1.1.1/dns-query";
const HTTP_FALLBACK_UPSTREAM = (process.env.HTTP_FALLBACK_UPSTREAM || "").replace(/\/+$/, "");
const DOH_CERT_PATH = process.env.DOH_CERT_PATH || "";
const DOH_KEY_PATH = process.env.DOH_KEY_PATH || "";
const INSTALL_PASSWORD = process.env.INSTALL_PASSWORD || "";
const AUTH_TOKEN = INSTALL_PASSWORD
  ? crypto.createHash("sha256").update(`longnh-doh-auth:${INSTALL_PASSWORD}`).digest("hex")
  : "";

function isAuthorized(req, url) {
  if (!INSTALL_PASSWORD) return true;
  const qp = url.searchParams.get("pw");
  if (qp && qp === INSTALL_PASSWORD) return true;
  const cookieHeader = String(req.headers.cookie || "");
  return cookieHeader.split(";").some((c) => c.trim() === `longnh_auth=${AUTH_TOKEN}`);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function decompress(buf, encoding) {
  const enc = String(encoding || "").toLowerCase();
  if (enc.includes("gzip")) return zlib.gunzipSync(buf);
  if (enc.includes("br")) return zlib.brotliDecompressSync(buf);
  if (enc.includes("deflate")) return zlib.inflateSync(buf);
  return buf;
}

async function proxyToWorker(req, res, targetPath, reqBody) {
  const targetUrl = `${WORKER_BASE_URL}${targetPath}`;
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (k.startsWith(":")) continue;
    headers[k] = v;
  }
  delete headers.host;
  delete headers["content-length"];

  const resp = await fetch(targetUrl, {
    method: req.method,
    headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : reqBody,
  });
  const outBuf = Buffer.from(await resp.arrayBuffer());
  res.writeHead(resp.status, {
    "Content-Type": resp.headers.get("content-type") || "application/json; charset=utf-8",
    "Content-Length": outBuf.length,
    "Access-Control-Allow-Origin": "*",
  });
  res.end(outBuf);
}

function sanitizeResponseHeaders(headers, isH2) {
  const out = { ...headers };
  delete out["transfer-encoding"];
  if (isH2) {
    delete out["connection"];
    delete out["keep-alive"];
    delete out["proxy-connection"];
    delete out["upgrade"];
  }
  return out;
}

async function proxyToRealOrigin(req, res, host, reqBody, { stripEtag = false, transformBody = null } = {}) {
  const realIp = await resolveRealUpstreamIp(host);
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (k.startsWith(":")) continue;
    headers[k] = v;
  }
  headers.host = host;
  delete headers["content-length"];
  if (stripEtag) {
    delete headers["if-none-match"];
    delete headers["if-modified-since"];
  }
  if (transformBody) {
    // Request uncompressed or handle decompression cleanly
    headers["accept-encoding"] = "gzip, deflate, br";
  }

  return new Promise((resolve, reject) => {
    const upReq = https.request(
      {
        host: realIp,
        port: 443,
        servername: host,
        method: req.method,
        path: req.url,
        headers,
      },
      (upRes) => {
        const chunks = [];
        upRes.on("data", (c) => chunks.push(c));
        upRes.on("end", async () => {
          try {
            let raw = Buffer.concat(chunks);
            const isH2 = req.httpVersionMajor >= 2;
            const outHeaders = sanitizeResponseHeaders(upRes.headers, isH2);

            if (transformBody && upRes.statusCode >= 200 && upRes.statusCode < 300) {
              const decoded = decompress(raw, upRes.headers["content-encoding"]);
              const modified = await transformBody(decoded.toString("utf8"));
              raw = Buffer.from(modified, "utf8");
              delete outHeaders["content-encoding"];
              delete outHeaders["etag"];
              outHeaders["content-length"] = String(raw.length);
            } else {
              outHeaders["content-length"] = String(raw.length);
            }

            res.writeHead(upRes.statusCode || 200, outHeaders);
            res.end(raw);
            resolve();
          } catch (err) {
            reject(err);
          }
        });
      }
    );

    upReq.on("error", reject);
    if (reqBody && reqBody.length > 0 && req.method !== "GET" && req.method !== "HEAD") {
      upReq.write(reqBody);
    }
    upReq.end();
  });
}

async function handleHijackedLocketRequest(req, res, host) {
  const urlPath = new URL(req.url, `https://${host}`).pathname;
  console.log(`[mitm] ${req.method} https://${host}${urlPath}`);
  const reqBody = await readBody(req);

  // 1. URL Rewrites -> Cloudflare Worker (AI / Frames / Wind Color Presets / Caption / Quote)
  if (/^\/(v1\/)?generateFilteredImage$/i.test(urlPath)) {
    return proxyToWorker(req, res, "/generateFilteredImage", reqBody);
  }
  const capMatch = urlPath.match(/^\/(v1\/)?generate(Caption|Quote)$/i);
  if (capMatch) {
    return proxyToWorker(req, res, `/generate${capMatch[2]}`, reqBody);
  }

  // 2. Locket_RCRT (Firebase Remote Config Realtime — Locket project only)
  const isLocketFirebaseProject = /\/projects\/(locket-4252a|641029076083)\//i.test(urlPath);
  if (
    host === "firebaseremoteconfigrealtime.googleapis.com" &&
    isLocketFirebaseProject &&
    urlPath.includes(":streamFetchInvalidations")
  ) {
    const out = handleRcrt(reqBody.toString("utf8"));
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(out);
    return;
  }

  // 3. Locket_NoOverlay
  if (host === "api.locketcamera.com" && urlPath === "/getMomentOverlayData") {
    res.writeHead(503, { "Content-Type": "application/json" });
    res.end("{}");
    return;
  }

  // 4. Locket_Gold (RevenueCat)
  if (host === "api.revenuecat.com" && /^\/v1\/(subscribers|receipts)/.test(urlPath)) {
    return proxyToRealOrigin(req, res, host, reqBody, {
      stripEtag: true,
      transformBody: (txt) =>
        patchGold(txt, { purchaseDate: GOLD_PURCHASE_DATE, expiresDate: GOLD_EXPIRES_DATE }),
    });
  }

  // 5. Locket_RC (Firebase Remote Config Fetch — Locket project only)
  if (
    host === "firebaseremoteconfig.googleapis.com" &&
    isLocketFirebaseProject &&
    urlPath.includes("/namespaces/firebase:fetch")
  ) {
    return proxyToRealOrigin(req, res, host, reqBody, {
      stripEtag: true,
      transformBody: (txt) => patchRemoteConfig(txt, WORKER_BASE_URL),
    });
  }

  // 6. Locket_Badge (+ changeProfileInfo Gold badge toggle)
  if (host === "api.locketcamera.com" && urlPath.includes("changeProfileInfo")) {
    const reqStr = reqBody ? reqBody.toString("utf8") : "";
    if (reqStr.includes('"badge":"locket_gold"') || reqStr.includes('"badge": "locket_gold"')) {
      const okBody = JSON.stringify({ result: { success: true } });
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(okBody);
      return;
    }
    return proxyToRealOrigin(req, res, host, reqBody, {
      transformBody: (txt) => patchBadge(txt, req.url, SELF_NICK, req.headers.authorization || ""),
    });
  }

  if (
    host === "api.locketcamera.com" &&
    (urlPath.includes("fetchUserV2") || urlPath.includes("getAccountInfo") || urlPath.includes("getLatestMomentV2"))
  ) {
    return proxyToRealOrigin(req, res, host, reqBody, {
      transformBody: (txt) => patchBadge(txt, req.url, SELF_NICK, req.headers.authorization || ""),
    });
  }

  // 7. Everything else on the 5 domains -> transparent passthrough to real origin
  return proxyToRealOrigin(req, res, host, reqBody);
}

async function handleControlAndDoh(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || DNS_HOST}`);

  if (url.pathname === "/x-doh-health" || (url.pathname === "/health" && !HTTP_FALLBACK_UPSTREAM)) {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        ok: true,
        name: "longnh-doh",
        dnsHost: DNS_HOST,
        publicIp: PUBLIC_IP,
      })
    );
    return;
  }

  if (url.pathname === "/dns-query") {
    try {
      let wireQuery;
      if (req.method === "POST") {
        wireQuery = await readBody(req);
      } else if (req.method === "GET" && url.searchParams.has("dns")) {
        const b64 = url.searchParams.get("dns").replace(/-/g, "+").replace(/_/g, "/");
        wireQuery = Buffer.from(b64, "base64");
      } else {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end("Missing DNS query");
        return;
      }

      const wireResp = await resolveDnsWireQuery(wireQuery, {
        publicIp: PUBLIC_IP,
        upstreamDoh: UPSTREAM_DOH,
      });
      if (wireQuery && wireQuery.includes(Buffer.from("locketcamera")) || wireQuery.includes(Buffer.from("revenuecat")) || wireQuery.includes(Buffer.from("firebaseremoteconfig"))) {
        console.log("[doh] hijacked Locket DNS query from", req.socket?.remoteAddress || "client");
      }
      res.writeHead(200, {
        "Content-Type": "application/dns-message",
        "Content-Length": wireResp.length,
        "Cache-Control": "no-store",
      });
      res.end(wireResp);
    } catch (err) {
      console.error("[doh] error:", err.message);
      res.writeHead(502, { "Content-Type": "text/plain" });
      res.end("DNS error");
    }
    return;
  }

  if (url.pathname === "/longnh-doh" || url.pathname === "/x-doh" || url.pathname === "/install" || (url.pathname === "/" && !HTTP_FALLBACK_UPSTREAM)) {
    if (INSTALL_PASSWORD && req.method === "POST") {
      const bodyStr = (await readBody(req)).toString("utf8");
      const params = new URLSearchParams(bodyStr);
      const pw = params.get("password") || "";
      if (pw === INSTALL_PASSWORD) {
        const html = buildInstallHtml({
          dnsHost: DNS_HOST,
          publicIp: PUBLIC_IP,
          goldDate: GOLD_PURCHASE_DATE.slice(0, 10),
        });
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Set-Cookie": `longnh_auth=${AUTH_TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800`,
          "Cache-Control": "no-store",
        });
        res.end(html);
        return;
      }
      res.writeHead(401, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(buildPasswordHtml({ error: "Mật khẩu không đúng, vui lòng thử lại." }));
      return;
    }

    if (!isAuthorized(req, url)) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(buildPasswordHtml());
      return;
    }

    const html = buildInstallHtml({
      dnsHost: DNS_HOST,
      publicIp: PUBLIC_IP,
      goldDate: GOLD_PURCHASE_DATE.slice(0, 10),
    });
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(html);
    return;
  }

  if (url.pathname === "/longnh-doh.mobileconfig" || url.pathname === "/x-doh.mobileconfig" || url.pathname === "/x-dns.mobileconfig" || url.pathname === "/locket-dns.mobileconfig") {
    if (!isAuthorized(req, url)) {
      res.writeHead(302, { Location: "/longnh-doh", "Cache-Control": "no-store" });
      res.end();
      return;
    }
    const xml = buildMobileConfig({ dnsHost: DNS_HOST, publicIp: PUBLIC_IP });
    res.writeHead(200, {
      "Content-Type": "application/x-apple-aspen-config; charset=utf-8",
      "Content-Disposition": 'attachment; filename="longnh-doh.mobileconfig"',
      "Cache-Control": "no-store",
    });
    res.end(xml);
    return;
  }

  if (url.pathname === "/ca.crt") {
    if (!isAuthorized(req, url)) {
      res.writeHead(401, { "Content-Type": "text/plain" });
      res.end("Unauthorized");
      return;
    }
    const { crtPath } = ensureRootCA();
    const pem = fs.readFileSync(crtPath);
    res.writeHead(200, {
      "Content-Type": "application/x-x509-ca-cert",
      "Content-Disposition": 'attachment; filename="longnh-doh-ca.crt"',
    });
    res.end(pem);
    return;
  }

  if (url.pathname === "/admin/refresh-rc") {
    if (!isAuthorized(req, url)) {
      res.writeHead(401, { "Content-Type": "text/plain" });
      res.end("Unauthorized");
      return;
    }
    clearRcCache();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, refreshed: true }));
    return;
  }

  if (HTTP_FALLBACK_UPSTREAM) {
    const target = new URL(HTTP_FALLBACK_UPSTREAM);
    const proxyReq = http.request(
      {
        hostname: target.hostname,
        port: Number(target.port || 80),
        method: req.method,
        path: req.url,
        headers: { ...req.headers },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
      }
    );
    proxyReq.on("error", (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "text/plain" });
        res.end("Upstream error: " + err.message);
      }
    });
    req.pipe(proxyReq);
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not Found");
}

async function start() {
  ensureRootCA();
  // Pre-generate leaf certs for the management host & 5 Locket domains
  getOrCreateLeafCert(DNS_HOST);
  for (const d of HIJACK_DOMAINS) getOrCreateLeafCert(d);

  const usePublicDohCert = DOH_CERT_PATH && DOH_KEY_PATH && fs.existsSync(DOH_CERT_PATH) && fs.existsSync(DOH_KEY_PATH);
  const defaultCert = usePublicDohCert
    ? { key: fs.readFileSync(DOH_KEY_PATH), cert: fs.readFileSync(DOH_CERT_PATH) }
    : getOrCreateLeafCert(DNS_HOST);

  const httpsServer = http2.createSecureServer(
    {
      allowHTTP1: true,
      SNICallback: createSniCallback(DNS_HOST, {
        dohHost: DNS_HOST,
        dohCertPath: DOH_CERT_PATH,
        dohKeyPath: DOH_KEY_PATH,
      }),
    },
    async (req, res) => {
      const rawHost = req.headers[":authority"] || req.headers.host || "";
      const host = String(rawHost).split(":")[0].toLowerCase();
      try {
        if (HIJACK_DOMAINS.has(host)) {
          await handleHijackedLocketRequest(req, res, host);
        } else {
          await handleControlAndDoh(req, res);
        }
      } catch (err) {
        console.error(`[https:${host}]`, err.message);
        if (!res.headersSent) {
          res.writeHead(502, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: err.message }));
        }
      }
    }
  );

  const httpServer = http.createServer(async (req, res) => {
    try {
      await handleControlAndDoh(req, res);
    } catch (err) {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end(err.message);
    }
  });

  httpsServer.on("tlsClientError", (err, sock) => {
    const msg = String(err?.message || err || "");
    if (/no suitable signature algorithm|no shared cipher|unsupported protocol|version too low|unknown protocol|http request|socket hang up|ECONNRESET|client didn't return a certificate/i.test(msg)) {
      return;
    }
    console.log("[tls-err]", sock?.remoteAddress || "", msg);
  });

  httpServer.listen(HTTP_PORT, "0.0.0.0", () => {
    console.log(`[http]  Listening on :${HTTP_PORT} -> http://${DNS_HOST}/install`);
  });

  httpsServer.listen(HTTPS_PORT, "0.0.0.0", () => {
    console.log(`[https] Listening on :${HTTPS_PORT} -> DoH https://${DNS_HOST}/dns-query`);
    console.log(`[mitm]  Hijacking 5 Locket domains -> Worker: ${WORKER_BASE_URL}`);
    console.log(`[gold]  Purchase Date: ${GOLD_PURCHASE_DATE}`);
  });

  if (ENABLE_UDP_DNS) {
    const udp = dgram.createSocket("udp4");
    udp.on("message", async (msg, rinfo) => {
      try {
        const reply = await resolveDnsWireQuery(msg, {
          publicIp: PUBLIC_IP,
          upstreamDoh: UPSTREAM_DOH,
        });
        udp.send(reply, rinfo.port, rinfo.address);
      } catch (e) { }
    });
    udp.bind(UDP_DNS_PORT, "0.0.0.0", () => {
      console.log(`[dns]   UDP DNS listening on :${UDP_DNS_PORT}`);
    });
  }
}

start().catch((err) => {
  console.error("[fatal]", err);
  process.exit(1);
});
