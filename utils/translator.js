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
