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
