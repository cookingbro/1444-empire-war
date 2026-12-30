# CK1444 動態文化配樂目錄說明 (`assets/audio/`)

本遊戲的 `AudioDirector` 透過純本機 `file://` 相容的雙軌 `HTMLAudioElement` 讀取此目錄下的外部 MP3 音檔，無需重新打包 `index.html`（若新增新檔名，僅需更新 `src/data/culture_audio_map.json` 並重跑 `build_bundle.py`）。

## 九大文化圈與預設回退池對應路徑
| 區域代碼 (`activeRegion`) | 文化圈名稱 | 和平時期預設目錄 | 戰爭時期預留目錄 |
|---|---|---|---|
| `western_europe` | 西歐 | `assets/audio/western_europe/` | `assets/audio/western_europe/war/` |
| `byzantine` | 拜占庭 | `assets/audio/byzantine/` | `assets/audio/byzantine/war/` |
| `abbasid` | 阿拔斯 | `assets/audio/abbasid/` | `assets/audio/abbasid/war/` |
| `persian` | 波斯 | `assets/audio/persian/` | `assets/audio/persian/war/` |
| `viking` | 維京 | `assets/audio/viking/` | `assets/audio/viking/war/` |
| `kievan_rus` | 基輔羅斯 | `assets/audio/kievan_rus/` | `assets/audio/kievan_rus/war/` |
| `al_andalus` | 安達盧斯 | `assets/audio/al_andalus/` | `assets/audio/al_andalus/war/` |
| `turkic_steppe` | 突厥草原 | `assets/audio/turkic_steppe/` | `assets/audio/turkic_steppe/war/` |
| `northern_song` | 北宋 | `assets/audio/northern_song/` | `assets/audio/northern_song/war/` |
| `default` | 預設回退池 | `assets/audio/default/CK_Peace_OST_Master.mp3` | （空則自動回退至 `peace`） |

## 注意事項
- 若某區域的 MP3 尚未放入，系統會自動靜默待機且不會在 Console 報錯。
- 每首曲目播畢後會自動進入 **4～8 秒隨機靜音留白** 再淡入下一首（洗牌不連播）。
