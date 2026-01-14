# NeetCode Subtitle Translator — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build Chrome extension yang menerjemahkan subtitle Vimeo (Inggris → Indonesia) di neetcode.io

**Architecture:** Content script observes Vimeo iframe subtitle changes, sends text to background service worker for translation (Google primary, DeepL fallback), caches results in localStorage, replaces subtitle text in DOM.

**Tech Stack:** Chrome Extension Manifest V3, Vanilla JavaScript, localStorage, chrome.storage API

---

## Task 1: Project Setup & Manifest

**Files:**
- Create: `manifest.json`
- Create: `icons/icon16.png`
- Create: `icons/icon48.png`
- Create: `icons/icon128.png`

**Step 1: Create manifest.json**

```json
{
  "manifest_version": 3,
  "name": "NeetCode Subtitle Translator",
  "version": "1.0.0",
  "description": "Translate NeetCode video subtitles from English to Indonesian",
  "permissions": ["storage", "activeTab"],
  "host_permissions": [
    "https://neetcode.io/*",
    "https://player.vimeo.com/*",
    "https://translate.googleapis.com/*",
    "https://api-free.deepl.com/*"
  ],
  "action": {
    "default_popup": "popup/popup.html",
    "default_icon": {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  },
  "background": {
    "service_worker": "background/service-worker.js",
    "type": "module"
  },
  "content_scripts": [
    {
      "matches": ["https://neetcode.io/*", "https://player.vimeo.com/*"],
      "js": ["content/content.js"],
      "all_frames": true,
      "run_at": "document_idle"
    }
  ],
  "icons": {
    "16": "icons/icon16.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  }
}
```

**Step 2: Create placeholder icons**

Create simple colored square icons (akan diganti nanti dengan proper icons):
- `icons/icon16.png` — 16x16 pixel
- `icons/icon48.png` — 48x48 pixel
- `icons/icon128.png` — 128x128 pixel

**Step 3: Verify manifest loads**

1. Open Chrome → `chrome://extensions/`
2. Enable "Developer mode"
3. Click "Load unpacked" → select project folder
4. Should see extension without errors

**Step 4: Commit**

```bash
git add manifest.json icons/
git commit -m "feat: add manifest.json and placeholder icons"
```

---

## Task 2: Cache Utility

**Files:**
- Create: `utils/cache.js`

**Step 1: Create cache.js with localStorage wrapper**

```javascript
// utils/cache.js
const CACHE_PREFIX = 'neetcode_sub_';
const CACHE_VERSION = 'v1_';

/**
 * Generate simple hash from string for cache key
 */
function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash).toString(36);
}

/**
 * Get cached translation
 * @param {string} text - Original English text
 * @returns {string|null} - Cached Indonesian translation or null
 */
export function getCached(text) {
  const key = CACHE_PREFIX + CACHE_VERSION + hashString(text);
  try {
    return localStorage.getItem(key);
  } catch (e) {
    console.warn('[NeetCode Translator] Cache read error:', e);
    return null;
  }
}

/**
 * Save translation to cache
 * @param {string} originalText - Original English text
 * @param {string} translatedText - Indonesian translation
 */
export function setCache(originalText, translatedText) {
  const key = CACHE_PREFIX + CACHE_VERSION + hashString(originalText);
  try {
    localStorage.setItem(key, translatedText);
  } catch (e) {
    console.warn('[NeetCode Translator] Cache write error:', e);
    // If quota exceeded, clear old cache
    if (e.name === 'QuotaExceededError') {
      clearCache();
    }
  }
}

/**
 * Clear all cached translations
 */
export function clearCache() {
  const keysToRemove = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(CACHE_PREFIX)) {
      keysToRemove.push(key);
    }
  }
  keysToRemove.forEach(key => localStorage.removeItem(key));
  console.log('[NeetCode Translator] Cache cleared:', keysToRemove.length, 'items');
}
```

**Step 2: Commit**

```bash
git add utils/cache.js
git commit -m "feat: add localStorage cache utility"
```

