#!/usr/bin/env python3
"""
High-precision 1:1 (1200x849) 1444 Europe coastline extractor and organic
historical province partitioner.
Fixes all narrow strait bridges (English Channel, Gibraltar, Messina,
Bosphorus, Danish Straits, Irish Sea) and uses multi-octave organic noise so
inland province borders look like an authentic hand-drawn Paradox atlas.
"""
import json
import math
import os
import re
import heapq
from collections import deque, defaultdict
from PIL import Image, ImageDraw, ImageFilter

REF_PATH = "/home/antigravity/upload/1bd44458-574d-42db-8d98-e3e88ac78e5e/image.png"
HISTORY_JS_PATH = "/home/antigravity/ck1444/src/history_data.js"
OUT_JSON = "/home/antigravity/ck1444/data/map_geometry.json"
OUT_VERIFY = "/home/antigravity/ck1444/data/map_verify.png"

# Work at full 1:1 resolution (1200x849) for razor-sharp islands and straits!
PROVINCES = [
    # Iberia
    ("lisbon", "里斯本", "Lisbon", "POR", 174, 608, 1.05, "plains", 10),
    ("porto", "波爾圖", "Porto", "POR", 184, 560, 1.15, "hills", 8),
    ("leon", "萊昂", "León", "CAS", 224, 554, 0.90, "hills", 9),
    ("toledo", "托雷多", "Toledo", "CAS", 232, 602, 0.85, "plains", 12),
    ("seville", "塞維亞", "Seville", "CAS", 198, 646, 1.05, "plains", 11),
    ("granada", "格拉納達", "Granada", "GRA", 232, 654, 1.35, "mountains", 11),
    ("navarra", "納瓦拉", "Navarra", "NAV", 264, 548, 1.55, "mountains", 7),
    ("aragon", "薩拉戈薩", "Aragon", "ARA", 292, 578, 1.05, "hills", 11),
    ("valencia", "瓦倫西亞", "Valencia", "ARA", 274, 620, 1.10, "plains", 10),
    ("sardinia", "薩丁尼亞", "Sardinia", "ARA", 452, 626, 1.0, "hills", 6),
    ("sicily", "西西里", "Sicily", "ARA", 528, 666, 1.0, "hills", 10),

    # British Isles (100% separated by English Channel & Irish Sea!)
    ("london", "倫敦", "London", "ENG", 342, 382, 0.95, "plains", 15),
    ("york", "約克", "York", "ENG", 334, 336, 0.95, "hills", 10),
    ("wales", "威爾斯", "Wales", "ENG", 302, 368, 1.25, "mountains", 7),
    ("highlands", "蘇格蘭高地", "Highlands", "SCO", 316, 246, 0.90, "mountains", 6),
    ("edinburgh", "愛丁堡", "Edinburgh", "SCO", 320, 290, 1.05, "hills", 9),
    ("dublin", "都柏林", "Dublin", "IRE", 274, 336, 1.05, "plains", 7),
    ("connacht", "康諾特", "Connacht", "IRE", 244, 344, 0.95, "hills", 6),

    # France & Low Countries
    ("normandy", "諾曼第", "Normandy", "ENG", 342, 424, 1.35, "plains", 10),
    ("gascony", "波爾多", "Gascony", "ENG", 316, 506, 1.30, "plains", 9),
    ("brittany", "布列塔尼", "Brittany", "BRI", 302, 448, 1.25, "plains", 8),
    ("paris", "巴黎", "Paris", "FRA", 374, 444, 0.95, "plains", 16),
    ("orleans", "奧爾良", "Orléans", "FRA", 358, 480, 0.95, "plains", 11),
    ("toulouse", "土魯斯", "Languedoc", "FRA", 354, 530, 0.95, "hills", 10),
    ("lyon", "里昂", "Lyonnais", "FRA", 394, 506, 1.10, "hills", 10),
    ("provence", "普羅旺斯", "Provence", "PRO", 404, 548, 1.35, "hills", 9),
    ("flanders", "佛蘭德斯", "Flanders", "BUR", 392, 404, 1.15, "plains", 14),
    ("holland", "荷蘭", "Holland", "BUR", 418, 376, 1.15, "plains", 13),
    ("burgundy", "第戎", "Burgundy", "BUR", 412, 464, 1.15, "forest", 11),

    # Italy
    ("savoy", "薩伏依", "Savoy", "SAV", 434, 520, 1.35, "mountains", 9),
    ("milan", "米蘭", "Milan", "MLO", 460, 524, 1.40, "plains", 15),
    ("genoa", "熱那亞", "Genoa", "GEN", 450, 546, 1.35, "hills", 13),
    ("corsica", "科西嘉", "Corsica", "GEN", 456, 586, 1.0, "mountains", 5),
    ("venice", "威尼斯", "Venice", "VEN", 494, 522, 1.35, "plains", 16),
    ("dalmatia", "達爾馬提亞", "Dalmatia", "VEN", 542, 550, 1.45, "hills", 8),
    ("crete", "克里特", "Crete", "VEN", 698, 704, 1.40, "hills", 7),
    ("florence", "佛羅倫斯", "Florence", "FLO", 482, 558, 1.55, "hills", 15),
    ("bologna", "博洛尼亞", "Romagna", "PAP", 498, 566, 1.55, "plains", 10),
    ("rome", "羅馬", "Rome", "PAP", 502, 594, 1.30, "plains", 15),
    ("naples", "那不勒斯", "Naples", "NAP", 532, 616, 1.15, "hills", 13),
    ("apulia", "普利亞", "Apulia", "NAP", 564, 636, 1.05, "plains", 9),

    # Holy Roman Empire
    ("switzerland", "瑞士", "Switzerland", "SWI", 446, 488, 1.35, "mountains", 10),
    ("palatinate", "萊茵蘭", "Palatinate", "PAL", 438, 434, 1.15, "forest", 12),
    ("bavaria", "巴伐利亞", "Bavaria", "BAV", 484, 466, 1.10, "forest", 12),
    ("saxony", "薩克森", "Saxony", "SAX", 488, 412, 1.05, "forest", 11),
    ("lubeck", "呂貝克", "Lübeck", "LUB", 464, 362, 1.15, "plains", 13),
    ("brandenburg", "勃蘭登堡", "Brandenburg", "BRA", 516, 378, 1.05, "forest", 11),
    ("bohemia", "布拉格", "Bohemia", "BOH", 534, 428, 1.05, "hills", 14),
    ("vienna", "維也納", "Vienna", "HAB", 548, 468, 1.15, "plains", 15),
    ("tyrol", "提洛", "Tyrol", "HAB", 504, 494, 1.25, "mountains", 10),

    # Scandinavia & Baltics
    ("denmark", "哥本哈根", "Denmark", "DEN", 476, 308, 1.0, "plains", 12),
    ("oslo", "奧斯陸", "Norway", "NOR", 464, 212, 0.85, "mountains", 8),
    ("trondheim", "特隆赫姆", "Trondheim", "NOR", 506, 130, 0.78, "mountains", 6),
    ("iceland", "冰島", "Iceland", "NOR", 224, 68, 1.0, "mountains", 4),
    ("stockholm", "斯德哥爾摩", "Stockholm", "SWE", 542, 224, 0.85, "forest", 11),
    ("lapland", "北瑞典", "Norrland", "SWE", 554, 114, 0.75, "forest", 5),
    ("finland", "芬蘭", "Finland", "SWE", 618, 180, 0.85, "forest", 7),
    ("prussia", "瑪麗堡", "Prussia", "TEU", 584, 342, 1.20, "plains", 11),
    ("livonia", "里加", "Livonia", "LIV", 632, 256, 0.95, "forest", 9),

    # Eastern Europe
    ("warsaw", "華沙", "Greater Poland", "POL", 574, 378, 1.05, "plains", 11),
    ("krakow", "克拉科夫", "Kraków", "POL", 594, 422, 1.05, "plains", 13),
    ("galicia", "加利西亞", "Galicia", "POL", 648, 434, 0.95, "plains", 9),
    ("vilnius", "維爾紐斯", "Vilnius", "LIT", 656, 324, 0.85, "forest", 10),
    ("smolensk", "斯摩稜斯克", "Smolensk", "LIT", 726, 316, 0.82, "forest", 9),
    ("kiev", "基輔", "Kiev", "LIT", 734, 404, 0.80, "steppe", 11),
    ("buda", "布達佩斯", "Buda", "HUN", 602, 476, 0.95, "plains", 13),
    ("transylvania", "特蘭西瓦尼亞", "Transylvania", "HUN", 656, 488, 1.05, "mountains", 10),
    ("croatia", "克羅埃西亞", "Croatia", "HUN", 558, 514, 1.20, "hills", 8),
    ("moldavia", "摩爾達維亞", "Moldavia", "MOL", 706, 470, 1.15, "plains", 8),

    # Balkans
    ("wallachia", "瓦拉幾亞", "Wallachia", "WAL", 692, 516, 1.20, "plains", 9),
    ("bosnia", "波士尼亞", "Bosnia", "BOS", 584, 540, 1.30, "mountains", 7),
    ("serbia", "塞爾維亞", "Serbia", "SER", 622, 548, 1.25, "hills", 9),
    ("albania", "克魯亞", "Albania", "ALB", 612, 588, 1.55, "mountains", 8),
    ("constantinople", "君士坦丁堡", "Constantinople", "BYZ", 722, 582, 1.85, "plains", 18),
    ("morea", "摩里亞", "Morea", "BYZ", 652, 646, 1.25, "mountains", 9),
    ("rhodes", "羅德島", "Rhodes", "KNI", 772, 670, 2.20, "hills", 8),
    ("cyprus", "賽普勒斯", "Cyprus", "KNI", 856, 672, 1.50, "hills", 8),

    # Ottomans, Anatolia, Levant & Caucasus
    ("edirne", "埃迪爾內", "Edirne", "TUR", 686, 564, 1.05, "plains", 14),
    ("macedonia", "塞薩洛尼基", "Macedonia", "TUR", 650, 598, 1.10, "hills", 11),
    ("bursa", "布爾薩", "Bursa", "TUR", 764, 616, 0.80, "hills", 13),
    ("ankara", "安卡拉", "Ankara", "TUR", 834, 590, 0.88, "hills", 11),
    ("karaman", "卡拉曼", "Karaman", "KAR", 836, 636, 1.20, "mountains", 9),
    ("georgia", "喬治亞", "Georgia", "GEO", 964, 526, 1.05, "mountains", 8),
    ("tabriz", "大不里士", "Tabriz", "QAR", 982, 584, 0.85, "mountains", 11),
    ("baghdad", "巴格達", "Baghdad", "QAR", 1048, 666, 0.78, "desert", 12),
    ("persia", "波斯", "Timurid Persia", "TIM", 1138, 558, 0.72, "mountains", 11),
    ("damascus", "大馬士革", "Damascus", "MAM", 942, 662, 0.88, "desert", 12),
    ("jerusalem", "耶路撒冷", "Jerusalem", "MAM", 922, 728, 0.88, "hills", 11),
    ("cairo", "開羅", "Cairo", "MAM", 854, 774, 0.80, "desert", 16),
    ("alexandria", "亞歷山卓", "Alexandria", "MAM", 768, 768, 0.82, "desert", 13),

    # North Africa
    ("tangier", "丹吉爾", "Tangier", "MOR", 198, 694, 1.20, "hills", 9),
    ("fez", "非斯", "Fez", "MOR", 174, 748, 0.82, "desert", 10),
    ("tlemcen", "特萊姆森", "Tlemcen", "TLE", 296, 712, 0.90, "hills", 9),
    ("tunis", "突尼斯", "Tunis", "TUN", 412, 716, 0.88, "plains", 12),
    ("tripoli", "的黎波里", "Tripoli", "TUN", 514, 778, 0.80, "desert", 8),

    # Rus' & Steppe
    ("novgorod", "諾夫哥羅德", "Novgorod", "NOV", 714, 210, 0.78, "forest", 11),
    ("arkhangelsk", "白海北境", "Karelia", "NOV", 772, 108, 0.68, "forest", 6),
    ("moscow", "莫斯科", "Moscow", "MOS", 806, 250, 0.82, "forest", 14),
    ("vladimir", "弗拉基米爾", "Vladimir", "MOS", 852, 200, 0.80, "forest", 9),
    ("perm", "彼爾姆", "Perm", "MOS", 916, 122, 0.70, "forest", 6),
    ("kazan", "喀山", "Kazan", "KAZ", 942, 206, 0.75, "steppe", 10),
    ("crimea", "克里米亞", "Crimea", "CRI", 808, 456, 1.05, "steppe", 10),
    ("azov", "亞速", "Azov", "CRI", 858, 434, 0.95, "steppe", 8),
    ("sarai", "薩萊", "Sarai", "GOL", 918, 378, 0.78, "steppe", 10),
    ("astrakhan", "阿斯特拉罕", "Astrakhan", "GOL", 974, 412, 0.82, "steppe", 9),
    ("nogai", "諾蓋草原", "Nogai Steppe", "NOG", 1068, 308, 0.62, "steppe", 7),
]

