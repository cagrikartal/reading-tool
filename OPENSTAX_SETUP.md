# OpenStax Adaptation Guide

## Overview
This branch adapts the Speechify Study Assistant to work with OpenStax textbooks at openstax.org.

## Changes Made

### 1. Manifest.json
**Purpose:** Grant extension permissions to run on OpenStax domains

**Changes:**
- Added `*://*.openstax.org/*` to `host_permissions`
- Added `*://*.openstax.org/*` to `content_scripts.matches`

**Why:** Chrome extensions require explicit permission to access websites

---

### 2. Content Script (content.js)

#### A. Content Selectors (Line ~298)
**Purpose:** Track OpenStax-specific HTML elements

**Added Selectors:**
- `[data-type="page"] p` - Main page paragraphs
- `[data-type="composite-page"] p` - Composite page content
- `.os-text p` - OpenStax text paragraphs
- `.term` - Key terminology
- `[data-type="note"]` - Special note boxes
- `[data-type="exercise"]` - Practice exercises
- `.os-figure figcaption` - Figure captions
- `.os-table caption` - Table captions

**Technical Logic:** OpenStax uses semantic `data-type` attributes and `.os-*` classes for content structure

---

#### B. Extraction Strategy (Line ~459)
**Purpose:** Prioritize OpenStax-specific containers when extracting text

**Added Priority Selectors:**
1. `[data-type="page"]` - Primary content container
2. `[data-type="composite-page"]` - Multi-section pages
3. `.os-text` - Text content wrapper

**Why:** These selectors are more specific to OpenStax and will extract cleaner content than generic selectors

---

#### C. API Interception (Line ~43)
**Purpose:** Conditionally disable API interception for OpenStax

**Logic:**
```javascript
const isOpenStax = window.location.hostname.includes('openstax.org');

if (!isOpenStax) {
  // Only intercept for Speechify
  // ... API interception code
} else {
  console.log('OpenStax mode - static HTML, no API interception needed');
}
```

**Why:**
- **Speechify:** Content loaded via API calls → need interception
- **OpenStax:** Static HTML pages → no API calls to intercept
- **Performance:** Avoiding unnecessary fetch() hooking improves performance

---

#### D. Aggregated Content (Line ~501)
**Purpose:** Comprehensive text extraction from various OpenStax elements

**Added Elements:**
- `[data-type="page"] p`
- `[data-type="composite-page"] p`
- `.os-text p`
- `.term` (key terms)
- `[data-type="note"] p` (note boxes)
- `[data-type="exercise"] p` (practice problems)

---

#### E. Paragraph Selection for Dots (Line ~1278, ~1353)
**Purpose:** Ensure study dots appear at correct positions in OpenStax content

**Functions Updated:**
- `injectStudyDots()` - Initial dot injection
- `refreshDots()` - Re-injection after DOM changes

**Selectors:** `'p, [data-type="page"] p, [data-type="composite-page"] p, .os-text p'`

---

## Testing Instructions

### 1. Load Extension in Chrome
```bash
1. Open Chrome → chrome://extensions/
2. Enable "Developer mode" (top-right toggle)
3. Click "Load unpacked"
4. Select the speechify-study-assistant folder
5. Verify extension appears with checkbox enabled
```

### 2. Test on OpenStax
```bash
URL: https://openstax.org/books/psychology-2e/pages/5-1-sensation-versus-perception

Expected Behavior:
1. Extension loads (check console for "Speechify Study Assistant loaded")
2. Console shows "OpenStax mode detected - skipping API interception"
3. Text tracking starts automatically
4. Extract button appears (bottom-right corner)
5. Click button → text extracts successfully
6. LLM analyzes content → generates sections
7. Pre-study materials panel appears (top-right)
8. Study dots appear at section boundaries
9. Click dots → quiz modals with questions/MCQs
```

### 3. Verify Extraction
```javascript
// In browser console after clicking "Extract Text":
window.speechifyAssistant.extractedText.length  // Should be > 5000 chars
window.speechifyAssistant.analysis.sections.length  // Should be ~5-8 sections
```

---

## Key Features That Work

### ✅ Text Extraction
- Captures all paragraphs, headings, lists
- Includes OpenStax-specific elements (terms, notes, exercises)
- Handles figures and table captions

### ✅ LLM Analysis
- Uses Gemini API (free) or OpenAI (paid)
- Generates comprehensive sections
- Creates MCQs and open-ended questions
- Provides "Why This Matters" context