---

## Task 3: Translator Utility

**Files:**
- Create: `utils/translator.js`

**Step 1: Create translator.js with Google & DeepL API**

```javascript
// utils/translator.js

const GOOGLE_TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';
const DEEPL_API_URL = 'https://api-free.deepl.com/v2/translate';

/**
 * Translate using Google Translate (unofficial API)
 * @param {string} text - Text to translate
 * @param {string} targetLang - Target language code (default: 'id')
 * @returns {Promise<string>} - Translated text
 */
export async function translateWithGoogle(text, targetLang = 'id') {
  const params = new URLSearchParams({
    client: 'gtx',
    sl: 'en',
    tl: targetLang,
    dt: 't',
    q: text
  });

  const response = await fetch(`${GOOGLE_TRANSLATE_URL}?${params}`);
  
  if (!response.ok) {
    throw new Error(`Google Translate failed: ${response.status}`);
  }

  const data = await response.json();
  
  // Response format: [[["translated text","original text",null,null,10]],null,"en",...]
  if (data && data[0] && Array.isArray(data[0])) {
    return data[0].map(item => item[0]).join('');
  }
  
  throw new Error('Invalid Google Translate response format');
}

/**
 * Translate using DeepL API
 * @param {string} text - Text to translate
 * @param {string} apiKey - DeepL API key
 * @param {string} targetLang - Target language code (default: 'ID')
 * @returns {Promise<string>} - Translated text
 */
export async function translateWithDeepL(text, apiKey, targetLang = 'ID') {
  if (!apiKey) {
    throw new Error('DeepL API key not configured');
  }

  const response = await fetch(DEEPL_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': `DeepL-Auth-Key ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      text: [text],
      target_lang: targetLang
    })
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`DeepL failed: ${response.status} - ${error}`);
  }

  const data = await response.json();
  
  if (data && data.translations && data.translations[0]) {
    return data.translations[0].text;
  }
  
  throw new Error('Invalid DeepL response format');
}

/**
 * Translate with fallback logic (Google primary, DeepL fallback)
 * @param {string} text - Text to translate
 * @param {string|null} deeplApiKey - Optional DeepL API key for fallback
 * @returns {Promise<{text: string, source: string}>} - Translated text and source
 */
export async function translate(text, deeplApiKey = null) {
  // Try Google first
  try {
    const translated = await translateWithGoogle(text);
    return { text: translated, source: 'google' };
  } catch (googleError) {
    console.warn('[NeetCode Translator] Google failed:', googleError.message);
    
    // Fallback to DeepL if API key is available
    if (deeplApiKey) {
      try {
        const translated = await translateWithDeepL(text, deeplApiKey);
        return { text: translated, source: 'deepl' };
      } catch (deeplError) {
        console.warn('[NeetCode Translator] DeepL failed:', deeplError.message);
        throw new Error('All translation services failed');
      }
    }
    
    throw googleError;
  }
}
```

**Step 2: Commit**

```bash
git add utils/translator.js
git commit -m "feat: add translator utility with Google/DeepL support"
```

---

## Task 4: Background Service Worker

**Files:**
- Create: `background/service-worker.js`

**Step 1: Create service-worker.js**

```javascript
// background/service-worker.js

import { translate } from '../utils/translator.js';

/**
 * Handle messages from content script
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'TRANSLATE') {
    handleTranslate(message.text)
      .then(result => sendResponse({ success: true, ...result }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    
    // Return true to indicate async response
    return true;
  }
  
  if (message.type === 'GET_SETTINGS') {
    getSettings()
      .then(settings => sendResponse({ success: true, settings }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    
    return true;
  }
});

/**
 * Translate text using configured services
 */
async function handleTranslate(text) {
  const settings = await getSettings();
  
  if (!settings.enabled) {
    throw new Error('Translation disabled');
  }
  
  return translate(text, settings.deeplApiKey || null);
}

/**
 * Get extension settings from chrome.storage
 */