# Auxiliary island seeds so water-separated islands belong to their historical 1444 owners
AUX_ISLAND_SEEDS = [
    ("valencia", 358, 628),  # Mallorca -> ARA
    ("valencia", 333, 646),  # Ibiza -> ARA
    ("oslo", 310, 163),      # Faroe Islands -> NOR
    ("oslo", 358, 205),      # Shetland / Orkney -> NOR
    ("crete", 730, 664),     # Cyclades / Naxos (Duchy of the Archipelago) -> VEN
]

SEA_LINKS = [
    ("london", "normandy"),
    ("london", "flanders"),
    ("holland", "york"),
    ("normandy", "brittany"),
    ("wales", "dublin"),
    ("edinburgh", "dublin"),
    ("highlands", "iceland"),
    ("oslo", "iceland"),
    ("oslo", "denmark"),
    ("denmark", "stockholm"),
    ("denmark", "prussia"),
    ("stockholm", "finland"),
    ("stockholm", "livonia"),
    ("prussia", "stockholm"),
    ("seville", "tangier"),
    ("granada", "tangier"),
    ("valencia", "tlemcen"),
    ("valencia", "sardinia"),
    ("provence", "corsica"),
    ("genoa", "corsica"),
    ("genoa", "crimea"),
    ("corsica", "sardinia"),
    ("sardinia", "rome"),
    ("sardinia", "tunis"),
    ("sicily", "naples"),
    ("sicily", "apulia"),
    ("sicily", "tunis"),
    ("naples", "tunis"),
    ("apulia", "albania"),
    ("dalmatia", "apulia"),
    ("venice", "dalmatia"),
    ("venice", "crete"),
    ("dalmatia", "crete"),
    ("morea", "crete"),
    ("constantinople", "morea"),
    ("crete", "rhodes"),
    ("rhodes", "bursa"),
    ("rhodes", "cyprus"),
    ("cyprus", "karaman"),
    ("cyprus", "damascus"),
    ("cyprus", "alexandria"),
    ("constantinople", "bursa"),
    ("constantinople", "crimea"),
    ("crimea", "ankara"),
    ("tripoli", "alexandria"),
    ("sicily", "tripoli"),
]

