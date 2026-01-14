// content/content.js
// Runs on player.vimeo.com - extracts transcript and translates subtitles

const CACHE_PREFIX = 'neetcode_sub_v5_';

let isEnabled = true;
let translationMap = new Map();
let subtitleObserver = null;
let isTranslating = false;
let translationReady = false;

function log(...args) {
  console.log('[NeetCode Translator]', ...args);
}

function injectStyles() {
  if (document.getElementById('neetcode-translator-styles')) return;

  const style = document.createElement('style');
  style.id = 'neetcode-translator-styles';
  style.textContent = `
    .vp-captions[data-nct-translating="true"] {
      visibility: hidden !important;
      opacity: 0 !important;
    }
    .vp-captions[data-nct-ready="true"] {
      visibility: visible !important;
      opacity: 1 !important;
      transition: opacity 0.1s ease-in;
    }
    .vp-captions span[data-nct-pending="true"] {
      visibility: hidden !important;
    }
  `;
  document.head.appendChild(style);
  log('Styles injected');
}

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
  } catch {}
}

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

function extractTranscriptCues() {
  const listbox = document.querySelector('[role="listbox"][aria-label*="Transcript"]') 
    || document.querySelector('[role="listbox"]');
  
  if (!listbox) return [];

  const cueElements = listbox.querySelectorAll('[role="option"]');
  if (!cueElements.length) return [];

  const result = [];
  for (const cueElement of cueElements) {
    const [textChild, timestampChild] = cueElement.children;
    if (!textChild || !timestampChild) continue;

    const text = textChild.textContent?.trim();
    const timestamp = timestampChild.textContent?.trim() || '';

    if (text) {
      result.push({ timestamp, text });
    }
  }

  return result;
}

async function translateTranscriptCues(cues) {
  if (isTranslating || cues.length === 0) return false;
  isTranslating = true;

  log(`Found ${cues.length} transcript cues, pre-translating...`);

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
    processPendingSubtitles();
    return true;
  } catch (error) {
    log('Batch translation failed:', error.message);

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

function findTranslation(text) {
  const normalized = text.toLowerCase().trim();

  if (translationMap.has(normalized)) {
    return translationMap.get(normalized);
  }

  for (const [key, value] of translationMap.entries()) {
    if (key.includes(normalized) || normalized.includes(key)) {
      return value;
    }
  }

  return null;
}

function processSubtitle(element) {
  const text = element.textContent?.trim();
  if (!text || text.length < 2) return;

  if (element.dataset.nctTranslated === 'true') return;

  if (!translationReady) {
    element.dataset.nctPending = 'true';
    return;
  }

  let translation = findTranslation(text);

  if (!translation) {
    translation = getCached(text);
  }

  if (translation) {
    element.textContent = translation;
    element.dataset.nctTranslated = 'true';
    return;
  }

  element.dataset.nctPending = 'true';
  translateAndReplace(element, text);
}

async function translateAndReplace(element, originalText) {
  try {
    const translation = await translateText(originalText);
    setCache(originalText, translation);
    translationMap.set(originalText.toLowerCase(), translation);

    if (element.textContent?.trim() === originalText) {
      element.textContent = translation;
    }
    element.dataset.nctTranslated = 'true';
  } catch (error) {
    log('Async translation failed:', error.message);
    element.dataset.nctTranslated = 'true';
  } finally {
    delete element.dataset.nctPending;
  }
}

function observeSubtitles() {
  const container = document.querySelector('.vp-captions');
  if (!container) {
    setTimeout(observeSubtitles, 500);
    return;
  }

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

  const existingSpans = container.querySelectorAll('span');
  existingSpans.forEach(span => {
    if (span.textContent?.trim()) {
      processSubtitle(span);
    }
  });
}

async function waitForTranscriptAndTranslate() {
  const MAX_ATTEMPTS = 30;
  let attempts = 0;

  async function checkForTranscript() {
    attempts++;
    const cues = extractTranscriptCues();
    
    log(`Check ${attempts}: found ${cues.length} transcript cues`);

    if (cues.length > 0) {
      await translateTranscriptCues(cues);
      return;
    }

    if (attempts < MAX_ATTEMPTS) {
      setTimeout(checkForTranscript, 1000);
    } else {
      log('Transcript not found, using on-the-fly translation');
      translationReady = true;
      markContainerReady();
    }
  }

  checkForTranscript();
}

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
  if (window.location.hostname !== 'player.vimeo.com') return;

  log('Initializing on Vimeo player (v5 - direct transcript extraction)');

  isEnabled = await checkEnabled();

  if (!isEnabled) {
    log('Extension disabled');
    return;
  }

  injectStyles();

  if (document.readyState === 'complete') {
    observeSubtitles();
  } else {
    window.addEventListener('load', observeSubtitles);
  }

  waitForTranscriptAndTranslate();
}

init();
