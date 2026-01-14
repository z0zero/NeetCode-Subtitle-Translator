// content/content.js
// Transcript-based subtitle translation for NeetCode/Vimeo

const CACHE_PREFIX = 'neetcode_sub_v2_';
const DEBOUNCE_MS = 50;

let isEnabled = true;
let translationMap = new Map(); // timestamp -> translated text
let subtitleObserver = null;
let transcriptObserver = null;
let isTranslating = false;

function log(...args) {
  console.log('[NeetCode Translator]', ...args);
}

// ============================================
// Cache helpers
// ============================================

function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36);
}

function getCached(text) {
  try {
    return localStorage.getItem(CACHE_PREFIX + hashString(text));
  } catch { return null; }
}

function setCache(original, translated) {
  try {
    localStorage.setItem(CACHE_PREFIX + hashString(original), translated);
  } catch { }
}

// ============================================
// Translation via Service Worker
// ============================================

async function translateText(text) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      { type: 'TRANSLATE', text },
      (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (response?.success) {
          resolve(response.text);
        } else {
          reject(new Error(response?.error || 'Translation failed'));
        }
      }
    );
  });
}

async function translateBatch(texts) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      { type: 'TRANSLATE_BATCH', texts },
      (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (response?.success) {
          resolve(response.texts);
        } else {
          reject(new Error(response?.error || 'Batch translation failed'));
        }
      }
    );
  });
}

// ============================================
// Transcript Extraction & Translation
// ============================================

/**
 * Extract all transcript cues from Vimeo transcript panel
 */
function extractTranscriptCues() {
  const cues = document.querySelectorAll('.vp-transcript-cue');
  if (!cues.length) return [];

  const result = [];
  cues.forEach(cue => {
    const timeEl = cue.querySelector('.vp-transcript-cue-at');
    const textEl = cue.querySelector('.vp-transcript-cue-text');

    if (timeEl && textEl) {
      result.push({
        timestamp: timeEl.textContent.trim(),
        text: textEl.textContent.trim()
      });
    }
  });

  return result;
}

/**
 * Translate all transcript cues and build mapping
 */
async function translateTranscript() {
  if (isTranslating) return;
  isTranslating = true;

  const cues = extractTranscriptCues();
  if (cues.length === 0) {
    log('No transcript cues found');
    isTranslating = false;
    return;
  }

  log(`Found ${cues.length} transcript cues, translating...`);

  // Check cache first, collect texts to translate
  const textsToTranslate = [];
  const cueIndices = [];

  cues.forEach((cue, i) => {
    const cached = getCached(cue.text);
    if (cached) {
      translationMap.set(cue.text.toLowerCase(), cached);
    } else {
      textsToTranslate.push(cue.text);
      cueIndices.push(i);
    }
  });

  if (textsToTranslate.length === 0) {
    log('All cues already cached');
    isTranslating = false;
    return;
  }

  log(`Translating ${textsToTranslate.length} uncached cues...`);

  try {
    const translated = await translateBatch(textsToTranslate);

    translated.forEach((translatedText, i) => {
      const originalCue = cues[cueIndices[i]];
      setCache(originalCue.text, translatedText);
      translationMap.set(originalCue.text.toLowerCase(), translatedText);
    });

    log(`Translation complete! Map has ${translationMap.size} entries`);
  } catch (error) {
    log('Batch translation failed:', error.message);

    // Fallback: translate one by one
    for (let i = 0; i < textsToTranslate.length; i++) {
      try {
        const translated = await translateText(textsToTranslate[i]);
        const originalCue = cues[cueIndices[i]];
        setCache(originalCue.text, translated);
        translationMap.set(originalCue.text.toLowerCase(), translated);
      } catch (e) {
        log('Individual translation failed:', e.message);
      }
    }
  }

  isTranslating = false;
}

// ============================================
// Subtitle Replacement
// ============================================

/**
 * Find matching translation for subtitle text
 */
function findTranslation(text) {
  const normalized = text.toLowerCase().trim();

  // Exact match
  if (translationMap.has(normalized)) {
    return translationMap.get(normalized);
  }

  // Partial match - subtitle might be subset of transcript
  for (const [key, value] of translationMap.entries()) {
    if (key.includes(normalized) || normalized.includes(key)) {
      return value;
    }
  }

  return null;
}

