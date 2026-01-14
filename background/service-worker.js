// background/service-worker.js

import { translate, translateBatch } from '../utils/translator.js';

/**
 * Handle messages from content script
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'TRANSLATE') {
    handleTranslate(message.text)
      .then(result => sendResponse({ success: true, ...result }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.type === 'TRANSLATE_BATCH') {
    handleTranslateBatch(message.texts)
      .then(result => sendResponse({ success: true, texts: result }))
      .catch(error => sendResponse({ success: false, error: error.message }));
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
 * Translate single text
 */
async function handleTranslate(text) {
  const settings = await getSettings();
  if (!settings.enabled) {
    throw new Error('Translation disabled');
  }
  return translate(text, settings.deeplApiKey || null);
}

/**
 * Translate batch of texts (for transcript)
 */
async function handleTranslateBatch(texts) {
  const settings = await getSettings();
  if (!settings.enabled) {
    throw new Error('Translation disabled');
  }

  console.log(`[NeetCode Translator] Batch translating ${texts.length} texts...`);

  const result = await translateBatch(texts, settings.deeplApiKey || null);

  console.log(`[NeetCode Translator] Batch translation complete via ${result.source}`);

  return result.texts;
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

console.log('[NeetCode Translator] Service worker started');
