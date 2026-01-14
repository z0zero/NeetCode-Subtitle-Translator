// popup/popup.js

const enableToggle = document.getElementById('enableToggle');
const deeplApiKeyInput = document.getElementById('deeplApiKey');
const toggleVisibilityBtn = document.getElementById('toggleVisibility');
const saveApiKeyBtn = document.getElementById('saveApiKey');
const saveStatus = document.getElementById('saveStatus');

/**
 * Load saved settings
 */
async function loadSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get({
      enabled: true,
      deeplApiKey: ''
    }, (result) => {
      enableToggle.checked = result.enabled;
      deeplApiKeyInput.value = result.deeplApiKey;
      resolve(result);
    });
  });
}

/**
 * Save enabled state
 */
function saveEnabledState(enabled) {
  chrome.storage.sync.set({ enabled }, () => {
    console.log('[Popup] Enabled state saved:', enabled);
  });
}

/**
 * Save DeepL API key
 */
function saveDeeplApiKey() {
  const apiKey = deeplApiKeyInput.value.trim();
  
  chrome.storage.sync.set({ deeplApiKey: apiKey }, () => {
    showStatus(apiKey ? 'API key saved!' : 'API key removed', 'success');
  });
}

/**
 * Toggle password visibility
 */
function togglePasswordVisibility() {
  const isPassword = deeplApiKeyInput.type === 'password';
  deeplApiKeyInput.type = isPassword ? 'text' : 'password';
  toggleVisibilityBtn.textContent = isPassword ? '🙈' : '👁️';
}

/**
 * Show status message
 */
function showStatus(message, type = 'success') {
  saveStatus.textContent = message;
  saveStatus.className = 'status ' + type;
  
  setTimeout(() => {
    saveStatus.textContent = '';
    saveStatus.className = 'status';
  }, 2000);
}

// Event listeners
enableToggle.addEventListener('change', (e) => {
  saveEnabledState(e.target.checked);
});

toggleVisibilityBtn.addEventListener('click', togglePasswordVisibility);

saveApiKeyBtn.addEventListener('click', saveDeeplApiKey);

// Allow Enter key to save
deeplApiKeyInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    saveDeeplApiKey();
  }
});

// Initialize
loadSettings();