async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get({
      enabled: true,
      deeplApiKey: ''
    }, (result) => {
      resolve(result);
    });
  });
}

// Log when service worker starts
console.log('[NeetCode Translator] Service worker started');
```

**Step 2: Commit**

```bash
git add background/service-worker.js
git commit -m "feat: add background service worker for translation"
```

---

## Task 5: Content Script

**Files:**
- Create: `content/content.js`

**Step 1: Create content.js to detect and replace subtitles**

```javascript
// content/content.js

const DEBOUNCE_MS = 150;
const CACHE_PREFIX = 'neetcode_sub_v1_';

let isEnabled = true;
let debounceTimer = null;
let observer = null;
let currentSubtitleElement = null;

/**
 * Simple hash function for cache keys
 */
function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36);
}

/**
 * Get cached translation
 */
function getCached(text) {
  try {
    return localStorage.getItem(CACHE_PREFIX + hashString(text));
  } catch {
    return null;
  }
}

/**
 * Save to cache
 */
function setCache(original, translated) {
  try {
    localStorage.setItem(CACHE_PREFIX + hashString(original), translated);
  } catch {
    // Ignore cache errors
  }
}

/**
 * Send translation request to background service
 */
async function translateText(text) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      { type: 'TRANSLATE', text },
      (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (response && response.success) {
          resolve(response.text);
        } else {
          reject(new Error(response?.error || 'Translation failed'));
        }
      }
    );
  });
}

/**
 * Process subtitle text
 */
async function processSubtitle(element) {
  const originalText = element.textContent.trim();
  
  if (!originalText || originalText.length < 2) {
    return;
  }

  // Check cache first
  const cached = getCached(originalText);
  if (cached) {
    element.textContent = cached;
    return;
  }

  // Translate
  try {
    const translated = await translateText(originalText);
    setCache(originalText, translated);
    
    // Only update if element still has same text (avoid race conditions)
    if (element.textContent.trim() === originalText) {
      element.textContent = translated;
    }
  } catch (error) {
    console.warn('[NeetCode Translator] Translation error:', error.message);
  }
}

/**
 * Handle subtitle mutation with debounce
 */
function handleSubtitleChange(element) {
  if (!isEnabled) return;
  
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    processSubtitle(element);
  }, DEBOUNCE_MS);
}

/**
 * Find Vimeo subtitle container
 * Vimeo uses different selectors, try multiple
 */
function findSubtitleContainer() {
  const selectors = [
    '.vp-captions',
    '[class*="captions"]',
    '[class*="subtitle"]',
    '.captions-text',
    '[data-testid="captions"]'
  ];
  
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (element) {
      return element;
    }
  }
  
  return null;
}

/**
 * Setup MutationObserver on subtitle container
 */
function setupObserver() {
  const container = findSubtitleContainer();
  
  if (!container) {
    // Retry after delay if container not found yet
    setTimeout(setupObserver, 1000);
    return;
  }

  console.log('[NeetCode Translator] Found subtitle container:', container.className);

  observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') {
        handleSubtitleChange(mutation.target.parentElement);
      } else if (mutation.type === 'childList') {
        mutation.addedNodes.forEach(node => {
          if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) {
            const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
            if (element && element.textContent?.trim()) {
              handleSubtitleChange(element);
            }
          }
        });
      }
    }
  });

  observer.observe(container, {
    childList: true,
    subtree: true,
    characterData: true
  });

  currentSubtitleElement = container;
  console.log('[NeetCode Translator] Observer started');
}

/**
 * Check if translation is enabled
 */
async function checkEnabled() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }, (response) => {
      if (chrome.runtime.lastError) {
        resolve(true); // Default to enabled
        return;
      }
      resolve(response?.settings?.enabled ?? true);
    });
  });
}

/**
 * Listen for settings changes
 */
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync' && changes.enabled) {
    isEnabled = changes.enabled.newValue;
    console.log('[NeetCode Translator] Enabled:', isEnabled);
  }
});

/**
 * Initialize content script
 */