# Explicit water channel polylines (x1, y1, x2, y2, radius) in 1200x849 coordinates
# Ensures narrow straits are NEVER bridged by anti-aliasing or map text labels!
STRAIT_CUTS = [
    # English Channel & Strait of Dover (separates Britain cleanly from France/Flanders!)
    (348, 405, 366, 396, 4),
    (366, 396, 380, 386, 4),
    # Strait of Gibraltar (separates Spain from Morocco)
    (194, 675, 214, 672, 4),
    # Strait of Messina (separates Sicily from Calabria/Naples)
    (548, 654, 560, 666, 3),
    # Bosphorus & Dardanelles (separates Thrace/Constantinople from Anatolia/Bursa)
    (739, 574, 732, 588, 3),
    (718, 594, 706, 608, 3),
    # Øresund / Danish Straits (separates Denmark from Sweden)
    (496, 286, 514, 306, 3),
    # North Channel / Irish Sea (separates Ireland from Scotland/Wales)
    (286, 294, 294, 312, 3),
    # Rhodes Strait (separates real Rhodes island from Anatolian mainland)
    (762, 662, 774, 658, 2),
]

# 13 Major European rivers in 1200x849 coordinates (verified against land mask)
RIVER_DATA = [
    ("Danube", [(462, 474), (488, 466), (514, 466), (548, 466), (584, 468), (600, 474), (602, 496), (612, 518), (638, 534), (670, 534), (702, 530), (726, 520), (744, 504)]),
    ("Rhine", [(452, 494), (438, 480), (434, 456), (436, 434), (428, 408), (416, 386), (389, 386)]),
    ("Seine", [(404, 466), (390, 452), (372, 442), (352, 428), (338, 420)]),
    ("Loire", [(384, 510), (374, 486), (358, 470), (338, 472), (318, 470), (300, 470)]),
    ("Po", [(436, 530), (448, 528), (466, 532), (486, 536), (507, 536)]),
    ("Elbe", [(544, 422), (526, 424), (508, 406), (488, 388), (466, 366), (450, 350)]),
    ("Vistula", [(596, 430), (612, 414), (594, 382), (578, 358), (576, 325)]),
    ("Dnieper", [(744, 294), (730, 316), (726, 352), (736, 388), (764, 412), (776, 434), (763, 453)]),
    ("Volga", [(768, 224), (804, 214), (844, 200), (882, 216), (928, 224), (950, 268), (938, 304), (928, 344), (926, 378), (974, 412), (1009, 420)]),
    ("Don", [(826, 294), (846, 334), (888, 366), (904, 386), (872, 414), (852, 424)]),
    ("Nile", [(864, 820), (860, 798), (856, 774), (856, 748)]),
    ("Tagus", [(266, 594), (236, 602), (204, 606), (174, 616), (164, 620)]),
    ("Rhone", [(442, 502), (424, 502), (400, 506), (396, 530), (394, 550), (392, 562)]),
]

# 8 Major European mountain ranges (48 markers: x, y, scale)
MOUNTAIN_DATA = [
    # Alps (7)
    (434, 518, 1.05), (448, 504, 1.2), (466, 498, 1.25), (484, 496, 1.2),
    (504, 494, 1.15), (524, 492, 1.05), (538, 488, 0.95),
    # Pyrenees (4)
    (280, 552, 0.95), (298, 556, 1.1), (316, 560, 1.05), (332, 564, 0.95),
    # Carpathians (7)
    (606, 444, 0.95), (626, 448, 1.0), (646, 458, 1.05), (666, 472, 1.1),
    (678, 490, 1.05), (670, 508, 1.0), (648, 514, 0.95),
    # Balkans (6)
    (576, 536, 0.95), (594, 552, 1.0), (612, 568, 1.05), (630, 582, 1.0),
    (658, 554, 0.95), (682, 550, 0.9),
    # Caucasus (5)
    (943, 492, 1.1), (956, 502, 1.2), (974, 510, 1.25), (992, 518, 1.2),
    (1010, 526, 1.1),
    # Apennines (6)
    (486, 550, 0.85), (502, 565, 0.9), (518, 580, 0.95), (534, 595, 0.9),
    (552, 610, 0.85), (568, 625, 0.8),
    # Atlas (7)
    (176, 752, 1.1), (198, 744, 1.15), (224, 736, 1.1), (254, 730, 1.05),
    (286, 726, 1.0), (320, 722, 0.95), (356, 722, 0.9),
    # Urals (6)
    (984, 84, 1.0), (988, 116, 1.05), (992, 148, 1.1), (996, 180, 1.05),
    (1000, 212, 1.0), (1004, 244, 0.95),
]

def carve_line(grid, W, H, x1, y1, x2, y2, rad):
    steps = max(abs(x2 - x1), abs(y2 - y1)) * 2 + 1
    r2 = rad * rad
    for i in range(steps + 1):
        t = i / steps
        cx = int(round(x1 + (x2 - x1) * t))
        cy = int(round(y1 + (y2 - y1) * t))
        for dy in range(-rad, rad + 1):
            for dx in range(-rad, rad + 1):
                if dx * dx + dy * dy <= r2:
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < W and 0 <= ny < H:
                        grid[ny][nx] = 0

