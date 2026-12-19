import json
import math
import os
import re
from collections import deque
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = "public/frames"
os.makedirs(OUT_DIR, exist_ok=True)

W, H = 1080, 1080

# Exact 4-cut default positions matching frame-compositor.js (PAD=38, GAP=24, FOOTER=108)
PAD, GAP, FOOTER = 38, 24, 108
CELL_W = (W - PAD * 2 - GAP) // 2  # 490
CELL_H = (H - PAD - FOOTER - GAP) // 2  # 455
FOUR_CUT_SLOTS = [
    (PAD, PAD, PAD + CELL_W, PAD + CELL_H),
    (PAD + CELL_W + GAP, PAD, PAD + CELL_W * 2 + GAP, PAD + CELL_H),
    (PAD, PAD + CELL_H + GAP, PAD + CELL_W, PAD + CELL_H * 2 + GAP),
    (PAD + CELL_W + GAP, PAD + CELL_H + GAP, PAD + CELL_W * 2 + GAP, PAD + CELL_H * 2 + GAP),
]

FONT_ROUNDED = "/System/Library/Fonts/SFNSRounded.ttf"
FONT_SANS = "/System/Library/Fonts/SFNS.ttf"
FONT_MONO = "/System/Library/Fonts/SFNSMono.ttf"
FONT_SERIF = "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"
if not os.path.exists(FONT_SERIF):
    FONT_SERIF = "/System/Library/Fonts/NewYork.ttf" if os.path.exists("/System/Library/Fonts/NewYork.ttf") else FONT_SANS


def load_font(path, size):
    for p in (path, FONT_SANS, FONT_ROUNDED):
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def hex_rgba(h, a=255):
    h = h.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def strip_emoji(text):
    # Remove emoji codepoints that monochrome TTF fonts render as tofu boxes
    return re.sub(r"[\U00010000-\U0010ffff\u2600-\u27bf\ufe0f]", "", str(text or "")).strip()