async function init() {
  // Only run on Vimeo player iframe or NeetCode pages with videos
  const isVimeoPlayer = window.location.hostname === 'player.vimeo.com';
  const isNeetCode = window.location.hostname === 'neetcode.io';
  
  if (!isVimeoPlayer && !isNeetCode) {
    return;
  }

  console.log('[NeetCode Translator] Initializing on:', window.location.hostname);
  
  isEnabled = await checkEnabled();
  
  if (isEnabled) {
    // Wait for page to load, then setup observer
    if (document.readyState === 'complete') {
      setupObserver();
    } else {
      window.addEventListener('load', setupObserver);
    }
  }
}

// Start
init();
```

**Step 2: Commit**

```bash
git add content/content.js
git commit -m "feat: add content script for subtitle detection and replacement"
```

---

## Task 6: Popup UI — HTML

**Files:**
- Create: `popup/popup.html`

**Step 1: Create popup.html**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>NeetCode Subtitle Translator</title>
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <div class="container">
    <header>
      <h1>🎯 NeetCode Translator</h1>
      <p class="subtitle">Subtitle EN → ID</p>
    </header>

    <section class="toggle-section">
      <label class="toggle-label">
        <span>Enable Translation</span>
        <div class="toggle-switch">
          <input type="checkbox" id="enableToggle" checked>
          <span class="slider"></span>
        </div>
      </label>
    </section>

    <section class="api-section">
      <h2>DeepL API Key (Optional)</h2>
      <p class="hint">Used as fallback when Google Translate fails</p>
      <div class="input-group">
        <input 
          type="password" 
          id="deeplApiKey" 
          placeholder="Enter your DeepL API key"
        >
        <button id="toggleVisibility" class="icon-btn" title="Show/Hide">
          👁️
        </button>
      </div>
      <button id="saveApiKey" class="save-btn">Save Key</button>
      <p id="saveStatus" class="status"></p>
    </section>

    <details class="help-section">
      <summary>📖 How to get DeepL API Key</summary>
      <ol>
        <li>Go to <a href="https://www.deepl.com/pro-api" target="_blank">deepl.com/pro-api</a></li>
        <li>Sign up for free account (DeepL API Free)</li>
        <li>Go to Account → API Keys</li>
        <li>Copy your API key and paste above</li>
      </ol>
      <p class="note">Free tier: 500,000 characters/month</p>
    </details>

    <footer>
      <p>Made for NeetCode learners 🇮🇩</p>
    </footer>
  </div>

  <script src="popup.js"></script>
</body>
</html>
```

**Step 2: Commit**

```bash
git add popup/popup.html
git commit -m "feat: add popup HTML structure"
```

---

## Task 7: Popup UI — CSS

**Files:**
- Create: `popup/popup.css`

**Step 1: Create popup.css with modern styling**