/**
 * Process subtitle element
 */
async function processSubtitle(element) {
  const text = element.textContent?.trim();
  if (!text || text.length < 2) return;

  // Skip if already translated
  if (element.dataset.translated === 'true') return;

  // Check translation map
  let translation = findTranslation(text);

  if (translation) {
    element.textContent = translation;
    element.dataset.translated = 'true';
    return;
  }

  // Check cache
  const cached = getCached(text);
  if (cached) {
    element.textContent = cached;
    element.dataset.translated = 'true';
    return;
  }

  // Fallback: translate on the fly (hide while translating)
  const originalVisibility = element.style.visibility;
  element.style.visibility = 'hidden';

  try {
    translation = await translateText(text);
    setCache(text, translation);
    translationMap.set(text.toLowerCase(), translation);
    element.textContent = translation;
    element.dataset.translated = 'true';
  } catch (error) {
    log('Subtitle translation failed:', error.message);
  } finally {
    element.style.visibility = originalVisibility || 'visible';
  }
}

let debounceTimer = null;

function handleSubtitleChange(element) {
  if (!isEnabled) return;

  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    processSubtitle(element);
  }, DEBOUNCE_MS);
}

// ============================================
// Observers
// ============================================

/**
 * Observe subtitle container for changes
 */
function observeSubtitles() {
  const container = document.querySelector('.vp-captions');
  if (!container) {
    setTimeout(observeSubtitles, 1000);
    return;
  }

  log('Observing subtitle container');

  subtitleObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') {
        handleSubtitleChange(mutation.target.parentElement);
      } else if (mutation.type === 'childList') {
        mutation.addedNodes.forEach(node => {
          if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) {
            const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
            if (element?.textContent?.trim()) {
              handleSubtitleChange(element);
            }
          }
        });
      }
    }
  });

  subtitleObserver.observe(container, {
    childList: true,
    subtree: true,
    characterData: true
  });
}

/**
 * Wait for transcript panel and extract translations
 */
function waitForTranscript() {
  const cues = document.querySelectorAll('.vp-transcript-cue');

  if (cues.length > 0) {
    log('Transcript panel detected');
    translateTranscript();
    return;
  }

  // Observe for transcript panel appearance
  transcriptObserver = new MutationObserver((mutations, obs) => {
    const cues = document.querySelectorAll('.vp-transcript-cue');
    if (cues.length > 0) {
      obs.disconnect();
      log('Transcript panel appeared');
      translateTranscript();
    }
  });

  transcriptObserver.observe(document.body, {
    childList: true,
    subtree: true
  });

  // Also poll periodically
  let attempts = 0;
  const poll = setInterval(() => {
    const cues = document.querySelectorAll('.vp-transcript-cue');
    if (cues.length > 0) {
      clearInterval(poll);
      transcriptObserver?.disconnect();
      translateTranscript();
    }
    attempts++;
    if (attempts > 30) { // Stop after 30 seconds
      clearInterval(poll);
      log('Transcript panel not found, using on-the-fly translation');
    }
  }, 1000);
}

// ============================================
// Settings & Init
// ============================================

async function checkEnabled() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'GET_SETTINGS' }, (response) => {
      if (chrome.runtime.lastError) {
        resolve(true);
        return;
      }
      resolve(response?.settings?.enabled ?? true);
    });
  });
}

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'sync' && changes.enabled) {
    isEnabled = changes.enabled.newValue;
    log('Enabled:', isEnabled);
  }
});

async function init() {
  const isVimeoPlayer = window.location.hostname === 'player.vimeo.com';

  if (!isVimeoPlayer) return;

  log('Initializing on Vimeo player');

  isEnabled = await checkEnabled();

  if (!isEnabled) {
    log('Extension disabled');
    return;
  }

  // Wait for transcript and start translation
  waitForTranscript();

  // Start observing subtitles
  if (document.readyState === 'complete') {
    observeSubtitles();
  } else {
    window.addEventListener('load', observeSubtitles);
  }
}

// Start
init();
