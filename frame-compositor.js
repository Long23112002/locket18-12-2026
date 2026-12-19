// Real photo frame & 4-cut Photobooth compositor using Cloudflare Workers Images binding (env.IMAGES).
// Preserves 100% real user photos without AI face hallucination.

// --- Tiny pure-JS 1x1 RGBA PNG generator (zero external dependencies) ---
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

function hexToRgba(hex, alpha = 255) {
  const h = String(hex || "#FFFFFF").replace("#", "").trim();
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0");
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0,
    alpha,
  ];
}

export function makeSolidPng(hex, alpha = 255) {
  const [r, g, b, a] = hexToRgba(hex, alpha);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = new Uint8Array(13);
  const ihdrDv = new DataView(ihdr.buffer);
  ihdrDv.setUint32(0, 1, false); // width = 1
  ihdrDv.setUint32(4, 1, false); // height = 1
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  // Uncompressed zlib block for 1 scanline: filter(0) + R G B A (5 bytes)
  const raw = new Uint8Array([0, r, g, b, a]);
  const adler = adler32(raw);
  const zlib = new Uint8Array(2 + 5 + raw.length + 4);
  zlib[0] = 0x78;
  zlib[1] = 0x01;
  zlib[2] = 0x01; // final uncompressed block
  zlib[3] = raw.length & 0xff;
  zlib[4] = (raw.length >> 8) & 0xff;
  zlib[5] = ~raw.length & 0xff;
  zlib[6] = (~raw.length >> 8) & 0xff;
  zlib.set(raw, 7);
  const zlibDv = new DataView(zlib.buffer);
  zlibDv.setUint32(7 + raw.length, adler, false);

  const c1 = pngChunk("IHDR", ihdr);
  const c2 = pngChunk("IDAT", zlib);
  const c3 = pngChunk("IEND", new Uint8Array(0));

  const png = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let off = 0;
  png.set(sig, off); off += sig.length;
  png.set(c1, off); off += c1.length;
  png.set(c2, off); off += c2.length;
  png.set(c3, off);
  return png;
}

const FONT_OPT = {
  url: "https://fonts.gstatic.com/s/inter/v18/UcCO3FwrK3iLTeHuS_nVMrMxCp50SjIw2boKoduKmMEVuFuYMZg.ttf",
};

function makeText(env, content, color, size) {
  return env.IMAGES.text(content, { color, size, font: FONT_OPT });
}

function bytesToStream(uint8) {
  return new Response(uint8).body;
}

async function loadAssetFramePng(env, filterId) {
  const safeId = String(filterId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) return null;
  if (env.IMAGES_KV) {
    try {
      const kvBuf = await env.IMAGES_KV.get(`frame_png:${safeId}`, { type: "arrayBuffer" });
      if (kvBuf && kvBuf.byteLength > 100) return new Uint8Array(kvBuf);
    } catch (e) {}
  }
  if (env.ASSETS) {
    try {
      const resp = await env.ASSETS.fetch(new Request(`https://assets.local/frames/${safeId}.png`));
      if (resp.ok && (resp.headers.get("content-type") || "").includes("image/png")) {
        return new Uint8Array(await resp.arrayBuffer());
      }
    } catch (e) {}
  }
  return null;
}

