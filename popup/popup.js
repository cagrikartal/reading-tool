/**
 * Speechify Study Assistant - Popup Script
 *
 * Handles popup UI interactions and settings management
 */

document.addEventListener('DOMContentLoaded', () => {
  const apiKeyInput = document.getElementById('api-key');
  const saveButton = document.getElementById('save-api-key');
  const statusText = document.getElementById('status-text');
  const statusIndicator = document.getElementById('status-indicator');

  /**
   * Load saved API key on popup open
   *
   * Technical Logic: Retrieve from chrome.storage.local
   */
  chrome.storage.local.get(['apiKey'], (result) => {
    if (result.apiKey) {
      apiKeyInput.value = result.apiKey;
      statusText.textContent = 'API Key Configured';
      statusIndicator.classList.remove('status-inactive');
      statusIndicator.classList.add('status-active');
    }
  });

  /**
   * Save API key when button clicked
   *
   * Business Logic: Store user's API key for LLM calls
   * Security: Chrome storage is automatically encrypted
   */
  saveButton.addEventListener('click', async () => {
    const apiKey = apiKeyInput.value.trim();

    if (!apiKey) {
      alert('Please enter an API key');
      return;
    }

    // Basic validation for OpenAI key format
    if (!apiKey.startsWith('sk-')) {
      const confirm = window.confirm('This doesn\'t look like a valid OpenAI API key (should start with sk-). Save anyway?');
      if (!confirm) return;
    }

    // Save to storage
    chrome.storage.local.set({ apiKey }, () => {
      statusText.textContent = 'API Key Saved!';
      statusIndicator.classList.remove('status-inactive');
      statusIndicator.classList.add('status-active');

      // Show success message
      saveButton.textContent = 'Saved ✓';
      setTimeout(() => {
        saveButton.textContent = 'Save';
      }, 2000);
    });
  });

  /**
   * Check if extension is active on current tab
   *
   * Feature Logic: Detect if user is on Speechify page
   */
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const currentTab = tabs[0];
    if (currentTab && currentTab.url && currentTab.url.includes('speechify.com')) {
      statusText.textContent = 'Active on Speechify';
      statusIndicator.classList.remove('status-inactive');
      statusIndicator.classList.add('status-active');
    } else {
      statusText.textContent = 'Navigate to Speechify to use';
      statusIndicator.classList.add('status-inactive');
    }
  });
});
