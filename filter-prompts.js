// Maps Locket filter IDs / prompt slugs from raw-rc.json into detailed English
// image-editing prompts optimized for Cloudflare Workers AI FLUX.2 (flux-2-klein-9b).

const EXACT_PROMPTS = {
  // --- AI Weather / Lighting / Seasonal (stk_*) ---
  frosty:
    "Keep the exact person and face from image 0. Add soft falling snowflakes, frosty winter atmosphere, cool icy blue lighting, subtle frost sparkles on hair and clothes, cozy winter photography.",
  stk_dio_frosty:
    "Keep the exact person and face from image 0. Add soft falling snowflakes, frosty winter atmosphere, cool icy blue lighting, subtle frost sparkles on hair and clothes, cozy winter photography.",
  lamvdd_mua_roi:
    "Keep the exact person and face from image 0. Add realistic falling rain drops, wet glossy reflections, moody cinematic rainy day lighting with soft bokeh lights in the background.",
  lamvdd_la_mua_thu:
    "Keep the exact person and face from image 0. Surround the scene with warm golden and orange autumn maple leaves gently falling through warm afternoon sunlight.",
  lamvdd_troi_giong_bao:
    "Keep the exact person and face from image 0. Transform the background into a dramatic stormy sky with dark clouds, distant lightning flashes, windy hair and dramatic moody rim lighting.",
  lamvdd_nang_cuc:
    "Keep the exact person and face from image 0. Add bright golden summer sunshine, dreamy warm lens flare, sun-kissed glowing skin and vibrant sunny daylight.",
  lamvdd_binh_minh:
    "Keep the exact person and face from image 0. Bathe the scene in soft pastel pink and warm golden sunrise morning light, peaceful dreamy dawn atmosphere.",
  lamvdd_hoang_hon:
    "Keep the exact person and face from image 0. Bathe the entire photo in rich warm orange and violet golden-hour sunset lighting with soft cinematic glow.",
  lamvdd_cau_vong:
    "Keep the exact person and face from image 0. Add a soft dreamy rainbow light prism refraction across the photo and a bright natural rainbow in the background sky.",

  // --- AI Costumes & Fun Transformations ---
  lamvdd_grab:
    "Keep the exact person and face from image 0. Dress them in a bright green delivery driver jacket and matching green helmet, realistic street photography in Vietnam.",
  lamvdd_shopeefood:
    "Keep the exact person and face from image 0. Dress them in a vibrant orange-red food delivery jacket and matching helmet, natural candid street photo.",
  lamvdd_hot_rac:
    "Keep the exact person and face from image 0. Dress them in a reflective neon-green sanitation worker vest and cap, candid playful outdoor lighting.",
  lamvdd_bo_cam:
    "Keep the exact person and face from image 0. Dress them in a bright orange jumpsuit with fun stylized lighting, keeping their exact face and expression.",
  lamvdd_ria_mep:
    "Keep the exact person and face from image 0. Add a realistic classic curled gentleman mustache on their upper lip, natural lighting matching the photo.",
  lamvdd_mat_na_long_vu:
    "Keep the exact person and face from image 0. Add an ornate Venetian masquerade feather eye mask with gold filigree and colorful feathers, glamorous lighting.",
  lamvdd_minh_la_lop:
    "Keep the exact person and face from image 0. Playfully frame the person peeking out from inside a black rubber car tire, realistic studio lighting and humor.",
  lamvdd_cong_chua_phong_tro:
    "Keep the exact person and face from image 0. Dress them in a sparkling pastel pink princess gown and glittering tiara inside a cozy aesthetic bedroom with fairy lights.",
  lamvdd_hoang_tu_phong_tro:
    "Keep the exact person and face from image 0. Dress them in a royal white and gold prince jacket with a small golden crown inside a cozy room with warm fairy lights.",

  // --- AI 3D / Toy / Trend TikTok ---
  lamvdd_mo_hinh:
    "Transform the person from image 0 into a cute highly detailed miniature collectible PVC figurine standing on a round acrylic display base on a wooden desk, keeping their exact likeness, hairstyle and outfit, macro photography with shallow depth of field.",
  lamvdd_hop_action_figure:
    "Transform the person from image 0 into a realistic collectible action figure sealed inside a clear plastic blister pack retail toy box with colorful cardboard backing and mini accessories, preserving their exact face, hair and outfit.",
  lamvdd_nhan_vat_lego:
    "Transform the person from image 0 into a cute glossy plastic LEGO minifigure with matching hairstyle, outfit and expression, macro toy photography with soft studio lighting.",
  lamvdd_hoat_hinh_3d:
    "Transform the person from image 0 into an adorable high-end 3D animated Pixar/Disney style character, preserving their facial features, hairstyle, clothing and pose, soft cinematic 3D render.",
  lamvdd_polaroid_treo_anh:
    "Place the exact photo from image 0 inside a crisp white vintage Polaroid instant photo print clipped with a tiny wooden clothespin onto a cozy fairy-light string against a warm blurred background.",
  lamvdd_nam_moi_2027:
    "Keep the exact person and face from image 0. Surround them with festive golden fireworks, sparkling confetti, warm red and gold New Year glow, and bold stylish gold typography reading 'HAPPY NEW YEAR 2027'.",

  // --- Classic Locket AI Filters (stk_dio_*) ---
  bye_brows: "Keep the exact person and face from image 0, realistically remove their eyebrows cleanly and naturally while keeping everything else identical.",
  braces: "Keep the exact person and face from image 0, add realistic shiny silver metallic dental braces on their teeth if smiling, natural lighting.",
  tatted: "Keep the exact person and face from image 0, add stylish artistic black-and-grey aesthetic tattoos on their neck, arms and collarbone.",
  beard: "Keep the exact person and face from image 0, add a realistic well-groomed full beard and mustache matching their hair color.",
  bearded: "Keep the exact person and face from image 0, add a festive fluffy white Santa beard and cozy winter glow.",
  buns: "Keep the exact person and face from image 0, style their hair into two cute high space buns, keeping their face and outfit unchanged.",
  mohawk: "Keep the exact person and face from image 0, style their hair into a bold punk mohawk hairstyle.",
  bob_cut: "Keep the exact person and face from image 0, style their hair into a sleek chic chin-length bob haircut.",
  bowling_ball: "Keep the exact person and face from image 0, make their head completely smooth and shiny bald like a polished bowling ball, playful realistic lighting.",
  blonde_bleached: "Keep the exact person and face from image 0, dye their hair bright platinum bleached blonde, realistic hair texture.",
  princess: "Keep the exact person and face from image 0, add a sparkling diamond princess tiara, dreamy soft pink sparkle bokeh and magical fairy-tale lighting.",
  cash_money: "Keep the exact person and face from image 0, surround them with flying crisp dollar bills raining down in the air, luxury flash photography.",
  slimed: "Keep the exact person and face from image 0, add glossy bright neon-green Nickelodeon-style slime dripping playfully over their head and shoulders.",
  happy_birthday: "Keep the exact person and face from image 0, add a cute colorful birthday party cone hat, floating balloons, falling confetti and 'HAPPY BIRTHDAY' festive glow.",
  disco_lights: "Keep the exact person and face from image 0, illuminate the scene with vibrant pink, purple and cyan disco ball light beams, glittering lens flares and retro club party vibe.",
  flower_crown: "Keep the exact person and face from image 0, place a lush delicate floral crown of pastel daisies and roses on their head, soft dreamy sunlight.",
  cutesy: "Keep the exact person and face from image 0, add rosy pastel blush, tiny heart sparkles, soft dreamy kawaii glow and pastel aesthetic.",
  sticker_face: "Keep the exact person and face from image 0, place cute colorful Y2K star, heart, butterfly and smiley face stickers playfully on their cheeks and nose.",
  love_bug: "Keep the exact person and face from image 0, surround them with floating glossy pink and red 3D hearts, soft romantic pink lighting.",
  cowboy_cowgirl: "Keep the exact person and face from image 0, add a stylish brown leather cowboy hat and warm western golden-hour lighting.",
  giraffe: "Keep the exact person and face from image 0, add cute plush giraffe ears headband and warm safari golden sunlight.",
  wedding: "Keep the exact person and face from image 0, add a delicate white lace wedding veil, soft romantic bokeh, and dreamy white rose petals.",
  clown: "Keep the exact person and face from image 0, add playful colorful circus clown makeup with a cute red nose and colorful confetti.",
  sweet_hearts: "Keep the exact person and face from image 0, add pastel candy heart stickers floating around them with soft sweet pink aesthetic.",
  elf_cutout: "Keep the exact person and face from image 0, add a cute green and red Christmas elf hat with pointy elf ears and festive holiday lights.",
  santa_cutout: "Keep the exact person and face from image 0, add a fluffy red and white Santa Claus hat, cozy Christmas bokeh lights and gentle snow.",
  easter_bunney_cutout: "Keep the exact person and face from image 0, add cute fluffy white and pink bunny ears headband with pastel spring flowers.",
  leprechaun: "Keep the exact person and face from image 0, add a green St. Patrick's Day leprechaun top hat with golden shamrock sparkles.",
  easter_chick_cutout: "Keep the exact person and face from image 0, surround them with adorable fluffy yellow baby chicks and pastel spring flowers.",
  lucky_face: "Keep the exact person and face from image 0, add cute four-leaf clover cheek stickers and sparkling lucky green-gold bokeh.",

  // --- Magazine / UI / Trendy Single Photo Frames (khung_new_*) ---
  khung_new_vogue_mag:
    "Keep the exact photo and person from image 0 as the full-bleed cover portrait of a glossy luxury fashion magazine. Add bold crisp white serif masthead text 'VOGUE' across the top, subtle magazine cover headlines on the sides, and a clean barcode in the bottom corner.",
  khung_new_love_letter:
    "Frame the exact photo from image 0 inside a romantic vintage cream parchment love letter border with delicate red wax seal, dried rose petals, and soft handwritten cursive accents.",
  khung_new_iphone_cam:
    "Keep the exact photo from image 0 and overlay a clean authentic iPhone Camera viewfinder UI around the edges: top flash/live icons, bottom shutter button, 'PHOTO' yellow label, and 1x zoom indicator.",
  khung_new_digicam_ccd:
    "Give the exact photo from image 0 a nostalgic 2006 digital CCD camera look with subtle flash glow, slight film grain, and a crisp orange digital date stamp '2006 12 19' plus green battery and REC icon in the corners.",
  khung_new_ig_story:
    "Frame the exact photo from image 0 inside a sleek Instagram Story interface with thin top progress bar, small profile avatar header, and bottom heart/message bar.",
  khung_new_apple_music:
    "Frame the exact photo from image 0 as album artwork inside a sleek frosted-glass Apple Music now-playing card with clean playback controls, progress bar and soft blurred background.",
  khung_new_spotify_glass:
    "Frame the exact photo from image 0 inside a translucent glassmorphic Spotify music player card with green play button, progress bar, heart icon and soft blurred glow.",
  khung_new_mac_window:
    "Place the exact photo from image 0 inside a cute retro classic macOS desktop window frame with red-yellow-green traffic light buttons, title bar and subtle pixel shadow.",
  khung_new_film_kodak:
    "Frame the exact photo from image 0 inside an authentic 35mm Kodak Portra 400 analog film strip border with sprocket holes on the sides, warm nostalgic film grain and orange 'KODAK 400' edge markings.",
  khung_new_neon_arcade:
    "Frame the exact photo from image 0 inside a glowing retro cyberpunk neon arcade cabinet screen border with cyan and magenta neon grid lines and 'PLAYER 1' pixel HUD.",
  khung_new_wanted_poster:
    "Place the exact photo from image 0 inside a distressed vintage Wild West parchment 'WANTED' poster frame with bold western serif typography 'WANTED' at top and 'REWARD $1,000,000' at bottom.",
  khung_new_boarding_pass:
    "Place the exact photo from image 0 inside a stylish First Class airline boarding pass ticket frame with barcode, airplane icon, 'FIRST CLASS' header and minimalist travel graphics.",
  khung_new_receipt_love:
    "Place the exact photo from image 0 inside a cute thermal paper shopping receipt frame with dotted lines, small heart icons, barcode and neat printed receipt text.",
  khung_new_youtube_vid:
    "Keep the exact photo from image 0 and overlay a clean YouTube video player UI with red progress bar at the bottom, play/pause and fullscreen icons.",

  // --- New Trend TikTok AI ---
  ai_trend_ghibli:
    "Transform the photo from image 0 into a lush hand-painted Studio Ghibli anime film frame, preserving the exact person, face, hairstyle, pose and setting, with soft warm sunlight, painterly brush textures and dreamy Miyazaki atmosphere.",
  ai_trend_clay_3d:
    "Transform the person and scene from image 0 into a cute tactile handmade stop-motion 3D clay figurine world, keeping their exact likeness, hairstyle and outfit, soft studio lighting and matte clay texture.",
  ai_trend_chibi_blindbox:
    "Transform the person from image 0 into an adorable Pop Mart style glossy vinyl chibi blind-box collectible toy figure standing on a pastel display stand, preserving their exact hairstyle, outfit and cute expression, soft studio macro photography.",
  ai_trend_ps2_retro:
    "Transform the person and scene from image 0 into a nostalgic early-2000s PlayStation 2 video game character render with subtle low-poly charm, retro CRT lighting and authentic 2002 console game aesthetic, keeping their exact likeness and outfit.",
  ai_trend_snoopy_comic:
    "Transform the person and scene from image 0 into a charming classic hand-inked vintage newspaper comic strip illustration with clean black outlines, warm pastel watercolor fills and cozy retro comic vibe.",

  // --- New AI Filters ---
  ai_filter_anime_90s:
    "Transform the photo from image 0 into a nostalgic 1990s Japanese cel-shaded anime movie still with soft halation glow, expressive anime eyes, warm film grain and cinematic lighting, keeping their exact likeness, hair and outfit.",
  ai_filter_cyberpunk:
    "Keep the exact person and face from image 0. Re-light the scene in dramatic futuristic cyberpunk neon pink, electric cyan and violet city night lighting with subtle holographic bokeh and cinematic rain reflections.",
  ai_filter_oil_painting:
    "Transform the photo from image 0 into a museum-quality classical oil painting on textured canvas with rich impasto brushstrokes, warm Renaissance dramatic lighting, preserving the person's exact face and pose.",
  ai_filter_watercolor:
    "Transform the photo from image 0 into a delicate dreamy pastel watercolor illustration on textured cold-press paper with soft bleeding color washes and gentle poetic light, preserving their exact likeness.",
  ai_filter_korean_snow:
    "Keep the exact person and face from image 0. Place them in a romantic Korean winter drama scene with gentle falling snowflakes, soft cold pastel blue-white lighting, rosy cheeks and cinematic shallow depth of field.",
  ai_filter_golden_cinema:
    "Keep the exact person and face from image 0. Bathe the entire photo in breathtaking warm cinematic golden-hour sunset sunlight with natural warm lens flare, soft film grain and rich Kodak Vision3 movie color grading.",
  ai_filter_y2k_flash:
    "Keep the exact person and face from image 0. Apply authentic 2000s Y2K disposable flash photography lighting with glossy highlights, cool retro contrast, subtle star sparkles and nostalgic film grain.",
  ai_filter_dark_gothic:
    "Keep the exact person and face from image 0. Transform the atmosphere into a moody high-fashion dark aesthetic portrait with dramatic chiaroscuro rim lighting, deep shadows, silver-blue tones and editorial magazine polish.",
  ai_filter_dreamy_angel:
    "Keep the exact person and face from image 0. Surround them with a soft ethereal heavenly glow, delicate translucent white angel wings behind their shoulders, warm pearlescent bokeh and dreamy pastel clouds.",
  ai_filter_sketch_pencil:
    "Transform the photo from image 0 into a highly detailed fine-art graphite pencil sketch on warm cream sketchbook paper with expressive cross-hatching shading, keeping the person's exact likeness and expression.",

  // --- Kawaii / Special Trend Overlays ---
  wanted_breaking_news:
    "Keep the exact photo from image 0 and add a realistic TV Breaking News broadcast graphic overlay with a bold red 'BREAKING NEWS' lower-third banner and live badge in the top corner.",
  emotional_receipt_pos:
    "Frame the exact photo from image 0 inside a cute aesthetic emotional receipt card with neat printed mood items, barcode and soft pastel paper texture.",
  cctv_security_cam:
    "Keep the exact photo from image 0 with subtle surveillance camera color grading, slight scanlines, blinking red '● REC' indicator, 'CAM 01' label and monospace timestamp in the corners.",
  jp_purikura_kawaii:
    "Keep the exact person from image 0 and decorate the photo like a cute Japanese Purikura sticker booth print with sparkly pastel hearts, stars, ribbons and kawaii doodles around the border.",
  kawaii_stat_card:
    "Frame the exact photo from image 0 inside a cute pastel pink anime-style character stat card with sparkling hearts, stars and clean cute stat bars.",
  pastel_cloud_puppy:
    "Keep the exact person from image 0, add adorable fluffy pastel puppy ears, soft dreamy cotton-candy clouds and tiny sparkles around the frame.",
  crush_notification_lockscreen:
    "Keep the exact photo from image 0 as a dreamy iPhone lockscreen wallpaper with clean iOS clock at the top and a cute frosted-glass notification banner from Crush with a heart icon.",
  kawaii_neko_cat_ears:
    "Keep the exact person from image 0, add cute fluffy pink-and-white cat ears, soft pastel blush, tiny paw stickers and sparkly kawaii border.",
  kawaii_cyber_devil:
    "Keep the exact person from image 0, add cute glossy Y2K cyber devil horns, metallic silver star sparkles and cool purple-black aesthetic frame.",
  kawaii_choco_bear:
    "Keep the exact person from image 0 inside a cozy warm bakery teddy-bear frame with cute plush bear ears, brown gingham border and sweet pastry doodles.",
  kawaii_angel_halo:
    "Keep the exact person from image 0, add a softly glowing golden angel halo, delicate dreamy blue clouds and shimmering white sparkle frame.",

  // --- 4-Cut Photobooths (ptb_new_*) ---
  ptb_new_kuromi_4cut:
    "Create a cute 2x2 four-panel Korean photobooth grid featuring 4 adorable poses of the exact same person from image 0, framed in a black-and-lavender Kuromi gothic kawaii border with purple bows, skulls and stars.",
  ptb_new_cinnamoroll_4cut:
    "Create a cute 2x2 four-panel Korean photobooth grid featuring 4 adorable poses of the exact same person from image 0, framed in a pastel baby-blue fluffy cloud Cinnamoroll kawaii border with white ribbons and sparkles.",
  ptb_new_pompompurin_4cut:
    "Create a cute 2x2 four-panel Korean photobooth grid featuring 4 adorable poses of the exact same person from image 0, framed in a creamy pastel yellow pudding Pompompurin kawaii border with caramel brown accents.",
  ptb_new_loopy_4cut:
    "Create a cute 2x2 four-panel Korean photobooth grid featuring 4 adorable poses of the exact same person from image 0, framed in a soft pastel pink Loopy beaver kawaii border with cute pink hearts and stars.",
  ptb_new_chiikawa_4cut:
    "Create a cute 2x2 four-panel Korean photobooth grid featuring 4 adorable poses of the exact same person from image 0, framed in a sweet pastel cream and pink Chiikawa kawaii sticker border.",
  ptb_new_matcha_4cut:
    "Create a stylish 2x2 four-panel Korean photobooth grid featuring 4 cute poses of the exact same person from image 0, framed in a creamy sage-green matcha latte aesthetic border with minimal cafe doodles.",
  ptb_new_newspaper_4cut:
    "Create a chic 2x2 four-panel photobooth grid featuring 4 stylish poses of the exact same person from image 0, framed inside a vintage monochrome aesthetic newspaper layout with classic serif headlines.",
  ptb_new_cyber_y2k_4cut:
    "Create a trendy 2x2 four-panel Korean photobooth grid featuring 4 cool poses of the exact same person from image 0, framed in a metallic liquid-chrome silver Y2K border with cyber stars and sparkles.",
  ptb_new_cherry_ribbon_4cut:
    "Create a cute 2x2 four-panel Korean photobooth grid featuring 4 sweet poses of the exact same person from image 0, framed in a white coquette border decorated with glossy red cherries and satin red ribbons.",
  ptb_new_sakura_jp_4cut:
    "Create a dreamy 2x2 four-panel Japanese photobooth grid featuring 4 cute poses of the exact same person from image 0, framed in a soft pastel pink cherry blossom sakura petal border.",
  ptb_new_polaroid_tape_4cut:
    "Create an aesthetic 2x2 four-panel Polaroid collage featuring 4 cute poses of the exact same person from image 0, taped with cute pastel washi tape onto a clean scrapbook background.",
  ptb_new_starry_dream_4cut:
    "Create a dreamy 2x2 four-panel Korean photobooth grid featuring 4 poses of the exact same person from image 0, framed in a deep midnight-blue starry night border with glowing golden crescent moons and stars.",
  ptb_new_coquette_lace_4cut:
    "Create a romantic 2x2 four-panel Korean photobooth grid featuring 4 sweet poses of the exact same person from image 0, framed in delicate white vintage lace, pearls and pastel pink satin bows.",
};