const CUSTOM_4CUT_SLOTS = {
  ptb_studio_korean_strip: [
    { left: 183, top: 153, width: 268, height: 188 },
    { left: 196, top: 338, width: 268, height: 187 },
    { left: 209, top: 522, width: 268, height: 188 },
    { left: 222, top: 706, width: 268, height: 188 },
  ],
  ptb_studio_minimal_grid: [
    { left: 180, top: 180, width: 345, height: 345 },
    { left: 555, top: 180, width: 345, height: 345 },
    { left: 180, top: 555, width: 345, height: 345 },
    { left: 555, top: 555, width: 345, height: 345 },
  ],
  ptb_studio_film_sheet: [
    { left: 352, top: 34, width: 370, height: 246 },
    { left: 352, top: 293, width: 370, height: 243 },
    { left: 352, top: 549, width: 370, height: 244 },
    { left: 352, top: 805, width: 370, height: 246 },
  ],
  ptb_studio_scrapbook: [
    { left: 132, top: 105, width: 364, height: 347 },
    { left: 584, top: 105, width: 365, height: 348 },
    { left: 134, top: 593, width: 365, height: 347 },
    { left: 582, top: 593, width: 365, height: 347 },
  ],
  ptb_studio_purikura_y2k: [
    { left: 124, top: 124, width: 380, height: 380 },
    { left: 576, top: 124, width: 380, height: 380 },
    { left: 124, top: 576, width: 380, height: 380 },
    { left: 576, top: 576, width: 380, height: 380 },
  ],
  ptb_studio_boarding_pass: [
    { left: 156, top: 244, width: 272, height: 254 },
    { left: 437, top: 230, width: 273, height: 254 },
    { left: 163, top: 659, width: 271, height: 253 },
    { left: 444, top: 646, width: 272, height: 253 },
  ],
  ptb_studio_polaroid_string: [
    { left: 221, top: 206, width: 267, height: 268 },
    { left: 583, top: 207, width: 267, height: 268 },
    { left: 232, top: 644, width: 267, height: 268 },
    { left: 595, top: 643, width: 268, height: 269 },
  ],
  ptb_studio_bows_hearts: [
    { left: 128, top: 124, width: 334, height: 382 },
    { left: 618, top: 124, width: 334, height: 382 },
    { left: 103, top: 627, width: 385, height: 340 },
    { left: 592, top: 627, width: 385, height: 341 },
  ],
  ptb_studio_manga_panel: [
    { left: 79, top: 81, width: 504, height: 476 },
    { left: 555, top: 81, width: 446, height: 445 },
    { left: 79, top: 555, width: 445, height: 445 },
    { left: 497, top: 524, width: 504, height: 476 },
  ],
  ptb_studio_retro_tv: [
    { left: 130, top: 148, width: 331, height: 258 },
    { left: 618, top: 148, width: 331, height: 259 },
    { left: 130, top: 621, width: 332, height: 258 },
    { left: 618, top: 621, width: 331, height: 258 },
  ],
  ptb_studio_magazine: [
    { left: 107, top: 245, width: 418, height: 290 },
    { left: 555, top: 395, width: 418, height: 290 },
    { left: 107, top: 565, width: 418, height: 290 },
    { left: 555, top: 714, width: 418, height: 290 },
  ],
  ptb_studio_spiral_journal: [
    { left: 247, top: 187, width: 274, height: 273 },
    { left: 605, top: 182, width: 275, height: 274 },
    { left: 252, top: 594, width: 273, height: 272 },
    { left: 604, top: 583, width: 275, height: 274 },
  ],
  ptb_new_loopy_4cut: [
    { left: 44, top: 49, width: 487, height: 410 },
    { left: 549, top: 49, width: 488, height: 410 },
    { left: 44, top: 478, width: 487, height: 420 },
    { left: 549, top: 478, width: 488, height: 420 },
  ],
  ptb_new_kuromi_4cut: [
    { left: 95, top: 113, width: 430, height: 379 },
    { left: 555, top: 113, width: 430, height: 379 },
    { left: 95, top: 523, width: 430, height: 379 },
    { left: 555, top: 523, width: 430, height: 379 },
  ],
  ptb_new_cinnamoroll_4cut: [
    { left: 50, top: 55, width: 484, height: 428 },
    { left: 546, top: 55, width: 490, height: 428 },
    { left: 46, top: 492, width: 488, height: 380 },
    { left: 546, top: 492, width: 490, height: 380 },
  ],
  ptb_new_sakura_jp_4cut: [
    { left: 44, top: 49, width: 498, height: 446 },
    { left: 539, top: 49, width: 498, height: 446 },
    { left: 44, top: 474, width: 498, height: 433 },
    { left: 539, top: 474, width: 498, height: 433 },
  ],
  ptb_new_cyber_y2k_4cut: [
    { left: 80, top: 85, width: 444, height: 383 },
    { left: 557, top: 85, width: 443, height: 383 },
    { left: 80, top: 500, width: 443, height: 384 },
    { left: 557, top: 500, width: 443, height: 384 },
  ],
  ptb_new_pompompurin_4cut: [
    { left: 107, top: 145, width: 421, height: 348 },
    { left: 552, top: 56, width: 483, height: 439 },
    { left: 44, top: 520, width: 484, height: 387 },
    { left: 552, top: 520, width: 483, height: 387 },
  ],
  ptb_new_coquette_lace_4cut: [
    { left: 108, top: 108, width: 420, height: 352 },
    { left: 552, top: 108, width: 420, height: 352 },
    { left: 108, top: 483, width: 420, height: 353 },
    { left: 552, top: 483, width: 420, height: 353 },
  ],
  ptb_new_chiikawa_4cut: [
    { left: 76, top: 106, width: 456, height: 374 },
    { left: 548, top: 106, width: 456, height: 374 },
    { left: 75, top: 497, width: 457, height: 373 },
    { left: 548, top: 497, width: 457, height: 373 },
  ],
  ptb_new_cherry_ribbon_4cut: [
    { left: 77, top: 105, width: 438, height: 388 },
    { left: 565, top: 105, width: 438, height: 388 },
    { left: 77, top: 544, width: 438, height: 363 },
    { left: 565, top: 544, width: 438, height: 363 },
  ],
  ptb_new_matcha_4cut: [
    { left: 106, top: 106, width: 424, height: 383 },
    { left: 550, top: 106, width: 424, height: 383 },
    { left: 106, top: 508, width: 424, height: 383 },
    { left: 550, top: 508, width: 424, height: 383 },
  ],
  ptb_new_starry_dream_4cut: [
    { left: 94, top: 100, width: 425, height: 393 },
    { left: 561, top: 100, width: 425, height: 393 },
    { left: 94, top: 536, width: 425, height: 371 },
    { left: 561, top: 536, width: 425, height: 371 },
  ],
  pb_hh_doraemon: [
    { left: 99, top: 153, width: 421, height: 342 },
    { left: 560, top: 153, width: 420, height: 342 },
    { left: 100, top: 560, width: 420, height: 347 },
    { left: 560, top: 560, width: 420, height: 347 },
  ],
  pb_hello_kitty_4cut: [
    { left: 44, top: 49, width: 483, height: 440 },
    { left: 553, top: 49, width: 484, height: 426 },
    { left: 44, top: 500, width: 483, height: 368 },
    { left: 553, top: 500, width: 484, height: 385 },
  ],
  pb_cute_kitty_no: [
    { left: 44, top: 49, width: 483, height: 440 },
    { left: 553, top: 49, width: 484, height: 426 },
    { left: 44, top: 500, width: 483, height: 368 },
    { left: 553, top: 500, width: 484, height: 385 },
  ],
  pb_cute_kitty_hong: [
    { left: 44, top: 49, width: 483, height: 440 },
    { left: 553, top: 49, width: 484, height: 426 },
    { left: 44, top: 500, width: 483, height: 368 },
    { left: 553, top: 500, width: 484, height: 385 },
  ],
  ptb_new_newspaper_4cut: [
    { left: 75, top: 258, width: 448, height: 237 },
    { left: 557, top: 258, width: 448, height: 237 },
    { left: 75, top: 612, width: 448, height: 295 },
    { left: 557, top: 612, width: 448, height: 295 },
  ],
  ptb_new_polaroid_tape_4cut: [
    { left: 152, top: 132, width: 348, height: 302 },
    { left: 580, top: 132, width: 348, height: 302 },
    { left: 152, top: 580, width: 348, height: 303 },
    { left: 580, top: 580, width: 348, height: 303 },
  ],
  pb_denim_ripped_2x2: [
    { left: 93, top: 98, width: 418, height: 357 },
    { left: 570, top: 98, width: 416, height: 357 },
    { left: 94, top: 518, width: 417, height: 357 },
    { left: 570, top: 518, width: 416, height: 357 },
  ],
  pb_tet_4cut: [
    { left: 105, top: 180, width: 425, height: 315 },
    { left: 550, top: 180, width: 425, height: 315 },
    { left: 105, top: 535, width: 425, height: 337 },
    { left: 550, top: 535, width: 425, height: 337 },
  ],
  pb_lunar_newyear_4cut: [
    { left: 581, top: 163, width: 347, height: 262 },
    { left: 570, top: 432, width: 347, height: 263 },
    { left: 559, top: 702, width: 347, height: 263 },
    { left: 166, top: 577, width: 292, height: 292 },
  ],
  pb_diem_thap_4cut: [
    { left: 108, top: 212, width: 420, height: 350 },
    { left: 552, top: 206, width: 428, height: 356 },
    { left: 101, top: 586, width: 427, height: 359 },
    { left: 552, top: 586, width: 428, height: 359 },
  ],
  pb_so_fresh_4cut: [
    { left: 94, top: 89, width: 446, height: 438 },
    { left: 540, top: 99, width: 460, height: 428 },
    { left: 80, top: 539, width: 461, height: 428 },
    { left: 540, top: 548, width: 460, height: 419 },
  ],
  pb_hh_pink_panther: [
    { left: 93, top: 108, width: 437, height: 348 },
    { left: 550, top: 108, width: 437, height: 348 },
    { left: 93, top: 477, width: 437, height: 348 },
    { left: 550, top: 477, width: 437, height: 348 },
  ],
  pb_xmas_4cut: [
    { left: 94, top: 149, width: 427, height: 346 },
    { left: 559, top: 149, width: 426, height: 346 },
    { left: 95, top: 544, width: 426, height: 363 },
    { left: 559, top: 544, width: 427, height: 363 },
  ],
  ptb_lamvdd_merry_christmas: [
    { left: 94, top: 149, width: 427, height: 346 },
    { left: 559, top: 149, width: 426, height: 346 },
    { left: 95, top: 544, width: 426, height: 363 },
    { left: 559, top: 544, width: 427, height: 363 },
  ],
  pb_holo_4cut: [
    { left: 74, top: 76, width: 453, height: 392 },
    { left: 553, top: 76, width: 453, height: 392 },
    { left: 74, top: 495, width: 453, height: 391 },
    { left: 553, top: 495, width: 453, height: 391 },
  ],
  pb_sweet_moments_4cut: [
    { left: 83, top: 76, width: 449, height: 391 },
    { left: 548, top: 104, width: 457, height: 363 },
    { left: 83, top: 485, width: 449, height: 362 },
    { left: 548, top: 485, width: 447, height: 362 },
  ],
  pb_hh_shin_cam: [
    { left: 44, top: 49, width: 487, height: 441 },
    { left: 549, top: 49, width: 488, height: 442 },
    { left: 44, top: 508, width: 487, height: 399 },
    { left: 549, top: 508, width: 488, height: 399 },
  ],
  pb_cute_shinchan_vang: [
    { left: 44, top: 49, width: 487, height: 441 },
    { left: 549, top: 49, width: 488, height: 442 },
    { left: 44, top: 508, width: 487, height: 399 },
    { left: 549, top: 508, width: 488, height: 399 },
  ],
};