```css
/* popup/popup.css */

* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, sans-serif;
  font-size: 14px;
  background: linear-gradient(135deg, #1a1a2e 0%, #16213e 100%);
  color: #e4e4e7;
  min-width: 320px;
}

.container {
  padding: 20px;
}

/* Header */
header {
  text-align: center;
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

header h1 {
  font-size: 18px;
  font-weight: 600;
  color: #fff;
  margin-bottom: 4px;
}

.subtitle {
  font-size: 12px;
  color: #a1a1aa;
}

/* Toggle Section */
.toggle-section {
  margin-bottom: 20px;
}

.toggle-label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 8px;
  cursor: pointer;
}

.toggle-label span {
  font-weight: 500;
}

.toggle-switch {
  position: relative;
  width: 48px;
  height: 26px;
}

.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: #3f3f46;
  transition: 0.3s;
  border-radius: 26px;
}

.slider:before {
  position: absolute;
  content: "";
  height: 20px;
  width: 20px;
  left: 3px;
  bottom: 3px;
  background-color: #fff;
  transition: 0.3s;
  border-radius: 50%;
}

input:checked + .slider {
  background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
}

input:checked + .slider:before {
  transform: translateX(22px);
}

/* API Section */
.api-section {
  margin-bottom: 16px;
}

.api-section h2 {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 4px;
  color: #d4d4d8;
}

.hint {
  font-size: 11px;
  color: #71717a;
  margin-bottom: 10px;
}

.input-group {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}

.input-group input {
  flex: 1;
  padding: 10px 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.2);
  color: #fff;
  font-size: 13px;
  outline: none;
  transition: border-color 0.2s;
}

.input-group input:focus {
  border-color: #6366f1;
}

.input-group input::placeholder {
  color: #52525b;
}

.icon-btn {
  padding: 8px 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.2);
  color: #fff;
  cursor: pointer;
  transition: background 0.2s;
}

.icon-btn:hover {
  background: rgba(255, 255, 255, 0.1);
}

.save-btn {
  width: 100%;
  padding: 10px;
  border: none;
  border-radius: 6px;
  background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: opacity 0.2s;
}

.save-btn:hover {
  opacity: 0.9;
}

.save-btn:active {
  transform: scale(0.98);
}

.status {
  font-size: 12px;
  margin-top: 8px;
  text-align: center;
  min-height: 16px;
}

.status.success {
  color: #4ade80;
}

.status.error {
  color: #f87171;
}

/* Help Section */
.help-section {
  margin-bottom: 16px;
  padding: 12px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.05);
}

.help-section summary {
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  color: #a1a1aa;
  outline: none;
}

.help-section summary:hover {
  color: #fff;
}

.help-section ol {
  margin: 12px 0 8px 20px;
  font-size: 12px;
  line-height: 1.8;
  color: #a1a1aa;
}

.help-section a {
  color: #818cf8;
  text-decoration: none;
}

.help-section a:hover {
  text-decoration: underline;
}

.note {
  font-size: 11px;
  color: #71717a;
  font-style: italic;
}

/* Footer */
footer {
  text-align: center;
  padding-top: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.05);
}

footer p {
  font-size: 11px;
  color: #52525b;
}
```

**Step 2: Commit**

```bash
git add popup/popup.css
git commit -m "feat: add popup CSS styling"
```

---

## Task 8: Popup UI — JavaScript

**Files:**
- Create: `popup/popup.js`

**Step 1: Create popup.js with toggle and API key logic**

```javascript
// popup/popup.js

const enableToggle = document.getElementById('enableToggle');
const deeplApiKeyInput = document.getElementById('deeplApiKey');
const toggleVisibilityBtn = document.getElementById('toggleVisibility');
const saveApiKeyBtn = document.getElementById('saveApiKey');
const saveStatus = document.getElementById('saveStatus');

/**
 * Load saved settings
 */
async function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get({
      enabled: true,
      deeplApiKey: ''
    }, (result) => {
      enableToggle.checked = result.enabled;
      deeplApiKeyInput.value = result.deeplApiKey;
      resolve(result);
    });
  });
}

/**
 * Save enabled state
 */
function saveEnabledState(enabled) {
  chrome.storage.sync.set({ enabled }, () => {
    console.log('[Popup] Enabled state saved:', enabled);
  });
}

/**
 * Save DeepL API key
 */
function saveDeeplApiKey() {
  const apiKey = deeplApiKeyInput.value.trim();
  
  chrome.storage.sync.set({ deeplApiKey: apiKey }, () => {
    showStatus(apiKey ? 'API key saved!' : 'API key removed', 'success');
  });
}

/**
 * Toggle password visibility
 */
function togglePasswordVisibility() {
  const isPassword = deeplApiKeyInput.type === 'password';
  deeplApiKeyInput.type = isPassword ? 'text' : 'password';
  toggleVisibilityBtn.textContent = isPassword ? '🙈' : '👁️';
}

/**
 * Show status message
 */
function showStatus(message, type = 'success') {
  saveStatus.textContent = message;
  saveStatus.className = 'status ' + type;
  
  setTimeout(() => {
    saveStatus.textContent = '';
    saveStatus.className = 'status';
  }, 2000);
}

// Event listeners
enableToggle.addEventListener('change', (e) => {
  saveEnabledState(e.target.checked);
});

toggleVisibilityBtn.addEventListener('click', togglePasswordVisibility);

saveApiKeyBtn.addEventListener('click', saveDeeplApiKey);

// Allow Enter key to save
deeplApiKeyInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    saveDeeplApiKey();
  }
});

// Initialize
loadSettings();
```