def organic_noise(x, y):
    # Smooth deterministic multi-octave wave field for natural historical inland borders
    return (
        0.55 * math.sin(x * 0.055 + y * 0.032) * math.cos(y * 0.048 - x * 0.025)
        + 0.30 * math.sin(x * 0.13 - y * 0.11 + 1.7)
        + 0.15 * math.cos(x * 0.21 + y * 0.19 - 0.8)
    )

def build_clean_mask():
    im = Image.open(REF_PATH).convert("RGB")
    W, H = im.size  # 1200 x 849 full 1:1 resolution!
    px = im.load()

    x_min, x_max = 18, 1182
    y_min, y_max = 26, 824

    grid = [[0] * W for _ in range(H)]
    for y in range(y_min, y_max):
        for x in range(x_min, x_max):
            # Exclude left legend boxes & off-viewport Canary Islands (x < 60)
            if x < 60: continue
            if x < 104 and y < 692: continue
            if x < 146 and y < 306: continue
            r, g, b = px[x, y]
            # Ocean detection: tighter threshold in northeast steppe so Aral Sea is water & Uzbek steppe stays land
            if x > 1000 and y < 360:
                is_ocean = (
                    (b >= 220 and g >= 210 and r >= 180 and (b - r) >= 8)
                    or (r > 234 and g > 238 and b > 243)
                )
            else:
                is_ocean = (
                    (b >= 198 and r >= 150 and (b - r) >= 9 and (b - g) >= 1)
                    or (r > 234 and g > 238 and b > 243)
                )
            grid[y][x] = 0 if is_ocean else 1

    # Explicitly carve all strategic sea straits BEFORE component filtering
    for x1, y1, x2, y2, rad in STRAIT_CUTS:
        carve_line(grid, W, H, x1, y1, x2, y2, rad)

    # Step 1: Remove small land components (ocean text labels like "THE CHANNEL", "NORTH SEA", "ARAGON")
    vis = [[False] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            if grid[y][x] == 1 and not vis[y][x]:
                q = deque([(x, y)])
                vis[y][x] = True
                comp = []
                while q:
                    cx, cy = q.popleft()
                    comp.append((cx, cy))
                    for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < W and 0 <= ny < H and grid[ny][nx] == 1 and not vis[ny][nx]:
                            vis[ny][nx] = True
                            q.append((nx, ny))
                # At 1:1 resolution, letters in ocean are < 85 px; real islands (even small ones) are larger
                if len(comp) < 85:
                    for cx, cy in comp:
                        grid[cy][cx] = 0

    # Step 2: Fill small interior water speckles (lakes / text noise inside land < 320 px at 1:1)
    # Preserves Sea of Marmara (342 px) and Lake Ladoga (443 px); fills Tlemcen hole (303 px) & Garabogazkol lagoon
    vis = [[False] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            if grid[y][x] == 0 and not vis[y][x]:
                q = deque([(x, y)])
                vis[y][x] = True
                comp = []
                touches_edge = False
                while q:
                    cx, cy = q.popleft()
                    comp.append((cx, cy))
                    if cx <= x_min + 2 or cx >= x_max - 3 or cy <= y_min + 2 or cy >= y_max - 3:
                        touches_edge = True
                    for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < W and 0 <= ny < H and grid[ny][nx] == 0 and not vis[ny][nx]:
                            vis[ny][nx] = True
                            q.append((nx, ny))
                if not touches_edge:
                    mx = sum(p[0] for p in comp) / len(comp)
                    my = sum(p[1] for p in comp) / len(comp)
                    is_garabogaz = (1088 <= mx <= 1130 and 384 <= my <= 418 and len(comp) < 700)
                    if len(comp) < 320 or is_garabogaz:
                        for cx, cy in comp:
                            grid[cy][cx] = 1

    # Re-carve straits once more to guarantee 100% open water separation
    for x1, y1, x2, y2, rad in STRAIT_CUTS:
        carve_line(grid, W, H, x1, y1, x2, y2, rad)

    return grid, W, H, im

def snap_to_land(grid, W, H, sx, sy):
    if grid[sy][sx] == 1:
        return sx, sy
    q = deque([(sx, sy)])
    seen = {(sx, sy)}
    while q:
        cx, cy = q.popleft()
        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1),(1,1),(-1,-1),(1,-1),(-1,1)):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen:
                if grid[ny][nx] == 1:
                    return nx, ny
                seen.add((nx, ny))
                q.append((nx, ny))
    return sx, sy

def partition_provinces(grid, W, H, ref_img):
    id_to_idx = {p[0]: i for i, p in enumerate(PROVINCES)}
    seeds = []
    for idx, p in enumerate(PROVINCES):
        sx, sy = snap_to_land(grid, W, H, p[4], p[5])
        seeds.append((idx, sx, sy, p[6]))

    INF = 1e18
    dist = [[INF] * W for _ in range(H)]
    owner = [[-1] * W for _ in range(H)]
    pq = []
    for idx, sx, sy, weight in seeds:
        dist[sy][sx] = 0.0
        owner[sy][sx] = idx
        heapq.heappush(pq, (0.0, idx, sx, sy, weight))

    for pid, ax, ay in AUX_ISLAND_SEEDS:
        idx = id_to_idx[pid]
        weight = PROVINCES[idx][6]
        sx, sy = snap_to_land(grid, W, H, ax, ay)
        dist[sy][sx] = 0.0
        owner[sy][sx] = idx
        heapq.heappush(pq, (0.0, idx, sx, sy, weight))

    # 4px-span color-transition edge cost on Gaussian-blurred reference map
    smooth = ref_img.filter(ImageFilter.GaussianBlur(radius=2.0))
    spx = smooth.load()
    edge_tbl = [[0.0] * W for _ in range(H)]
    for y in range(2, H - 2):
        row_g = grid[y]
        row_e = edge_tbl[y]
        for x in range(2, W - 2):
            if row_g[x] == 0:
                continue
            r1, g1, b1 = spx[x + 2, y]
            r2, g2, b2 = spx[x - 2, y]
            r3, g3, b3 = spx[x, y + 2]
            r4, g4, b4 = spx[x, y - 2]
            grad = (
                abs(r1 - r2) + abs(g1 - g2) + abs(b1 - b2)
                + abs(r3 - r4) + abs(g3 - g4) + abs(b3 - b4)
            )
            if grad > 50:
                row_e[x] = min(2.2, (grad - 50) / 40.0)

    dirs = [(1,0,1.0),(-1,0,1.0),(0,1,1.0),(0,-1,1.0),
            (1,1,1.4142),(-1,-1,1.4142),(1,-1,1.4142),(-1,1,1.4142)]

    # Precompute organic noise modulation table (reduced amplitude so real borders dominate)
    noise_tbl = [[1.0 + 0.20 * organic_noise(x, y) for x in range(W)] for y in range(H)]

    while pq:
        d, idx, x, y, wgt = heapq.heappop(pq)
        if d > dist[y][x] + 1e-9:
            continue
        for dx, dy, step in dirs:
            nx, ny = x + dx, y + dy
            if 0 <= nx < W and 0 <= ny < H:
                if grid[ny][nx] == 1:
                    nd = d + step * wgt * (noise_tbl[ny][nx] + edge_tbl[ny][nx])
                else:
                    # Huge water penalty so islands/straits NEVER bleed across water!
                    nd = d + step * 24.0
                if nd < dist[ny][nx]:
                    dist[ny][nx] = nd
                    owner[ny][nx] = idx
                    heapq.heappush(pq, (nd, idx, nx, ny, wgt))

    for y in range(H):
        row_g = grid[y]
        row_o = owner[y]
        for x in range(W):
            if row_g[x] == 0:
                row_o[x] = -1

    return owner, seeds

