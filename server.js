const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 8787);
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const DEBUG_LOG = process.env.DEBUG_LOG === "1";
const ROOT = __dirname;

const MIME = {
  ".conf": "text/plain; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
};

const FALLBACK_CAPTIONS = [
  "Chill cùng khoảnh khắc này ✨",
  "Một ngày thật đẹp 🌤️",
  "Gửi chút năng lượng tích cực 💛",
  "Lưu giữ kỷ niệm hôm nay 📸",
  "Mood hôm nay thật dịu dàng 🌿",
];

const FALLBACK_QUOTES = [
  "Bình yên bắt đầu từ những điều nhỏ bé nhất.",
  "Hôm nay là một ngày tuyệt vời để mỉm cười.",
  "Mỗi khoảnh khắc đều xứng đáng được trân trọng.",
  "Cứ đi rồi sẽ đến, cứ kiên trì rồi sẽ thành công.",
];

function getBaseUrl(req) {
  const proto = req.headers["x-forwarded-proto"] || "http";
  const host = req.headers.host || `127.0.0.1:${PORT}`;
  return `${proto}://${host}`;
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      try {
        resolve({ raw, json: raw ? JSON.parse(raw) : {} });
      } catch (e) {
        resolve({ raw, json: {} });
      }
    });
    req.on("error", () => resolve({ raw: "", json: {} }));
  });
}

function logDebug(name, payload) {
  if (!DEBUG_LOG) return;
  try {
    const logDir = path.join(ROOT, "logs");
    fs.mkdirSync(logDir, { recursive: true });
    const file = path.join(logDir, `${name}-${Date.now()}.json`);
    fs.writeFileSync(file, JSON.stringify(payload, null, 2), "utf8");
  } catch (e) {}
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

async function callGeminiText(prompt, imageBase64) {
  if (!GEMINI_API_KEY) return null;
  const input = imageBase64
    ? [
        { type: "text", text: prompt },
        {
          type: "image",
          data: imageBase64.replace(/^data:image\/\w+;base64,/, ""),
          mime_type: "image/jpeg",
        },
      ]
    : prompt;

  const resp = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": GEMINI_API_KEY,
    },
    body: JSON.stringify({
      model: GEMINI_MODEL,
      input,
    }),
  });
  if (!resp.ok) return null;
  const data = await resp.json();
  const outputStep = (data?.steps || []).find((s) => s.type === "model_output");
  const textPart = (outputStep?.content || []).find((c) => c.type === "text" || typeof c.text === "string");
  return textPart?.text?.trim() || null;
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

async function handleApi(req, res, urlPath) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    });
    res.end();
    return true;
  }

  if (urlPath === "/health") {
    sendJson(res, 200, {
      ok: true,
      mode: "self-hosted",
      geminiConfigured: Boolean(GEMINI_API_KEY),
    });
    return true;
  }

  if (req.method !== "POST") return false;

  const { raw, json } = await readJsonBody(req);
  const bodyData = json.data || json;

  if (urlPath === "/generateCaption") {
    logDebug("generateCaption", { headers: req.headers, body: json });
    const img = bodyData.image || bodyData.image_base64 || bodyData.imageData || "";
    const aiText = await callGeminiText(
      "Viết 1 caption ngắn gọn (tối đa 12 từ), tự nhiên, bằng tiếng Việt kèm 1 emoji phù hợp cho bức ảnh này. Chỉ trả về nội dung caption.",
      img
    );
    const caption = aiText || pickRandom(FALLBACK_CAPTIONS);
    sendJson(res, 200, { result: { caption, text: caption }, caption, text: caption });
    return true;
  }

  if (urlPath === "/generateQuote") {
    logDebug("generateQuote", { headers: req.headers, body: json });
    const img = bodyData.image || bodyData.image_base64 || bodyData.imageData || "";
    const aiText = await callGeminiText(
      "Viết 1 câu quote truyền cảm hứng ngắn gọn (tối đa 16 từ) bằng tiếng Việt. Chỉ trả về câu quote.",
      img
    );
    const quote = aiText || pickRandom(FALLBACK_QUOTES);
    sendJson(res, 200, { result: { quote, text: quote }, quote, text: quote });
    return true;
  }

  if (urlPath === "/generateFilteredImage") {
    logDebug("generateFilteredImage", {
      headers: req.headers,
      keys: Object.keys(bodyData || {}),
    });
    const imgUrl = bodyData.image_url || bodyData.imageUrl || null;
    const img = bodyData.image || bodyData.image_base64 || bodyData.imageData || null;
    // Pass-through original image/url if no external image-generation backend is wired
    sendJson(res, 200, {
      result: { image_url: imgUrl, imageUrl: imgUrl, image: img, image_base64: img },
      image_url: imgUrl,
      imageUrl: imgUrl,
      image: img,
      image_base64: img,
      note: "self-hosted passthrough",
    });
    return true;
  }

  if (urlPath === "/api/vid-prepare") {
    logDebug("vid-prepare", { headers: req.headers, body: json || raw });
    sendJson(res, 200, { changed: false });
    return true;
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);

  if (await handleApi(req, res, urlPath)) return;

  const target = urlPath === "/" || urlPath === "/locket.conf" ? "/locket-local.conf" : urlPath;
  const safePath = path.normalize(target).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(ROOT, safePath);

  if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  let content = fs.readFileSync(filePath);

  if (ext === ".conf" || ext === ".js") {
    const baseUrl = getBaseUrl(req);
    const text = content.toString("utf8").replace(/__BASE_URL__/g, baseUrl);
    content = Buffer.from(text, "utf8");
  }

  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": "no-store",
  });
  res.end(content);
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Locket self-hosted server running at http://0.0.0.0:${PORT}/locket-local.conf`);
});
