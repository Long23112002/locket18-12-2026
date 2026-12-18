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

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    },
  });
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function buildFilteredImageResponse(outUrl) {
  const urls = {
    outputUrl: outUrl,
    output_url: outUrl,
    url: outUrl,
    imageUrl: outUrl,
    image_url: outUrl,
  };
  return jsonResponse({
    status: 200,
    ...urls,
    result: {
      status: 200,
      is_gold: true,
      is_locked: false,
      requires_gold: false,
      unlocked: true,
      ...urls,
      data: urls,
    },
  });
}

async function callGeminiText(env, prompt, imageBase64) {
  const apiKey = env.GEMINI_API_KEY || "";
  const model = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!apiKey) return null;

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
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({ model, input }),
  });
  if (!resp.ok) return null;

  const data = await resp.json();
  const outputStep = (data?.steps || []).find((s) => s.type === "model_output");
  const textPart = (outputStep?.content || []).find((c) => c.type === "text" || typeof c.text === "string");
  return textPart?.text?.trim() || null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const urlPath = url.pathname;
    const baseUrl = `${url.protocol}//${url.host}`;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
      });
    }

    if (urlPath === "/health") {
      return jsonResponse({
        ok: true,
        mode: "cloudflare-worker",
        geminiConfigured: Boolean(env.GEMINI_API_KEY),
        workersAiConfigured: Boolean(env.AI),
      });
    }

    if (request.method === "GET" && urlPath.startsWith("/generated/")) {
      const key = urlPath.slice("/generated/".length);
      if (env.IMAGES_KV && key) {
        const buf = await env.IMAGES_KV.get(key, { type: "arrayBuffer" });
        console.log("GET generated kv key=", key, "hit=", Boolean(buf));
        if (buf) {
          return new Response(buf, {
            status: 200,
            headers: {
              "Content-Type": key.endsWith(".png") ? "image/png" : "image/jpeg",
              "Cache-Control": "public, max-age=86400",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }
      }
      const cached = await caches.default.match(request);
      if (cached) return cached;
      console.log("GET generated miss key=", key);
      return new Response("Not Found", { status: 404 });
    }

    if (request.method === "POST") {
      let json = {};
      try {
        json = await request.json();
      } catch (e) {}
      const bodyData = json.data || json;

      if (urlPath === "/generateCaption") {
        const img = bodyData.image || bodyData.image_base64 || bodyData.imageData || "";
        const aiText = await callGeminiText(
          env,
          "Viết 1 caption ngắn gọn (tối đa 12 từ), tự nhiên, bằng tiếng Việt kèm 1 emoji phù hợp cho bức ảnh này. Chỉ trả về nội dung caption.",
          img
        );
        const caption = aiText || pickRandom(FALLBACK_CAPTIONS);
        return jsonResponse({ result: { caption, text: caption }, caption, text: caption });
      }

      if (urlPath === "/generateQuote") {
        const img = bodyData.image || bodyData.image_base64 || bodyData.imageData || "";
        const aiText = await callGeminiText(
          env,
          "Viết 1 câu quote truyền cảm hứng ngắn gọn (tối đa 16 từ) bằng tiếng Việt. Chỉ trả về câu quote.",
          img
        );
        const quote = aiText || pickRandom(FALLBACK_QUOTES);
        return jsonResponse({ result: { quote, text: quote }, quote, text: quote });
      }

      if (urlPath === "/generateFilteredImage") {
        const t0 = Date.now();
        const imgUrl = bodyData.image_url || bodyData.imageUrl || null;
        const prompt = String(bodyData.prompt || bodyData.filter_id || "aesthetic cinematic photo filter").trim();
        console.log("generateFilteredImage topKeys=", Object.keys(json || {}), "filter=", bodyData.filter_id, "type=", bodyData.filter_type, "hasUrl=", Boolean(imgUrl));

        if (env.AI && imgUrl) {
          try {
            const srcResp = await fetch(imgUrl);
            if (srcResp.ok) {
              const imgBlob = await srcResp.blob();
              const form = new FormData();
              form.append("prompt", `Apply this photo style/filter to the input image while preserving the person and composition: ${prompt}`);
              form.append("input_image_0", imgBlob, "input.jpg");
              form.append("image", imgBlob, "input.jpg");
              form.append("width", "768");
              form.append("height", "768");

              const formResponse = new Response(form);
              const formContentType = formResponse.headers.get("content-type") || "multipart/form-data";
              const formBuf = await formResponse.arrayBuffer();
              const aiOutput = await Promise.race([
                env.AI.run("@cf/black-forest-labs/flux-2-klein-4b", {
                  multipart: {
                    body: new Response(formBuf).body,
                    contentType: formContentType,
                    headers: {
                      "content-type": formContentType,
                      "Content-Type": formContentType,
                    },
                  },
                }),
                new Promise((_, reject) => setTimeout(() => reject(new Error("AI timeout 12s")), 12000)),
              ]);

              let outBytes;
              let contentType = "image/jpeg";
              if (aiOutput && typeof aiOutput === "object" && typeof aiOutput.image === "string") {
                const bin = atob(aiOutput.image);
                const bytes = new Uint8Array(bin.length);
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                outBytes = bytes;
              } else if (aiOutput instanceof ReadableStream) {
                outBytes = await new Response(aiOutput).arrayBuffer();
                contentType = "image/png";
              } else {
                outBytes = aiOutput;
                contentType = "image/png";
              }

              const ext = contentType === "image/png" ? "png" : "jpg";
              const outId = crypto.randomUUID();
              const key = `${outId}.${ext}`;
              const outUrl = `${baseUrl}/generated/${key}`;
              if (env.IMAGES_KV) {
                await env.IMAGES_KV.put(key, outBytes, { expirationTtl: 86400 });
              }
              console.log("Workers AI flux-2-klein-4b done in", Date.now() - t0, "ms ->", outUrl);

              return buildFilteredImageResponse(outUrl);
            }
          } catch (err) {
            console.error("Workers AI error:", err && err.message ? err.message : err);
          }
        }

        return buildFilteredImageResponse(imgUrl);
      }

      if (urlPath === "/api/vid-prepare") {
        return jsonResponse({ changed: false });
      }
    }

    // Serve static config & scripts from env.ASSETS with __BASE_URL__ rewritten
    const assetPath = urlPath === "/" || urlPath === "/locket.conf" ? "/locket-local.conf" : urlPath;
    const assetUrl = new URL(assetPath, url.origin);
    const assetResp = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));

    if (!assetResp.ok) {
      return new Response("Not Found", { status: 404 });
    }

    if (assetPath.endsWith(".conf") || assetPath.endsWith(".js")) {
      const text = (await assetResp.text()).replace(/__BASE_URL__/g, baseUrl);
      const headers = new Headers(assetResp.headers);
      headers.set("Content-Type", assetPath.endsWith(".js") ? "application/javascript; charset=utf-8" : "text/plain; charset=utf-8");
      headers.set("Cache-Control", "no-store");
      return new Response(text, { status: 200, headers });
    }

    return assetResp;
  },
};

