// content/content.js
// Transcript-based subtitle translation for NeetCode/Vimeo
// NEW WORKFLOW: Pre-translate all cues before subtitle display

const CACHE_PREFIX = 'neetcode_sub_v3_';

let isEnabled = true;
let translationMap = new Map(); // text (lowercase) -> translated text
let subtitleObserver = null;
let isTranslating = false;
let translationReady = false;

function log(...args) {
  console.log('[NeetCode Translator]', ...args);
}

// ============================================
// CSS Injection for hiding subtitle during translate
// ============================================

function injectStyles() {
  if (document.getElementById('neetcode-translator-styles')) return;

  const style = document.createElement('style');
  style.id = 'neetcode-translator-styles';
  style.textContent = `
    /* Hide captions container while translating */
    .vp-captions[data-nct-translating="true"] {
      visibility: hidden !important;
      opacity: 0 !important;
    }
    
    /* Show captions when ready */
    .vp-captions[data-nct-ready="true"] {
      visibility: visible !important;
      opacity: 1 !important;
      transition: opacity 0.1s ease-in;
    }
    
    /* Hide individual subtitle elements that are being translated */
    .vp-captions span[data-nct-pending="true"] {
      visibility: hidden !important;
    }
  `;
  document.head.appendChild(style);
  log('Styles injected');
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
  } catch {
    return null;
  }
}

function setCache(original, translated) {
  try {
    localStorage.setItem(CACHE_PREFIX + hashString(original), translated);
  } catch {
    // silently ignore
  }
}

// ============================================
// Translation via Service Worker
// ============================================

function sendMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (response?.success) {
        resolve(response);
      } else {
        reject(new Error(response?.error || 'Request failed'));
      }
    });
  });
}

async function translateText(text) {
  const response = await sendMessage({ type: 'TRANSLATE', text });
  return response.text;
}

async function translateBatch(texts) {
  const response = await sendMessage({ type: 'TRANSLATE_BATCH', texts });
  return response.texts;
}

// ============================================
// Transcript Extraction & Translation
// ============================================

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
 * Pre-translate all transcript cues and build translation map
 * This is called BEFORE subtitle observer starts
 */
async function translateTranscript() {
  if (isTranslating) return false;
  isTranslating = true;

  const cues = extractTranscriptCues();
  if (cues.length === 0) {
    log('No transcript cues found');
    isTranslating = false;
    return false;
  }

  log(`Found ${cues.length} transcript cues, pre-translating...`);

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
    translationReady = true;
    markContainerReady();
    return true;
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
    translationReady = true;
    markContainerReady();

    // Process any pending subtitles that appeared during translation
    processPendingSubtitles();

    return true;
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

    translationReady = true;
    markContainerReady();
    processPendingSubtitles();
  }

  isTranslating = false;
  return true;
}

function markContainerReady() {
  const container = document.querySelector('.vp-captions');
  if (container) {
    delete container.dataset.nctTranslating;
    container.dataset.nctReady = 'true';
    log('Subtitle container marked as ready');
  }
}

function processPendingSubtitles() {
  const pending = document.querySelectorAll('[data-nct-pending="true"]');
  pending.forEach(element => {
    delete element.dataset.nctPending;
    processSubtitle(element);
  });
}

// ============================================
// Subtitle Replacement (Synchronous when possible)
// ============================================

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
 * Process subtitle element - SYNCHRONOUS when translation is ready
 */
function processSubtitle(element) {
  const text = element.textContent?.trim();
  if (!text || text.length < 2) return;

  // Skip if already translated
  if (element.dataset.nctTranslated === 'true') return;

  // If translation not ready yet, mark as pending and hide
  if (!translationReady) {
    element.dataset.nctPending = 'true';
    return;
  }

  // SYNCHRONOUS lookup - all translations should be in map/cache
  let translation = findTranslation(text);

  if (!translation) {
    translation = getCached(text);
  }

  if (translation) {
    // Direct replacement - no async, no flicker
    element.textContent = translation;
    element.dataset.nctTranslated = 'true';
    return;
  }

  // Edge case: text not in translation map (new/different subtitle)
  // Hide and translate async
  element.dataset.nctPending = 'true';
  translateAndReplace(element, text);
}

