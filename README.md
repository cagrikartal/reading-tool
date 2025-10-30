# Speechify Study Assistant

AI-powered Chrome extension that enhances Speechify with study questions and interactive learning features.

## Features

- **Smart Text Extraction**: Automatically extracts learning content from Speechify pages
  - Waits for content to fully load (detects "Processing..." states)
  - Retries up to 5 times with 3-second intervals
  - Uses MutationObserver to detect dynamic content
- **Manual Trigger**: Press `Alt+Shift+E` to extract anytime
- **AI Sectionization**: Divides content into logical study sections using LLM *(coming next)*
- **Interactive Dots**: Animated markers at section boundaries *(coming next)*
- **Study Questions**: Click dots to reveal AI-generated questions *(coming next)*
- **Smart Caching**: Stores processed content to minimize API calls *(coming next)*

## Installation (Development Mode)

### Step 1: Load the Extension

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top right)
3. Click **Load unpacked**
4. Select the `speechify-study-assistant` folder
5. The extension icon should appear in your toolbar

### Step 2: Verify Text Extraction

1. Open [Speechify](https://speechify.com) and navigate to any learning content
2. **Wait for content to load** - The extension will:
   - Wait 5 seconds initially
   - Retry every 3 seconds (up to 5 attempts)
   - Detect when "Processing..." changes to actual content
3. When content is ready, you'll see a **purple notification** showing:
   - ✅ Text extraction status
   - Word count
   - Source selector used
4. Click **"View Extracted Text"** button to see full content in console
5. Open DevTools (F12) to see detailed logs

### Step 3: Manual Trigger (If Auto-Extract Fails)

If the automatic extraction doesn't work:
- Press `Alt+Shift+E` (or `Option+Shift+E` on Mac)
- This will immediately attempt extraction
- Check console for results

### Step 4: Verify Results

Open console (F12) and check:
- Did you see "✅ Text extraction successful!"?
- What was the word count?
- Which selector was used?
- Does the extracted text match the page content?

## Project Structure

```
speechify-study-assistant/
├── manifest.json              # Extension configuration
├── content/
│   ├── content.js            # Main content script (text extraction)
│   └── styles.css            # Extension UI styles
├── background/
│   └── service-worker.js     # Background tasks, API calls
├── popup/
│   ├── popup.html            # Extension popup UI
│   ├── popup.css             # Popup styles
│   └── popup.js              # Popup logic
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

## Development Status

### ✅ Phase 1: Text Extraction (CURRENT)
- [x] Extension scaffold
- [x] Manifest.json configuration
- [x] Content script with multiple selector strategies
- [x] Verification notification UI
- [x] Console logging for debugging

### 🔄 Phase 2: LLM Integration (NEXT)
- [ ] OpenAI/Claude API integration
- [ ] Text sectionization prompt
- [ ] Question generation
- [ ] Response validation

### 📋 Phase 3: Interactive UI
- [ ] Animated dot injection
- [ ] Section highlighting
- [ ] Question modal
- [ ] Click handlers

### 💾 Phase 4: Storage & Caching
- [ ] Chrome storage integration
- [ ] Cache key generation
- [ ] Expiration logic

## Technical Details

### Text Extraction Strategy

The extension tries multiple selector strategies:
1. Semantic HTML elements (`article`, `main`, `[role="article"]`)
2. Common class names (`.content`, `.reading-content`)
3. Speechify-specific selectors (detected from DOM inspection)
4. Fallback: All `<p>` tags

### Security

- **API Keys**: Stored in `chrome.storage.local` (encrypted by Chrome)
- **Permissions**: Minimal - only `storage` and `activeTab`
- **Host Permissions**: Restricted to `*.speechify.com`
- **CSP**: No eval, no inline scripts

### Defensive Programming

- Try-catch blocks around all DOM operations
- Multiple fallback strategies for text extraction
- Validation before processing
- Graceful degradation if API fails

## API Configuration (Optional)

For Phase 2, you'll need an API key:

1. Click the extension icon
2. Enter your OpenAI API key (starts with `sk-`)
3. Click **Save**

For now, the extension uses **mock data** for testing.

## Debugging

### Common Issues

**Notification doesn't appear:**
- **Wait longer** - Extension waits 5 seconds + retries
- Check console for: `🎓 Speechify Study Assistant loaded`
- Look for: `🔍 Extraction attempt X/5...`
- Try **manual trigger**: `Alt+Shift+E`

**"Content not ready yet" messages:**
- This is normal! It means content is still loading
- Extension will automatically retry
- Watch console for retry attempts
- Once content loads, extraction will succeed

**Text extraction failed after 5 attempts:**
- Content may still be processing
- Press `Alt+Shift+E` to manually retry
- Check console to see what text was extracted
- Page structure might be different than expected

**Extension not loading:**
- Enable Developer mode in `chrome://extensions/`
- Check for errors in extensions page
- Verify all files are present
- Try reloading the extension

### Console Commands

Open DevTools (F12) and try:
```javascript
// View extracted text
console.log(window.speechifyAssistant.extractedText);

// View metadata
console.log(window.speechifyAssistant.metadata);

// Manually trigger extraction again
window.speechifyAssistant.extractText(true);
```

## Next Steps

1. **Verify text extraction** on your Speechify page
2. **Report findings**: word count, selector used, any issues
3. **Proceed to Phase 2**: LLM integration for sectionization

## License

By the will of Allah - Built for learning enhancement

---

**Need help?** Check the console logs or review the code comments for detailed explanations.
