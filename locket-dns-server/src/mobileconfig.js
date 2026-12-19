import crypto from "node:crypto";
import { getRootCaDerBase64 } from "./certs.js";

function xmlEscape(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stableUuid(seed) {
  const h = crypto.createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`.toUpperCase();
}

export function buildMobileConfig({ dnsHost, publicIp }) {
  const caBase64 = getRootCaDerBase64();
  const dohUrl = `https://${dnsHost}/dns-query`;

  const rootUuid = stableUuid(`longnh-doh-profile:${dnsHost}`);
  const caUuid = stableUuid(`longnh-doh-ca:${dnsHost}`);
  const dnsUuid = stableUuid(`longnh-doh-doh:${dnsHost}`);

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadCertificateFileName</key>
      <string>longnh-doh-ca.cer</string>
      <key>PayloadContent</key>
      <data>${caBase64}</data>
      <key>PayloadDescription</key>
      <string>longnh-doh Root Certificate</string>
      <key>PayloadDisplayName</key>
      <string>longnh-doh Root CA</string>
      <key>PayloadIdentifier</key>
      <string>com.longnh.doh.ca</string>
      <key>PayloadType</key>
      <string>com.apple.security.root</string>
      <key>PayloadUUID</key>
      <string>${caUuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
    </dict>
    <dict>
      <key>DNSSettings</key>
      <dict>
        <key>DNSProtocol</key>
        <string>HTTPS</string>
        <key>ServerAddresses</key>
        <array>
          <string>${xmlEscape(publicIp)}</string>
        </array>
        <key>ServerURL</key>
        <string>${xmlEscape(dohUrl)}</string>
        <key>SupplementalMatchDomains</key>
        <array>
          <string>api.revenuecat.com</string>
          <string>api.locketcamera.com</string>
          <string>firebaseremoteconfig.googleapis.com</string>
          <string>firebaseremoteconfigrealtime.googleapis.com</string>
          <string>us-central1-locket-4252a.cloudfunctions.net</string>
        </array>
      </dict>
      <key>OnDemandRules</key>
      <array>
        <dict>
          <key>Action</key>
          <string>Connect</string>
        </dict>
      </array>
      <key>PayloadDescription</key>
      <string>longnh-doh Encrypted DNS</string>
      <key>PayloadDisplayName</key>
      <string>longnh-doh</string>
      <key>PayloadIdentifier</key>
      <string>com.longnh.doh.dns</string>
      <key>PayloadType</key>
      <string>com.apple.dnsSettings.managed</string>
      <key>PayloadUUID</key>
      <string>${dnsUuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>longnh-doh Network Configuration</string>
  <key>PayloadDisplayName</key>
  <string>longnh-doh</string>
  <key>PayloadIdentifier</key>
  <string>com.longnh.doh.profile</string>
  <key>PayloadOrganization</key>
  <string>longnh-doh</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${rootUuid}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;
}

export function buildPasswordHtml({ error = "" } = {}) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>longnh-doh — Xác thực</title>
  <style>
    body { margin:0; font-family:-apple-system,BlinkMacSystemFont,sans-serif; background:#09090b; color:#f4f4f5; padding:24px; }
    .card { max-width:400px; margin:48px auto; background:#18181b; border:1px solid #27272a; border-radius:20px; padding:24px; }
    h1 { margin:0 0 8px; font-size:24px; color:#ffffff; }
    p { margin:0 0 18px; color:#a1a1aa; font-size:14px; line-height:1.5; }
    input { width:100%; box-sizing:border-box; background:#0f0f13; border:1px solid #3f3f46; color:#ffffff; padding:14px; border-radius:12px; font-size:16px; outline:none; }
    input:focus { border-color:#ffffff; }
    button { width:100%; margin-top:14px; background:#ffffff; color:#09090b; font-weight:700; border:none; padding:14px; border-radius:12px; font-size:16px; cursor:pointer; }
    .err { margin-top:12px; color:#f87171; font-size:13px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>longnh-doh</h1>
    <p>Nhập mật khẩu để tải cấu hình DNS.</p>
    <form method="POST" action="/longnh-doh">
      <input type="password" name="password" placeholder="Nhập mật khẩu..." autocomplete="current-password" required autofocus />
      <button type="submit">Tiếp tục</button>
    </form>
    ${error ? `<div class="err">${xmlEscape(error)}</div>` : ""}
  </div>
</body>
</html>`;
}

export function buildInstallHtml({ dnsHost, publicIp }) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>longnh-doh — Cài đặt DNS</title>
  <style>
    body { margin:0; font-family:-apple-system,BlinkMacSystemFont,sans-serif; background:#09090b; color:#f4f4f5; padding:24px; }
    .card { max-width:420px; margin:32px auto; background:#18181b; border:1px solid #27272a; border-radius:20px; padding:24px; }
    h1 { margin:0 0 8px; font-size:26px; letter-spacing:1px; color:#ffffff; }
    p { margin:0 0 16px; color:#a1a1aa; font-size:14px; line-height:1.5; }
    .btn { display:block; text-align:center; background:#ffffff; color:#09090b; font-weight:700; text-decoration:none; padding:14px; border-radius:14px; margin:16px 0; font-size:16px; }
    .steps { background:#0f0f13; border-radius:14px; padding:16px 18px; font-size:14px; line-height:1.65; color:#e4e4e7; }
    .steps ol { margin:0; padding-left:18px; }
    .meta { margin-top:16px; font-size:12px; color:#71717a; }
    code { background:#27272a; padding:2px 6px; border-radius:6px; color:#e4e4e7; }
  </style>
</head>
<body>
  <div class="card">
    <h1>longnh-doh</h1>
    <p>Cấu hình DNS riêng. Mở bằng Safari trên iPhone để cài đặt.</p>
    <a class="btn" href="/longnh-doh.mobileconfig">Tải cấu hình longnh-doh (.mobileconfig)</a>
    <div class="steps">
      <ol>
        <li>Bấm nút ở trên trong <b>Safari</b> → chọn <b>Cho phép</b>.</li>
        <li>Vào <b>Cài đặt → Đã tải về hồ sơ</b> → bấm <b>Cài đặt</b>.</li>
        <li>Vào <b>Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng chỉ</b> → bật xanh <b>longnh-doh Root CA</b>.</li>
        <li>Vuốt tắt app và mở lại.</li>
      </ol>
    </div>
    <div class="meta">
      Server: <code>${xmlEscape(dnsHost)}</code> (${xmlEscape(publicIp)})
    </div>
  </div>
</body>
</html>`;
}