def trace_region_loops(owner, target_idx, W, H):
    edges = defaultdict(list)
    for y in range(H):
        row = owner[y]
        for x in range(W):
            if row[x] != target_idx:
                continue
            if y == 0 or owner[y-1][x] != target_idx:
                edges[(x, y)].append((x+1, y))
            if x == W - 1 or owner[y][x+1] != target_idx:
                edges[(x+1, y)].append((x+1, y+1))
            if y == H - 1 or owner[y+1][x] != target_idx:
                edges[(x+1, y+1)].append((x, y+1))
            if x == 0 or owner[y][x-1] != target_idx:
                edges[(x, y+1)].append((x, y))

    loops = []
    while True:
        start = None
        for k, v in edges.items():
            if v:
                start = k
                break
        if start is None:
            break
        ring = [start]
        curr = start
        prev_dir = None
        while True:
            outs = edges.get(curr)
            if not outs:
                break
            if len(outs) == 1 or prev_dir is None:
                nxt = outs.pop()
            else:
                px, py = prev_dir
                best_i = 0
                for i, cand in enumerate(outs):
                    dx, dy = cand[0] - curr[0], cand[1] - curr[1]
                    if (dx, dy) == (-py, px):
                        best_i = i
                        break
                nxt = outs.pop(best_i)
            prev_dir = (nxt[0] - curr[0], nxt[1] - curr[1])
            curr = nxt
            if curr == start:
                break
            ring.append(curr)
        if len(ring) >= 4:
            loops.append(ring)
    return loops

def rdp(pts, eps):
    if len(pts) <= 2:
        return pts
    ax, ay = pts[0]
    bx, by = pts[-1]
    abx, aby = bx - ax, by - ay
    ab_len = math.hypot(abx, aby)
    max_d = -1.0
    max_i = 0
    for i in range(1, len(pts) - 1):
        px, py = pts[i]
        if ab_len < 1e-9:
            d = math.hypot(px - ax, py - ay)
        else:
            d = abs((px - ax) * aby - (py - ay) * abx) / ab_len
        if d > max_d:
            max_d = d
            max_i = i
    if max_d > eps:
        left = rdp(pts[:max_i + 1], eps)
        right = rdp(pts[max_i:], eps)
        return left[:-1] + right
    return [pts[0], pts[-1]]

def simplify_ring(ring, epsilon=1.35):
    cleaned = []
    n = len(ring)
    for i in range(n):
        p0 = ring[(i - 1) % n]
        p1 = ring[i]
        p2 = ring[(i + 1) % n]
        if (p1[0] - p0[0]) * (p2[1] - p1[1]) != (p1[1] - p0[1]) * (p2[0] - p1[0]):
            cleaned.append(p1)
    if len(cleaned) < 3:
        return ring

    p0 = cleaned[0]
    far_i = max(range(1, len(cleaned)), key=lambda i: (cleaned[i][0]-p0[0])**2 + (cleaned[i][1]-p0[1])**2)
    h1 = rdp(cleaned[:far_i + 1], epsilon)
    h2 = rdp(cleaned[far_i:] + [cleaned[0]], epsilon)
    res = h1[:-1] + h2[:-1]
    return res if len(res) >= 3 else cleaned

def ring_area(ring):
    s = 0.0
    n = len(ring)
    for i in range(n):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % n]
        s += x1 * y2 - x2 * y1
    return 0.5 * s

def point_on_ring_edge(px, py, ring):
    n = len(ring)
    for i in range(n):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % n]
        cross = (px - x1) * (y2 - y1) - (py - y1) * (x2 - x1)
        if abs(cross) < 1e-9:
            if min(x1, x2) - 1e-9 <= px <= max(x1, x2) + 1e-9 and min(y1, y2) - 1e-9 <= py <= max(y1, y2) + 1e-9:
                return True
    return False

def point_in_ring(px, py, ring):
    if point_on_ring_edge(px, py, ring):
        return False
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside

