/**
 * Speechify Study Assistant - Content Script
 *
 * This script runs on Speechify pages to:
 * 1. Extract text content from the learning material
 * 2. Send to LLM for sectionization and question generation
 * 3. Inject interactive dots at section boundaries
 * 4. Display questions when dots are clicked
 *
 * Technical Logic: Uses MutationObserver to detect dynamic content loading
 * Business Logic: Enhances learning by providing AI-generated study questions
 * Feature Logic: Non-intrusive overlay that activates on user interaction
 */

(function() {
  'use strict';

  console.log('🎓 Speechify Study Assistant loaded');

  // Configuration
  const CONFIG = {
    minTextLength: 100, // Minimum text length to process
    initialDelay: 5000, // Initial wait before first attempt (ms)
    retryInterval: 3000, // Time between retry attempts (ms)
    maxRetries: 5, // Maximum number of retry attempts
    debugMode: true, // Enable verbose logging for verification
    manualTriggerKey: 'Alt+Shift+E' // Keyboard shortcut to manually trigger extraction
  };

  // State tracking
  let extractionAttempts = 0;
  let hasExtracted = false;
  let extractButton = null;
  let sectionData = []; // Store section data for re-injection
  let dotObserver = null; // Observer to re-inject dots

  // Store intercepted API responses
  let capturedContent = null;

  // INTERCEPT API CALLS IMMEDIATELY (before Speechify loads content!)
  // Technical Logic: Only intercept for Speechify domains, not needed for static OpenStax pages
  // Business Logic: OpenStax serves static HTML, no API calls to intercept
  const isOpenStax = window.location.hostname.includes('openstax.org');

  if (!isOpenStax) {
    console.log('🎣 Setting up EARLY API interception (Speechify mode)...');
    const originalFetch = window.fetch;
    window.fetch = async function(...args) {
      const response = await originalFetch.apply(this, args);
      const clonedResponse = response.clone();

      try {
        const url = args[0];
        if (url && (url.includes('speechify.com') || url.includes('libraryitem') || url.includes('content'))) {
          console.log(`🌐 Intercepted: ${url}`);
          const data = await clonedResponse.json();

          // Quick check for content
          const fields = ['text', 'content', 'fullText', 'body', 'data', 'chunks'];
          for (const field of fields) {
            if (data[field] && typeof data[field] === 'string' && data[field].length > 1000) {
              console.log(`  ✅ CAPTURED ${data[field].length} chars from ${field}`);
              capturedContent = data[field];
              break;
            }
          }
        }
      } catch (e) {}

      return response;
    };
    console.log('  ✓ Early interception active!');
  } else {
    console.log('📚 OpenStax mode detected - skipping API interception (static HTML content)');
  }

  /**
   * BREAKTHROUGH: Intercept Speechify API calls to get full content
   *
   * Technical Logic: Hooks into fetch() to capture API responses
   * Speechify loads content via API - we intercept it!
   */
  function interceptSpeechifyAPI() {
    console.log('🎣 Setting up API interception...');

    // Save original fetch
    const originalFetch = window.fetch;

    // Override fetch
    window.fetch = async function(...args) {
      const response = await originalFetch.apply(this, args);

      // Clone response so we can read it
      const clonedResponse = response.clone();

      try {
        const url = args[0];

        // Check if this is a Speechify content API call
        if (url && (
          url.includes('speechify.com') ||
          url.includes('libraryitem') ||
          url.includes('content') ||
          url.includes('text')
        )) {
          console.log(`🌐 Intercepted API call: ${url}`);

          const data = await clonedResponse.json();
          console.log('📦 Response data:', data);

          // Look for content in response
          if (data) {
            // Try various possible fields
            const possibleFields = ['text', 'content', 'fullText', 'body', 'data', 'chunks', 'items'];

            for (const field of possibleFields) {
              if (data[field]) {
                if (typeof data[field] === 'string' && data[field].length > 1000) {
                  console.log(`  ✅ FOUND CONTENT in field: ${field} (${data[field].length} chars)`);
                  capturedContent = data[field];
                  break;
                } else if (Array.isArray(data[field])) {
                  // Might be chunks
                  const combined = data[field].map(item => item.text || item.content || item).join('\n\n');
                  if (combined.length > 1000) {
                    console.log(`  ✅ FOUND CONTENT in array: ${field} (${combined.length} chars)`);
                    capturedContent = combined;
                    break;
                  }
                }
              }
            }

            // Deep search if not found
            if (!capturedContent) {
              const jsonStr = JSON.stringify(data);
              if (jsonStr.length > 5000) {
                console.log(`  💡 Large response (${jsonStr.length} chars), might contain content`);
                // Try to extract text from deep in the object
                const extracted = extractTextFromObject(data);
                if (extracted && extracted.length > 1000) {
                  console.log(`  ✅ EXTRACTED from deep object (${extracted.length} chars)`);
                  capturedContent = extracted;
                }
              }
            }
          }
        }
      } catch (e) {
        // Not JSON or other error, ignore
      }

      return response;
    };

    console.log('  ✓ API interception active');
  }

  /**
   * Extract text from nested object
   *
   * @param {Object} obj - Object to search
   * @param {number} depth - Current depth (prevent infinite recursion)
   * @returns {string} Found text
   */
  function extractTextFromObject(obj, depth = 0) {
    if (depth > 5) return '';
    if (!obj) return '';

    let results = [];

    if (typeof obj === 'string' && obj.length > 100) {
      return obj;
    }

    if (Array.isArray(obj)) {
      for (const item of obj) {
        const text = extractTextFromObject(item, depth + 1);
        if (text) results.push(text);
      }
    } else if (typeof obj === 'object') {
      for (const key in obj) {
        if (key.toLowerCase().includes('text') || key.toLowerCase().includes('content')) {
          const val = obj[key];
          if (typeof val === 'string' && val.length > 100) {
            results.push(val);
          } else {
            const text = extractTextFromObject(val, depth + 1);
            if (text) results.push(text);
          }
        }
      }
    }

    return results.join('\n\n');
  }

  /**
   * INNOVATIVE: Try to extract full text from Speechify's internal data
   *
   * Technical Logic: Multiple strategies to get source data, not DOM
   * 1. Check captured API responses
   * 2. Parse __NEXT_DATA__ JSON
   * 3. Check window object
   * 4. Search storage
   *
   * @returns {string|null} Full text if found, null otherwise
   */
  function extractFromSpeechifyInternals() {
    console.log('🔍 Attempting to access Speechify internal data...');

    // Strategy 1: Check captured API content
    if (capturedContent && capturedContent.length > 1000) {
      console.log(`  ✅ Using captured API content (${capturedContent.length} chars)`);
      return capturedContent;
    }

    // Strategy 2: Parse __NEXT_DATA__
    try {
      const nextDataScript = document.getElementById('__NEXT_DATA__');
      if (nextDataScript) {
        const nextData = JSON.parse(nextDataScript.textContent);
        console.log('  ✓ Found __NEXT_DATA__');

        // Look for content in Next.js data
        const extracted = extractTextFromObject(nextData);
        if (extracted && extracted.length > 1000) {
          console.log(`  ✅ Extracted from __NEXT_DATA__ (${extracted.length} chars)`);
          return extracted;
        }
      }
    } catch (e) {
      console.log('  ✗ __NEXT_DATA__ parse failed:', e.message);
    }

    // Strategy 3: Check window object
    const possibleKeys = [
      'speechifyContent',
      'contentText',
      'documentText',
      '__SPEECHIFY_DATA__'
    ];

    for (const key of possibleKeys) {
      if (window[key]) {
        console.log(`  ✓ Found window.${key}`);
        const data = window[key];

        if (typeof data === 'string') {
          return data;
        } else if (data.text || data.content) {
          return data.text || data.content;
        }
      }
    }

    // Strategy 4: Check storage
    try {
      const storageKeys = [...Object.keys(localStorage), ...Object.keys(sessionStorage)];
      for (const key of storageKeys) {
        if (key.toLowerCase().includes('content') || key.toLowerCase().includes('library')) {
          const value = localStorage.getItem(key) || sessionStorage.getItem(key);
          if (value && value.length > 1000) {
            console.log(`  ✓ Found in storage: ${key}`);
            try {
              const parsed = JSON.parse(value);
              const extracted = extractTextFromObject(parsed);
              if (extracted && extracted.length > 1000) {
                return extracted;
              }
            } catch {
              if (typeof value === 'string' && value.length > 1000) {
                return value;
              }
            }
          }
        }
      }
    } catch (e) {
      console.log('  ✗ Storage check failed:', e.message);
    }

    console.log('  ✗ Could not find internal data');
    return null;
  }

  /**
   * Track ALL text nodes that appear in DOM (for virtual scrolling)
   *
   * Technical Logic: Uses MutationObserver to capture text before it disappears
   * Stores unique text elements in Set - NOW CAPTURES ALL CONTENT TYPES!
   *
   * UPDATED: Now tracks headings, paragraphs, lists, tables, captions - EVERYTHING!
   *
   * @returns {Set<string>} Set of all text content seen
   */
  const allSeenParagraphs = new Set();

  function startTrackingTextNodes() {
    console.log('👀 Starting COMPREHENSIVE text node tracking (ALL elements)...');

    // Define ALL content selectors we want to track
    // Technical Logic: Capture headings, paragraphs, lists, tables, captions, blockquotes, code
    // Business Logic: Now includes OpenStax-specific selectors for textbook content
    // OpenStax selectors: [data-type="page"], [data-type="note"], .os-text, .term, [data-type="exercise"]
    const contentSelectors = 'h1, h2, h3, h4, h5, h6, p, li, td, th, figcaption, blockquote, pre, code, span[class*="caption"], div[class*="caption"], div[class*="heading"], [data-type="page"] p, [data-type="composite-page"] p, .os-text p, .term, [data-type="note"], [data-type="exercise"], .os-figure figcaption, .os-table caption';

    const observer = new MutationObserver((mutations) => {
      mutations.forEach(mutation => {
        mutation.addedNodes.forEach(node => {
          // If it's an element node
          if (node.nodeType === Node.ELEMENT_NODE) {
            // Find all content elements within this node
            const elements = node.matches && node.matches(contentSelectors)
              ? [node]
              : node.querySelectorAll(contentSelectors);

            elements.forEach(el => {
              const text = el.textContent.trim();

              // Track ALL content with minimal filtering
              // Technical Logic: Only filter out truly empty or pure UI elements
              // Keep minimum length very low (5 chars) to capture short headings
              if (text.length >= 5 &&
                  !text.toLowerCase().includes('sign in') &&
                  !text.toLowerCase().includes('sign up') &&
                  !text.toLowerCase().includes('log in') &&
                  !text.toLowerCase().includes('log out') &&
                  !text.toLowerCase().includes('scroll to') &&
                  !text.toLowerCase().includes('listening')) {

                // Additional check: avoid tracking if text is just a button/nav label or player controls
                const isUIElement = (
                  text.length < 15 && (
                    text.toLowerCase() === 'menu' ||
                    text.toLowerCase() === 'back' ||
                    text.toLowerCase() === 'next' ||
                    text.toLowerCase() === 'close'
                  )
                ) || /^\d{1,2}:\d{2}/.test(text); // Filter out timestamps like "14:55"

                if (!isUIElement) {
                  allSeenParagraphs.add(text);
                  console.log(`  ✅ Tracked ${el.tagName} (${text.length} chars): ${text.substring(0, 60)}...`);
                }
              }
            });
          }
        });
      });
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });

    // Initial capture of ALL content elements on page
    // Technical Logic: Captures all matching elements at page load for immediate tracking
    // Business Logic: Ensures OpenStax content is captured even before user interaction
    document.querySelectorAll(contentSelectors).forEach(el => {
      const text = el.textContent.trim();
      if (text.length >= 5 &&
          !text.toLowerCase().includes('sign in') &&
          !text.toLowerCase().includes('sign up') &&
          !text.toLowerCase().includes('log in') &&
          !text.toLowerCase().includes('log out') &&
          !text.toLowerCase().includes('scroll to') &&
          !text.toLowerCase().includes('listening')) {

        const isUIElement = (
          text.length < 15 && (
            text.toLowerCase() === 'menu' ||
            text.toLowerCase() === 'back' ||
            text.toLowerCase() === 'next' ||
            text.toLowerCase() === 'close'
          )
        ) || /^\d{1,2}:\d{2}/.test(text); // Filter out timestamps like "14:55"

        if (!isUIElement) {
          allSeenParagraphs.add(text);
        }
      }
    });

    console.log(`  ✓ Tracking started, ${allSeenParagraphs.size} content elements captured initially`);

    return observer;
  }

  /**
   * Get all tracked text
   *
   * @returns {string} Combined text from all seen paragraphs
   */
  function getAllTrackedText() {
    const text = Array.from(allSeenParagraphs).join('\n\n');
    console.log(`📊 Retrieved ${allSeenParagraphs.size} unique paragraphs (${text.length} chars)`);
    return text;
  }

  /**
   * Get tracked content (NO scrolling - just returns what's been tracked)
   *
   * Technical Logic: Text tracker runs in background as user scrolls
   * This function just returns whatever has been captured so far
   *
   * Business Logic: User scrolls manually, clicks button to extract
   *
   * @returns {Promise<string>} Combined text from tracked paragraphs
   */
  async function getTrackedContent() {
    console.log('\n📜 ===== EXTRACTING TRACKED CONTENT =====');

    // STRATEGY 1: Try to get from Speechify internals first
    const internalText = extractFromSpeechifyInternals();
    if (internalText && internalText.length > 5000) {
      console.log(`✅ SUCCESS via internal data! ${internalText.length} chars`);
      return internalText;
    }

    // STRATEGY 2: Use text tracking (whatever was captured as user scrolled)
    console.log(`📊 Tracked paragraphs: ${allSeenParagraphs.size}`);
    const trackedText = getAllTrackedText();

    console.log('\n✅ ===== EXTRACTION COMPLETE =====');
    console.log(`📊 Total paragraphs: ${allSeenParagraphs.size}`);
    console.log(`📏 Total characters: ${trackedText.length}`);
    console.log(`📝 Total words: ${trackedText.split(/\s+/).filter(w => w.length > 0).length}`);
    console.log('================================\n');

    return trackedText;
  }

  /**
   * Calculate overlap percentage between two text strings
   *
   * Technical Logic: Checks how much of text2 exists in text1
   * Used to detect duplicate content during scroll capture
   *
   * @param {string} text1 - First text
   * @param {string} text2 - Second text
   * @returns {number} Overlap ratio (0-1)
   */
  function calculateOverlap(text1, text2) {
    // Simple approach: check if significant portion of text2 exists in text1
    const words2 = text2.split(/\s+/).slice(0, 50); // First 50 words
    const matchCount = words2.filter(word => text1.includes(word)).length;
    return matchCount / words2.length;
  }

  /**
   * Extract text from Speechify's main content area
   *
   * Technical Logic: Tries multiple strategies to get ALL content
   * - Strategy 1: Try specific content containers
   * - Strategy 2: Aggregate all visible text elements
   * - Strategy 3: Fallback to all paragraphs
   * - Always chooses the strategy that extracts the MOST text
   *
   * @returns {Object} { text: string, source: string, success: boolean }
   */
  function extractSpeechifyText() {
    const extractionResults = [];

    // Strategy 1: Try specific selectors
    // Technical Logic: Now includes OpenStax-specific selectors first for better accuracy
    // Business Logic: OpenStax uses semantic data-type attributes for content structure
    const selectors = [
      '[data-type="page"]',
      '[data-type="composite-page"]',
      '.os-text',
      'article',
      '[role="article"]',
      '[role="main"]',
      'main',
      '[class*="reader"]',
      '[class*="content"]',
      '[class*="learning"]',
      '[class*="text"]',
      '.content',
      '#content'
    ];

    for (const selector of selectors) {
      const elements = document.querySelectorAll(selector);
      if (elements.length > 0) {
        // Combine text from all matching elements
        const texts = Array.from(elements)
          .map(el => (el.innerText || el.textContent || '').trim())
          .filter(text => text.length > 50); // Skip tiny elements

        if (texts.length > 0) {
          const combinedText = texts.join('\n\n');
          extractionResults.push({
            text: combinedText,
            source: `${selector} (${elements.length} elements)`,
            length: combinedText.length
          });

          if (CONFIG.debugMode) {
            console.log(`  ${selector}: ${combinedText.length} chars from ${elements.length} elements`);
          }
        }
      }
    }

    // Strategy 2: Aggregate all content-like divs and paragraphs
    // Technical Logic: Now includes OpenStax-specific elements for comprehensive extraction
    // OpenStax elements: [data-type] paragraphs, .os-text, key terms, notes, exercises
    const contentElements = document.querySelectorAll('p, div[class*="text"], div[class*="content"], div[class*="paragraph"], [data-type="page"] p, [data-type="composite-page"] p, .os-text p, .term, [data-type="note"] p, [data-type="exercise"] p');
    if (contentElements.length > 0) {
      const aggregatedText = Array.from(contentElements)
        .map(el => (el.innerText || el.textContent || '').trim())
        .filter(text => {
          // Filter out navigation, UI elements
          return text.length > 30 &&
                 !text.toLowerCase().includes('navigation') &&
                 !text.toLowerCase().includes('menu') &&
                 !text.toLowerCase().includes('button');
        })
        .join('\n\n');

      if (aggregatedText.length > 0) {
        extractionResults.push({
          text: aggregatedText,
          source: `aggregated (${contentElements.length} elements)`,
          length: aggregatedText.length
        });

        if (CONFIG.debugMode) {
          console.log(`  Aggregated: ${aggregatedText.length} chars from ${contentElements.length} elements`);
        }
      }
    }

    // Strategy 3: Just get all paragraphs
    const paragraphs = document.querySelectorAll('p');
    if (paragraphs.length > 0) {
      const paragraphText = Array.from(paragraphs)
        .map(p => (p.innerText || p.textContent || '').trim())
        .filter(text => text.length > 20)
        .join('\n\n');

      if (paragraphText.length > 0) {
        extractionResults.push({
          text: paragraphText,
          source: `p tags (${paragraphs.length} paragraphs)`,
          length: paragraphText.length
        });

        if (CONFIG.debugMode) {
          console.log(`  Paragraphs: ${paragraphText.length} chars from ${paragraphs.length} elements`);
        }
      }
    }

    // Choose the result with the MOST text
    if (extractionResults.length === 0) {
      return {
        text: '',
        source: 'none',
        success: false,
        length: 0,
        wordCount: 0
      };
    }

    const bestResult = extractionResults.reduce((best, current) => {
      return current.length > best.length ? current : best;
    });

    // Clean the text
    const cleanedText = cleanText(bestResult.text);

    const result = {
      text: cleanedText,
      source: bestResult.source,
      success: cleanedText.length >= CONFIG.minTextLength,
      length: cleanedText.length,
      wordCount: cleanedText.split(/\s+/).filter(w => w.length > 0).length
    };

    if (CONFIG.debugMode) {
      console.log('📝 Text Extraction Result (best of', extractionResults.length, 'strategies):', result);
    }

    return result;
  }

  /**
   * Clean extracted text
   *
   * Technical Logic: Removes navigation elements, excessive whitespace
   * @param {string} text - Raw extracted text
   * @returns {string} Cleaned text
   */
  function cleanText(text) {
    if (!text) return '';

    return text
      // Remove multiple spaces
      .replace(/\s+/g, ' ')
      // Remove multiple newlines (keep paragraph breaks)
      .replace(/\n{3,}/g, '\n\n')
      // Trim
      .trim();
  }

  /**
   * Display extraction verification notification
   *
   * Feature Logic: Shows user-friendly notification to verify extraction worked
   * @param {Object} result - Extraction result
   */
  function showVerificationNotification(result) {
    // Create notification element
    const notification = document.createElement('div');
    notification.id = 'speechify-assistant-notification';
    notification.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      padding: 20px 24px;
      border-radius: 12px;
      box-shadow: 0 10px 40px rgba(0,0,0,0.3);
      z-index: 999999;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      max-width: 400px;
      animation: slideIn 0.3s ease-out;
    `;

    const content = `
      <div style="display: flex; align-items: start; gap: 12px;">
        <div style="font-size: 24px;">✅</div>
        <div>
          <div style="font-weight: 600; font-size: 16px; margin-bottom: 8px;">
            Text Extraction ${result.success ? 'Successful' : 'Failed'}
          </div>
          <div style="font-size: 14px; opacity: 0.9; line-height: 1.5;">
            ${result.success ? `
              <strong>${result.wordCount}</strong> words extracted<br>
              Source: <code style="background: rgba(255,255,255,0.2); padding: 2px 6px; border-radius: 4px; font-size: 12px;">${result.source}</code>
            ` : `
              Unable to extract text (length: ${result.length})<br>
              Please check console for details
            `}
          </div>
          <button id="view-extracted-text" style="
            margin-top: 12px;
            background: rgba(255,255,255,0.2);
            border: 1px solid rgba(255,255,255,0.3);
            color: white;
            padding: 8px 16px;
            border-radius: 6px;
            cursor: pointer;
            font-size: 13px;
            font-weight: 500;
            transition: all 0.2s;
          ">
            ${result.success ? 'View Extracted Text' : 'View Details'}
          </button>
        </div>
      </div>
    `;

    notification.innerHTML = content;

    // Add animation keyframe
    const style = document.createElement('style');
    style.textContent = `
      @keyframes slideIn {
        from {
          transform: translateX(400px);
          opacity: 0;
        }
        to {
          transform: translateX(0);
          opacity: 1;
        }
      }
      #view-extracted-text:hover {
        background: rgba(255,255,255,0.3) !important;
        transform: translateY(-1px);
      }
    `;
    document.head.appendChild(style);

    document.body.appendChild(notification);

    // Add button click handler
    document.getElementById('view-extracted-text').addEventListener('click', () => {
      // Print full text in 3 chunks to avoid console truncation
      const fullText = result.text;
      const totalLength = fullText.length;
      const chunkSize = Math.ceil(totalLength / 3);

      console.log('\n📄 ==================== FULL EXTRACTED TEXT (3 CHUNKS) ====================');
      console.log(`📊 Total length: ${totalLength} characters`);
      console.log(`📝 Total words: ${result.wordCount} words`);
      console.log('==========================================================================\n');

      // Chunk 1 (First third)
      console.log('🔹 CHUNK 1 of 3 (First third):');
      console.log('─'.repeat(80));
      console.log(fullText.substring(0, chunkSize));
      console.log('\n');

      // Chunk 2 (Middle third)
      console.log('🔹 CHUNK 2 of 3 (Middle third):');
      console.log('─'.repeat(80));
      console.log(fullText.substring(chunkSize, chunkSize * 2));
      console.log('\n');

      // Chunk 3 (Last third)
      console.log('🔹 CHUNK 3 of 3 (Last third):');
      console.log('─'.repeat(80));
      console.log(fullText.substring(chunkSize * 2));
      console.log('\n');

      console.log('==================== END OF FULL EXTRACTED TEXT ====================\n');
      console.log('📊 Full Extraction Details:', result);

      alert(`Extracted ${result.wordCount} words. Check console for full text in 3 chunks.`);
    });

    // Auto-dismiss after 10 seconds
    setTimeout(() => {
      notification.style.animation = 'slideIn 0.3s ease-out reverse';
      setTimeout(() => notification.remove(), 300);
    }, 10000);
  }

  /**
   * Analyze extracted text with LLM
   *
   * Business Logic: Sends text to service worker for LLM analysis
   * Creates sectionization and study questions
   *
   * Technical Logic: Uses Chrome messaging API to communicate with service worker
   * Service worker makes actual API calls (content scripts can't do cross-origin)
   *
   * @param {string} text - Extracted text to analyze
   */
  async function analyzeTextWithLLM(text) {
    console.log('🤖 Sending text to LLM for analysis...');

    // Update button to show processing
    if (extractButton) {
      extractButton.innerHTML = '🤖 Analyzing...';
      extractButton.style.background = 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)';
    }

    try {
      // Send message to service worker
      const response = await chrome.runtime.sendMessage({
        type: 'analyze-text',
        text: text
      });

      if (response.success) {
        console.log(`✅ LLM analysis complete via ${response.provider || 'Unknown'}!`);
        console.log(`📊 Sections generated: ${response.data.sections.length}`);

        // Log pre-study materials
        // Business Logic: Pre-study materials prime the learner before diving into content
        if (response.data.preStudyMaterials) {
          console.log(`📚 Pre-study materials generated:`);
          console.log(`   Overview: ${response.data.preStudyMaterials.overview.substring(0, 100)}...`);
          console.log(`   Key Terms: ${response.data.preStudyMaterials.keyTerms.length}`);
          console.log(`   Table of Contents: ${response.data.preStudyMaterials.tableOfContents.length} sections`);
        }

        // Log sections for debugging
        response.data.sections.forEach((section, index) => {
          console.log(`  ${index + 1}. ${section.title}`);

          // CRITICAL: Check if multipleChoiceQuestions exists
          if (section.multipleChoiceQuestions && Array.isArray(section.multipleChoiceQuestions)) {
            console.log(`     ✅ Multiple Choice Questions: ${section.multipleChoiceQuestions.length}`);
          } else {
            console.error(`     🚨 NO Multiple Choice Questions! Gemini failed to generate MCQs for this section!`);
          }

          console.log(`     Open-ended Questions: ${section.questions.length}`);
          console.log(`     Concepts: ${section.keyConcepts.join(', ')}`);
        });

        // Store analysis results
        // Technical Logic: Store both sections and pre-study materials for UI display
        window.speechifyAssistant.analysis = response.data;
        window.speechifyAssistant.preStudyMaterials = response.data.preStudyMaterials;
        window.speechifyAssistant.usingMock = response.usingMock;
        window.speechifyAssistant.provider = response.provider;

        // Update button
        if (extractButton) {
          const providerLabel = response.provider === 'Mock' ? '(Mock)' : `(${response.provider})`;
          extractButton.innerHTML = `✅ Analyzed ${providerLabel}`;
          extractButton.style.background = 'linear-gradient(135deg, #10b981 0%, #059669 100%)';

          // Reset after 3 seconds
          setTimeout(() => {
            extractButton.innerHTML = '🎓 Extract Text';
            extractButton.style.background = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';
          }, 3000);
        }

        // Show analysis notification
        showAnalysisNotification(response.data, response.usingMock, response.provider);

        // Display pre-study materials panel FIRST (priming)
        // Business Logic: Show pre-study materials before dots to prime the learner
        // Feature Logic: Panel appears at top, dots appear in content
        // Technical Logic: Pass sections array so we can show detailed whyMatters for each section
        if (response.data.preStudyMaterials) {
          console.log('🎨 Preparing to display pre-study panel with sections data...');
          console.log(`📦 Sections array length: ${response.data.sections ? response.data.sections.length : 'null/undefined'}`);
          setTimeout(() => {
            displayPreStudyMaterials(response.data.preStudyMaterials, response.provider, response.data.sections);
          }, 500);
        }

        // Inject dots with REAL LLM data (after pre-study materials)
        setTimeout(() => {
          injectStudyDotsWithLLMData(response.data);
        }, 1000);

      } else {
        throw new Error(response.error || 'Unknown error');
      }
    } catch (error) {
      console.error('❌ LLM analysis failed:', error);

      // Update button
      if (extractButton) {
        extractButton.innerHTML = '❌ Analysis Failed';
        extractButton.style.background = 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)';

        setTimeout(() => {
          extractButton.innerHTML = '🎓 Extract Text';
          extractButton.style.background = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';
        }, 3000);
      }
    }
  }

  /**
   * Show analysis results notification
   *
   * Feature Logic: Displays summary of LLM analysis results
   * Shows number of sections and provides link to view details
   *
   * @param {Object} analysis - Analysis results from LLM
   * @param {boolean} usingMock - Whether mock data was used
   * @param {string} provider - Which AI provider was used (Gemini, OpenAI, Mock)
   */
  function showAnalysisNotification(analysis, usingMock, provider = 'Unknown') {
    // Remove previous notifications
    const existing = document.getElementById('speechify-assistant-analysis-notification');
    if (existing) existing.remove();

    const notification = document.createElement('div');
    notification.id = 'speechify-assistant-analysis-notification';
    notification.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%);
      color: white;
      padding: 20px 24px;
      border-radius: 12px;
      box-shadow: 0 10px 40px rgba(0,0,0,0.3);
      z-index: 999999;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      max-width: 400px;
      animation: slideIn 0.3s ease-out;
    `;

    const content = `
      <div style="display: flex; align-items: start; gap: 12px;">
        <div style="font-size: 24px;">🤖</div>
        <div>
          <div style="font-weight: 600; font-size: 16px; margin-bottom: 8px;">
            Analysis Complete ${usingMock ? '(Mock Data)' : ''}
          </div>
          <div style="font-size: 14px; opacity: 0.9; line-height: 1.5;">
            <strong>${analysis.sections.length}</strong> sections identified<br>
            ${analysis.sections.reduce((sum, s) => sum + s.questions.length, 0)} study questions generated
            ${usingMock ? '<br><br>💡 Add OpenAI API key in popup for real analysis' : ''}
          </div>
          <button id="view-analysis" style="
            margin-top: 12px;
            background: rgba(255,255,255,0.2);
            border: 1px solid rgba(255,255,255,0.3);
            color: white;
            padding: 8px 16px;
            border-radius: 6px;
            cursor: pointer;
            font-size: 13px;
            font-weight: 500;
            transition: all 0.2s;
          ">
            View Analysis
          </button>
        </div>
      </div>
    `;

    notification.innerHTML = content;
    document.body.appendChild(notification);

    // Add click handler
    document.getElementById('view-analysis').addEventListener('click', () => {
      console.log('📊 ANALYSIS RESULTS:', window.speechifyAssistant.analysis);
      alert(`Analysis contains ${analysis.sections.length} sections. Check console for full details.`);
    });

    // Auto-dismiss after 10 seconds
    setTimeout(() => {
      notification.style.animation = 'slideIn 0.3s ease-out reverse';
      setTimeout(() => notification.remove(), 300);
    }, 10000);
  }

  /**
   * Check if content is ready (not loading state)
   *
   * Technical Logic: Detects loading messages vs actual content
   * @param {Object} result - Extraction result
   * @returns {boolean} True if content is ready
   */
  function isContentReady(result) {
    // Check for loading indicators
    const loadingPhrases = [
      'processing your file',
      'loading',
      'please wait',
      'preparing content'
    ];

    const textLower = result.text.toLowerCase();
    const hasLoadingText = loadingPhrases.some(phrase => textLower.includes(phrase));

    // Content is ready if:
    // 1. Text meets minimum length
    // 2. No loading indicators present
    return result.success && !hasLoadingText;
  }

  /**
   * Attempt to extract text with validation
   *
   * Technical Logic: Gets tracked content (no scrolling - user scrolls manually)
   * @param {boolean} isManual - Whether this is a manual trigger
   * @returns {Promise<boolean>} True if extraction succeeded
   */
  async function attemptExtraction(isManual = false) {
    extractionAttempts++;
    console.log(`🔍 Extraction attempt ${extractionAttempts}${isManual ? ' (MANUAL)' : ''}...`);

    // Simply get what's been tracked (no scrolling!)
    const extractedText = await getTrackedContent();

    // Create result object
    const result = {
      text: cleanText(extractedText),
      source: 'tracked-content',
      success: extractedText.length >= CONFIG.minTextLength,
      length: extractedText.length,
      wordCount: extractedText.split(/\s+/).filter(w => w.length > 0).length
    };

    console.log('📝 Text Extraction Result:', result);

    // Check if content is ready
    if (isContentReady(result)) {
      console.log('✅ Text extraction successful!');
      console.log('📏 Text length:', result.length, 'characters');
      console.log('📝 Word count:', result.wordCount, 'words');
      console.log('🎯 Source selector:', result.source);
      console.log('📄 First 500 characters:', result.text.substring(0, 500) + '...');

      // Show success notification
      showVerificationNotification(result);

      // Store result globally
      window.speechifyAssistant = {
        extractedText: result.text,
        metadata: result,
        extractText: attemptExtraction // Allow re-extraction
      };

      hasExtracted = true;

      // Update button state
      updateExtractButton('success');

      // Send to LLM for analysis (will populate dots with real data)
      analyzeTextWithLLM(result.text);

      return true;
    } else {
      console.warn(`⏳ Content not ready yet (extracted: "${result.text.substring(0, 50)}...")`);

      // Show notification only on last attempt or manual trigger
      if (isManual || extractionAttempts >= CONFIG.maxRetries) {
        showVerificationNotification(result);
        updateExtractButton('error');
      }

      return false;
    }
  }


  /**
   * Create floating extract button
   *
   * Feature Logic: Visible button user can click to trigger extraction
   * UX: Floats in bottom-right corner, shows loading states
   */
  function createExtractButton() {
    // Create button container
    const button = document.createElement('button');
    button.id = 'speechify-assistant-extract-btn';
    button.innerHTML = '🎓 Extract Text';
    button.style.cssText = `
      position: fixed;
      bottom: 24px;
      right: 24px;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      border: none;
      padding: 14px 24px;
      border-radius: 30px;
      font-size: 15px;
      font-weight: 600;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      cursor: pointer;
      box-shadow: 0 4px 20px rgba(102, 126, 234, 0.4);
      z-index: 999999;
      transition: all 0.3s ease;
      display: flex;
      align-items: center;
      gap: 8px;
    `;

    // Hover effect
    button.addEventListener('mouseenter', () => {
      button.style.transform = 'translateY(-2px)';
      button.style.boxShadow = '0 6px 25px rgba(102, 126, 234, 0.5)';
    });

    button.addEventListener('mouseleave', () => {
      button.style.transform = 'translateY(0)';
      button.style.boxShadow = '0 4px 20px rgba(102, 126, 234, 0.4)';
    });

    // Click handler
    button.addEventListener('click', async () => {
      console.log('🖱️ Extract button clicked!');

      // Show loading state
      button.innerHTML = '⏳ Extracting...';
      button.disabled = true;
      button.style.opacity = '0.7';
      button.style.cursor = 'wait';

      // Reset state
      hasExtracted = false;
      extractionAttempts = 0;

      // Attempt extraction (with auto-scroll)
      const success = await attemptExtraction(true);

      // Update button state
      if (success) {
        button.innerHTML = '✅ Extracted!';
        button.style.background = 'linear-gradient(135deg, #10b981 0%, #059669 100%)';
      } else {
        button.innerHTML = '❌ Failed - Retry?';
        button.style.background = 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)';
      }

      // Reset button after 3 seconds
      setTimeout(() => {
        button.innerHTML = '🎓 Extract Text';
        button.style.background = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';
        button.disabled = false;
        button.style.opacity = '1';
        button.style.cursor = 'pointer';
      }, 3000);
    });

    // Add to page
    document.body.appendChild(button);
    console.log('🔵 Extract button added to page');

    // Store reference
    extractButton = button;

    return button;
  }

  /**
   * Update extract button state
   *
   * @param {string} state - 'success', 'error', or 'loading'
   */
  function updateExtractButton(state) {
    if (!extractButton) return;

    if (state === 'success') {
      extractButton.innerHTML = '✅ Extracted!';
      extractButton.style.background = 'linear-gradient(135deg, #10b981 0%, #059669 100%)';
      extractButton.disabled = false;
      extractButton.style.opacity = '1';
      extractButton.style.cursor = 'pointer';
    } else if (state === 'error') {
      extractButton.innerHTML = '❌ Failed - Click to Retry';
      extractButton.style.background = 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)';
      extractButton.disabled = false;
      extractButton.style.opacity = '1';
      extractButton.style.cursor = 'pointer';
    } else if (state === 'reset') {
      extractButton.innerHTML = '🎓 Extract Text';
      extractButton.style.background = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';
      extractButton.disabled = false;
      extractButton.style.opacity = '1';
      extractButton.style.cursor = 'pointer';
    }
  }

  /**
   * Inject study dots with REAL LLM-generated data
   *
   * Feature Logic: Uses AI-generated sections and questions
   * Business Logic: Provides real study value from LLM analysis
   * Technical Logic: Maps LLM sections to paragraphs, injects dots
   *
   * @param {Object} llmData - Analysis data from LLM (Gemini/OpenAI)
   */
  function injectStudyDotsWithLLMData(llmData) {
    console.log('🎯 Injecting study dots with LLM data using starting sentences...');

    if (!llmData || !llmData.sections || llmData.sections.length === 0) {
      console.warn('⚠️ No LLM sections available, falling back to mock dots');
      injectStudyDots();
      return;
    }

    console.log(`📊 Using ${llmData.sections.length} LLM-generated sections`);

    // CRITICAL FIX: Search TRACKED paragraphs, not DOM!
    // Technical Logic: Virtual scrolling means only 7-10 paragraphs exist in DOM at any time,
    // but we tracked 44 paragraphs as user scrolled. We must search the TRACKED texts!
    // Convert tracked paragraphs Set to Array for searching
    const trackedParagraphTexts = Array.from(allSeenParagraphs);

    console.log(`📊 Searching ${trackedParagraphTexts.length} tracked paragraphs for section boundaries (not ${document.querySelectorAll('p').length} visible in DOM)`);

    // Build section data with starting sentence matching
    // Pattern: Section N dot appears WHERE Section N+1 STARTS
    sectionData = [];

    llmData.sections.forEach((llmSection, index) => {
      // For each section, we want to place its dot at the START of the NEXT section
      // So we need to find where the NEXT section starts (if it exists)

      let matchedParagraphText = null;
      let dotPlacementMethod = 'unknown';

      if (index < llmData.sections.length - 1) {
        // Not the last section - find where NEXT section starts
        const nextSection = llmData.sections[index + 1];
        const nextStartingSentence = nextSection.startingSentence;

        if (nextStartingSentence && nextStartingSentence.trim().length > 0) {
          // Search through TRACKED paragraph texts (not DOM!)
          // Try to find paragraph text containing the next section's starting sentence
          matchedParagraphText = trackedParagraphTexts.find(pText => {
            // Check if this tracked paragraph contains the starting sentence
            // Match first 150 chars to handle minor variations
            return pText.includes(nextStartingSentence.trim().substring(0, 150));
          });

          if (matchedParagraphText) {
            dotPlacementMethod = 'next-section-start';
            console.log(`  ✓ Section ${index + 1} dot: Found next section start in tracked paragraph`);
          }
        }
      } else {
        // Last section - place dot at the END (use last tracked paragraph)
        matchedParagraphText = trackedParagraphTexts[trackedParagraphTexts.length - 1];
        dotPlacementMethod = 'last-paragraph';
        console.log(`  ✓ Section ${index + 1} (last) dot: Placing at end of tracked content`);
      }

      // Fallback if starting sentence matching didn't work
      if (!matchedParagraphText) {
        // Use the old method: divide tracked paragraphs evenly
        const paragraphsPerSection = Math.floor(trackedParagraphTexts.length / llmData.sections.length);
        const paragraphIndex = Math.min(
          (index + 1) * paragraphsPerSection,
          trackedParagraphTexts.length - 1
        );
        matchedParagraphText = trackedParagraphTexts[paragraphIndex];
        dotPlacementMethod = 'fallback-division';
        console.warn(`  ⚠️ Section ${index + 1} dot: Using fallback positioning on tracked paragraph ${paragraphIndex}`);
      }

      if (matchedParagraphText) {
        // Store identifying text for this paragraph for re-injection after virtual scrolling
        // Use first 150 chars as unique identifier
        const paragraphIdentifier = matchedParagraphText.trim().substring(0, 150);

        // CRITICAL FIX: Include multipleChoiceQuestions and whyMatters from LLM response
        // Technical Logic: These fields are generated by Gemini but weren't being copied to sectionData
        // Business Logic: MCQs provide immediate testing, whyMatters provides motivation
        sectionData.push({
          title: llmSection.title,
          questions: llmSection.questions.map(q => ({
            question: typeof q === 'string' ? q : q.question,
            answer: typeof q === 'object' && q.answer ? q.answer : 'Review the section content to find the answer.'
          })),
          multipleChoiceQuestions: llmSection.multipleChoiceQuestions || [], // CRITICAL: Include MCQs!
          whyMatters: llmSection.whyMatters || '', // Include motivation text
          keyConcepts: llmSection.keyConcepts || [],
          notes: llmSection.notes || '',
          startingSentence: llmSection.startingSentence || '',
          paragraphText: paragraphIdentifier, // For re-injection
          placementMethod: dotPlacementMethod,
          index: index,
          aiGenerated: true,
          provider: window.speechifyAssistant?.provider || 'AI'
        });

        // Debug log to confirm MCQs are being included
        if (llmSection.multipleChoiceQuestions && llmSection.multipleChoiceQuestions.length > 0) {
          console.log(`  ✅ Section ${index + 1} dot data includes ${llmSection.multipleChoiceQuestions.length} MCQs`);
        } else {
          console.warn(`  ⚠️ Section ${index + 1} dot data: NO MCQs available from LLM!`);
        }
      }
    });

    // Inject dots
    refreshDots();

    // Start observer
    startDotObserver();

    console.log(`✅ Injected ${sectionData.length} LLM-generated study dots at section boundaries!`);
    console.log(`📊 Dot placement summary:`);
    sectionData.forEach((section, idx) => {
      console.log(`   ${idx + 1}. "${section.title}": ${section.placementMethod}`);
    });
  }

  /**
   * Inject interactive study dots at section boundaries (FALLBACK - uses mock data)
   *
   * Feature Logic: Creates visual markers with questions
   * Business Logic: Helps users study by section
   * Technical Logic: Finds paragraphs, divides into sections, stores data for persistence
   *
   * Defensive Programming: Handles virtual scrolling by storing section data and re-injecting dots
   */
  function injectStudyDots() {
    console.log('🎯 Injecting study dots...');

    // Find all content paragraphs on the page
    // Technical Logic: Now includes OpenStax-specific paragraph selectors
    // Business Logic: Ensures dots appear correctly in OpenStax textbook structure
    const paragraphs = Array.from(document.querySelectorAll('p, [data-type="page"] p, [data-type="composite-page"] p, .os-text p')).filter(p => {
      const text = p.textContent.trim();
      return text.length > 100 && p.offsetParent !== null; // Visible content paragraphs
    });

    if (paragraphs.length < 5) {
      console.warn('⚠️ Not enough paragraphs found for section division');
      return;
    }

    console.log(`📊 Found ${paragraphs.length} content paragraphs`);

    // Divide into 5-8 sections
    const numSections = Math.min(8, Math.max(5, Math.floor(paragraphs.length / 10)));
    const paragraphsPerSection = Math.floor(paragraphs.length / numSections);

    console.log(`📚 Creating ${numSections} sections (${paragraphsPerSection} paragraphs each)`);

    // Mock questions for each section with unique identifiers
    sectionData = [];
    for (let i = 0; i < numSections; i++) {
      const startIdx = i * paragraphsPerSection;
      const endIdx = i === numSections - 1 ? paragraphs.length : (i + 1) * paragraphsPerSection;
      const sectionParagraphs = paragraphs.slice(startIdx, endIdx);
      const lastParagraph = sectionParagraphs[sectionParagraphs.length - 1];

      // Get unique text identifier for this paragraph
      const paragraphText = lastParagraph.textContent.trim().substring(0, 100);

      sectionData.push({
        title: `Section ${i + 1}: Learning Checkpoint`,
        questions: [
          {
            question: `What is the main concept discussed in this section?`,
            answer: `This section covers key principles related to the topic being studied.`
          },
          {
            question: `How does this relate to the previous material?`,
            answer: `It builds upon earlier concepts and introduces new perspectives.`
          },
          {
            question: `Can you summarize the key takeaway?`,
            answer: `The main takeaway is understanding how these concepts connect.`
          }
        ],
        keyConcepts: ['Concept A', 'Concept B', 'Concept C'],
        paragraphText: paragraphText, // Store text to find paragraph later
        index: i
      });
    }

    // Initial injection
    refreshDots();

    // Start observer to re-inject dots when paragraphs reappear
    startDotObserver();

    console.log(`✅ Created ${numSections} sections with persistent dots!`);
  }

  /**
   * Refresh/re-inject dots for all sections
   *
   * Technical Logic: Finds paragraphs by text content, injects dots
   * Defensive: Works even after virtual scrolling removes/re-adds content
   *
   * Business Logic: Dots appear at section boundaries (where next section starts)
   */
  function refreshDots() {
    // Remove existing dots first
    document.querySelectorAll('.speechify-study-dot').forEach(dot => dot.remove());

    // Find all paragraphs currently in DOM
    // Technical Logic: Now includes OpenStax-specific paragraph selectors for proper dot placement
    // Business Logic: Ensures dots persist correctly during OpenStax page scrolling/navigation
    const allParagraphs = Array.from(document.querySelectorAll('p, [data-type="page"] p, [data-type="composite-page"] p, .os-text p'));

    // Determine which section is the last one
    const lastSectionIndex = sectionData.length - 1;

    // For each section, try to find its paragraph and inject dot
    sectionData.forEach((section, idx) => {
      const isLastSection = idx === lastSectionIndex;

      if (isLastSection) {
        // LAST SECTION: Simple - just put dot after the VERY LAST paragraph in DOM
        // Business Logic: Don't overcomplicate - user wants dot at the end of the text!
        const lastParagraph = allParagraphs[allParagraphs.length - 1];
        if (lastParagraph) {
          const dot = createStudyDot(section, section.index);
          insertDotAfterParagraph(lastParagraph, dot);
        }
      } else {
        // OTHER SECTIONS: Use paragraph matching as before
        const matchingParagraph = allParagraphs.find(p => {
          const text = p.textContent.trim().substring(0, 150);
          return text === section.paragraphText;
        });

        if (matchingParagraph) {
          const previousSibling = matchingParagraph.previousSibling;
          const alreadyHasDot = previousSibling?.classList?.contains('speechify-study-dot');

          if (!alreadyHasDot) {
            const dot = createStudyDot(section, section.index);
            insertDotBeforeParagraph(matchingParagraph, dot);
          }
        }
      }
    });
  }

  /**
   * Start observer to re-inject dots when content changes
   *
   * Technical Logic: Watches DOM for paragraph additions
   * Business Logic: Handles Speechify's virtual scrolling
   */
  function startDotObserver() {
    if (dotObserver) {
      dotObserver.disconnect();
    }

    dotObserver = new MutationObserver(() => {
      // Throttle: only refresh every 500ms
      if (!window.dotRefreshTimeout) {
        window.dotRefreshTimeout = setTimeout(() => {
          refreshDots();
          window.dotRefreshTimeout = null;
        }, 500);
      }
    });

    dotObserver.observe(document.body, {
      childList: true,
      subtree: true
    });

    console.log('👀 Dot observer started - dots will persist through scrolling');
  }

  /**
   * Create a single study dot element
   *
   * @param {Object} section - Section data with questions
   * @param {number} index - Section index
   * @returns {HTMLElement} Dot element
   */
  function createStudyDot(section, index) {
    const dot = document.createElement('div');
    dot.className = 'speechify-study-dot';
    dot.setAttribute('data-section-index', index);
    dot.innerHTML = '?';

    // Styles for floating semi-transparent dot
    dot.style.cssText = `
      display: inline-block;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      font-weight: bold;
      font-size: 18px;
      line-height: 32px;
      text-align: center;
      cursor: pointer;
      margin-left: 8px;
      opacity: 0.7;
      transition: all 0.3s ease;
      box-shadow: 0 2px 8px rgba(102, 126, 234, 0.4);
      position: relative;
      z-index: 999;
      animation: dotBounce 2s ease-in-out infinite;
    `;

    // Hover effect
    dot.addEventListener('mouseenter', () => {
      dot.style.opacity = '1';
      dot.style.transform = 'scale(1.2)';
      dot.style.boxShadow = '0 4px 16px rgba(102, 126, 234, 0.6)';
    });

    dot.addEventListener('mouseleave', () => {
      dot.style.opacity = '0.7';
      dot.style.transform = 'scale(1)';
      dot.style.boxShadow = '0 2px 8px rgba(102, 126, 234, 0.4)';
    });

    // Click to show quiz
    dot.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      showQuizModal(section);
    });

    return dot;
  }

  /**
   * Insert dot before a paragraph (at section boundary)
   *
   * Business Logic: Dot with Section N materials appears WHERE Section N+1 STARTS
   * This creates a natural checkpoint: finish section → see dot → test knowledge → continue to next section
   *
   * @param {HTMLElement} paragraph - Target paragraph (start of next section)
   * @param {HTMLElement} dot - Dot element (contains current section materials)
   */
  function insertDotBeforeParagraph(paragraph, dot) {
    // Insert right before the paragraph
    paragraph.parentNode.insertBefore(dot, paragraph);
  }

  /**
   * Insert dot after a paragraph (legacy/fallback)
   *
   * @param {HTMLElement} paragraph - Target paragraph
   * @param {HTMLElement} dot - Dot element
   */
  function insertDotAfterParagraph(paragraph, dot) {
    // Insert right after the paragraph
    paragraph.parentNode.insertBefore(dot, paragraph.nextSibling);
  }

  /**
   * Display pre-study materials panel at top of page
   *
   * Feature Logic: Creates floating panel with priming materials
   * Business Logic: Primes learner's mind before diving into content
   * Technical Logic: Collapsible sections, sticky positioning, beautiful UI
   *
   * @param {Object} preStudyData - Pre-study materials from LLM
   * @param {string} provider - AI provider (Gemini, OpenAI, Mock)
   * @param {Array} sections - Full sections data with whyMatters for each section
   */
  function displayPreStudyMaterials(preStudyData, provider = 'AI', sections = null) {
    console.log('📚 Displaying pre-study materials panel...');
    console.log(`📊 Sections data received: ${sections ? 'YES' : 'NO'}`);
    if (sections) {
      console.log(`📊 Number of sections: ${sections.length}`);
      // Log whyMatters availability for each section
      sections.forEach((section, idx) => {
        if (section.whyMatters) {
          console.log(`  ✅ Section ${idx + 1} has whyMatters (${section.whyMatters.length} chars): "${section.whyMatters.substring(0, 80)}..."`);
        } else {
          console.warn(`  ⚠️ Section ${idx + 1} missing whyMatters, will use fallback`);
        }
      });
    }

    // Remove existing panel if present
    const existing = document.getElementById('speechify-prestudy-panel');
    if (existing) existing.remove();

    // Create main panel container
    // Technical Logic: Fixed positioning at top-right, with high z-index
    // UX: Starts minimized to not overwhelm, expands on click
    const panel = document.createElement('div');
    panel.id = 'speechify-prestudy-panel';
    panel.style.cssText = `
      position: fixed;
      top: 80px;
      right: 20px;
      width: 400px;
      max-height: 80vh;
      background: white;
      border-radius: 16px;
      box-shadow: 0 10px 40px rgba(0,0,0,0.2);
      z-index: 999998;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      overflow: hidden;
      transition: all 0.3s ease;
      animation: slideInRight 0.4s ease-out;
    `;

    // Header with title and minimize button
    const header = document.createElement('div');
    header.style.cssText = `
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      padding: 16px 20px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      cursor: pointer;
    `;
    header.innerHTML = `
      <div>
        <div style="font-weight: 600; font-size: 18px;">📚 Pre-Study Materials</div>
        <div style="font-size: 12px; opacity: 0.9; margin-top: 2px;">Priming for better learning</div>
      </div>
      <button id="toggle-prestudy-panel" style="
        background: rgba(255,255,255,0.2);
        border: none;
        color: white;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        cursor: pointer;
        font-size: 18px;
        transition: all 0.2s;
      ">−</button>
    `;

    // Content container (scrollable)
    const content = document.createElement('div');
    content.id = 'prestudy-content';
    content.style.cssText = `
      max-height: calc(80vh - 80px);
      overflow-y: auto;
      padding: 20px;
    `;

    // Build content sections
    let contentHTML = '';

    // 1. Overview Section
    contentHTML += `
      <div style="margin-bottom: 24px;">
        <div style="
          font-weight: 600;
          font-size: 16px;
          color: #667eea;
          margin-bottom: 8px;
          display: flex;
          align-items: center;
          gap: 8px;
        ">
          <span>🎯</span>
          <span>Overview</span>
        </div>
        <div style="
          background: #f0f4ff;
          padding: 12px;
          border-radius: 8px;
          border-left: 3px solid #667eea;
          color: #333;
          font-size: 14px;
          line-height: 1.6;
        ">
          ${preStudyData.overview}
        </div>
      </div>
    `;

    // 2. Why Care Section
    contentHTML += `
      <div style="margin-bottom: 24px;">
        <div style="
          font-weight: 600;
          font-size: 16px;
          color: #f59e0b;
          margin-bottom: 8px;
          display: flex;
          align-items: center;
          gap: 8px;
        ">
          <span>💡</span>
          <span>Why This Matters (Allah knows best)</span>
        </div>
        <div style="
          background: #fffbeb;
          padding: 12px;
          border-radius: 8px;
          border-left: 3px solid #f59e0b;
          color: #333;
          font-size: 14px;
          line-height: 1.6;
        ">
          ${preStudyData.whyCare}
        </div>
      </div>
    `;

    // 3. Table of Contents with detailed "Why This Section Matters"
    // Business Logic: Show detailed motivation for each section, not just brief summary
    // Technical Logic: Use sections.whyMatters if available, fallback to tableOfContents.learningValue
    if (preStudyData.tableOfContents && preStudyData.tableOfContents.length > 0) {
      console.log('📋 Building Table of Contents with detailed whyMatters...');

      contentHTML += `
        <div style="margin-bottom: 24px;">
          <div style="
            font-weight: 600;
            font-size: 16px;
            color: #10b981;
            margin-bottom: 12px;
            display: flex;
            align-items: center;
            gap: 8px;
          ">
            <span>📋</span>
            <span>What You'll Learn</span>
          </div>
          <div style="
            background: #f0fdf4;
            padding: 12px;
            border-radius: 8px;
            border-left: 3px solid #10b981;
          ">
            ${preStudyData.tableOfContents.map((item, idx) => {
              // Get both the brief summary AND detailed whyMatters
              // Business Logic: Show what the section covers (learningValue) + why it matters (whyMatters)
              const briefSummary = item.learningValue || 'An important section to learn.';
              const detailedWhyMatters = sections && sections[idx] && sections[idx].whyMatters
                ? sections[idx].whyMatters
                : null;

              // Log what we're showing
              console.log(`  📝 Section ${idx + 1} "${item.sectionTitle}":`);
              console.log(`     Brief summary: "${briefSummary.substring(0, 80)}..."`);
              if (detailedWhyMatters) {
                console.log(`     Why matters: "${detailedWhyMatters.substring(0, 80)}..."`);
              } else {
                console.log(`     Why matters: NOT AVAILABLE (will show summary only)`);
              }

              return `
                <div style="margin-bottom: ${idx < preStudyData.tableOfContents.length - 1 ? '20px' : '0'};">
                  <div style="
                    font-weight: 600;
                    color: #10b981;
                    font-size: 14px;
                    margin-bottom: 8px;
                  ">
                    ${idx + 1}. ${item.sectionTitle}
                  </div>

                  <!-- Brief Summary: What this section covers -->
                  <div style="
                    color: #555;
                    font-size: 12px;
                    line-height: 1.6;
                    padding-left: 12px;
                    margin-bottom: 8px;
                  ">
                    ${briefSummary}
                  </div>

                  ${detailedWhyMatters ? `
                    <!-- Detailed Why Matters: Why this section is important -->
                    <div style="
                      color: #555;
                      font-size: 12px;
                      line-height: 1.6;
                      padding-left: 12px;
                      border-left: 2px solid #a7f3d0;
                      padding-left: 12px;
                      background: rgba(167, 243, 208, 0.1);
                      padding: 8px 12px;
                      border-radius: 4px;
                    ">
                      <div style="
                        font-weight: 600;
                        color: #059669;
                        font-size: 11px;
                        text-transform: uppercase;
                        letter-spacing: 0.5px;
                        margin-bottom: 4px;
                      ">💡 Why This Section Matters (Allah knows best):</div>
                      ${detailedWhyMatters}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }

    // 4. Key Terms Glossary
    if (preStudyData.keyTerms && preStudyData.keyTerms.length > 0) {
      contentHTML += `
        <div style="margin-bottom: 12px;">
          <div style="
            font-weight: 600;
            font-size: 16px;
            color: #8b5cf6;
            margin-bottom: 12px;
            display: flex;
            align-items: center;
            gap: 8px;
          ">
            <span>📖</span>
            <span>Key Terms to Know</span>
          </div>
          <div style="
            background: #faf5ff;
            padding: 12px;
            border-radius: 8px;
            border-left: 3px solid #8b5cf6;
          ">
            ${preStudyData.keyTerms.map((term, idx) => `
              <div style="margin-bottom: ${idx < preStudyData.keyTerms.length - 1 ? '12px' : '0'};">
                <div style="
                  font-weight: 600;
                  color: #8b5cf6;
                  font-size: 13px;
                  margin-bottom: 2px;
                ">
                  ${term.term}
                </div>
                <div style="
                  color: #555;
                  font-size: 12px;
                  line-height: 1.5;
                  padding-left: 12px;
                ">
                  ${term.definition}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }

    // AI Provider Badge
    contentHTML += `
      <div style="
        text-align: center;
        padding: 8px;
        background: linear-gradient(135deg, #f0f4ff 0%, #e0e7ff 100%);
        border-radius: 8px;
        font-size: 11px;
        color: #667eea;
        margin-top: 16px;
      ">
        ✨ Generated by ${provider}
      </div>
    `;

    content.innerHTML = contentHTML;

    // Add animation styles
    const style = document.createElement('style');
    style.textContent = `
      @keyframes slideInRight {
        from {
          transform: translateX(450px);
          opacity: 0;
        }
        to {
          transform: translateX(0);
          opacity: 1;
        }
      }
      #toggle-prestudy-panel:hover {
        background: rgba(255,255,255,0.3) !important;
      }
      #prestudy-content::-webkit-scrollbar {
        width: 6px;
      }
      #prestudy-content::-webkit-scrollbar-track {
        background: #f1f1f1;
        border-radius: 10px;
      }
      #prestudy-content::-webkit-scrollbar-thumb {
        background: #667eea;
        border-radius: 10px;
      }
      #prestudy-content::-webkit-scrollbar-thumb:hover {
        background: #5568d3;
      }
    `;
    document.head.appendChild(style);

    // Assemble panel
    panel.appendChild(header);
    panel.appendChild(content);
    document.body.appendChild(panel);

    // Toggle minimize/maximize functionality
    // Technical Logic: Collapse content while keeping header visible
    let isMinimized = false;
    document.getElementById('toggle-prestudy-panel').addEventListener('click', (e) => {
      e.stopPropagation();
      isMinimized = !isMinimized;

      if (isMinimized) {
        content.style.display = 'none';
        panel.style.width = '240px';
        document.getElementById('toggle-prestudy-panel').textContent = '+';
      } else {
        content.style.display = 'block';
        panel.style.width = '400px';
        document.getElementById('toggle-prestudy-panel').textContent = '−';
      }
    });

    // Click header to toggle
    header.addEventListener('click', (e) => {
      if (e.target.id !== 'toggle-prestudy-panel') {
        document.getElementById('toggle-prestudy-panel').click();
      }
    });

    // Log summary
    const sectionsWithWhyMatters = sections ? sections.filter(s => s.whyMatters).length : 0;
    const totalSections = sections ? sections.length : 0;
    console.log(`✅ Pre-study materials panel displayed!`);
    console.log(`📊 Summary: ${sectionsWithWhyMatters}/${totalSections} sections have detailed whyMatters`);
    if (sectionsWithWhyMatters < totalSections) {
      console.warn(`⚠️ ${totalSections - sectionsWithWhyMatters} sections are using fallback learningValue instead of detailed whyMatters`);
    }
  }

  /**
   * Build HTML for multiple choice questions
   *
   * Technical Logic: Creates interactive MCQ UI with option buttons
   * Business Logic: Provides immediate feedback and learning through explanations
   *
   * @param {Array} mcqs - Array of multiple choice question objects
   * @returns {string} HTML string for MCQs
   */
  function buildMultipleChoiceHTML(mcqs) {
    return mcqs.map((mcq, mcqIdx) => `
      <div class="mcq-container" data-mcq-idx="${mcqIdx}" style="margin-bottom: 28px;">
        <div style="font-weight: 600; font-size: 15px; color: #333; margin-bottom: 12px;">
          ${mcqIdx + 1}. ${mcq.question}
        </div>
        <div class="mcq-options" style="display: flex; flex-direction: column; gap: 8px;">
          ${mcq.options.map((option, optIdx) => `
            <button
              class="mcq-option"
              data-mcq-idx="${mcqIdx}"
              data-option-idx="${optIdx}"
              style="
                background: white;
                border: 2px solid #e5e7eb;
                color: #333;
                padding: 12px 16px;
                border-radius: 8px;
                cursor: pointer;
                font-size: 14px;
                text-align: left;
                transition: all 0.2s;
                font-weight: 500;
              ">
              ${String.fromCharCode(65 + optIdx)}. ${option}
            </button>
          `).join('')}
        </div>
        <div
          class="mcq-feedback"
          data-mcq-idx="${mcqIdx}"
          style="
            display: none;
            margin-top: 12px;
            padding: 12px;
            border-radius: 8px;
            font-size: 14px;
            line-height: 1.6;
          ">
        </div>
      </div>
    `).join('');
  }

  /**
   * Show quiz modal with questions
   *
   * @param {Object} section - Section data with questions
   */
  function showQuizModal(section) {
    console.log('📝 Showing quiz for:', section.title);

    // CRITICAL DEBUG: Check if MCQs are present in section data
    if (section.multipleChoiceQuestions && section.multipleChoiceQuestions.length > 0) {
      console.log(`  ✅ Modal opening with ${section.multipleChoiceQuestions.length} MCQs`);
    } else {
      console.error(`  🚨 Modal opening with NO MCQs! Section data:`, section);
    }

    // Remove existing modal
    const existing = document.getElementById('speechify-quiz-modal');
    if (existing) existing.remove();

    // Create modal
    const modal = document.createElement('div');
    modal.id = 'speechify-quiz-modal';
    modal.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background: rgba(0, 0, 0, 0.7);
      z-index: 999999;
      display: flex;
      align-items: center;
      justify-content: center;
      animation: fadeIn 0.3s ease;
    `;

    // Create modal content
    const content = document.createElement('div');
    content.style.cssText = `
      background: white;
      border-radius: 16px;
      padding: 32px;
      max-width: 600px;
      max-height: 80vh;
      overflow-y: auto;
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
      position: relative;
    `;

    // Build quiz HTML
    let questionsHTML = '';
    section.questions.forEach((q, idx) => {
      questionsHTML += `
        <div class="quiz-question" style="margin-bottom: 24px;">
          <div style="font-weight: 600; font-size: 16px; color: #333; margin-bottom: 8px;">
            ${idx + 1}. ${q.question}
          </div>
          <button
            class="show-answer-btn"
            data-question-idx="${idx}"
            style="
              background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
              color: white;
              border: none;
              padding: 8px 16px;
              border-radius: 6px;
              cursor: pointer;
              font-size: 14px;
              font-weight: 500;
              transition: all 0.2s;
            ">
            Show Answer
          </button>
          <div
            class="answer-text"
            data-question-idx="${idx}"
            style="
              display: none;
              margin-top: 12px;
              padding: 12px;
              background: #f0f4ff;
              border-left: 3px solid #667eea;
              border-radius: 4px;
              color: #555;
              font-size: 14px;
              line-height: 1.6;
            ">
            ${q.answer}
          </div>
        </div>
      `;
    });

    content.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
        <h2 style="margin: 0; font-size: 24px; color: #333;">${section.title}</h2>
        <button
          id="close-quiz-modal"
          style="
            background: #e5e7eb;
            border: none;
            width: 32px;
            height: 32px;
            border-radius: 50%;
            cursor: pointer;
            font-size: 20px;
            color: #666;
            transition: all 0.2s;
          ">
          ×
        </button>
      </div>

      ${section.whyMatters && section.whyMatters.trim() ? `
        <div style="margin-bottom: 20px;">
          <div style="font-weight: 500; color: #f59e0b; margin-bottom: 8px;">💡 Why This Section Matters (Allah knows best):</div>
          <div style="
            background: #fffbeb;
            border-left: 3px solid #f59e0b;
            padding: 12px;
            border-radius: 4px;
            font-size: 14px;
            line-height: 1.6;
            color: #555;
          ">
            ${section.whyMatters}
          </div>
        </div>
      ` : ''}

      <div style="margin-bottom: 20px;">
        <div style="font-weight: 500; color: #667eea; margin-bottom: 8px;">Key Concepts:</div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          ${section.keyConcepts.map(concept => `
            <span style="
              background: #f0f4ff;
              color: #667eea;
              padding: 4px 12px;
              border-radius: 12px;
              font-size: 13px;
            ">${concept}</span>
          `).join('')}
        </div>
      </div>

      ${section.notes && section.notes.trim() ? `
        <div style="margin-bottom: 20px;">
          <div style="font-weight: 500; color: #667eea; margin-bottom: 8px;">📝 Notes:</div>
          <div style="
            background: #fffbeb;
            border-left: 3px solid #f59e0b;
            padding: 12px;
            border-radius: 4px;
            font-size: 14px;
            line-height: 1.6;
            color: #555;
          ">
            ${section.notes}
          </div>
        </div>
      ` : ''}

      ${section.multipleChoiceQuestions && section.multipleChoiceQuestions.length > 0 ? `
        <div style="border-top: 1px solid #e5e7eb; padding-top: 20px; margin-bottom: 24px;">
          <div style="font-weight: 600; font-size: 18px; color: #667eea; margin-bottom: 16px;">
            📝 Multiple Choice Questions
          </div>
          ${buildMultipleChoiceHTML(section.multipleChoiceQuestions)}
        </div>
      ` : ''}

      <div style="border-top: 1px solid #e5e7eb; padding-top: 20px; margin-bottom: 12px;">
        <div style="font-weight: 600; font-size: 18px; color: #667eea; margin-bottom: 16px;">
          💭 Open-Ended Questions
        </div>
        ${questionsHTML}
      </div>

      ${section.aiGenerated ? `
        <div style="
          text-align: center;
          padding: 8px;
          background: linear-gradient(135deg, #f0f4ff 0%, #e0e7ff 100%);
          border-radius: 8px;
          font-size: 12px;
          color: #667eea;
        ">
          ✨ Generated by ${section.provider || 'AI'}
        </div>
      ` : ''}
    `;

    modal.appendChild(content);
    document.body.appendChild(modal);

    // Add styles
    const style = document.createElement('style');
    style.textContent = `
      @keyframes fadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes dotBounce {
        0%, 100% { transform: translateY(0); }
        50% { transform: translateY(-4px); }
      }
      .show-answer-btn:hover {
        transform: translateY(-2px);
        box-shadow: 0 4px 12px rgba(102, 126, 234, 0.4);
      }
      #close-quiz-modal:hover {
        background: #d1d5db;
      }
    `;
    document.head.appendChild(style);

    // Close modal handler
    document.getElementById('close-quiz-modal').addEventListener('click', () => {
      modal.remove();
    });

    // Click outside to close
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.remove();
      }
    });

    // Multiple Choice Question handlers
    // Business Logic: Immediate feedback helps learners identify and correct misconceptions
    // Technical Logic: Track selected answer, disable further clicks, show feedback with color coding
    content.querySelectorAll('.mcq-option').forEach(optionBtn => {
      optionBtn.addEventListener('click', (e) => {
        const mcqIdx = parseInt(optionBtn.getAttribute('data-mcq-idx'));
        const selectedIdx = parseInt(optionBtn.getAttribute('data-option-idx'));

        // Get the MCQ data
        const mcq = section.multipleChoiceQuestions[mcqIdx];
        const correctIdx = mcq.correctAnswer;
        const isCorrect = selectedIdx === correctIdx;

        // Get the container and feedback div
        const container = content.querySelector(`.mcq-container[data-mcq-idx="${mcqIdx}"]`);
        const feedbackDiv = content.querySelector(`.mcq-feedback[data-mcq-idx="${mcqIdx}"]`);
        const allOptions = container.querySelectorAll('.mcq-option');

        // Disable all options (prevent multiple selections)
        allOptions.forEach(opt => {
          opt.disabled = true;
          opt.style.cursor = 'not-allowed';
          opt.style.opacity = '0.6';
        });

        // Highlight the selected option
        if (isCorrect) {
          // Correct answer - green highlight
          optionBtn.style.background = '#dcfce7';
          optionBtn.style.borderColor = '#10b981';
          optionBtn.style.color = '#065f46';
          optionBtn.style.opacity = '1';

          // Show success feedback with explanation option
          feedbackDiv.innerHTML = `
            <div style="color: #065f46;">
              <div style="font-weight: 600; margin-bottom: 8px;">✅ Correct!</div>
              <button class="show-explanation-btn" style="
                background: #10b981;
                border: none;
                color: white;
                padding: 6px 12px;
                border-radius: 6px;
                cursor: pointer;
                font-size: 13px;
                font-weight: 500;
                transition: all 0.2s;
              ">Show Explanation</button>
              <div class="explanation-text" style="display: none; margin-top: 12px; color: #333;">
                ${mcq.explanation}
              </div>
            </div>
          `;
          feedbackDiv.style.background = '#dcfce7';
          feedbackDiv.style.borderLeft = '3px solid #10b981';
          feedbackDiv.style.display = 'block';

          // Add handler for "Show Explanation" button
          const explainBtn = feedbackDiv.querySelector('.show-explanation-btn');
          const explainText = feedbackDiv.querySelector('.explanation-text');
          explainBtn.addEventListener('click', () => {
            if (explainText.style.display === 'none') {
              explainText.style.display = 'block';
              explainBtn.textContent = 'Hide Explanation';
            } else {
              explainText.style.display = 'none';
              explainBtn.textContent = 'Show Explanation';
            }
          });
        } else {
          // Wrong answer - red highlight for selected, show correct answer
          optionBtn.style.background = '#fee2e2';
          optionBtn.style.borderColor = '#ef4444';
          optionBtn.style.color = '#991b1b';
          optionBtn.style.opacity = '1';

          // Highlight the correct answer in green
          const correctOption = allOptions[correctIdx];
          correctOption.style.background = '#dcfce7';
          correctOption.style.borderColor = '#10b981';
          correctOption.style.color = '#065f46';
          correctOption.style.opacity = '1';

          // Show error feedback with explanation (automatically shown)
          feedbackDiv.innerHTML = `
            <div style="color: #991b1b;">
              <div style="font-weight: 600; margin-bottom: 8px;">❌ Incorrect</div>
              <div style="margin-bottom: 8px;">
                The correct answer is <strong>${String.fromCharCode(65 + correctIdx)}</strong>.
              </div>
              <div style="color: #333; background: #f3f4f6; padding: 10px; border-radius: 6px; margin-top: 8px;">
                <strong>Explanation:</strong><br>
                ${mcq.explanation}
              </div>
            </div>
          `;
          feedbackDiv.style.background = '#fee2e2';
          feedbackDiv.style.borderLeft = '3px solid #ef4444';
          feedbackDiv.style.display = 'block';
        }
      });

      // Hover effect (only before answer is selected)
      optionBtn.addEventListener('mouseenter', () => {
        if (!optionBtn.disabled) {
          optionBtn.style.borderColor = '#667eea';
          optionBtn.style.background = '#f0f4ff';
        }
      });

      optionBtn.addEventListener('mouseleave', () => {
        if (!optionBtn.disabled) {
          optionBtn.style.borderColor = '#e5e7eb';
          optionBtn.style.background = 'white';
        }
      });
    });

    // Show answer buttons (for open-ended questions)
    content.querySelectorAll('.show-answer-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = btn.getAttribute('data-question-idx');
        const answerDiv = content.querySelector(`.answer-text[data-question-idx="${idx}"]`);

        if (answerDiv.style.display === 'none') {
          answerDiv.style.display = 'block';
          btn.textContent = 'Hide Answer';
          btn.style.background = '#10b981';
        } else {
          answerDiv.style.display = 'none';
          btn.textContent = 'Show Answer';
          btn.style.background = 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)';
        }
      });
    });
  }

  /**
   * Setup manual trigger via keyboard shortcut
   *
   * Feature Logic: Allows user to manually trigger extraction anytime
   * Keyboard: Alt+Shift+E
   */
  function setupManualTrigger() {
    document.addEventListener('keydown', async (e) => {
      // Alt+Shift+E
      if (e.altKey && e.shiftKey && e.key === 'E') {
        e.preventDefault();
        console.log('⌨️ Manual extraction triggered!');

        // Reset state to allow re-extraction
        hasExtracted = false;
        extractionAttempts = 0;

        // Attempt extraction (with auto-scroll)
        await attemptExtraction(true);
      }
    });

    console.log(`⌨️ Manual trigger enabled: ${CONFIG.manualTriggerKey}`);
  }

  /**
   * Initialize the extension
   *
   * Technical Logic:
   * 1. Starts text tracking in background
   * 2. Creates extract button
   * 3. User scrolls manually, then clicks button to extract
   *
   * Business Logic: Simple approach - user controls everything
   */
  function initialize() {
    console.log('🚀 Initializing Speechify Study Assistant...');
    console.log('📝 Text tracking active - scroll through content, then click Extract button!');

    // START TRACKING TEXT NODES IMMEDIATELY
    startTrackingTextNodes();

    // Create extract button
    createExtractButton();

    // Setup manual trigger
    setupManualTrigger();

    console.log('✅ Ready! Scroll down to load content, then click "Extract Text" button.');
  }

  // Start initialization when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initialize);
  } else {
    initialize();
  }
})();