async function translateAndReplace(element, originalText) {
  try {
    const translation = await translateText(originalText);
    setCache(originalText, translation);
    translationMap.set(originalText.toLowerCase(), translation);

    // Only update if element still has same text
    if (element.textContent?.trim() === originalText) {
      element.textContent = translation;
    }
    element.dataset.nctTranslated = 'true';
  } catch (error) {
    log('Async translation failed:', error.message);
    // Show original text as fallback
    element.dataset.nctTranslated = 'true';
  } finally {
    delete element.dataset.nctPending;
  }
}

// ============================================
// Observers
// ============================================

function observeSubtitles() {
  const container = document.querySelector('.vp-captions');
  if (!container) {
    setTimeout(observeSubtitles, 500);
    return;
  }

  // If translation not ready, mark container as translating
  if (!translationReady) {
    container.dataset.nctTranslating = 'true';
  } else {
    container.dataset.nctReady = 'true';
  }

  log('Observing subtitle container');

  subtitleObserver = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') {
        const element = mutation.target.parentElement;
        if (element) {
          // Reset translated flag when content changes
          delete element.dataset.nctTranslated;
          processSubtitle(element);
        }
      } else if (mutation.type === 'childList') {
        mutation.addedNodes.forEach(node => {
          if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) {
            const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
            if (element?.textContent?.trim()) {
              processSubtitle(element);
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

  // Process any existing subtitles
  const existingSpans = container.querySelectorAll('span');
  existingSpans.forEach(span => {
    if (span.textContent?.trim()) {
      processSubtitle(span);
    }
  });
}

/**
 * Wait for transcript panel and pre-translate
 * Returns a promise that resolves when translation is complete
 */
function waitForTranscriptAndTranslate() {
  return new Promise((resolve) => {
    const MAX_ATTEMPTS = 30;
    let attempts = 0;

    function checkForTranscript() {
      const cues = document.querySelectorAll('.vp-transcript-cue');

      if (cues.length > 0) {
        log('Transcript panel detected, starting pre-translation...');
        translateTranscript().then(() => {
          resolve(true);
        });
        return;
      }

      attempts++;
      if (attempts < MAX_ATTEMPTS) {
        setTimeout(checkForTranscript, 1000);
      } else {
        log('Transcript panel not found, will use on-the-fly translation');
        // Mark as ready anyway so subtitles aren't hidden forever
        translationReady = true;
        markContainerReady();
        resolve(false);
      }
    }

    checkForTranscript();
  });
}

/**
 * Observe video to trigger pre-translation on play
 */
function observeVideoPlayback() {
  const video = document.querySelector('video');
  if (!video) {
    setTimeout(observeVideoPlayback, 500);
    return;
  }

  log('Video element found');

  // Trigger translation when video plays (if not already done)
  video.addEventListener('play', () => {
    if (translationMap.size === 0 && !isTranslating) {
      log('Video playing, triggering pre-translation...');
      translateTranscript();
    }
  }, { once: true });

  // If video is already playing
  if (!video.paused && translationMap.size === 0 && !isTranslating) {
    translateTranscript();
  }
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

  log('Initializing on Vimeo player (v3 - pre-translate workflow)');

  isEnabled = await checkEnabled();

  if (!isEnabled) {
    log('Extension disabled');
    return;
  }

  // Inject CSS for hiding subtitles during translation
  injectStyles();

  // Start observing video playback
  observeVideoPlayback();

  // Start observing subtitles (will hide them if translation not ready)
  if (document.readyState === 'complete') {
    observeSubtitles();
  } else {
    window.addEventListener('load', observeSubtitles);
  }

  // Wait for transcript and pre-translate ALL cues
  // This runs in parallel with subtitle observer
  waitForTranscriptAndTranslate();
}

// Start
init();