def compute_label_pos(prov_pixels, ring):
    if not prov_pixels:
        return [0, 0]
    pset = set(prov_pixels)
    visited = set()
    largest_comp = []
    for pt in prov_pixels:
        if pt in visited:
            continue
        q = deque([pt])
        visited.add(pt)
        comp = []
        while q:
            cx, cy = q.popleft()
            comp.append((cx, cy))
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                np = (cx + dx, cy + dy)
                if np in pset and np not in visited:
                    visited.add(np)
                    q.append(np)
        if len(comp) > len(largest_comp):
            largest_comp = comp

    min_x = min(p[0] for p in largest_comp)
    max_x = max(p[0] for p in largest_comp)
    min_y = min(p[1] for p in largest_comp)
    max_y = max(p[1] for p in largest_comp)
    bw = max_x - min_x + 3
    bh = max_y - min_y + 3
    INF = 10**9
    dt = [[0] * bw for _ in range(bh)]
    for cx, cy in largest_comp:
        dt[cy - min_y + 1][cx - min_x + 1] = INF

    # 2-pass Chamfer (3, 4) distance transform
    for y in range(1, bh - 1):
        row = dt[y]
        prev = dt[y - 1]
        for x in range(1, bw - 1):
            if row[x] == 0:
                continue
            v = row[x]
            if prev[x] + 3 < v: v = prev[x] + 3
            if row[x - 1] + 3 < v: v = row[x - 1] + 3
            if prev[x - 1] + 4 < v: v = prev[x - 1] + 4
            if prev[x + 1] + 4 < v: v = prev[x + 1] + 4
            row[x] = v

    for y in range(bh - 2, 0, -1):
        row = dt[y]
        nxt = dt[y + 1]
        for x in range(bw - 2, 0, -1):
            if row[x] == 0:
                continue
            v = row[x]
            if nxt[x] + 3 < v: v = nxt[x] + 3
            if row[x + 1] + 3 < v: v = row[x + 1] + 3
            if nxt[x + 1] + 4 < v: v = nxt[x + 1] + 4
            if nxt[x - 1] + 4 < v: v = nxt[x - 1] + 4
            row[x] = v

    mx = sum(p[0] for p in largest_comp) / len(largest_comp)
    my = sum(p[1] for p in largest_comp) / len(largest_comp)

    candidates = sorted(
        largest_comp,
        key=lambda p: (-dt[p[1] - min_y + 1][p[0] - min_x + 1], (p[0] - mx) ** 2 + (p[1] - my) ** 2),
    )
    for cx, cy in candidates:
        if point_in_ring(cx, cy, ring):
            return [int(cx), int(cy)]

    # Fallback: longest horizontal chord strictly inside ring
    r_min_y = int(math.floor(min(p[1] for p in ring)))
    r_max_y = int(math.ceil(max(p[1] for p in ring)))
    best_span = -1.0
    best_pt = [int(round(mx)), int(round(my))]
    n = len(ring)
    for y in range(r_min_y + 1, r_max_y):
        xs = []
        j = n - 1
        for i in range(n):
            xi, yi = ring[i]
            xj, yj = ring[j]
            if (yi > y) != (yj > y):
                xs.append((xj - xi) * (y - yi) / (yj - yi) + xi)
            j = i
        xs.sort()
        for k in range(0, len(xs) - 1, 2):
            span = xs[k + 1] - xs[k]
            if span > best_span:
                cand_x = int(round((xs[k] + xs[k + 1]) / 2.0))
                if point_in_ring(cand_x, y, ring):
                    best_span = span
                    best_pt = [cand_x, y]
    return best_pt

def extract_shared_borders(owner, W, H, epsilon=1.35):
    pair_edges = defaultdict(list)
    for y in range(H):
        row = owner[y]
        for x in range(W):
            a = row[x]
            if a < 0:
                continue
            if x + 1 < W:
                b = row[x + 1]
                if b >= 0 and b != a:
                    key = (a, b) if a < b else (b, a)
                    pair_edges[key].append(((x + 1, y), (x + 1, y + 1)))
            if y + 1 < H:
                b = owner[y + 1][x]
                if b >= 0 and b != a:
                    key = (a, b) if a < b else (b, a)
                    pair_edges[key].append(((x, y + 1), (x + 1, y + 1)))

    def vertex_labels(vx, vy):
        lbls = set()
        for dy in (-1, 0):
            py = vy + dy
            if 0 <= py < H:
                row = owner[py]
                for dx in (-1, 0):
                    px = vx + dx
                    lbls.add(row[px] if 0 <= px < W else -1)
            else:
                lbls.add(-1)
        return lbls

    borders = []
    for (ai, bi), elist in pair_edges.items():
        if not elist:
            continue
        v_adj = defaultdict(list)
        for u, v in elist:
            v_adj[u].append(v)
            v_adj[v].append(u)

        junctions = {
            v for v, nbrs in v_adj.items()
            if len(nbrs) != 2 or len(vertex_labels(v[0], v[1])) >= 3
        }

        visited_edges = set()

        def edge_key(u, v):
            return (u, v) if u < v else (v, u)

        path_parts = []

        # Walk open polylines starting from pinned junctions
        for j in sorted(junctions):
            for nxt in sorted(v_adj[j]):
                ek = edge_key(j, nxt)
                if ek in visited_edges:
                    continue
                visited_edges.add(ek)
                poly = [j, nxt]
                curr = nxt
                while curr not in junctions:
                    moved = False
                    for cand in v_adj[curr]:
                        cek = edge_key(curr, cand)
                        if cek not in visited_edges:
                            visited_edges.add(cek)
                            poly.append(cand)
                            curr = cand
                            moved = True
                            break
                    if not moved:
                        break
                simp = rdp(poly, epsilon)
                path_parts.append("M" + "L".join(f"{pt[0]},{pt[1]}" for pt in simp))

        # Walk any remaining pure closed loops (e.g. enclaves)
        for u, v in elist:
            ek = edge_key(u, v)
            if ek in visited_edges:
                continue
            visited_edges.add(ek)
            poly = [u, v]
            curr = v
            while True:
                moved = False
                for cand in v_adj[curr]:
                    cek = edge_key(curr, cand)
                    if cek not in visited_edges:
                        visited_edges.add(cek)
                        if cand != u:
                            poly.append(cand)
                        curr = cand
                        moved = True
                        break
                if not moved or curr == u:
                    break
            simp = simplify_ring(poly, epsilon)
            path_parts.append("M" + "L".join(f"{pt[0]},{pt[1]}" for pt in simp) + "Z")

        a_id, b_id = sorted([PROVINCES[ai][0], PROVINCES[bi][0]])
        borders.append({
            "a": a_id,
            "b": b_id,
            "d": "".join(path_parts),
        })

    borders.sort(key=lambda item: (item["a"], item["b"]))
    return borders

def smooth_river_path(pts):
    if len(pts) < 2:
        return ""
    if len(pts) == 2:
        return f"M{pts[0][0]},{pts[0][1]}L{pts[1][0]},{pts[1][1]}"
    parts = [f"M{pts[0][0]},{pts[0][1]}"]
    for i in range(1, len(pts) - 1):
        mx = round((pts[i][0] + pts[i + 1][0]) / 2.0, 1)
        my = round((pts[i][1] + pts[i + 1][1]) / 2.0, 1)
        parts.append(f"Q{pts[i][0]},{pts[i][1]} {mx},{my}")
    parts.append(f"L{pts[-1][0]},{pts[-1][1]}")
    return "".join(parts)

def sample_river_points(pts, steps=6):
    if len(pts) < 2:
        return list(pts)
    if len(pts) == 2:
        return list(pts)
    out = [(float(pts[0][0]), float(pts[0][1]))]
    p0 = out[0]
    for i in range(1, len(pts) - 1):
        p1 = (float(pts[i][0]), float(pts[i][1]))
        p2 = ((pts[i][0] + pts[i + 1][0]) / 2.0, (pts[i][1] + pts[i + 1][1]) / 2.0)
        for s in range(1, steps + 1):
            t = s / steps
            u = 1.0 - t
            qx = u * u * p0[0] + 2.0 * u * t * p1[0] + t * t * p2[0]
            qy = u * u * p0[1] + 2.0 * u * t * p1[1] + t * t * p2[1]
            out.append((qx, qy))
        p0 = p2
    out.append((float(pts[-1][0]), float(pts[-1][1])))
    return out