### ✅ Pre-Study Materials
- Overview of entire content
- Why Care section (motivation)
- Table of Contents with learning value
- Key Terms glossary

### ✅ Interactive Study Dots
- Appear at section boundaries
- Click to view quiz modal
- MCQs with instant feedback
- Open-ended questions with answers
- Key concepts and notes

---

## Architecture Notes

### Defensive Programming
- **Fallback selectors:** If OpenStax-specific selectors fail, generic selectors still work
- **Conditional logic:** API interception only runs where needed
- **Validation:** Multiple extraction strategies, chooses best result

### Performance
- **MutationObserver:** Tracks content as it loads (handles lazy loading)
- **Deduplication:** Uses Set to avoid duplicate text tracking
- **Throttling:** Dot refresh throttled to 500ms

### Security
- **API keys:** Stored in chrome.storage.local (encrypted by Chrome)
- **Content script isolation:** Runs in isolated JavaScript context
- **No data collection:** All processing local, only LLM API calls

---

## Troubleshooting

### Issue: Extension doesn't load on OpenStax
**Solution:**
1. Check chrome://extensions/ - ensure enabled
2. Verify permissions include openstax.org
3. Reload extension
4. Hard refresh OpenStax page (Cmd+Shift+R)

### Issue: No text extracted
**Solution:**
1. Scroll through OpenStax page first (loads content)
2. Wait 5-10 seconds for tracking
3. Click "Extract Text" button
4. Check console for errors

### Issue: Dots don't appear
**Solution:**
1. Ensure LLM analysis completed (check console)
2. Verify sections generated: `window.speechifyAssistant.analysis`
3. Check if paragraphs detected: `document.querySelectorAll('[data-type="page"] p').length`

### Issue: MCQs missing
**Solution:**
1. This indicates Gemini response issue
2. Check console for "NO MCQs available from LLM!"
3. Fallback to open-ended questions
4. May need to adjust prompt or increase maxOutputTokens

---

## Development Workflow

### Branch Strategy
- `main` - Production-ready Speechify version
- `openstax-adaptation` - OpenStax-compatible version
- **Rule:** Always dev on feature branches, never main directly

### Future Improvements
1. **Auto-detect platform:** Automatically switch between Speechify/OpenStax modes
2. **Section detection:** Use OpenStax's native section structure (`<section>` tags)
3. **Exercise integration:** Extract existing OpenStax exercises as bonus questions
4. **Figure support:** Display images in quiz modals
5. **Highlight sync:** Allow users to highlight text and auto-associate with sections

---

## Technical Decisions

### Why Not Use OpenStax API?
OpenStax doesn't require API access - all content is static HTML. Direct DOM extraction is:
- **Faster:** No network requests
- **Simpler:** No authentication/rate limiting
- **More reliable:** No API downtime concerns

### Why Keep Speechify Code?
Maintaining backward compatibility allows:
- **Multi-platform support:** One extension, multiple sites
- **Easy comparison:** Test feature parity
- **Merge potential:** Could merge back to main with platform detection

### Why Gemini Over OpenAI?
- **Cost:** Gemini has generous free tier
- **Quality:** Gemini 2.5 Pro matches GPT-4 quality
- **Token limits:** 65,536 output tokens (enough for detailed study materials)
- **Fallback:** Still supports OpenAI if user prefers

---

## Deployment Checklist (Before Production)

### Code
- [ ] Remove console.log statements (or wrap in DEBUG flag)
- [ ] Add error boundaries for LLM failures
- [ ] Implement retry logic for API calls
- [ ] Add rate limiting to prevent abuse

### Security
- [ ] Review API key storage (ensure encrypted)
- [ ] Add input sanitization for extracted text
- [ ] Validate LLM responses before displaying
- [ ] Check for XSS vulnerabilities in injected HTML

### UX
- [ ] Add loading states for all async operations
- [ ] Improve error messages for users
- [ ] Add onboarding tutorial for first use
- [ ] Implement settings panel for customization

### Testing
- [ ] Test on multiple OpenStax books (Biology, Chemistry, History)
- [ ] Test on different chapter lengths (short vs long)
- [ ] Verify mobile responsiveness
- [ ] Cross-browser testing (Chrome, Edge, Brave)

---

## License & Attribution
Original Speechify Study Assistant by the will of Allah.
OpenStax adaptation by Cagri.

OpenStax is a trademark of Rice University. This extension is not affiliated with or endorsed by OpenStax.
