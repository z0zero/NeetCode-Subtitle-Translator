// utils/translator.js

const GOOGLE_TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';
const DEEPL_API_URL = 'https://api-free.deepl.com/v2/translate';
const DEFAULT_TIMEOUT = 10000;

/**
 * Fetch with timeout using AbortController
 * @param {string} url - URL to fetch
 * @param {object} options - Fetch options
 * @param {number} timeout - Timeout in milliseconds
 * @returns {Promise<Response>} - Fetch response
 */
async function fetchWithTimeout(url, options = {}, timeout = DEFAULT_TIMEOUT) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    return response;
  } finally {
    clearTimeout(id);
  }
}

/**
 * Translate using Google Translate (unofficial API)
 * @param {string} text - Text to translate
 * @param {string} targetLang - Target language code (default: 'id')
 * @returns {Promise<string>} - Translated text
 */
export async function translateWithGoogle(text, targetLang = 'id') {
  if (!text || !text.trim()) {
    throw new Error('Empty text provided');
  }

  const params = new URLSearchParams({
    client: 'gtx',
    sl: 'en',
    tl: targetLang,
    dt: 't',
    q: text
  });

  const response = await fetchWithTimeout(`${GOOGLE_TRANSLATE_URL}?${params}`);

  if (!response.ok) {
    throw new Error(`Google Translate failed: ${response.status}`);
  }

  let data;
  try {
    data = await response.json();
  } catch (e) {
    throw new Error('Invalid JSON response');
  }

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
  if (!text || !text.trim()) {
    throw new Error('Empty text provided');
  }

  if (!apiKey) {
    throw new Error('DeepL API key not configured');
  }

  const response = await fetchWithTimeout(DEEPL_API_URL, {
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
    let error;
    try {
      error = await response.text();
    } catch (e) {
      error = 'Unknown error';
    }
    throw new Error(`DeepL failed: ${response.status} - ${error}`);
  }

  let data;
  try {
    data = await response.json();
  } catch (e) {
    throw new Error('Invalid JSON response');
  }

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
  if (!text || !text.trim()) {
    throw new Error('Empty text provided');
  }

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

// Separator used for batch translation - unique enough to not appear in subtitles
const BATCH_SEPARATOR = '\n|||NEETCODE_SEP|||\n';

/**
 * Translate multiple texts in a single API call (more efficient for VTT)
 * @param {string[]} texts - Array of texts to translate
 * @param {string|null} deeplApiKey - Optional DeepL API key
 * @returns {Promise<{texts: string[], source: string}>} - Translated texts and source
 */
export async function translateBatch(texts, deeplApiKey = null) {
  if (!texts || texts.length === 0) {
    return { texts: [], source: 'none' };
  }

  // Build mapping of original index -> valid text
  const validEntries = texts
    .map((text, index) => ({ index, text: text?.trim() }))
    .filter(entry => entry.text);

  if (validEntries.length === 0) {
    return { texts, source: 'none' };
  }

  const combined = validEntries.map(e => e.text).join(BATCH_SEPARATOR);

  try {
    const result = await translate(combined, deeplApiKey);
    const translatedParts = result.text.split(/\|\|\|NEETCODE_SEP\|\|\|/i);
    const resultTexts = [...texts];

    validEntries.forEach((entry, i) => {
      const translated = translatedParts[i]?.trim();
      if (translated) {
        resultTexts[entry.index] = translated;
      }
    });

    return { texts: resultTexts, source: result.source };
  } catch (error) {
    console.warn('[NeetCode Translator] Batch translation failed:', error.message);
    return { texts, source: 'error' };
  }
}