def parse_polyline_subpaths(d_str):
    subpaths = []
    for token in re.findall(r"M[^M]+", d_str):
        closed = token.endswith("Z")
        body = token[1:-1] if closed else token[1:]
        pts = []
        for pair in body.split("L"):
            if "," in pair:
                xs, ys = pair.split(",", 1)
                pts.append((float(xs), float(ys)))
        if closed and len(pts) >= 2:
            pts.append(pts[0])
        if len(pts) >= 2:
            subpaths.append(pts)
    return subpaths

def load_history_realm_ids():
    with open(HISTORY_JS_PATH, "r", encoding="utf-8") as f:
        text = f.read()
    m = re.search(r"const\s+REALMS_INIT\s*=\s*\{(.*?)\n\};", text, re.S)
    if not m:
        raise RuntimeError("Could not parse REALMS_INIT from src/history_data.js")
    return set(re.findall(r"^\s*([A-Z]{3})\s*:\s*\{", m.group(1), re.M))

def main():
    print("Building full-res 1:1 clean coastline mask with carved sea straits...")
    grid, W, H, ref_img = build_clean_mask()
    print(f"Mask size: {W}x{H}")

    print("Partitioning into 106 reference-guided historical provinces...")
    owner, seeds = partition_provinces(grid, W, H, ref_img)

    counts = defaultdict(int)
    sum_x = defaultdict(float)
    sum_y = defaultdict(float)
    adj_counts = defaultdict(int)
    prov_pixels = defaultdict(list)

    for y in range(H):
        row = owner[y]
        for x in range(W):
            a = row[x]
            if a < 0:
                continue
            counts[a] += 1
            sum_x[a] += x
            sum_y[a] += y
            prov_pixels[a].append((x, y))
            if x + 1 < W:
                b = row[x + 1]
                if b >= 0 and b != a:
                    adj_counts[(min(a, b), max(a, b))] += 1
            if y + 1 < H:
                b = owner[y + 1][x]
                if b >= 0 and b != a:
                    adj_counts[(min(a, b), max(a, b))] += 1

    id_to_idx = {p[0]: i for i, p in enumerate(PROVINCES)}
    neighbors = defaultdict(set)
    sea_neighbors = defaultdict(set)

    for (a, b), c in adj_counts.items():
        if c >= 4:
            neighbors[a].add(b)
            neighbors[b].add(a)

    # Verify Britain does NOT have any land adjacency with continental Europe!
    britain_ids = {"london", "york", "wales", "highlands", "edinburgh"}
    cont_ids = {"normandy", "flanders", "holland", "brittany", "paris"}
    land_bridge = [(PROVINCES[a][0], PROVINCES[b][0]) for (a, b), c in adj_counts.items()
                   if c >= 1 and ((PROVINCES[a][0] in britain_ids and PROVINCES[b][0] in cont_ids) or
                                  (PROVINCES[b][0] in britain_ids and PROVINCES[a][0] in cont_ids))]
    print("Britain-Europe land bridges (MUST BE EMPTY):", land_bridge)
    assert not land_bridge, f"Britain-Europe land bridge detected: {land_bridge}"

    # Validate zero duplicate pairs in SEA_LINKS
    norm_sea_links = [tuple(sorted(pair)) for pair in SEA_LINKS]
    assert len(norm_sea_links) == len(set(norm_sea_links)), "Duplicate pairs found in SEA_LINKS!"
    for a_id, b_id in SEA_LINKS:
        assert a_id in id_to_idx and b_id in id_to_idx, f"Invalid sea link: {(a_id, b_id)}"
        ai, bi = id_to_idx[a_id], id_to_idx[b_id]
        neighbors[ai].add(bi)
        neighbors[bi].add(ai)
        sea_neighbors[ai].add(bi)
        sea_neighbors[bi].add(ai)

    print("Tracing 1:1 coastline silhouette & shared topological borders...")
    coast_loops = trace_region_loops(grid, 1, W, H)
    coast_kept = [
        simplify_ring(loop, epsilon=1.45)
        for loop in coast_loops
        if abs(ring_area(loop)) >= 32.0
    ]
    coast_kept.sort(key=lambda r: abs(ring_area(r)), reverse=True)
    coastline_path = "".join(
        "M" + "L".join(f"{pt[0]},{pt[1]}" for pt in ring) + "Z"
        for ring in coast_kept
    )

    borders = extract_shared_borders(owner, W, H, epsilon=1.35)

    rivers = [
        {"name": name, "d": smooth_river_path(pts)}
        for name, pts in RIVER_DATA
    ]
    mountains = [
        {"x": mx, "y": my, "scale": sc}
        for mx, my, sc in MOUNTAIN_DATA
    ]

    print("Tracing 1:1 vector SVG province paths & computing labelPos...")
    out_provinces = []
    prov_rings = {}
    for idx, p in enumerate(PROVINCES):
        pid, name_zh, name_en, realm_id, sx_orig, sy_orig, wgt, terrain, dev = p
        loops = trace_region_loops(owner, idx, W, H)
        kept = []
        for loop in loops:
            a = abs(ring_area(loop))
            if a >= 32.0 or len(loops) == 1:
                simp = simplify_ring(loop, epsilon=1.45)
                kept.append(simp)
        kept.sort(key=lambda r: abs(ring_area(r)), reverse=True)
        prov_rings[pid] = kept
        path_parts = []
        for ring in kept:
            coords = [f"{pt[0]},{pt[1]}" for pt in ring]
            path_parts.append("M" + "L".join(coords) + "Z")
        d_str = "".join(path_parts)

        if counts[idx] > 0:
            cx = int(round(sum_x[idx] / counts[idx]))
            cy = int(round(sum_y[idx] / counts[idx]))
            if owner[min(H - 1, cy)][min(W - 1, cx)] != idx:
                cx, cy = seeds[idx][1], seeds[idx][2]
        else:
            cx, cy = sx_orig, sy_orig

        label_pos = compute_label_pos(prov_pixels[idx], kept[0])
        assert point_in_ring(label_pos[0], label_pos[1], kept[0]), (
            f"labelPos {label_pos} for {pid} is not strictly inside kept[0]"
        )

        out_provinces.append({
            "id": pid,
            "name": name_zh,
            "nameEn": name_en,
            "realm": realm_id,
            "x": cx,
            "y": cy,
            "labelPos": label_pos,
            "area": counts[idx] // 4,
            "terrain": terrain,
            "dev": dev,
            "neighbors": sorted([PROVINCES[n][0] for n in neighbors[idx]]),
            "seaNeighbors": sorted([PROVINCES[n][0] for n in sea_neighbors[idx]]),
            "d": d_str,
        })

    # Build-time invariant assertions
    assert len(out_provinces) == 106, f"Expected 106 provinces, got {len(out_provinces)}"
    map_realms = {p["realm"] for p in out_provinces}
    history_realms = load_history_realm_ids()
    assert len(map_realms) == 57, f"Expected 57 realms, got {len(map_realms)}"
    assert map_realms == history_realms, (
        f"Realm mismatch with history_data.js: diff={map_realms ^ history_realms}"
    )

    empty = [p["id"] for p in out_provinces if not p["d"]]
    print(f"Total provinces: {len(out_provinces)}, empty: {empty}")
    assert not empty, f"Empty province SVG paths: {empty}"

    visited = set()
    q = deque([out_provinces[0]["id"]])
    visited.add(out_provinces[0]["id"])
    pmap = {p["id"]: p for p in out_provinces}
    while q:
        u = q.popleft()
        for v in pmap[u]["neighbors"]:
            if v not in visited:
                visited.add(v)
                q.append(v)
    print(f"Graph connected: {len(visited)}/{len(out_provinces)}")
    assert len(visited) == len(out_provinces), "Province graph is disconnected!"

    # Verify Denmark <-> Lubeck is a pure land border (NOT in seaNeighbors/seaLinks)
    assert "lubeck" in pmap["denmark"]["neighbors"], "denmark->lubeck missing from neighbors"
    assert "denmark" in pmap["lubeck"]["neighbors"], "lubeck->denmark missing from neighbors"
    assert "lubeck" not in pmap["denmark"]["seaNeighbors"], "denmark->lubeck must NOT be in seaNeighbors"
    assert "denmark" not in pmap["lubeck"]["seaNeighbors"], "lubeck->denmark must NOT be in seaNeighbors"
    assert ("denmark", "lubeck") not in set(norm_sea_links), "denmark-lubeck must NOT be in seaLinks"

    # Verify F3 additive fields
    assert isinstance(coastline_path, str) and coastline_path.startswith("M"), "Invalid coastlinePath"
    assert len(borders) > 0, "borders must be non-empty"
    valid_ids = set(pmap.keys())
    for b in borders:
        assert b["a"] < b["b"], f"Border pair not sorted: {b['a']}, {b['b']}"
        assert b["a"] in valid_ids and b["b"] in valid_ids, f"Invalid border IDs: {b}"
        assert b["d"].startswith("M"), f"Empty/invalid border path: {b}"
    assert len(rivers) == 13 and all(r["d"].startswith("M") for r in rivers), "Invalid rivers"
    assert len(mountains) == 48, f"Expected 48 mountains, got {len(mountains)}"
    for m in mountains:
        assert grid[m["y"]][m["x"]] == 1, f"Mountain marker on water: {m}"

    payload = {
        "viewBox": [140, 20, 1044, 808],
        "provinces": out_provinces,
        "seaLinks": SEA_LINKS,
        "coastlinePath": coastline_path,
        "borders": borders,
        "rivers": rivers,
        "mountains": mountains,
    }
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    json_size = os.path.getsize(OUT_JSON)
    print(f"Wrote {OUT_JSON} ({json_size} bytes / {json_size / 1024:.1f} KB)")
    assert json_size < 150 * 1024, f"map_geometry.json exceeds 150 KB: {json_size} bytes"

    # Render upgraded verification PNG validating F1 + F2 + F3
    img = Image.new("RGB", (W, H), (186, 210, 222))
    draw = ImageDraw.Draw(img)
    palette = [
        (216, 192, 92), (178, 72, 72), (82, 118, 178), (112, 168, 120),
        (178, 112, 152), (196, 134, 84), (104, 152, 168), (168, 146, 186),
        (212, 162, 102), (124, 148, 96), (186, 104, 104), (112, 144, 182),
    ]
    realm_colors = {}
    for p in out_provinces:
        if p["realm"] not in realm_colors:
            realm_colors[p["realm"]] = palette[len(realm_colors) % len(palette)]

    # 1. Coastline halo (3px steel-blue stroke)
    for ring in coast_kept:
        pts = list(ring) + [ring[0]]
        draw.line(pts, fill=(110, 146, 168), width=3)

    # 2. Province fills (no black outline on fills; negative-area rings are interior lakes -> ocean blue)
    for p in out_provinces:
        col = realm_colors[p["realm"]]
        for ring in prov_rings[p["id"]]:
            fill_col = (186, 210, 222) if ring_area(ring) < 0 else col
            draw.polygon(ring, fill=fill_col)

    # 3. Topological shared borders (internal thin vs outer realm bold)
    for b in borders:
        is_realm_border = pmap[b["a"]]["realm"] != pmap[b["b"]]["realm"]
        color = (32, 20, 12) if is_realm_border else (108, 90, 72)
        width = 2 if is_realm_border else 1
        for sub in parse_polyline_subpaths(b["d"]):
            draw.line(sub, fill=color, width=width)

    # 4. Maritime sea links (dashed cyan)
    for a_id, b_id in SEA_LINKS:
        ax, ay = pmap[a_id]["x"], pmap[a_id]["y"]
        bx, by = pmap[b_id]["x"], pmap[b_id]["y"]
        dist_ab = math.hypot(bx - ax, by - ay)
        segs = max(1, int(dist_ab / 8))
        for i in range(0, segs, 2):
            t0 = i / segs
            t1 = min(1.0, (i + 1) / segs)
            draw.line(
                [(ax + (bx - ax) * t0, ay + (by - ay) * t0),
                 (ax + (bx - ax) * t1, ay + (by - ay) * t1)],
                fill=(70, 130, 160),
                width=1,
            )

    # 5. Rivers (atlas blue quadratic Bezier)
    for _, rpts in RIVER_DATA:
        sampled = sample_river_points(rpts, steps=6)
        draw.line(sampled, fill=(52, 118, 174), width=2)

    # 6. Mountains (stylized brown inverted-V chevron peaks)
    for m in mountains:
        mx, my, sc = m["x"], m["y"], m["scale"]
        hw = 5.5 * sc
        hh = 5.0 * sc
        draw.line([(mx - hw, my + hh * 0.5), (mx, my - hh * 0.6), (mx + hw, my + hh * 0.5)],
                  fill=(108, 78, 48), width=2)

    # 7. labelPos crimson dots with 1px white halo
    for p in out_provinces:
        lx, ly = p["labelPos"]
        draw.ellipse((lx - 3, ly - 3, lx + 3, ly + 3), fill=(255, 255, 255))
        draw.ellipse((lx - 2, ly - 2, lx + 2, ly + 2), fill=(170, 28, 28))

    img.crop((140, 20, 1184, 828)).save(OUT_VERIFY)
    img.crop((220, 240, 520, 480)).save("/home/antigravity/ck1444/data/channel_fixed.png")
    print("Wrote map_verify.png and channel_fixed.png")

if __name__ == "__main__":
    main()