function humanizeSlug(slug) {
  return String(slug || "")
    .replace(/^(ptb_new_|ptb_lamvdd_|ptb_|pb_uni_|pb_hh_|pb_cute_|pb_|khung_new_|khung_tet_|khung_lamvdd_|khung_|cmt_|celeb_|stk_dio_|stk_lamvdd_|stk_|stranger_)/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildFilterPrompt(rawPrompt, filterId) {
  const id = String(filterId || "").trim().toLowerCase();
  const raw = String(rawPrompt || "").trim();
  const rawLower = raw.toLowerCase();

  // 1. Exact curated match by filter_id or prompt slug
  if (id && EXACT_PROMPTS[id]) return EXACT_PROMPTS[id];
  if (rawLower && EXACT_PROMPTS[rawLower]) return EXACT_PROMPTS[rawLower];

  // 2. If user typed a real custom free-text prompt (contains spaces and not just an internal ID)
  if (raw && raw.includes(" ") && !/^[a-z0-9_]+$/i.test(raw)) {
    return `Keep the exact person and facial identity from image 0. Apply this creative photo edit naturally: ${raw}`;
  }

  const key = id || rawLower;
  const theme = humanizeSlug(key) || "aesthetic pastel";

  // 3. Smart prefix-based prompt generation for all remaining IDs in raw-rc.json
  if (key.startsWith("ptb_") || key.startsWith("pb_") || key.includes("4cut") || key.includes("2x2") || key.includes("photobooth")) {
    if (key.startsWith("pb_uni_")) {
      const uni = theme.toUpperCase();
      return `Create a crisp 2x2 four-panel Korean photobooth collage featuring 4 cheerful poses of the exact same person from image 0, framed in a clean university student photobooth border themed for '${uni}' with graduation cap icons and crisp typography.`;
    }
    return `Create a crisp 2x2 four-panel Korean photobooth collage featuring 4 cute natural poses of the exact same person from image 0, framed in a decorative '${theme}' aesthetic photobooth border with cute matching stickers and clean layout.`;
  }

  if (key.startsWith("khung_tet_")) {
    return `Keep the exact person and photo from image 0 in the center and wrap it in a festive Vietnamese Lunar New Year (Tet) red and gold decorative frame themed around '${theme}', with apricot blossoms, lanterns and sparkling gold accents.`;
  }

  if (key.startsWith("khung_") || key.startsWith("cmt_") || key.startsWith("stranger_")) {
    return `Keep the exact person and photo from image 0 clearly preserved in the center, and surround it with a stylish decorative photo frame themed around '${theme}', clean edges, crisp aesthetic graphics and balanced lighting.`;
  }

  if (key.startsWith("celeb_")) {
    return `Keep the exact person and face from image 0 taking a fun candid flash-photography selfie with a friendly stylish Vietnamese celebrity companion in a vibrant party/event setting, realistic natural lighting and skin tones.`;
  }

  return `Keep the exact person and facial identity from image 0. Apply a stylish, high-quality '${theme}' photo filter and visual effect naturally while preserving composition and realism.`;
}
