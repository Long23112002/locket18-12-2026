import fs from "node:fs";
import path from "node:path";
import tls from "node:tls";
import { execFileSync } from "node:child_process";

const CERTS_DIR = path.resolve(process.cwd(), "certs");
const CA_KEY_PATH = path.join(CERTS_DIR, "ca.key");
const CA_CRT_PATH = path.join(CERTS_DIR, "ca.crt");
const CA_DER_PATH = path.join(CERTS_DIR, "ca.der");

const leafCache = new Map();

function isIp(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

export function ensureRootCA() {
  fs.mkdirSync(CERTS_DIR, { recursive: true });
  if (fs.existsSync(CA_KEY_PATH) && fs.existsSync(CA_CRT_PATH)) {
    if (!fs.existsSync(CA_DER_PATH)) {
      execFileSync("openssl", ["x509", "-in", CA_CRT_PATH, "-outform", "DER", "-out", CA_DER_PATH]);
    }
    return { keyPath: CA_KEY_PATH, crtPath: CA_CRT_PATH, derPath: CA_DER_PATH };
  }

  const caConf = path.join(CERTS_DIR, "ca.cnf");
  fs.writeFileSync(
    caConf,
    [
      "[req]",
      "distinguished_name = dn",
      "x509_extensions = v3_ca",
      "prompt = no",
      "[dn]",
      "CN = longnh-doh Root CA",
      "O = longnh-doh",
      "C = VN",
      "[v3_ca]",
      "subjectKeyIdentifier = hash",
      "authorityKeyIdentifier = keyid:always,issuer",
      "basicConstraints = critical, CA:true",
      "keyUsage = critical, digitalSignature, cRLSign, keyCertSign",
    ].join("\n"),
    "utf8"
  );

  execFileSync("openssl", ["genrsa", "-out", CA_KEY_PATH, "2048"], { stdio: "ignore" });
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-new",
      "-nodes",
      "-key",
      CA_KEY_PATH,
      "-sha256",
      "-days",
      "3650",
      "-out",
      CA_CRT_PATH,
      "-config",
      caConf,
    ],
    { stdio: "ignore" }
  );
  execFileSync("openssl", ["x509", "-in", CA_CRT_PATH, "-outform", "DER", "-out", CA_DER_PATH], { stdio: "ignore" });
  fs.unlinkSync(caConf);
  console.log("[certs] Generated new Root CA at", CA_CRT_PATH);
  return { keyPath: CA_KEY_PATH, crtPath: CA_CRT_PATH, derPath: CA_DER_PATH };
}

export function getRootCaDerBase64() {
  const { derPath } = ensureRootCA();
  return fs.readFileSync(derPath).toString("base64");
}

export function getOrCreateLeafCert(hostname) {
  const cleanHost = String(hostname || "localhost").toLowerCase().replace(/[^a-z0-9.-]/g, "");
  if (leafCache.has(cleanHost)) return leafCache.get(cleanHost);

  ensureRootCA();
  const safeFile = cleanHost.replace(/[^a-z0-9_-]/g, "_");
  const keyPath = path.join(CERTS_DIR, `leaf_${safeFile}.key`);
  const crtPath = path.join(CERTS_DIR, `leaf_${safeFile}.crt`);

  if (!fs.existsSync(keyPath) || !fs.existsSync(crtPath)) {
    const csrPath = path.join(CERTS_DIR, `leaf_${safeFile}.csr`);
    const extPath = path.join(CERTS_DIR, `leaf_${safeFile}.ext`);
    const sanLine = isIp(cleanHost) ? `IP:${cleanHost}` : `DNS:${cleanHost}`;

    fs.writeFileSync(
      extPath,
      [
        "subjectKeyIdentifier=hash",
        "authorityKeyIdentifier=keyid,issuer",
        "basicConstraints=CA:FALSE",
        "keyUsage = critical, digitalSignature, keyEncipherment",
        "extendedKeyUsage = serverAuth",
        `subjectAltName = ${sanLine}`,
      ].join("\n"),
      "utf8"
    );

    execFileSync("openssl", ["genrsa", "-out", keyPath, "2048"], { stdio: "ignore" });
    execFileSync(
      "openssl",
      ["req", "-new", "-key", keyPath, "-subj", `/CN=${cleanHost}/O=longnh-doh`, "-out", csrPath],
      { stdio: "ignore" }
    );
    // iOS 13+ requires leaf cert validity <= 397 days
    execFileSync(
      "openssl",
      [
        "x509",
        "-req",
        "-in",
        csrPath,
        "-CA",
        CA_CRT_PATH,
        "-CAkey",
        CA_KEY_PATH,
        "-CAcreateserial",
        "-out",
        crtPath,
        "-days",
        "180",
        "-sha256",
        "-extfile",
        extPath,
      ],
      { stdio: "ignore" }
    );
    fs.unlinkSync(csrPath);
    fs.unlinkSync(extPath);
  }

  const pair = {
    key: fs.readFileSync(keyPath),
    cert: fs.readFileSync(crtPath),
    ca: fs.readFileSync(CA_CRT_PATH),
  };
  leafCache.set(cleanHost, pair);
  return pair;
}

export function createSniCallback(defaultHost, { dohHost = "", dohCertPath = "", dohKeyPath = "" } = {}) {
  let dohCtx = null;
  if (dohCertPath && dohKeyPath && fs.existsSync(dohCertPath) && fs.existsSync(dohKeyPath)) {
    dohCtx = tls.createSecureContext({
      key: fs.readFileSync(dohKeyPath),
      cert: fs.readFileSync(dohCertPath),
    });
    console.log("[certs] Loaded public TLS cert for DoH host:", dohHost || defaultHost);
  }

  return (servername, cb) => {
    try {
      const host = String(servername || defaultHost).toLowerCase();
      if (dohCtx && (!servername || host === String(dohHost || defaultHost).toLowerCase())) {
        cb(null, dohCtx);
        return;
      }
      const pair = getOrCreateLeafCert(host);
      const ctx = tls.createSecureContext({ key: pair.key, cert: pair.cert, ca: pair.ca });
      cb(null, ctx);
    } catch (err) {
      cb(err);
    }
  };
}
