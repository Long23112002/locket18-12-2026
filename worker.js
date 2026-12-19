import { buildFilterPrompt } from "./filter-prompts.js";
import {
  classifyFilterMode,
  composeColorPreset,
  composeDualCam,
  composePhotobooth4Cut,
  composeSingleFrame,
  resetPhotoboothSession,
} from "./frame-compositor.js";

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

function utcDateKey() {
  return new Date().toISOString().slice(0, 10);
}

async function recordUsageStat(env, { kind, filterId, model, elapsedMs, neurons = 0 }) {
  if (!env.IMAGES_KV) return;
  try {
    const key = `stats:daily:${utcDateKey()}`;
    const cur = (await env.IMAGES_KV.get(key, { type: "json" })) || {
      date: utcDateKey(),
      ai_calls: 0,
      ai_neurons_est: 0,
      frame_calls: 0,
      color_calls: 0,
      recent: [],
    };
    if (kind === "ai") {
      cur.ai_calls += 1;
      cur.ai_neurons_est += neurons;
    } else if (kind === "color_preset") {
      cur.color_calls += 1;
    } else {
      cur.frame_calls += 1;
    }
    cur.recent = [
      {
        ts: new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(11, 19),
        kind,
        filterId: String(filterId || "").slice(0, 40),
        model: model || "images",
        neurons,
        ms: elapsedMs || 0,
      },
      ...(Array.isArray(cur.recent) ? cur.recent : []),
    ].slice(0, 15);
    await env.IMAGES_KV.put(key, JSON.stringify(cur), { expirationTtl: 172800 });
  } catch (e) {}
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
        imagesBindingConfigured: Boolean(env.IMAGES),
        aiImageModel: env.AI_IMAGE_MODEL || "@cf/black-forest-labs/flux-2-klein-9b",
      });
    }

    if ((request.method === "GET" || request.method === "HEAD") && urlPath.startsWith("/frame-icon/")) {
      const cached = await caches.default.match(request);
      if (cached) return cached;
      const rawName = urlPath.slice("/frame-icon/".length).replace(/\.png$/i, "").replace(/[^a-zA-Z0-9_-]/g, "");
      if (rawName && env.IMAGES_KV) {
        const buf = await env.IMAGES_KV.get(`frame_png:${rawName}`, { type: "arrayBuffer" });
        if (buf) {
          let outBuf = buf;
          if (env.IMAGES && request.method === "GET") {
            try {
              const resized = await env.IMAGES.input(new Response(buf).body)
                .transform({ width: 240, height: 240, fit: "contain" })
                .output({ format: "image/png" });
              outBuf = await resized.response().arrayBuffer();
            } catch (e) {}
          }
          const resp = new Response(request.method === "HEAD" ? null : outBuf, {
            status: 200,
            headers: {
              "Content-Type": "image/png",
              "Cache-Control": "public, max-age=604800",
              "Access-Control-Allow-Origin": "*",
            },
          });
          if (request.method === "GET") await caches.default.put(request, resp.clone());
          return resp;
        }
      }
      return new Response("Not Found", { status: 404 });
    }

    if (request.method === "GET" && urlPath === "/api/raw-rc.json") {
      if (env.IMAGES_KV) {
        const kvRc = await env.IMAGES_KV.get("static:raw-rc.json");
        if (kvRc) {
          return new Response(kvRc, {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }
      }
      return env.ASSETS.fetch(new Request(new URL("/raw-rc.json", url.origin).toString(), request));
    }

    if (request.method === "GET" && urlPath === "/scripts/locket-rc.js") {
      if (env.IMAGES_KV) {
        const kvJs = await env.IMAGES_KV.get("static:locket-rc.js");
        if (kvJs) {
          return new Response(kvJs.replace(/__BASE_URL__/g, baseUrl), {
            status: 200,
            headers: {
              "Content-Type": "application/javascript; charset=utf-8",
              "Cache-Control": "no-store",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }
      }
    }

    if (request.method === "GET" && (urlPath === "/scripts/locket-gold.js" || urlPath === "/api/locket-gold.js")) {
      if (env.IMAGES_KV) {
        const kvGold = await env.IMAGES_KV.get("static:locket-gold.js");
        if (kvGold) {
          return new Response(kvGold, {
            status: 200,
            headers: {
              "Content-Type": "application/javascript; charset=utf-8",
              "Cache-Control": "no-store",
              "Access-Control-Allow-Origin": "*",
            },
          });
        }
      }
    }

    if ((request.method === "GET" || request.method === "HEAD") && urlPath.startsWith("/generated/")) {
      const key = urlPath.slice("/generated/".length);
      if (env.IMAGES_KV && key) {
        const buf = await env.IMAGES_KV.get(key, { type: "arrayBuffer" });
        if (buf) {
          return new Response(request.method === "HEAD" ? null : buf, {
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
        const imgBase64 = bodyData.image || bodyData.image_base64 || bodyData.imageData || null;
        const filterId = bodyData.filter_id || bodyData.filterId || "";
        const rawPrompt = String(bodyData.prompt || filterId || "aesthetic cinematic photo filter").trim();
        const mode = classifyFilterMode(filterId, rawPrompt);
        const primaryModel = env.AI_IMAGE_MODEL || "@cf/black-forest-labs/flux-2-klein-9b";
        const imgSize = String(env.AI_IMAGE_SIZE || "768");
        const sessionScope = request.headers.get("cf-connecting-ip") || "solo";

        console.log(
          JSON.stringify({
            event: "generateFilteredImage_start",
            mode,
            filterId,
            rawPrompt: rawPrompt.slice(0, 80),
            hasUrl: Boolean(imgUrl),
            hasBase64: Boolean(imgBase64),
          })
        );

        const loadSourceBytes = async () => {
          if (imgUrl) {
            const srcResp = await fetch(imgUrl);
            if (!srcResp.ok) return null;
            const ct = srcResp.headers.get("content-type") || "image/jpeg";
            const srcBuf = new Uint8Array(await srcResp.arrayBuffer());
            return { bytes: srcBuf, contentType: ct };
          }
          if (imgBase64) {
            const cleaned = String(imgBase64).replace(/^data:image\/\w+;base64,/, "");
            const bin = atob(cleaned);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return { bytes, contentType: "image/jpeg" };
          }
          return null;
        };

        // 1. Real photo compositing for Photobooth 4-cut, Dual Cam & Photo Frames (NO AI face hallucination!)
        if (mode !== "ai" && env.IMAGES && (imgUrl || imgBase64)) {
          try {
            const src = await loadSourceBytes();
            if (src) {
              const effId = filterId || rawPrompt;
              let outBytes;
              if (mode === "photobooth_4cut") {
                outBytes = await composePhotobooth4Cut(env, src.bytes, effId, sessionScope);
              } else if (mode === "dual_cam") {
                await resetPhotoboothSession(env, sessionScope);
                outBytes = await composeDualCam(env, src.bytes, effId, sessionScope);
              } else if (mode === "color_preset") {
                await resetPhotoboothSession(env, sessionScope);
                outBytes = await composeColorPreset(env, src.bytes, effId);
              } else {
                await resetPhotoboothSession(env, sessionScope);
                outBytes = await composeSingleFrame(env, src.bytes, effId);
              }

              const key = `${crypto.randomUUID()}.jpg`;
              const outUrl = `${baseUrl}/generated/${key}`;
              if (env.IMAGES_KV) {
                await env.IMAGES_KV.put(key, outBytes, { expirationTtl: 86400 });
              }
              await recordUsageStat(env, {
                kind: mode,
                filterId: effId,
                model: "cf-images",
                elapsedMs: Date.now() - t0,
                neurons: 0,
              });
              console.log(
                JSON.stringify({
                  event: "generateFilteredImage_composed",
                  mode,
                  filterId: effId,
                  elapsedMs: Date.now() - t0,
                  outUrl,
                  bytes: outBytes.byteLength,
                })
              );
              return buildFilteredImageResponse(outUrl);
            }
          } catch (compErr) {
            console.error(
              JSON.stringify({
                event: "compositor_error",
                mode,
                error: compErr && compErr.message ? compErr.message : String(compErr),
              })
            );
          }
        }

        // 2. AI Image Editing (Cloudflare Workers AI FLUX.2) for real AI filters (stk_*, disco, celeb, custom)
        const aiPrompt = buildFilterPrompt(rawPrompt, filterId);
        if (env.AI && (imgUrl || imgBase64)) {
          try {
            const src = await loadSourceBytes();
            const imgBlob = src ? new Blob([src.bytes], { type: src.contentType }) : null;

            if (imgBlob) {
              const runFluxModel = async (modelName, timeoutMs) => {
                const form = new FormData();
                form.append("prompt", aiPrompt);
                form.append("input_image_0", imgBlob, "input.jpg");
                form.append("width", imgSize);
                form.append("height", imgSize);

                const formResponse = new Response(form);
                const formContentType = formResponse.headers.get("content-type") || "multipart/form-data";
                const formBuf = await formResponse.arrayBuffer();

                return Promise.race([
                  env.AI.run(modelName, {
                    multipart: {
                      body: new Response(formBuf).body,
                      contentType: formContentType,
                    },
                  }),
                  new Promise((_, reject) =>
                    setTimeout(() => reject(new Error(`AI timeout ${timeoutMs}ms`)), timeoutMs)
                  ),
                ]);
              };

              let usedModel = primaryModel;
              let aiOutput;
              try {
                aiOutput = await runFluxModel(primaryModel, 25000);
              } catch (primaryErr) {
                console.error(
                  JSON.stringify({
                    event: "workers_ai_primary_error",
                    model: primaryModel,
                    error: primaryErr && primaryErr.message ? primaryErr.message : String(primaryErr),
                  })
                );
                if (primaryModel !== "@cf/black-forest-labs/flux-2-klein-4b") {
                  usedModel = "@cf/black-forest-labs/flux-2-klein-4b";
                  aiOutput = await runFluxModel(usedModel, 15000);
                } else {
                  throw primaryErr;
                }
              }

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
              const estNeurons = usedModel.includes("9b") ? 150 : 80;
              await recordUsageStat(env, {
                kind: "ai",
                filterId: filterId || rawPrompt,
                model: usedModel.split("/").pop(),
                elapsedMs: Date.now() - t0,
                neurons: estNeurons,
              });
              console.log(
                JSON.stringify({
                  event: "generateFilteredImage_done",
                  model: usedModel,
                  elapsedMs: Date.now() - t0,
                  outUrl,
                  bytes: outBytes ? outBytes.byteLength || outBytes.length : 0,
                })
              );

              return buildFilteredImageResponse(outUrl);
            }
          } catch (err) {
            console.error(
              JSON.stringify({
                event: "workers_ai_error",
                error: err && err.message ? err.message : String(err),
              })
            );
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
      const text = (await assetResp.text())
        .replace(/__BASE_URL__/g, baseUrl)
        .replace(/\/scripts\/locket-gold\.js\?v=\d+/g, "/api/locket-gold.js?v=4");
      const headers = new Headers(assetResp.headers);
      headers.set("Content-Type", assetPath.endsWith(".js") ? "application/javascript; charset=utf-8" : "text/plain; charset=utf-8");
      headers.set("Cache-Control", "no-store");
      return new Response(text, { status: 200, headers });
    }

    return assetResp;
  },
};

