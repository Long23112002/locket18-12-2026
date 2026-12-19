// Ultra-fast RFC 1035 / RFC 8484 DNS-over-HTTPS & UDP DNS resolver.
// - Hijacks ONLY the 5 Locket domains -> PUBLIC_IP (A record), blocks AAAA/HTTPS on them (no QUIC bypass).
// - All other domains: instant in-memory DNS cache (<1ms) + raw UDP 8.8.8.8 / 1.1.1.1 (no HTTPS overhead!).

import dgram from "node:dgram";

export const HIJACK_DOMAINS = new Set([
  "api.revenuecat.com",
  "api.locketcamera.com",
  "firebaseremoteconfig.googleapis.com",
  "firebaseremoteconfigrealtime.googleapis.com",
  "us-central1-locket-4252a.cloudfunctions.net",
]);

function parseQuestion(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  let offset = 12;
  const labels = [];
  while (offset < buf.length) {
    const len = buf[offset];
    if (len === 0) {
      offset += 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) return null;
    offset += 1;
    if (offset + len > buf.length) return null;
    labels.push(buf.subarray(offset, offset + len).toString("ascii"));
    offset += len;
  }
  if (offset + 4 > buf.length) return null;
  const qtype = buf.readUInt16BE(offset);
  const qclass = buf.readUInt16BE(offset + 2);
  const questionEnd = offset + 4;
  return {
    qname: labels.join(".").toLowerCase(),
    qtype,
    qclass,
    questionEnd,
  };
}

function buildARecordResponse(queryBuf, questionEnd, ipv4) {
  const parts = String(ipv4 || "127.0.0.1").split(".").map((n) => Number(n) & 0xff);
  if (parts.length !== 4) throw new Error(`Invalid PUBLIC_IP: ${ipv4}`);

  const header = Buffer.alloc(12);
  queryBuf.copy(header, 0, 0, 2);
  header.writeUInt16BE(0x8180, 2);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(1, 6);
  header.writeUInt16BE(0, 8);
  header.writeUInt16BE(0, 10);

  const question = queryBuf.subarray(12, questionEnd);

  const answer = Buffer.alloc(16);
  answer.writeUInt16BE(0xc00c, 0);
  answer.writeUInt16BE(1, 2);
  answer.writeUInt16BE(1, 4);
  answer.writeUInt32BE(60, 6);
  answer.writeUInt16BE(4, 10);
  answer[12] = parts[0];
  answer[13] = parts[1];
  answer[14] = parts[2];
  answer[15] = parts[3];

  return Buffer.concat([header, question, answer]);
}

function buildEmptyNoErrorResponse(queryBuf, questionEnd) {
  const header = Buffer.alloc(12);
  queryBuf.copy(header, 0, 0, 2);
  header.writeUInt16BE(0x8180, 2);
  header.writeUInt16BE(1, 4);
  header.writeUInt16BE(0, 6);
  header.writeUInt16BE(0, 8);
  header.writeUInt16BE(0, 10);
  return Buffer.concat([header, queryBuf.subarray(12, questionEnd)]);
}

// Fast UDP upstream query (15-25ms vs 200ms+ HTTPS)
function queryUdpDns(queryBuf, serverIp, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const sock = dgram.createSocket("udp4");
    const timer = setTimeout(() => {
      try { sock.close(); } catch (e) {}
      reject(new Error(`UDP DNS timeout (${serverIp})`));
    }, timeoutMs);

    sock.once("message", (msg) => {
      clearTimeout(timer);
      try { sock.close(); } catch (e) {}
      resolve(Buffer.from(msg));
    });
    sock.once("error", (err) => {
      clearTimeout(timer);
      try { sock.close(); } catch (e) {}
      reject(err);
    });
    sock.send(queryBuf, 53, serverIp);
  });
}

// Fast in-memory DNS cache (up to 10,000 entries, 120s TTL)
const dnsCache = new Map();
const MAX_CACHE = 10000;
const CACHE_TTL_MS = 120_000;

export async function resolveDnsWireQuery(queryBuf, { publicIp }) {
  const q = parseQuestion(queryBuf);
  if (q && HIJACK_DOMAINS.has(q.qname)) {
    if (q.qtype === 1) {
      return buildARecordResponse(queryBuf, q.questionEnd, publicIp);
    }
    if (q.qtype === 28 || q.qtype === 65) {
      return buildEmptyNoErrorResponse(queryBuf, q.questionEnd);
    }
  }

  const cacheKey = q ? `${q.qname}:${q.qtype}:${q.qclass}` : null;
  if (cacheKey) {
    const hit = dnsCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      const cloned = Buffer.from(hit.buf);
      queryBuf.copy(cloned, 0, 0, 2); // patch transaction ID
      return cloned;
    }
  }

  let respBuf;
  try {
    respBuf = await queryUdpDns(queryBuf, "8.8.8.8", 1800);
  } catch (e) {
    respBuf = await queryUdpDns(queryBuf, "1.1.1.1", 2500);
  }

  if (cacheKey && respBuf && respBuf.length >= 12) {
    if (dnsCache.size >= MAX_CACHE) {
      const firstKey = dnsCache.keys().next().value;
      dnsCache.delete(firstKey);
    }
    dnsCache.set(cacheKey, { buf: respBuf, expiresAt: Date.now() + CACHE_TTL_MS });
  }
  return respBuf;
}

// Resolve real upstream IPv4 via fast UDP 8.8.8.8 / 1.1.1.1 DoH JSON so our MITM proxy never loops
const upstreamIpCache = new Map();
export async function resolveRealUpstreamIp(hostname) {
  const cached = upstreamIpCache.get(hostname);
  if (cached && cached.expiresAt > Date.now()) return cached.ip;

  const resp = await fetch(`https://1.1.1.1/dns-query?name=${encodeURIComponent(hostname)}&type=A`, {
    headers: { Accept: "application/dns-json" },
  });
  const data = await resp.json();
  const ans = (data.Answer || []).find((a) => a.type === 1 && a.data);
  if (!ans) throw new Error(`Cannot resolve real A record for ${hostname}`);
  upstreamIpCache.set(hostname, { ip: ans.data, expiresAt: Date.now() + 300_000 });
  return ans.data;
}
