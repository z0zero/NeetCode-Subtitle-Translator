// background/service-worker.js
// Handles translation, settings, and transcript relay between neetcode.io and Vimeo iframe

import { translate, translateBatch } from '../utils/translator.js';

let storedTranscript = null;
let storedTranscriptUrl = '';

const messageHandlers = {
  TRANSLATE: async (msg) => {
    const result = await handleTranslate(msg.text);
    return { success: true, ...result };
  },
  TRANSLATE_BATCH: async (msg) => {
    const texts = await handleTranslateBatch(msg.texts);
    return { success: true, texts };
  },
  GET_SETTINGS: async () => {
    const settings = await getSettings();
    return { success: true, settings };
  },
  STORE_TRANSCRIPT: async (msg) => {
    storedTranscript = msg.cues;
    storedTranscriptUrl = msg.url;
    console.log(`[NeetCode Translator] Stored ${msg.cues.length} transcript cues from ${msg.url}`);
    return { success: true };
  },
  GET_TRANSCRIPT: async () => {
    return { 
      success: true, 
      cues: storedTranscript,
      url: storedTranscriptUrl
    };
  }
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = messageHandlers[message.type];
  if (!handler) return;

  handler(message)
    .then(sendResponse)
    .catch(error => sendResponse({ success: false, error: error.message }));

  return true;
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

async function getSettings() {
  return chrome.storage.sync.get({
    enabled: true,
    deeplApiKey: ''
  });
}

console.log('[NeetCode Translator] Service worker started');