function todayStamp() {
  const d = new Date(Date.now() + 7 * 3600 * 1000); // VN UTC+7
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}.${m}.${day}`;
}

// --- Theme definitions for Photobooth & Photo Frames ---
const THEME_MAP = {
  // Photobooth 4-cut themes
  ptb_new_kuromi_4cut: { bg: "#1E132B", slotBg: "#2E1E42", accent: "#C084FC", text: "#F3E8FF", title: "KUROMI 4-CUT" },
  ptb_new_cinnamoroll_4cut: { bg: "#E0F2FE", slotBg: "#BAE6FD", accent: "#38BDF8", text: "#0C4A6E", title: "CINNAMOROLL" },
  ptb_new_pompompurin_4cut: { bg: "#FEF3C7", slotBg: "#FDE68A", accent: "#B45309", text: "#78350F", title: "POMPOMPURIN" },
  ptb_new_loopy_4cut: { bg: "#FCE7F3", slotBg: "#FBCFE8", accent: "#EC4899", text: "#831843", title: "LOOPY 4-CUT" },
  ptb_new_chiikawa_4cut: { bg: "#FFF1F2", slotBg: "#FFE4E6", accent: "#FB7185", text: "#881337", title: "CHIIKAWA" },
  ptb_new_matcha_4cut: { bg: "#ECFCCB", slotBg: "#D9F99D", accent: "#4D7C0F", text: "#365314", title: "MATCHA LATTE" },
  ptb_new_newspaper_4cut: { bg: "#E7E5E4", slotBg: "#D6D3D1", accent: "#292524", text: "#1C1917", title: "THE DAILY TIMES" },
  ptb_new_cyber_y2k_4cut: { bg: "#0F172A", slotBg: "#1E293B", accent: "#38BDF8", text: "#E2E8F0", title: "CYBER Y2K" },
  ptb_new_cherry_ribbon_4cut: { bg: "#FFF5F5", slotBg: "#FED7D7", accent: "#DC2626", text: "#7F1D1D", title: "CHERRY RIBBON" },
  ptb_new_sakura_jp_4cut: { bg: "#FDF2F8", slotBg: "#FCE7F3", accent: "#F472B6", text: "#9D174D", title: "SAKURA TOKYO" },
  ptb_new_polaroid_tape_4cut: { bg: "#FAF8F5", slotBg: "#E7E5E4", accent: "#78716C", text: "#292524", title: "POLAROID 4-CUT" },
  ptb_new_starry_dream_4cut: { bg: "#0B1026", slotBg: "#172042", accent: "#FACC15", text: "#FEF08A", title: "STARRY DREAM" },
  ptb_new_coquette_lace_4cut: { bg: "#FFF0F6", slotBg: "#FFDEEB", accent: "#F06595", text: "#A61E4D", title: "COQUETTE LACE" },

  // Single photo frame themes
  khung_new_vogue_mag: { bg: "#111111", text: "#FFFFFF", accent: "#F5F5F5", topText: "VOGUE", bottomText: "SPECIAL EDITION", fullBleed: true },
  khung_new_love_letter: { bg: "#FDF6EC", text: "#7F1D1D", accent: "#DC2626", topText: "LOVE LETTER", bottomText: "WITH ALL MY HEART" },
  khung_new_iphone_cam: { bg: "#000000", text: "#FACC15", accent: "#FFFFFF", topText: "HDR   4K 60", bottomText: "PHOTO   1x", fullBleed: false },
  khung_new_digicam_ccd: { bg: "#18181B", text: "#FB923C", accent: "#4ADE80", topText: "CCD 2006  [BAT 98%]", bottomText: "2006 12 19", fullBleed: true },
  khung_new_ig_story: { bg: "#121212", text: "#FFFFFF", accent: "#E1306C", topText: "YOUR STORY  •  NOW", bottomText: "SEND MESSAGE" },
  khung_new_apple_music: { bg: "#1C1C1E", text: "#FFFFFF", accent: "#FA2D48", topText: "APPLE MUSIC", bottomText: "NOW PLAYING" },
  khung_new_spotify_glass: { bg: "#121212", text: "#1DB954", accent: "#FFFFFF", topText: "SPOTIFY", bottomText: "PLAYING FROM LOCKET" },
  khung_new_mac_window: { bg: "#E5E7EB", text: "#111827", accent: "#EF4444", topText: "● ● ●   LOCKET.JPG", bottomText: "MACINTOSH HD" },
  khung_new_film_kodak: { bg: "#1A1412", text: "#F59E0B", accent: "#FBBF24", topText: "KODAK PORTRA 400   36A", bottomText: "35MM FILM  •  LOCKET" },
  khung_new_neon_arcade: { bg: "#090418", text: "#22D3EE", accent: "#E879F9", topText: "PLAYER 1  •  SCORE 9999", bottomText: "INSERT COIN" },
  khung_new_wanted_poster: { bg: "#E6D3B3", text: "#451A03", accent: "#78350F", topText: "WANTED", bottomText: "DEAD OR ALIVE  •  $1,000,000" },
  khung_new_boarding_pass: { bg: "#F8FAFC", text: "#0F172A", accent: "#0284C7", topText: "BOARDING PASS  •  FIRST CLASS", bottomText: "GATE 07  •  SEAT 1A" },
  khung_new_receipt_love: { bg: "#FAF9F6", text: "#18181B", accent: "#52525B", topText: "RECEIPT #0019", bottomText: "TOTAL: 100% CUTE  •  THANK YOU" },
  khung_new_youtube_vid: { bg: "#0F0F0F", text: "#FFFFFF", accent: "#FF0000", topText: "YOUTUBE  •  HD", bottomText: "01:24 / 03:45" },
  wanted_breaking_news: { bg: "#991B1B", text: "#FFFFFF", accent: "#FACC15", topText: "LIVE  •  BREAKING NEWS", bottomText: "BREAKING NEWS UPDATE", fullBleed: true },
  cctv_security_cam: { bg: "#0A0F0D", text: "#4ADE80", accent: "#EF4444", topText: "● REC   CAM 01", bottomText: "CCTV LIVE FEED", fullBleed: true },
};

function cleanLabel(id) {
  return String(id || "LOCKET")
    .replace(/^(ptb_new_|ptb_lamvdd_|ptb_|pb_uni_|pb_hh_|pb_cute_|pb_|khung_new_|khung_tet_|khung_lamvdd_|khung_|cmt_|stranger_)/i, "")
    .replace(/[_-]+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, 26);
}

export function classifyFilterMode(filterId, rawPrompt) {
  const key = String(filterId || rawPrompt || "").trim().toLowerCase();
  if (!key) return "ai";

  if (key.startsWith("color_")) {
    return "color_preset";
  }
  if (key === "ptb_lamvdd_cam_2_chieu_trai" || key === "ptb_lamvdd_cam_2_chieu") {
    return "dual_cam";
  }
  if (
    key.startsWith("ptb_") ||
    key.startsWith("pb_") ||
    key.startsWith("photobooth") ||
    key.startsWith("photoboot") ||
    key.includes("4cut") ||
    key.includes("2x2")
  ) {
    return "photobooth_4cut";
  }
  if (
    key.startsWith("khung_") ||
    key.startsWith("cmt_") ||
    key.startsWith("wanted_") ||
    key.startsWith("cctv_") ||
    key.startsWith("emotional_") ||
    key.startsWith("crush_") ||
    key.startsWith("jp_") ||
    key.startsWith("kawaii_") ||
    key.startsWith("pastel_") ||
    key.startsWith("stranger_") ||
    key.startsWith("sinh_") ||
    key.startsWith("sticker_")
  ) {
    return "single_frame";
  }
  return "ai";
}

function getPtbTheme(filterId) {
  const key = String(filterId || "").toLowerCase();
  if (THEME_MAP[key]) return THEME_MAP[key];
  if (key.includes("tet") || key.includes("lunar")) {
    return { bg: "#991B1B", slotBg: "#B91C1C", accent: "#FACC15", text: "#FEF08A", title: cleanLabel(key) };
  }
  if (key.includes("kitty") || key.includes("hong") || key.includes("pink") || key.includes("cute")) {
    return { bg: "#FCE7F3", slotBg: "#FBCFE8", accent: "#EC4899", text: "#831843", title: cleanLabel(key) };
  }
  if (key.includes("denim") || key.includes("uni") || key.includes("galaxy")) {
    return { bg: "#1E293B", slotBg: "#334155", accent: "#38BDF8", text: "#F8FAFC", title: cleanLabel(key) };
  }
  return { bg: "#FAF8F5", slotBg: "#E7E5E4", accent: "#18181B", text: "#18181B", title: cleanLabel(key) };
}

function getSingleFrameTheme(filterId) {
  const key = String(filterId || "").toLowerCase();
  if (THEME_MAP[key]) return THEME_MAP[key];
  if (key.startsWith("khung_tet_")) {
    return { bg: "#991B1B", text: "#FDE047", accent: "#F59E0B", topText: "CHUC MUNG NAM MOI", bottomText: cleanLabel(key) };
  }
  if (key.includes("kitty") || key.includes("hong") || key.includes("pastel") || key.includes("kawaii")) {
    return { bg: "#FCE7F3", text: "#9D174D", accent: "#F472B6", topText: cleanLabel(key), bottomText: todayStamp() };
  }
  if (key.includes("xanh") || key.includes("cyber")) {
    return { bg: "#0F172A", text: "#38BDF8", accent: "#818CF8", topText: cleanLabel(key), bottomText: todayStamp() };
  }
  return { bg: "#FFFFFF", text: "#18181B", accent: "#52525B", topText: cleanLabel(key), bottomText: todayStamp() };
}

export async function resetPhotoboothSession(env, sessionScope) {
  if (!env.IMAGES_KV) return;
  const safeScope = String(sessionScope || "default").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  try {
    await env.IMAGES_KV.delete(`ptb_active:${safeScope}`);
  } catch (e) {}
}

// --- 1. Real 4-Cut Photobooth (collects 4 real shots in KV, resets if user switches frame or waits >3m) ---
export async function composePhotobooth4Cut(env, imgBytes, filterId, sessionScope) {
  const theme = getPtbTheme(filterId);
  const safeScope = String(sessionScope || "default").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  const sessionKey = `ptb_active:${safeScope}`;

  // Store each real shot in KV; switching to any other frame or pausing >3 min auto-resets to 1/4
  let slots = [];
  if (env.IMAGES_KV) {
    try {
      const meta = await env.IMAGES_KV.get(sessionKey, { type: "json" });
      if (meta && meta.filterId === filterId && Array.isArray(meta.keys) && meta.keys.length < 4) {
        slots = meta.keys;
      }
    } catch (e) {}

    const shotKey = `ptb_shot:${crypto.randomUUID()}`;
    await env.IMAGES_KV.put(shotKey, imgBytes, { expirationTtl: 180 });
    slots.push(shotKey);

    if (slots.length >= 4) {
      await env.IMAGES_KV.delete(sessionKey);
    } else {
      await env.IMAGES_KV.put(sessionKey, JSON.stringify({ filterId, keys: slots }), { expirationTtl: 180 });
    }
  }

  // Load bytes for all captured shots
  const shotBuffers = [];
  if (slots.length > 0 && env.IMAGES_KV) {
    for (let i = 0; i < slots.length - 1; i++) {
      const b = await env.IMAGES_KV.get(slots[i], { type: "arrayBuffer" });
      shotBuffers.push(b ? new Uint8Array(b) : imgBytes);
    }
    shotBuffers.push(imgBytes);
  } else {
    shotBuffers.push(imgBytes);
  }

  const W = 1080;
  const H = 1080;
  const PAD = 38;
  const GAP = 24;
  const FOOTER = 108;
  const cellW = Math.floor((W - PAD * 2 - GAP) / 2); // 490
  const cellH = Math.floor((H - PAD - FOOTER - GAP) / 2); // 455

  const defaultPositions = [
    { left: PAD, top: PAD, width: cellW, height: cellH },
    { left: PAD + cellW + GAP, top: PAD, width: cellW, height: cellH },
    { left: PAD, top: PAD + cellH + GAP, width: cellW, height: cellH },
    { left: PAD + cellW + GAP, top: PAD + cellH + GAP, width: cellW, height: cellH },
  ];

  const customFramePng = await loadAssetFramePng(env, filterId);
  const positions = customFramePng && CUSTOM_4CUT_SLOTS[filterId] ? CUSTOM_4CUT_SLOTS[filterId] : defaultPositions;

  let canvas = env.IMAGES.input(bytesToStream(makeSolidPng(theme.bg)))
    .transform({ width: W, height: H, fit: "cover" });

  // Draw only captured real photos (keeps total transforms <= 10 even with 4 photos + frame overlay)
  for (let i = 0; i < shotBuffers.length && i < 4; i++) {
    const pos = positions[i];
    const cell = env.IMAGES.input(bytesToStream(shotBuffers[i]))
      .transform({ width: pos.width, height: pos.height, fit: "cover" });
    canvas = canvas.draw(cell, { left: pos.left, top: pos.top });
  }

  if (customFramePng) {
    // 1080x1080 transparent-cutout PNG frame overlaid cleanly on top of real photos (1 transform)
    canvas = canvas.draw(env.IMAGES.input(bytesToStream(customFramePng)), { left: 0, top: 0 });
  } else {
    const footerLabel =
      shotBuffers.length < 4
        ? `${theme.title}  •  ${shotBuffers.length}/4`
        : `${theme.title}  •  ${todayStamp()}`;

    canvas = canvas.draw(makeText(env, footerLabel, theme.text, 30), {
      left: PAD,
      top: 4,
    });
  }

  const out = await canvas.output({ format: "image/jpeg", quality: 90 });
  return new Uint8Array(await out.response().arrayBuffer());
}

// --- 2. Real Dual Cam (Left + Right split) ---
export async function composeDualCam(env, imgBytes, filterId, sessionScope) {
  const safeScope = String(sessionScope || "default").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32);
  const leftKey = `dual_cam_left:${safeScope}`;
  const isLeft = String(filterId || "").toLowerCase().includes("trai");

  let leftBytes = imgBytes;
  let rightBytes = null;

  if (env.IMAGES_KV) {
    if (isLeft) {
      await env.IMAGES_KV.put(leftKey, imgBytes, { expirationTtl: 600 });
    } else {
      const prev = await env.IMAGES_KV.get(leftKey, { type: "arrayBuffer" });
      if (prev) {
        leftBytes = new Uint8Array(prev);
        rightBytes = imgBytes;
        await env.IMAGES_KV.delete(leftKey);
      } else {
        await env.IMAGES_KV.put(leftKey, imgBytes, { expirationTtl: 600 });
      }
    }
  }

  const W = 1080;
  const H = 1080;
  const GAP = 12;
  const halfW = Math.floor((W - GAP) / 2);

  let canvas = env.IMAGES.input(bytesToStream(makeSolidPng("#111111")))
    .transform({ width: W, height: H, fit: "cover" });

  canvas = canvas.draw(
    env.IMAGES.input(bytesToStream(leftBytes)).transform({ width: halfW, height: H, fit: "cover" }),
    { left: 0, top: 0 }
  );

  if (rightBytes) {
    canvas = canvas.draw(
      env.IMAGES.input(bytesToStream(rightBytes)).transform({ width: halfW, height: H, fit: "cover" }),
      { left: halfW + GAP, top: 0 }
    );
  } else {
    canvas = canvas.draw(
      env.IMAGES.input(bytesToStream(makeSolidPng("#27272A"))).transform({ width: halfW, height: H, fit: "cover" }),
      { left: halfW + GAP, top: 0 }
    );
    canvas = canvas.draw(
      makeText(env, "CAM PHAI 2/2", "#E4E4E7", 36),
      { left: halfW + GAP + 120, top: Math.floor(H / 2) - 20 }
    );
  }

  const out = await canvas.output({ format: "image/jpeg", quality: 90 });
  return new Uint8Array(await out.response().arrayBuffer());
}

const COLOR_PRESETS = {
  color_wind_cool: { brightness: 1.07, contrast: 0.96, saturation: 0.92, gamma: 1.05, tint: "#BAE6FD", alpha: 24 },
  color_wind_milk_pink: { brightness: 1.09, contrast: 0.93, saturation: 0.95, gamma: 1.06, tint: "#FBCFE8", alpha: 28 },
  color_wind_soft_cream: { brightness: 1.08, contrast: 0.94, saturation: 0.92, gamma: 1.04, tint: "#FEF3C7", alpha: 24 },
  color_dazz_peach: { brightness: 1.06, contrast: 1.02, saturation: 1.12, gamma: 1.03, tint: "#FDBA74", alpha: 26 },
  color_kodak_portra: { brightness: 1.04, contrast: 0.98, saturation: 1.08, gamma: 1.02, tint: "#FDE68A", alpha: 30 },
  color_fuji_chrome: { brightness: 0.98, contrast: 1.12, saturation: 0.86, gamma: 0.97, tint: "#99F6E4", alpha: 22 },
  color_ccd_2006: { brightness: 1.05, contrast: 1.14, saturation: 0.9, gamma: 1.0, tint: "#93C5FD", alpha: 26, dateStamp: true },
  color_golden_hour: { brightness: 1.05, contrast: 1.06, saturation: 1.18, gamma: 1.02, tint: "#FB923C", alpha: 34 },
  color_cinestill_800t: { brightness: 0.96, contrast: 1.16, saturation: 1.1, gamma: 0.95, tint: "#22D3EE", alpha: 28 },
  color_matcha_retro: { brightness: 1.02, contrast: 1.03, saturation: 0.88, gamma: 1.0, tint: "#BEF264", alpha: 26 },
  color_paris_dream: { brightness: 1.06, contrast: 0.95, saturation: 0.96, gamma: 1.05, tint: "#E9D5FF", alpha: 30 },
  color_leica_bw: { brightness: 1.02, contrast: 1.28, saturation: 0.0, gamma: 0.96, tint: null, alpha: 0 },
};

export async function composeColorPreset(env, imgBytes, filterId) {
  const preset = COLOR_PRESETS[String(filterId || "").toLowerCase()] || COLOR_PRESETS.color_wind_cool;
  const W = 1080;
  const H = 1080;

  let canvas = env.IMAGES.input(bytesToStream(imgBytes)).transform({
    width: W,
    height: H,
    fit: "cover",
    brightness: preset.brightness,
    contrast: preset.contrast,
    saturation: preset.saturation,
    gamma: preset.gamma,
  });

  if (preset.tint && preset.alpha > 0) {
    const tintLayer = env.IMAGES.input(bytesToStream(makeSolidPng(preset.tint, preset.alpha)))
      .transform({ width: W, height: H, fit: "cover" });
    canvas = canvas.draw(tintLayer, { left: 0, top: 0 });
  }

  if (preset.dateStamp) {
    canvas = canvas.draw(makeText(env, `'06 ${todayStamp().slice(5).replace(".", " ")}`, "#FB923C", 40), {
      right: 44,
      bottom: 40,
    });
  }

  const out = await canvas.output({ format: "image/jpeg", quality: 92 });
  return new Uint8Array(await out.response().arrayBuffer());
}

