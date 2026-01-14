# NeetCode Subtitle Translator Extension — Design Document

**Date:** 2026-01-14  
**Status:** Approved

## Overview

Chrome extension yang menerjemahkan subtitle bahasa Inggris ke bahasa Indonesia pada video di neetcode.io. Video di neetcode.io menggunakan player dari Vimeo.

## Requirements

- Mengganti subtitle Inggris dengan terjemahan Indonesia (bukan dual subtitle)
- Toggle on/off untuk mengaktifkan/menonaktifkan terjemahan
- Hybrid translation: Google Translate (primary) + DeepL (fallback)
- Cache terjemahan di localStorage
- Panduan setup DeepL API key di popup

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                   POPUP (UI)                        │
│  • Toggle ON/OFF                                    │
│  • Input DeepL API Key                              │
│  • Panduan setup                                    │
└──────────────────────┬──────────────────────────────┘
                       │ chrome.storage
┌──────────────────────▼──────────────────────────────┐
│               BACKGROUND SERVICE                    │
│  • Handle translation requests                      │
│  • Manage Google/DeepL API calls                    │
│  • Fallback logic                                   │
└──────────────────────┬──────────────────────────────┘
                       │ chrome.runtime.sendMessage
┌──────────────────────▼──────────────────────────────┐
│              CONTENT SCRIPT                         │
│  • Detect Vimeo iframe di neetcode.io               │
│  • Intercept/observe subtitle changes               │
│  • Replace subtitle text                            │
│  • Cache ke localStorage                            │
└─────────────────────────────────────────────────────┘
```

## Translation Flow

1. **DETECT**: Content script mendeteksi perubahan subtitle via MutationObserver
2. **CHECK CACHE**: Cek localStorage dengan key = hash teks Inggris
   - Cache hit → tampilkan langsung
   - Cache miss → lanjut translate
3. **TRANSLATE**: Kirim ke background service
   - Google Translate (unofficial) → jika gagal/rate limit → DeepL API
4. **DISPLAY & CACHE**: Tampilkan hasil + simpan ke localStorage

## File Structure

```
neetcode-subtitles-extension/
├── manifest.json           # Konfigurasi extension (Manifest V3)
├── popup/
│   ├── popup.html          # UI popup extension
│   ├── popup.css           # Styling popup
│   └── popup.js            # Logic toggle, API key input
├── background/
│   └── service-worker.js   # Handle translation API calls
├── content/
│   └── content.js          # Detect & replace subtitle di halaman
├── utils/
│   ├── translator.js       # Google & DeepL API wrapper
│   └── cache.js            # localStorage helper
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

## Permissions

```json
{
  "permissions": ["storage", "activeTab"],
  "host_permissions": [
    "https://neetcode.io/*",
    "https://player.vimeo.com/*",
    "https://translate.googleapis.com/*",
    "https://api-free.deepl.com/*"
  ]
}
```

| Permission                 | Alasan                                       |
| -------------------------- | -------------------------------------------- |
| `storage`                  | Simpan toggle state & DeepL API key          |
| `activeTab`                | Akses halaman aktif saat user klik extension |
| `neetcode.io/*`            | Inject content script                        |
| `player.vimeo.com/*`       | Akses iframe Vimeo untuk detect subtitle     |
| `translate.googleapis.com` | Google Translate API calls                   |
| `api-free.deepl.com`       | DeepL API calls                              |

## Limitations & Mitigations

| Limitation                  | Mitigation                                            |
| --------------------------- | ----------------------------------------------------- |
| Cross-origin iframe (Vimeo) | `all_frames: true` di manifest                        |
| Google Translate rate limit | Debounce 100-200ms antar request                      |
| DeepL free tier (500k/mo)   | Hanya sebagai fallback, bukan primary                 |
| Vimeo player DOM changes    | Selector perlu di-update jika Vimeo mengubah struktur |

## Tech Stack

- Chrome Extension Manifest V3
- Vanilla JavaScript (no framework)
- localStorage untuk caching
- chrome.storage untuk settings

## Not In Scope (YAGNI)

- Dual subtitle display
- Bahasa selain Indonesia
- Download/export subtitle
- Sync settings across devices
