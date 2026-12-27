#!/usr/bin/env python3
"""
Slice all 6 Nano Banana 2x2 Renaissance oil portrait sheets + 7 single portraits
into 31 completely unique, crisp 192x192 portraits + title war-room backdrop,
and export to /home/antigravity/ck1444/data/portraits.json.
"""
import base64
import glob
import io
import json
import os
from PIL import Image

BRAIN = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/3339cdf8-8553-4588-a9e8-b1b32f2aebd6"
OUT_JSON = "/home/antigravity/ck1444/data/portraits.json"

SINGLES = {
    "france_charles":   ("portrait_western_king_*.jpg", (192, 192), 82),
    "austria_frederick": ("portrait_imperial_emperor_*.jpg", (192, 192), 82),
    "byzantium_john":   ("portrait_byzantine_emperor_*.jpg", (192, 192), 82),
    "ottoman_mehmed":   ("portrait_ottoman_sultan_*.jpg", (192, 192), 82),
    "venice_foscari":   ("portrait_italian_doge_*.jpg", (192, 192), 82),
    "teutonic_konrad":  ("portrait_crusader_grandmaster_*.jpg", (192, 192), 82),
    "pope_eugene":      ("portrait_pope_cardinal_*.jpg", (192, 192), 82),
    "title_bg":         ("ck1444_title_bg_*.jpg", (960, 540), 76),
}

# Each 2x2 sheet: [top-left, top-right, bottom-left, bottom-right]
SHEETS = [
    ("portraits_sheet_1_*.jpg", ["florence_cosimo", "wallachia_vlad", "albania_skanderbeg", "scotland_james"]),
    ("portraits_sheet_2_*.jpg", ["granada_muhammad", "burgundy_philip", "castile_juan", "poland_casimir"]),
    ("portraits_sheet_3_*.jpg", ["hungary_hunyadi", "muscovy_vasily", "england_henry", "aragon_alfonso"]),
    ("portraits_sheet_4_*.jpg", ["milan_visconti", "brandenburg_frederick", "mamluk_jaqmaq", "crimea_giray"]),
    ("portraits_sheet_5_*.jpg", ["denmark_christopher", "sweden_karl", "bohemia_george", "portugal_afonso"]),
    ("portraits_sheet_6_*.jpg", ["genoa_adorno", "serbia_brankovic", "timurid_shahrukh", "morocco_haqq"]),
]

def encode_jpg(im, size, q=82):
    im_r = im.resize(size, Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im_r.save(buf, format="JPEG", quality=q, optimize=True)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

def main():
    out = {}
    for key, (pat, size, q) in SINGLES.items():
        matches = sorted(glob.glob(os.path.join(BRAIN, pat)))
        assert matches, f"Missing {pat}"
        im = Image.open(matches[-1]).convert("RGB")
        out[key] = encode_jpg(im, size, q)

    # Slice each 2x2 sheet with a 1.6% inner margin so the thin black dividing line is cleanly trimmed off!
    for pat, keys in SHEETS:
        matches = sorted(glob.glob(os.path.join(BRAIN, pat)))
        assert matches, f"Missing {pat}"
        im = Image.open(matches[-1]).convert("RGB")
        w, h = im.size
        hw, hh = w // 2, h // 2
        pad = int(min(hw, hh) * 0.022)
        quads = [
            (pad, pad, hw - pad, hh - pad),              # top-left
            (hw + pad, pad, w - pad, hh - pad),          # top-right
            (pad, hh + pad, hw - pad, h - pad),          # bottom-left
            (hw + pad, hh + pad, w - pad, h - pad),      # bottom-right
        ]
        for key, box in zip(keys, quads):
            crop = im.crop(box)
            out[key] = encode_jpg(crop, (192, 192), 82)

    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(out, f)

    total_kb = sum(len(v) for v in out.values()) // 1024
    print(f"Exported {len(out) - 1} unique monarch portraits + title_bg ({total_kb} KB total)")

if __name__ == "__main__":
    main()