// --- 3. Real Single Photo Frame (100% original face + crisp frame & text) ---
export async function composeSingleFrame(env, imgBytes, filterId) {
  let effectiveId = filterId;
  if (String(filterId || "").toLowerCase() === "khung_thu_hom_nay") {
    const vnDay = new Date(Date.now() + 7 * 3600 * 1000).getUTCDay();
    const map = ["khung_chu_nhat", "khung_thu_2", "khung_thu_3", "khung_thu_4", "khung_thu_5", "khung_thu_6", "khung_thu_7"];
    effectiveId = map[vnDay] || "khung_thu_7";
  }
  const theme = getSingleFrameTheme(effectiveId);
  const W = 1080;
  const H = 1080;

  const customFramePng = await loadAssetFramePng(env, effectiveId);
  if (customFramePng) {
    let canvas = env.IMAGES.input(bytesToStream(imgBytes))
      .transform({ width: W, height: H, fit: "cover" });
    canvas = canvas.draw(env.IMAGES.input(bytesToStream(customFramePng)), { left: 0, top: 0 });
    const out = await canvas.output({ format: "image/jpeg", quality: 92 });
    return new Uint8Array(await out.response().arrayBuffer());
  }

  if (theme.fullBleed) {
    let canvas = env.IMAGES.input(bytesToStream(imgBytes))
      .transform({ width: W, height: H, fit: "cover" });

    if (theme.topText) {
      canvas = canvas.draw(
        makeText(env, theme.topText, theme.text, theme.topText === "VOGUE" ? 130 : 40),
        { left: theme.topText === "VOGUE" ? 290 : 44, top: 36 }
      );
    }
    if (theme.bottomText) {
      canvas = canvas.draw(
        makeText(env, theme.bottomText, theme.accent || theme.text, 32),
        { left: 44, bottom: 42 }
      );
    }
    const out = await canvas.output({ format: "image/jpeg", quality: 92 });
    return new Uint8Array(await out.response().arrayBuffer());
  }

  // Framed Polaroid / Card layout
  const topPad = 88;
  const sidePad = 56;
  const bottomPad = 120;
  const photoW = W - sidePad * 2;
  const photoH = H - topPad - bottomPad;

  let canvas = env.IMAGES.input(bytesToStream(makeSolidPng(theme.bg)))
    .transform({ width: W, height: H, fit: "cover" });

  canvas = canvas.draw(
    env.IMAGES.input(bytesToStream(imgBytes)).transform({ width: photoW, height: photoH, fit: "cover" }),
    { left: sidePad, top: topPad }
  );

  if (theme.topText) {
    canvas = canvas.draw(makeText(env, theme.topText, theme.text, 32), {
      left: sidePad,
      top: 28,
    });
  }
  if (theme.bottomText) {
    canvas = canvas.draw(makeText(env, theme.bottomText, theme.text, 32), {
      left: sidePad,
      bottom: 42,
    });
  }

  const out = await canvas.output({ format: "image/jpeg", quality: 92 });
  return new Uint8Array(await out.response().arrayBuffer());
}
