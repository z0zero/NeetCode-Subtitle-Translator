// content/content.js

const DEBOUNCE_MS = 150;
const CACHE_PREFIX = 'neetcode_sub_v1_';

let isEnabled = true;
let debounceTimer = null;
let observer = null;
let currentSubtitleElement = null;
let retryCount = 0;
const MAX_RETRIES = 10;

/**
 * Cleanup observer and timers
 */
function cleanup() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  clearTimeout(debounceTimer);
}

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
    if (retryCount >= MAX_RETRIES) {
      console.warn('[NeetCode Translator] Subtitle container not found after max retries');
      return;
    }
    retryCount++;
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
        resolve(true);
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
    
    if (!isEnabled) {
      cleanup();
    } else if (!observer) {
      retryCount = 0;
      setupObserver();
    }
  }
});

window.addEventListener('beforeunload', cleanup);

/**
 * Initialize content script
 */
async function init() {
  const isVimeoPlayer = window.location.hostname === 'player.vimeo.com';
  const isNeetCode = window.location.hostname === 'neetcode.io';
  
  if (!isVimeoPlayer && !isNeetCode) {
    return;
  }

  console.log('[NeetCode Translator] Initializing on:', window.location.hostname);
  
  isEnabled = await checkEnabled();
  
  if (isEnabled) {
    if (document.readyState === 'complete') {
      setupObserver();
    } else {
      window.addEventListener('load', setupObserver);
    }
  }
}

// Start
init();
