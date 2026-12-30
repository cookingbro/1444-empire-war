#!/usr/bin/env python3
"""
Expand CK1444 map_geometry.json and src/data/sea_routes.json into a cohesive
1444 Eurasia map (preserving all 106 European provinces intact and adding
18 historically grounded Central/South/East Asian provinces including Ming China).
"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GEO_PATH = ROOT / "data" / "map_geometry.json"
SEA_PATH = ROOT / "src" / "data" / "sea_routes.json"


def organic_poly(cx, cy, rx, ry, seed=1, n=14):
    """Generate a natural, slightly irregular organic SVG polygon path."""
    pts = []
    for i in range(n):
        ang = (2 * math.pi * i) / n
        wobble = 1.0 + 0.14 * math.sin(ang * 3 + seed) + 0.08 * math.cos(ang * 5 - seed * 1.7)
        x = cx + rx * wobble * math.cos(ang)
        y = cy + ry * wobble * math.sin(ang)
        pts.append((round(x, 1), round(y, 1)))
    d = f"M {pts[0][0]} {pts[0][1]} " + " ".join(f"L {x} {y}" for x, y in pts[1:]) + " Z"
    return d


NEW_PROVINCES = [
    # Central Asia & Steppe
    ("khorasan",    "呼羅珊",   "Khorasan",    "TIM", "hills",     11, 1245, 545, 62, 48, 1.1, ["persia", "transoxiana", "delhi"]),
    ("transoxiana", "撒馬爾罕", "Samarkand",   "TIM", "plains",    14, 1275, 435, 60, 48, 2.3, ["persia", "nogai", "khorasan", "chagatai"]),
    ("chagatai",    "亦力把里", "Moghulistan", "CHG", "mountains",  9, 1405, 395, 72, 52, 3.4, ["nogai", "transoxiana", "oirat", "hexi", "tibet"]),
    ("oirat",       "瓦剌和林", "Oirat",       "OIR", "steppe",    10, 1525, 275, 92, 58, 4.5, ["nogai", "chagatai", "hexi", "beijing", "liaodong"]),
    ("tibet",       "烏思藏",   "Tibet",       "TIB", "mountains",  8, 1455, 515, 72, 46, 5.6, ["chagatai", "delhi", "bengal", "bashu", "hexi"]),

    # South Asia
    ("delhi",       "德里",     "Delhi",       "DLH", "plains",    15, 1365, 600, 62, 48, 6.7, ["khorasan", "tibet", "bengal", "vijayanagar"]),
    ("bengal",      "孟加拉",   "Bengal",      "BNG", "forest",    14, 1500, 635, 56, 44, 7.8, ["delhi", "tibet", "vijayanagar", "dai_viet"]),
    ("vijayanagar", "毗奢耶",   "Vijayanagar", "VIJ", "hills",     13, 1400, 725, 56, 54, 8.9, ["delhi", "bengal"]),

    # 1444 Ming Empire Homeland (7 core provinces)
    ("hexi",        "河西走廊", "Hexi",        "MNG", "desert",    11, 1555, 415, 58, 44, 9.1, ["chagatai", "oirat", "tibet", "guanzhong"]),
    ("guanzhong",   "關中西安", "Guanzhong",   "MNG", "hills",     15, 1655, 440, 56, 44, 10.2, ["hexi", "beijing", "nanjing", "bashu"]),
    ("beijing",     "京師順天", "Beijing",     "MNG", "plains",    19, 1745, 365, 56, 44, 11.3, ["oirat", "liaodong", "guanzhong", "nanjing"]),
    ("liaodong",    "遼東都司", "Liaodong",    "MNG", "forest",    12, 1840, 315, 54, 42, 12.4, ["oirat", "beijing", "joseon"]),
    ("nanjing",     "應天南京", "Nanjing",     "MNG", "plains",    20, 1770, 475, 56, 46, 13.5, ["beijing", "guanzhong", "bashu", "lingnan"]),
    ("bashu",       "巴蜀成都", "Bashu",       "MNG", "mountains", 14, 1615, 535, 58, 46, 14.6, ["tibet", "guanzhong", "nanjing", "lingnan", "dai_viet"]),
    ("lingnan",     "嶺南廣州", "Lingnan",     "MNG", "forest",    17, 1720, 595, 62, 46, 15.7, ["nanjing", "bashu", "dai_viet"]),

    # East & Southeast Asia Neighbors
    ("dai_viet",    "昇龍大越", "Dai Viet",    "DAI", "forest",    12, 1615, 650, 46, 48, 16.8, ["bengal", "bashu", "lingnan"]),
    ("joseon",      "漢城朝鮮", "Joseon",      "KOR", "hills",     13, 1910, 395, 34, 48, 17.9, ["liaodong"]),
    ("kyoto",       "京都幕府", "Kyoto",       "JPN", "mountains", 15, 2025, 435, 36, 56, 19.0, []),
]

NEW_SEA_ROUTES = [
    ["lingnan", "kyoto"],
    ["lingnan", "joseon"],
    ["joseon", "kyoto"],
    ["lingnan", "bengal"],
    ["bengal", "vijayanagar"],
]


def main():
    geo = json.loads(GEO_PATH.read_text(encoding="utf-8"))
    sea = json.loads(SEA_PATH.read_text(encoding="utf-8"))

    # 1. Remove temporary silk_road_ming if present
    remove_ids = {"silk_road_ming"} | {p[0] for p in NEW_PROVINCES}
    geo["provinces"] = [p for p in geo["provinces"] if p["id"] not in remove_ids]
    for p in geo["provinces"]:
        p["neighbors"] = [n for n in p.get("neighbors", []) if n not in remove_ids]
        p["seaNeighbors"] = [n for n in p.get("seaNeighbors", []) if n not in remove_ids]

    # 2. Add 18 Eurasia provinces
    for pid, name, name_en, realm, terrain, dev, cx, cy, rx, ry, seed, nbs in NEW_PROVINCES:
        geo["provinces"].append({
            "id": pid,
            "name": name,
            "nameEn": name_en,
            "realm": realm,
            "terrain": terrain,
            "dev": dev,
            "x": cx,
            "y": cy,
            "labelPos": [cx, cy],
            "area": int(math.pi * rx * ry * 0.7),
            "d": organic_poly(cx, cy, rx, ry, seed=seed),
            "neighbors": list(nbs),
            "seaNeighbors": [],
        })

    # 3. Ensure bidirectional land neighbors
    pmap = {p["id"]: p for p in geo["provinces"]}
    for p in geo["provinces"]:
        for nb in list(p["neighbors"]):
            if nb in pmap and p["id"] not in pmap[nb]["neighbors"]:
                pmap[nb]["neighbors"].append(p["id"])

    # 4. Sync sea routes (both sea_routes.json and seaNeighbors)
    existing_sea_keys = {tuple(sorted((a, b))) for a, b in sea["routes"] if a not in remove_ids and b not in remove_ids}
    clean_routes = [[a, b] for a, b in sea["routes"] if a not in remove_ids and b not in remove_ids]
    for a, b in NEW_SEA_ROUTES:
        k = tuple(sorted((a, b)))
        if k not in existing_sea_keys:
            clean_routes.append([a, b])
            existing_sea_keys.add(k)

    for a, b in clean_routes:
        if a in pmap and b in pmap:
            if b not in pmap[a]["seaNeighbors"]:
                pmap[a]["seaNeighbors"].append(b)
            if a not in pmap[b]["seaNeighbors"]:
                pmap[b]["seaNeighbors"].append(a)

    geo["seaLinks"] = clean_routes
    sea["routes"] = clean_routes

    GEO_PATH.write_text(json.dumps(geo, ensure_ascii=False), encoding="utf-8")
    SEA_PATH.write_text(json.dumps(sea, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Eurasia map ready: {len(geo['provinces'])} provinces, {len(clean_routes)} sea routes")


if __name__ == "__main__":
    main()