**Step 2: Commit**

```bash
git add popup/popup.js
git commit -m "feat: add popup JavaScript logic"
```

---

## Task 9: Create Icons

**Files:**
- Update: `icons/icon16.png`
- Update: `icons/icon48.png`
- Update: `icons/icon128.png`

**Step 1: Create simple SVG-based icons**

Since we need actual PNG files, create a simple script or use any image editor to create:
- Purple/indigo gradient background
- "ID" or "🇮🇩" text/symbol

Alternative: Use placeholder solid color icons for now, replace later.

For quick placeholder, create canvas-generated icons using a simple HTML file:

```html
<!-- save as generate-icons.html, open in browser, right-click save images -->
<!DOCTYPE html>
<html>
<head><title>Generate Icons</title></head>
<body>
  <canvas id="c16" width="16" height="16"></canvas>
  <canvas id="c48" width="48" height="48"></canvas>
  <canvas id="c128" width="128" height="128"></canvas>
  <script>
    function drawIcon(canvas) {
      const ctx = canvas.getContext('2d');
      const size = canvas.width;
      
      // Gradient background
      const gradient = ctx.createLinearGradient(0, 0, size, size);
      gradient.addColorStop(0, '#6366f1');
      gradient.addColorStop(1, '#8b5cf6');
      
      // Rounded rectangle
      const radius = size * 0.2;
      ctx.beginPath();
      ctx.roundRect(0, 0, size, size, radius);
      ctx.fillStyle = gradient;
      ctx.fill();
      
      // Text "ID"
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${size * 0.4}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ID', size/2, size/2);
    }
    
    drawIcon(document.getElementById('c16'));
    drawIcon(document.getElementById('c48'));
    drawIcon(document.getElementById('c128'));
  </script>
</body>
</html>
```

**Step 2: Save generated icons to icons/ folder**

**Step 3: Commit**

```bash
git add icons/
git commit -m "feat: add extension icons"
```

---

## Task 10: Testing & Verification

**Step 1: Load extension in Chrome**

1. Open `chrome://extensions/`
2. Enable "Developer mode"
3. Click "Load unpacked"
4. Select project folder
5. Verify no errors in extension card

**Step 2: Test popup**

1. Click extension icon in toolbar
2. Verify popup displays correctly
3. Test toggle on/off
4. Test API key save

**Step 3: Test on NeetCode**

1. Go to https://neetcode.io
2. Open any video with subtitles
3. Enable CC/subtitles
4. Check console for "[NeetCode Translator]" logs
5. Verify subtitle text changes to Indonesian

**Step 4: Debug if needed**

- Check background service worker: `chrome://extensions/` → "Inspect views: service worker"
- Check content script: DevTools → Console on neetcode.io page

**Step 5: Final commit**

```bash
git add .
git commit -m "feat: complete NeetCode subtitle translator extension v1.0"
```

---

## Summary

| Task | Description                     | Files                         |
| ---- | ------------------------------- | ----------------------------- |
| 1    | Project setup & manifest        | manifest.json, icons/         |
| 2    | Cache utility                   | utils/cache.js                |
| 3    | Translator utility              | utils/translator.js           |
| 4    | Background service worker       | background/service-worker.js  |
| 5    | Content script                  | content/content.js            |
| 6    | Popup HTML                      | popup/popup.html              |
| 7    | Popup CSS                       | popup/popup.css               |
| 8    | Popup JavaScript                | popup/popup.js                |
| 9    | Icons                           | icons/*.png                   |
| 10   | Testing & verification          | -                             |
