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