def draw_pattern_bg(im, bg_hex, pat_hex, pattern="dots"):
    draw = ImageDraw.Draw(im)
    bg = hex_rgba(bg_hex)
    pat = hex_rgba(pat_hex, 95)
    draw.rectangle([0, 0, W, H], fill=bg)
    if pattern == "dots":
        for y in range(20, H, 42):
            off = 21 if (y // 42) % 2 else 0
            for x in range(20 + off, W, 42):
                draw.ellipse([x - 5, y - 5, x + 5, y + 5], fill=pat)
    elif pattern == "gingham":
        step = 48
        p1 = hex_rgba(pat_hex, 55)
        for x in range(0, W, step * 2):
            draw.rectangle([x, 0, x + step, H], fill=p1)
        for y in range(0, H, step * 2):
            draw.rectangle([0, y, W, y + step], fill=p1)
    elif pattern == "stripes":
        p1 = hex_rgba(pat_hex, 55)
        for i in range(-H, W + H, 44):
            draw.line([(i, 0), (i + H, H)], fill=p1, width=14)
    elif pattern == "grid":
        p1 = hex_rgba(pat_hex, 65)
        for x in range(0, W, 40):
            draw.line([(x, 0), (x, H)], fill=p1, width=2)
        for y in range(0, H, 40):
            draw.line([(0, y), (W, y)], fill=p1, width=2)
    elif pattern == "stars":
        p1 = hex_rgba(pat_hex, 150)
        for i in range(45):
            x = (i * 197 + 31) % W
            y = (i * 313 + 47) % H
            r = 4 + (i % 6)
            draw.polygon([(x, y - r), (x + r * 0.35, y - r * 0.35), (x + r, y), (x + r * 0.35, y + r * 0.35),
                          (x, y + r), (x - r * 0.35, y + r * 0.35), (x - r, y), (x - r * 0.35, y - r * 0.35)], fill=p1)


def draw_sparkle(draw, cx, cy, r, color):
    draw.polygon([
        (cx, cy - r), (cx + r * 0.28, cy - r * 0.28),
        (cx + r, cy), (cx + r * 0.28, cy + r * 0.28),
        (cx, cy + r), (cx - r * 0.28, cy + r * 0.28),
        (cx - r, cy), (cx - r * 0.28, cy - r * 0.28),
    ], fill=color)


def draw_heart(draw, cx, cy, s, color):
    draw.ellipse([cx - s, cy - s * 0.7, cx, cy + s * 0.3], fill=color)
    draw.ellipse([cx, cy - s * 0.7, cx + s, cy + s * 0.3], fill=color)
    draw.polygon([(cx - s * 0.96, cy - s * 0.05), (cx + s * 0.96, cy - s * 0.05), (cx, cy + s * 1.15)], fill=color)


def draw_barcode(draw, x0, y0, bw, bh, color):
    x = x0
    i = 0
    while x < x0 + bw:
        w = 2 + ((i * 7 + 3) % 5)
        if i % 2 == 0 and x + w <= x0 + bw:
            draw.rectangle([x, y0, x + w, y0 + bh], fill=color)
        x += w + 2
        i += 1


def punch_rounded_slots(im, slots, radius=20, border_color=None, border_width=5):
    # Create an alpha mask with transparent holes at slots
    mask = Image.new("L", (W, H), 255)
    mdraw = ImageDraw.Draw(mask)
    for (x0, y0, x1, y1) in slots:
        mdraw.rounded_rectangle([x0, y0, x1, y1], radius=radius, fill=0)

    r, g, b, a = im.split()
    new_a = Image.composite(a, Image.new("L", (W, H), 0), mask)
    im.putalpha(new_a)

    if border_color and border_width > 0:
        draw = ImageDraw.Draw(im)
        for (x0, y0, x1, y1) in slots:
            draw.rounded_rectangle([x0, y0, x1, y1], radius=radius, outline=border_color, width=border_width)


def center_text(draw, text, y, font, fill, stroke_fill=None, stroke_width=0):
    bbox = draw.textbbox((0, 0), text, font=font, stroke_width=stroke_width)
    tw = bbox[2] - bbox[0]
    x = (W - tw) // 2
    draw.text((x, y), text, font=font, fill=fill, stroke_fill=stroke_fill, stroke_width=stroke_width)


def build_4cut_frame(fid, name):
    k = fid.lower()
    label = strip_emoji(name) or fid.replace("_", " ").title()
    label_upper = label.upper()[:28]

    # Pick rich palette & pattern per category
    if k.startswith("pb_uni_"):
        uni_palettes = {
            "pb_uni_fpt": ("#FFF7ED", "#FB923C", "#EA580C", "#9A3412", "grid"),
            "pb_uni_hcmut": ("#EFF6FF", "#60A5FA", "#1D4ED8", "#1E3A8A", "grid"),
            "pb_uni_ueh": ("#F0FDFA", "#2DD4BF", "#0F766E", "#115E59", "stripes"),
            "pb_uni_ftu": ("#FEF2F2", "#F87171", "#B91C1C", "#7F1D1D", "stripes"),
            "pb_uni_neu": ("#EFF6FF", "#93C5FD", "#2563EB", "#1E40AF", "dots"),
            "pb_uni_vlu": ("#FEF2F2", "#FCA5A5", "#DC2626", "#7F1D1D", "dots"),
            "pb_uni_hutech": ("#FEFCE8", "#FACC15", "#0284C7", "#0C4A6E", "grid"),
            "pb_uni_uth": ("#ECFDF5", "#34D399", "#047857", "#064E3B", "stripes"),
            "pb_uni_ou": ("#EFF6FF", "#38BDF8", "#0369A1", "#0C4A6E", "dots"),
            "pb_uni_hpuni": ("#FEF2F2", "#FB7185", "#BE123C", "#881337", "stripes"),
            "pb_uni_vmu": ("#F0F9FF", "#38BDF8", "#0369A1", "#082F49", "grid"),
        }
        bg, pat, acc, txt, pat_type = uni_palettes.get(k, ("#EFF6FF", "#60A5FA", "#1D4ED8", "#1E3A8A", "grid"))
    elif "tet" in k or "lunar" in k:
        bg, pat, acc, txt, pat_type = ("#991B1B", "#FACC15", "#FDE047", "#FEF08A", "stars")
    elif "xmas" in k or "christmas" in k or "winter" in k:
        bg, pat, acc, txt, pat_type = ("#14532D", "#DC2626", "#FACC15", "#FEF2F2", "dots")
    elif "denim" in k or "galaxy" in k or "night" in k or "starry" in k:
        bg, pat, acc, txt, pat_type = ("#0F172A", "#38BDF8", "#FACC15", "#F8FAFC", "stars")
    elif "newspaper" in k or "vintage" in k or "ripped" in k or "scrapbook" in k or "polaroid" in k:
        bg, pat, acc, txt, pat_type = ("#F5F0E6", "#D6CFC2", "#57534E", "#292524", "grid")
    elif "kitty" in k or "pink" in k or "hong" in k or "strawberry" in k or "sweet" in k or "fresh" in k or "cherry" in k or "congchua" in k:
        bg, pat, acc, txt, pat_type = ("#FCE7F3", "#F472B6", "#EC4899", "#9D174D", "gingham")
    elif "doraemon" in k or "ca_bien" in k:
        bg, pat, acc, txt, pat_type = ("#E0F2FE", "#38BDF8", "#0284C7", "#0C4A6E", "dots")
    elif "shin" in k or "vang" in k or "banh_ngot" in k or "bean" in k:
        bg, pat, acc, txt, pat_type = ("#FEF3C7", "#F59E0B", "#D97706", "#78350F", "dots")
    elif "chocolate" in k:
        bg, pat, acc, txt, pat_type = ("#451A03", "#B45309", "#FDE68A", "#FEF3C7", "gingham")
    elif "holo" in k or "y2k" in k:
        bg, pat, acc, txt, pat_type = ("#1E1B4B", "#C084FC", "#38BDF8", "#F5D0FE", "stars")
    else:
        bg, pat, acc, txt, pat_type = ("#FDF2F8", "#F9A8D4", "#DB2777", "#831843", "dots")

    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_pattern_bg(im, bg, pat, pat_type)
    draw = ImageDraw.Draw(im)

    # Outer decorative double border
    draw.rounded_rectangle([12, 12, W - 12, H - 12], radius=28, outline=hex_rgba(acc, 200), width=4)

    # Punch 4 transparent photo slots with crisp white/accent border
    punch_rounded_slots(im, FOUR_CUT_SLOTS, radius=18, border_color=hex_rgba("#FFFFFF", 240), border_width=6)

    draw = ImageDraw.Draw(im)
    # Corner cute sparkles & hearts
    acc_rgba = hex_rgba(acc, 230)
    draw_sparkle(draw, 26, 26, 16, acc_rgba)
    draw_sparkle(draw, W - 26, 26, 16, acc_rgba)
    draw_heart(draw, 54, H - 56, 16, acc_rgba)
    draw_heart(draw, W - 54, H - 56, 16, acc_rgba)
    draw_sparkle(draw, 108, H - 48, 12, hex_rgba("#FFFFFF", 220))
    draw_sparkle(draw, W - 108, H - 48, 12, hex_rgba("#FFFFFF", 220))

    # Centered bottom title
    f_title = load_font(FONT_ROUNDED, 44 if len(label_upper) <= 18 else 36)
    center_text(draw, label_upper, H - 84, f_title, fill=hex_rgba(txt), stroke_fill=hex_rgba("#FFFFFF", 220), stroke_width=4)
    return im


def build_single_frame(fid, name):
    k = fid.lower()
    label = strip_emoji(name) or fid.replace("_", " ").title()
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)

    # 1. VOGUE Magazine Cover (full bleed transparent center)
    if k == "khung_new_vogue_mag":
        f_vogue = load_font(FONT_SERIF, 185)
        f_sub = load_font(FONT_SANS, 28)
        f_small = load_font(FONT_SANS, 22)
        # Subtle top gradient scrim for readability
        for y in range(210):
            alpha = int(130 * (1 - y / 210))
            draw.line([(0, y), (W, y)], fill=(0, 0, 0, alpha))
        center_text(draw, "VOGUE", 18, f_vogue, fill=(255, 255, 255, 245))
        draw.text((42, 260), "SPECIAL\nEDITION", font=f_sub, fill=(255, 255, 255, 235))
        draw.text((42, 760), "THE ICON\nISSUE 2026", font=f_sub, fill=(255, 255, 255, 235))
        draw.text((W - 260, 260), "EXCLUSIVE\nPORTRAIT", font=f_sub, fill=(255, 255, 255, 235))
        # White barcode card bottom-right
        draw.rounded_rectangle([W - 220, H - 130, W - 36, H - 36], radius=8, fill=(255, 255, 255, 235))
        draw_barcode(draw, W - 204, H - 116, 152, 54, (15, 15, 15, 255))
        draw.text((W - 202, H - 58), "ISSN 0042-8000", font=f_small, fill=(15, 15, 15, 255))
        return im

    # 2. Kodak 400 Film Strip
    if k == "khung_new_film_kodak":
        draw.rectangle([0, 0, 108, H], fill=(18, 14, 12, 255))
        draw.rectangle([W - 108, 0, W, H], fill=(18, 14, 12, 255))
        draw.rectangle([0, 0, W, 44], fill=(18, 14, 12, 255))
        draw.rectangle([0, H - 44, W, H], fill=(18, 14, 12, 255))
        # Film sprocket holes
        for y in range(62, H - 62, 92):
            draw.rounded_rectangle([24, y, 80, y + 48], radius=10, fill=(245, 245, 240, 220))
            draw.rounded_rectangle([W - 80, y, W - 24, y + 48], radius=10, fill=(245, 245, 240, 220))
        f_film = load_font(FONT_MONO, 24)
        draw.text((126, 10), "KODAK PORTRA 400          36A          EXP 2026", font=f_film, fill=(245, 158, 11, 245))
        draw.text((126, H - 34), "SAFETY FILM 5063          37          LOCKET 35MM", font=f_film, fill=(245, 158, 11, 245))
        return im

    # 3. Spotify / Apple Music / Music Player Glass UI
    if "spotify" in k or "apple_music" in k or k == "khung_lamvdd_nhac":
        is_spotify = "spotify" in k
        accent = (29, 185, 84, 255) if is_spotify else (250, 45, 72, 255)
        brand = "SPOTIFY" if is_spotify else "APPLE MUSIC"
        # Translucent frosted player bar at bottom
        draw.rounded_rectangle([40, H - 250, W - 40, H - 36], radius=32, fill=(18, 18, 22, 205), outline=(255, 255, 255, 70), width=2)
        f_b = load_font(FONT_SANS, 22)
        f_t = load_font(FONT_ROUNDED, 34)
        draw.text((80, H - 224), brand + "  •  NOW PLAYING", font=f_b, fill=accent)
        draw.text((80, H - 186), "Locket Moment Mix", font=f_t, fill=(255, 255, 255, 250))
        # Progress bar
        draw.rounded_rectangle([80, H - 126, W - 80, H - 116], radius=5, fill=(255, 255, 255, 75))
        draw.rounded_rectangle([80, H - 126, 460, H - 116], radius=5, fill=accent)
        draw.ellipse([450, H - 133, 474, H - 109], fill=(255, 255, 255, 255))
        # Play button circle
        draw.ellipse([W // 2 - 32, H - 102, W // 2 + 32, H - 38], fill=(255, 255, 255, 245))
        draw.polygon([(W // 2 - 9, H - 86), (W // 2 - 9, H - 54), (W // 2 + 18, H - 70)], fill=(18, 18, 22, 255))
        draw_heart(draw, W - 104, H - 172, 16, accent)
        return im

    # 4. iPhone Camera UI
    if k == "khung_new_iphone_cam":
        draw.rectangle([0, 0, W, 110], fill=(0, 0, 0, 215))
        draw.rectangle([0, H - 185, W, H], fill=(0, 0, 0, 215))
        f_ui = load_font(FONT_SANS, 28)
        draw.text((48, 38), "HDR     LIVE     4K 60", font=f_ui, fill=(255, 255, 255, 235))
        center_text(draw, "PHOTO", H - 168, load_font(FONT_SANS, 26), fill=(250, 204, 21, 255))
        # Shutter button
        draw.ellipse([W // 2 - 48, H - 118, W // 2 + 48, H - 22], outline=(255, 255, 255, 255), width=6)
        draw.ellipse([W // 2 - 38, H - 108, W // 2 + 38, H - 32], fill=(255, 255, 255, 245))
        # 1x badge
        draw.ellipse([W // 2 - 28, H - 250, W // 2 + 28, H - 194], fill=(0, 0, 0, 140), outline=(250, 204, 21, 230), width=2)
        draw.text((W // 2 - 14, H - 236), "1x", font=load_font(FONT_SANS, 24), fill=(250, 204, 21, 255))
        return im

    # 5. Digicam CCD 2006 / CCTV Security Cam
    if k in ("khung_new_digicam_ccd", "cctv_security_cam"):
        is_cctv = k == "cctv_security_cam"
        c_main = (74, 222, 128, 245) if is_cctv else (251, 146, 60, 245)
        f_m = load_font(FONT_MONO, 34)
        # Corner viewfinder brackets
        L = 64
        for (cx, cy, dx, dy) in [(36, 36, 1, 1), (W - 36, 36, -1, 1), (36, H - 36, 1, -1), (W - 36, H - 36, -1, -1)]:
            draw.line([(cx, cy), (cx + dx * L, cy)], fill=(255, 255, 255, 220), width=5)
            draw.line([(cx, cy), (cx, cy + dy * L)], fill=(255, 255, 255, 220), width=5)
        draw.ellipse([54, 58, 82, 86], fill=(239, 68, 68, 255))
        draw.text((96, 52), "REC  CAM 01" if is_cctv else "CCD 2006  [BAT 98%]", font=f_m, fill=(255, 255, 255, 240))
        draw.text((W - 340, H - 90), "2026-12-19 09:15" if is_cctv else "'06  12  19", font=load_font(FONT_MONO, 38), fill=c_main)
        return im

    # 6. MacOS Retro Window
    if k == "khung_new_mac_window":
        draw.rectangle([0, 0, W, H], fill=(229, 231, 235, 255))
        draw.rounded_rectangle([32, 32, W - 32, H - 32], radius=20, fill=(243, 244, 246, 255), outline=(156, 163, 175, 255), width=4)
        # Traffic lights
        draw.ellipse([64, 56, 92, 84], fill=(239, 68, 68, 255))
        draw.ellipse([106, 56, 134, 84], fill=(245, 158, 11, 255))
        draw.ellipse([148, 56, 176, 84], fill=(34, 197, 94, 255))
        center_text(draw, "LOCKET_PHOTO.JPG", 54, load_font(FONT_MONO, 26), fill=(55, 65, 81, 255))
        punch_rounded_slots(im, [(52, 108, W - 52, H - 64)], radius=12, border_color=(209, 213, 219, 255), border_width=3)
        return im

    # 7. Instagram Story / YouTube Video / Breaking News / Crush Notification
    if k == "khung_new_ig_story":
        draw.rounded_rectangle([36, 30, W - 36, 40], radius=5, fill=(255, 255, 255, 110))
        draw.rounded_rectangle([36, 30, 560, 40], radius=5, fill=(255, 255, 255, 245))
        draw.ellipse([40, 58, 104, 122], fill=(225, 48, 108, 240), outline=(255, 255, 255, 255), width=3)
        draw.text((120, 74), "locket.story  •  2m", font=load_font(FONT_SANS, 28), fill=(255, 255, 255, 245))
        draw.rounded_rectangle([36, H - 108, W - 126, H - 36], radius=36, fill=(0, 0, 0, 120), outline=(255, 255, 255, 180), width=3)
        draw.text((72, H - 88), "Send message...", font=load_font(FONT_SANS, 28), fill=(255, 255, 255, 220))
        draw_heart(draw, W - 74, H - 72, 22, (239, 68, 68, 245))
        return im

    if k == "khung_new_youtube_vid":
        draw.rectangle([0, H - 112, W, H], fill=(15, 15, 15, 210))
        draw.rectangle([36, H - 112, W - 36, H - 102], fill=(255, 255, 255, 90))
        draw.rectangle([36, H - 112, 490, H - 102], fill=(255, 0, 0, 255))
        draw.ellipse([478, H - 119, 502, H - 95], fill=(255, 0, 0, 255))
        draw.polygon([(56, H - 76), (56, H - 36), (92, H - 56)], fill=(255, 255, 255, 255))
        draw.text((120, H - 72), "01:24 / 03:45", font=load_font(FONT_SANS, 28), fill=(255, 255, 255, 240))
        draw.rounded_rectangle([W - 120, H - 76, W - 44, H - 38], radius=6, fill=(255, 0, 0, 240))
        draw.text((W - 102, H - 72), "HD", font=load_font(FONT_SANS, 24), fill=(255, 255, 255, 255))
        return im

    if k == "wanted_breaking_news":
        draw.rounded_rectangle([36, 36, 170, 88], radius=10, fill=(220, 38, 38, 245))
        draw.text((58, 46), "● LIVE", font=load_font(FONT_SANS, 30), fill=(255, 255, 255, 255))
        draw.rectangle([0, H - 180, W, H - 110], fill=(220, 38, 38, 240))
        draw.rectangle([0, H - 110, W, H], fill=(250, 204, 21, 240))
        draw.text((40, H - 166), "BREAKING NEWS", font=load_font(FONT_SANS, 44), fill=(255, 255, 255, 255))
        draw.text((40, H - 84), "TIN NÓNG TRỰC TIẾP TỪ LOCKET • CẬP NHẬT LIÊN TỤC", font=load_font(FONT_SANS, 30), fill=(15, 23, 42, 255))
        return im

    if k == "crush_notification_lockscreen":
        center_text(draw, "09:41", 56, load_font(FONT_ROUNDED, 120), fill=(255, 255, 255, 245))
        draw.rounded_rectangle([44, H - 220, W - 44, H - 56], radius=34, fill=(255, 255, 255, 220), outline=(255, 255, 255, 255), width=3)
        draw_heart(draw, 108, H - 138, 24, (236, 72, 153, 255))
        draw.text((156, H - 190), "Crush  •  bây giờ", font=load_font(FONT_SANS, 28), fill=(15, 23, 42, 255))
        draw.text((156, H - 144), "Nhớ cậu quá, đi ăn không nè?", font=load_font(FONT_SANS, 34), fill=(51, 65, 85, 255))
        return im

    # 8. TikTok / Locket Comment Bubbles (cmt_*)
    if k.startswith("cmt_"):
        draw.rounded_rectangle([48, H - 230, W - 48, H - 48], radius=36, fill=(255, 255, 255, 232), outline=(226, 232, 240, 255), width=3)
        draw.ellipse([80, H - 188, 156, H - 112], fill=(244, 114, 182, 255))
        draw.text((180, H - 196), "Bình luận nổi bật", font=load_font(FONT_SANS, 24), fill=(100, 116, 139, 255))
        draw.text((180, H - 154), label[:32], font=load_font(FONT_ROUNDED, 36), fill=(15, 23, 42, 255))
        draw_heart(draw, W - 104, H - 140, 18, (239, 68, 68, 245))
        return im

    # 9. Receipt / Boarding Pass / Wanted Poster / Arcade / General Framed Single Cards
    if "wanted" in k:
        bg, pat, acc, txt, pat_type = ("#E6D3B3", "#C9B08A", "#78350F", "#451A03", "grid")
        top_t, bot_t = "WANTED", "REWARD $1,000,000"
    elif "receipt" in k:
        bg, pat, acc, txt, pat_type = ("#FAF9F6", "#E5E7EB", "#52525B", "#18181B", "dots")
        top_t, bot_t = "RECEIPT #0019", "TOTAL: 100% CUTE"
    elif "boarding" in k:
        bg, pat, acc, txt, pat_type = ("#F8FAFC", "#BAE6FD", "#0284C7", "#0F172A", "stripes")
        top_t, bot_t = "BOARDING PASS • FIRST CLASS", "GATE 07 • SEAT 1A"
    elif "arcade" in k or "cyber" in k or "lien_quan" in k:
        bg, pat, acc, txt, pat_type = ("#090418", "#22D3EE", "#E879F9", "#22D3EE", "grid")
        top_t, bot_t = label.upper()[:24], "PLAYER 1 • RANK SSS+"
    elif k.startswith("khung_tet_"):
        bg, pat, acc, txt, pat_type = ("#991B1B", "#FACC15", "#FDE047", "#FEF08A", "stars")
        top_t, bot_t = "CHÚC MỪNG NĂM MỚI", label.upper()[:26]
    elif "love_letter" in k or "kitty" in k or "hong" in k or "pastel" in k or "kawaii" in k or "coquette" in k or "purikura" in k:
        bg, pat, acc, txt, pat_type = ("#FCE7F3", "#F472B6", "#EC4899", "#9D174D", "gingham")
        top_t, bot_t = label.upper()[:24], "LOCKET MOMENT"
    elif "am_thuc" in k:
        bg, pat, acc, txt, pat_type = ("#FFF7ED", "#FDBA74", "#EA580C", "#9A3412", "dots")
        top_t, bot_t = label.upper()[:24], "FOODIE REVIEW ★★★★★"
    else:
        bg, pat, acc, txt, pat_type = ("#FFFFFF", "#E2E8F0", "#6366F1", "#1E293B", "dots")
        top_t, bot_t = label.upper()[:24], "LOCKET EDITION"

    draw_pattern_bg(im, bg, pat, pat_type)
    draw = ImageDraw.Draw(im)
    draw.rounded_rectangle([14, 14, W - 14, H - 14], radius=28, outline=hex_rgba(acc, 210), width=5)

    # Punch big centered single photo cutout
    punch_rounded_slots(im, [(68, 112, W - 68, H - 134)], radius=24, border_color=hex_rgba("#FFFFFF", 245), border_width=7)

    draw = ImageDraw.Draw(im)
    draw_sparkle(draw, 44, 56, 18, hex_rgba(acc, 230))
    draw_sparkle(draw, W - 44, 56, 18, hex_rgba(acc, 230))
    draw_heart(draw, 54, H - 68, 16, hex_rgba(acc, 230))
    draw_heart(draw, W - 54, H - 68, 16, hex_rgba(acc, 230))

    center_text(draw, top_t, 36, load_font(FONT_ROUNDED, 44), fill=hex_rgba(txt), stroke_fill=hex_rgba("#FFFFFF", 200), stroke_width=3)
    center_text(draw, bot_t, H - 96, load_font(FONT_ROUNDED, 38), fill=hex_rgba(txt), stroke_fill=hex_rgba("#FFFFFF", 200), stroke_width=3)
    return im


def classify(fid, prompt):
    key = str(fid or prompt or "").strip().lower()
    if not key:
        return "ai"
    if key in ("ptb_lamvdd_cam_2_chieu_trai", "ptb_lamvdd_cam_2_chieu"):
        return "dual_cam"
    if key.startswith(("ptb_", "pb_", "photobooth", "photoboot")) or "4cut" in key or "2x2" in key:
        return "photobooth_4cut"
    if key.startswith(("khung_", "cmt_", "wanted_", "cctv_", "emotional_", "crush_", "jp_", "kawaii_", "pastel_", "stranger_", "sinh_", "sticker_")):
        return "single_frame"
    return "ai"


def main():
    with open("raw-rc.json", "r", encoding="utf-8") as f:
        rc = json.load(f)
    cfg = json.loads(rc["entries"]["camera_filter_config"])

    # Keep any Nano Banana hand-illustrated PNGs already in public/frames/ (don't overwrite them!)
    preserve = {
        "ptb_new_loopy_4cut",
        "ptb_new_kuromi_4cut",
        "ptb_new_cinnamoroll_4cut",
        "ptb_new_sakura_jp_4cut",
        "ptb_new_pompompurin_4cut",
        "ptb_new_chiikawa_4cut",
        "ptb_new_matcha_4cut",
        "ptb_new_cyber_y2k_4cut",
        "ptb_new_cherry_ribbon_4cut",
        "ptb_new_coquette_lace_4cut",
    }

    built = 0
    for item in cfg.get("filters", []):
        fid = item.get("id", "")
        name = item.get("name", "")
        mode = classify(fid, item.get("prompt", ""))
        if mode not in ("photobooth_4cut", "single_frame"):
            continue
        out_path = os.path.join(OUT_DIR, f"{fid}.png")
        if fid in preserve and os.path.exists(out_path):
            continue
        if mode == "photobooth_4cut":
            im = build_4cut_frame(fid, name)
        else:
            im = build_single_frame(fid, name)
        im.save(out_path, "PNG", optimize=True)
        built += 1
    print(f"Built {built} frames into {OUT_DIR}/")


if __name__ == "__main__":
    main()
