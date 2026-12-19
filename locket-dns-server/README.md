# Locket Gold DNS Server (Self-Hosted — Không cần app Shadowrocket)

Thư mục này chạy **độc lập hoàn toàn** với bản Shadowrocket ở thư mục cha (`locket-local.conf` vẫn giữ nguyên).

## Cơ chế hoạt động
- **DNS-over-HTTPS (DoH)** tại `https://<DNS_HOST>/dns-query`:
  - Chỉ trỏ **5 domain của Locket** (`api.revenuecat.com`, `api.locketcamera.com`, `firebaseremoteconfig.googleapis.com`, `firebaseremoteconfigrealtime.googleapis.com`, `us-central1-locket-4252a.cloudfunctions.net`) về IP VPS của bạn.
  - Tự chặn `AAAA` / `HTTPS` (QUIC) cho đúng 5 domain này để Locket luôn đi qua IPv4 HTTPS.
  - Mọi web/app khác được chuyển thẳng ra `1.1.1.1` (không ảnh hưởng tốc độ mạng).
- **HTTPS MITM Reverse Proxy (port 443)**:
  - Tự sinh Root CA + chứng chỉ leaf chuẩn iOS (<= 390 ngày, có SAN & `serverAuth`).
  - Áp dụng đầy đủ logic: **Locket Gold (`08/09/2001`)**, **Badge Gold**, **Remote Config** (tự kéo từ Cloudflare Worker `locket-self-hosted` — đủ 13 máy film, 12 màu Wind, 12 khung Studio, không popup `@lamvdd`), và chuyển tiếp `/generateFilteredImage`, `/generateCaption`, `/generateQuote` sang Cloudflare Worker của bạn.
- **Trang cài 1 chạm cho iPhone**: `http://<PUBLIC_IP>/install` (tải file `locket-dns.mobileconfig`).

---

## Cách chạy trên VPS Ubuntu/Debian

### 1. Copy thư mục `locket-dns-server/` lên VPS
```bash
scp -r locket-dns-server root@<IP_VPS>:/opt/locket-dns-server
ssh root@<IP_VPS>
cd /opt/locket-dns-server
```

### 2. Tạo file `.env`
```bash
cp .env.example .env
nano .env
```
Điền 2 dòng quan trọng nhất:
```env
PUBLIC_IP=<IP_PUBLIC_CUA_VPS>
DNS_HOST=<TEN_MIEN_HOAC_IP_VPS>
```
> **Mẹo:** Nên trỏ 1 subdomain (ví dụ `dns.tenmiencuaban.com` — **tắt mây cam Cloudflare, để DNS Only**) về `PUBLIC_IP` để iOS DoH chạy mượt nhất trên cả Wi-Fi lẫn 4G/5G.

### 3. Mở port tường lửa (nếu bật UFW)
```bash
ufw allow 80/tcp
ufw allow 443/tcp
```

### 4. Chạy bằng Docker (khuyên dùng)
```bash
docker compose up -d --build
docker compose logs -f
```
Hoặc chạy trực tiếp bằng Node.js 20+:
```bash
sudo node server.js
```

---

## Cách cài trên iPhone (không cần Shadowrocket)
1. Mở **Safari** trên iPhone, vào `http://<DNS_HOST>/install` (hoặc `http://<PUBLIC_IP>/install`).
2. Bấm **Tải Profile DNS (.mobileconfig)** → chọn **Cho phép**.
3. Vào **Cài đặt → Đã tải về hồ sơ** → **Cài đặt**.
4. Vào **Cài đặt → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng chỉ** → bật xanh **Locket Self-Hosted Root CA**.
5. Vuốt tắt app **Locket** rồi mở lại.

## Làm mới Remote Config khi bạn thêm khung mới trên Worker
Gọi:
```bash
curl http://<PUBLIC_IP>/admin/refresh-rc
```
(Hoặc server tự làm mới mỗi 10 phút.)
