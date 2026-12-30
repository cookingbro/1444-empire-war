#!/usr/bin/env python3
"""
Bundle CSS, 1444 vector map geometry, optimized medieval oil portraits, and
modular JS sources into a single zero-dependency standalone HTML file.
"""
import os
import re
from pathlib import Path

ROOT = str(Path(__file__).resolve().parent.parent)

def strip_esm(code: str) -> str:
    # Remove import statements (single or multi-line) and leading 'export ' keywords
    code = re.sub(r'^\s*import\s+[\s\S]*?from\s+[\'"][^\'"]+[\'"];?\s*$', '', code, flags=re.MULTILINE)
    code = re.sub(r'^\s*export\s+(?=(const|let|var|function|class)\b)', '', code, flags=re.MULTILINE)
    return code

def main():
    with open(f"{ROOT}/src/template.html", "r", encoding="utf-8") as f:
        tpl = f.read()
    with open(f"{ROOT}/src/styles.css", "r", encoding="utf-8") as f:
        css = f.read()
    with open(f"{ROOT}/data/map_geometry.json", "r", encoding="utf-8") as f:
        map_json = f.read()
    with open(f"{ROOT}/data/portraits.json", "r", encoding="utf-8") as f:
        portraits_json = f.read()
    with open(f"{ROOT}/src/data/sea_routes.json", "r", encoding="utf-8") as f:
        sea_routes_json = f.read()
    with open(f"{ROOT}/src/data/scenarios.json", "r", encoding="utf-8") as f:
        scenarios_json = f.read()
    with open(f"{ROOT}/src/data/culture_audio_map.json", "r", encoding="utf-8") as f:
        culture_audio_json = f.read()

    events_dir = Path(ROOT) / "src" / "data" / "events"
    event_packs = []
    if events_dir.exists():
        for ef in sorted(events_dir.glob("*.json")):
            event_packs.append(ef.read_text(encoding="utf-8"))
    events_json = "[" + ",".join(event_packs) + "]"

    js_parts = []
    for fn in ["history_data.js", "engine.js", "event_engine.js", "audio_manager.js", "ui_app.js"]:
        with open(f"{ROOT}/src/{fn}", "r", encoding="utf-8") as f:
            js_parts.append(f"// ===== {fn} =====\n" + strip_esm(f.read()))
    bundled_js = "(function(){\n'use strict';\n" + "\n\n".join(js_parts) + "\n})();"

    out = tpl.replace("/*__INLINE_CSS__*/", css)
    out = out.replace("/*__MAP_GEO_JSON__*/null", map_json)
    out = out.replace("/*__PORTRAITS_JSON__*/null", portraits_json)
    out = out.replace("/*__SEA_ROUTES_JSON__*/null", sea_routes_json)
    out = out.replace("/*__SCENARIOS_JSON__*/null", scenarios_json)
    out = out.replace("/*__CULTURE_AUDIO_JSON__*/null", culture_audio_json)
    out = out.replace("/*__EVENTS_JSON__*/null", events_json)
    out = out.replace("/*__INLINE_JS__*/", bundled_js)

    target = os.path.join(ROOT, "index.html")
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, "w", encoding="utf-8") as f:
        f.write(out)
    print(f"Wrote {target} ({len(out.encode('utf-8')) // 1024} KB)")

if __name__ == "__main__":
    main()
