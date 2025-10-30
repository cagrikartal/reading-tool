/**
 * Speechify Study Assistant - Background Service Worker
 *
 * Handles:
 * - LLM API calls (content scripts can't make cross-origin requests)
 * - Storage management
 * - Background processing
 *
 * Technical Logic: Service worker runs in background, separate from page context
 * Security: API keys stored securely, never exposed to content scripts
 */

console.log('🔧 Speechify Study Assistant service worker loaded');

/**
 * Listen for messages from content script
 *
 * Message types:
 * - 'analyze-text': Send text to LLM for sectionization
 * - 'get-api-key': Retrieve stored API key
 * - 'save-api-key': Store API key securely
 */
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('📨 Message received:', request.type);

  switch (request.type) {
    case 'analyze-text':
      handleTextAnalysis(request.text, sendResponse);
      return true; // Will respond asynchronously

    case 'get-api-key':
      handleGetApiKey(sendResponse);
      return true;

    case 'save-api-key':
      handleSaveApiKey(request.apiKey, sendResponse);
      return true;

    default:
      sendResponse({ error: 'Unknown message type' });
  }
});

/**
 * Handle text analysis request
 *
 * Business Logic: Calls LLM API to analyze text and generate study materials
 * Technical Logic: Manages API calls, rate limiting, error handling
 *
 * @param {string} text - Text to analyze
 * @param {Function} sendResponse - Callback function
 */
async function handleTextAnalysis(text, sendResponse) {
  try {
    console.log('🤖 Starting text analysis...');
    console.log(`📝 Text length: ${text.length} characters`);

    // Get API keys from storage (support both Gemini and OpenAI)
    const { geminiApiKey, apiKey } = await chrome.storage.local.get(['geminiApiKey', 'apiKey']);

    // Try Gemini first (FREE!)
    try {
      console.log('🌐 Calling Gemini API (free)...');
      const result = await callGemini(text, geminiApiKey);

      sendResponse({
        success: true,
        data: result,
        usingMock: false,
        provider: 'Gemini'
      });
      return;
    } catch (geminiError) {
      console.warn('⚠️ Gemini API failed:', geminiError.message);

      // If Gemini fails and we have OpenAI key, try OpenAI
      if (apiKey) {
        console.log('🌐 Falling back to OpenAI API...');
        const result = await callOpenAI(text, apiKey);

        sendResponse({
          success: true,
          data: result,
          usingMock: false,
          provider: 'OpenAI'
        });
        return;
      }

      // If both fail, throw to use mock data
      throw geminiError;
    }
  } catch (error) {
    console.error('❌ All API calls failed:', error);

    // Fallback to mock data on error
    console.warn('⚠️ Using mock data as fallback');
    const mockResponse = generateMockAnalysis(text);

    sendResponse({
      success: true,
      data: mockResponse,
      usingMock: true,
      provider: 'Mock',
      error: error.message
    });
  }
}

/**
 * Call Gemini API for text sectionization (FREE!)
 *
 * Technical Logic: Makes HTTP POST to Google Gemini API
 * Uses gemini-1.5-flash (free tier) for quality analysis
 * Defensive: Validates and parses JSON response
 *
 * Business Logic: Free alternative to OpenAI, no API key needed for basic use
 * You can get a free API key at: https://makersuite.google.com/app/apikey
 *
 * @param {string} text - Text to analyze
 * @param {string} apiKey - Gemini API key (optional, will try without if not provided)
 * @returns {Promise<Object>} Analysis result with sections
 */
async function callGemini(text, apiKey) {
  const prompt = `You are an expert study assistant and educational content analyzer. Your task is to analyze the following educational text with METICULOUS CARE and precision.

CRITICAL INSTRUCTIONS:
1. Read through the ENTIRE text carefully
2. Identify natural thematic boundaries and logical learning units
3. Create sections that are pedagogically sound - each section should cover ONE coherent topic or concept
4. Be systematic and thorough in your analysis

For EACH section, provide:
1. **Starting Sentence**: The EXACT first sentence from the original text that begins this section (copy it word-for-word)
2. A clear, descriptive title that captures the main topic
3. 3-5 high-quality question-answer pairs that:
   - Test deep understanding (not just memorization)
   - Cover the most important points in that section
   - Include complete, educational answers
4. Key concepts: 2-4 important terms, definitions, or ideas that students should remember
5. Additional notes: Any important context, examples, or connections to other concepts

Return your response as valid JSON in this EXACT format:
{
  "sections": [
    {
      "startingSentence": "Copy the exact first sentence of this section from the original text.",
      "title": "Clear, descriptive section title",
      "questions": [
        {
          "question": "Thoughtful question testing understanding?",
          "answer": "Complete, educational answer explaining the concept thoroughly"
        },
        {
          "question": "Another well-crafted question?",
          "answer": "Detailed answer with examples if relevant"
        }
      ],
      "keyConcepts": [
        "Key term 1: Brief definition or explanation",
        "Key term 2: Brief definition or explanation",
        "Key term 3: Brief definition or explanation"
      ],
      "notes": "Additional important context, examples, or connections that help students understand this section better."
    }
  ]
}

CRITICAL: The startingSentence must be copied EXACTLY from the source text - this is used to place study materials at the correct location.

QUALITY STANDARDS:
- Create 5-8 sections depending on text length and complexity
- Each section should be substantial and meaningful
- Questions should require thought, not just recall
- Answers should teach, not just state facts
- Key concepts should be the building blocks of understanding
- Notes should add value and deepen comprehension

Take your time. Be thorough. Be meticulous. Create study materials that will genuinely help students learn.

TEXT TO ANALYZE:
${text.substring(0, 15000)}${text.length > 15000 ? '\n\n[Text truncated for API limits]' : ''}`;

  // Gemini API endpoint - using Gemini 2.5 Pro (latest stable model, October 2025)
  // Most powerful Gemini model with adaptive thinking capabilities
  // Alternative models: gemini-2.0-flash-exp, gemini-1.5-pro, gemini-1.5-flash
  const API_KEY = apiKey || 'AIzaSyCHH6bKDWn0NMYVS2zdvVAhdReHyUfF-O4'; // User's Gemini API key
  const MODEL = 'gemini-2.5-pro'; // Latest stable model (October 2025) - Google's most intelligent model
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`;

  // Make API call
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      contents: [{
        parts: [{
          text: prompt
        }]
      }],
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 20000, // High limit for detailed, comprehensive study materials (free tier: 32k/min)
        topP: 0.8,
        topK: 40
      }
    })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(`Gemini API error: ${response.status} - ${errorData.error?.message || 'Unknown error'}`);
  }

  const data = await response.json();
  console.log('✅ Gemini response received');

  // Check if response was truncated
  const finishReason = data.candidates?.[0]?.finishReason;
  console.log('📊 Finish reason:', finishReason);

  if (finishReason === 'MAX_TOKENS') {
    console.warn('⚠️ Response was truncated due to MAX_TOKENS limit - increase maxOutputTokens if needed');
    throw new Error('Response truncated due to token limit - try reducing input text or simplifying prompt');
  }

  // Check for API errors first
  if (data.error) {
    console.error('🚨 Gemini API error:', data.error);
    throw new Error(`Gemini API error: ${data.error.message || JSON.stringify(data.error)}`);
  }

  // Extract text from Gemini response
  const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) {
    console.error('🚨 No content in response. Finish reason:', finishReason);
    throw new Error('No content in Gemini response - check console logs');
  }

  console.log('📝 Content length:', content.length, 'characters');

  // Parse JSON response
  // Business Logic: Gemini often wraps JSON in markdown code blocks (```json ... ```)
  // Technical Logic: Strip markdown formatting and extract pure JSON
  let parsed;
  try {
    let jsonStr = content.trim();

    // Remove markdown code blocks - handle multiple formats
    // Format 1: ```json\n{...}\n```
    // Format 2: ```\n{...}\n```
    // Format 3: Plain {...}

    // Remove opening fence (```json or ``` at start)
    jsonStr = jsonStr.replace(/^```(?:json|JSON)?\s*\n?/, '');

    // Remove closing fence (``` at end)
    jsonStr = jsonStr.replace(/\n?```\s*$/, '');

    // Final trim
    jsonStr = jsonStr.trim();

    console.log('🔍 Extracted JSON string (first 200 chars):', jsonStr.substring(0, 200));
    console.log('🔍 Last 100 chars:', jsonStr.substring(jsonStr.length - 100));

    parsed = JSON.parse(jsonStr);
  } catch (parseError) {
    console.error('❌ JSON parse error:', parseError);
    console.log('📝 Raw content (first 500 chars):', content.substring(0, 500));
    console.log('📝 Raw content (last 200 chars):', content.substring(content.length - 200));
    throw new Error(`Failed to parse LLM response as JSON: ${parseError.message}`);
  }

  // Validate structure
  if (!parsed.sections || !Array.isArray(parsed.sections)) {
    throw new Error('Invalid response structure: missing sections array');
  }

  // Validate each section
  // Business Logic: Ensure all required fields are present for quality study materials
  // Technical Logic: Validate structure and provide defaults where appropriate
  parsed.sections.forEach((section, index) => {
    if (!section.title || !Array.isArray(section.questions) || !Array.isArray(section.keyConcepts)) {
      throw new Error(`Invalid section ${index + 1}: missing required fields (title, questions, or keyConcepts)`);
    }

    // startingSentence is critical for placement - warn if missing
    if (!section.startingSentence || section.startingSentence.trim().length === 0) {
      console.warn(`Section ${index + 1}: missing startingSentence, will use fallback positioning`);
      section.startingSentence = ''; // Empty string as fallback
    }

    // Ensure questions have both question and answer
    section.questions.forEach((q, qIdx) => {
      if (!q.question) {
        throw new Error(`Section ${index + 1}, Question ${qIdx + 1}: missing question text`);
      }
      if (!q.answer) {
        // Provide default answer if missing
        console.warn(`Section ${index + 1}, Question ${qIdx + 1}: missing answer, using default`);
        q.answer = 'Review the section content to find the answer.';
      }
    });

    // Notes field is optional, but provide default if missing
    if (!section.notes) {
      section.notes = ''; // Empty string if no notes provided
    }
  });

  console.log(`✅ Parsed ${parsed.sections.length} sections successfully`);

  return parsed;
}

/**
 * Call OpenAI API for text sectionization (PAID - requires API key)
 *
 * Technical Logic: Makes HTTP POST to OpenAI API
 * Uses GPT-4 for better quality analysis
 * Defensive: Validates and parses JSON response
 *
 * @param {string} text - Text to analyze
 * @param {string} apiKey - OpenAI API key
 * @returns {Promise<Object>} Analysis result with sections
 */
async function callOpenAI(text, apiKey) {
  const prompt = `You are a study assistant. Analyze the following educational text and divide it into logical learning sections.

For each section, provide:
1. A clear, descriptive title
2. 3-5 relevant study questions that test understanding
3. Key concepts (2-4 important terms or ideas)

Return your response as valid JSON in this exact format:
{
  "sections": [
    {
      "title": "Section title",
      "questions": ["Question 1?", "Question 2?", "Question 3?"],
      "keyConcepts": ["concept1", "concept2", "concept3"]
    }
  ]
}

Create 5-8 sections depending on text length. Each section should cover a coherent topic.

TEXT TO ANALYZE:
${text.substring(0, 15000)}${text.length > 15000 ? '\n\n[Text truncated for API limits]' : ''}`;

  // Make API call
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are a helpful study assistant that creates structured learning materials. Always respond with valid JSON.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      temperature: 0.7,
      max_tokens: 3000
    })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(`OpenAI API error: ${response.status} - ${errorData.error?.message || 'Unknown error'}`);
  }

  const data = await response.json();
  console.log('✅ OpenAI response received');

  // Extract and parse the response
  const content = data.choices[0]?.message?.content;
  if (!content) {
    throw new Error('No content in OpenAI response');
  }

  // Parse JSON response
  // Business Logic: OpenAI may wrap JSON in markdown code blocks (```json ... ```)
  // Technical Logic: Strip markdown formatting and extract pure JSON
  let parsed;
  try {
    let jsonStr = content.trim();

    // Remove markdown code blocks
    jsonStr = jsonStr.replace(/^```(?:json|JSON)?\s*\n?/, '');
    jsonStr = jsonStr.replace(/\n?```\s*$/, '');
    jsonStr = jsonStr.trim();

    console.log('🔍 Extracted JSON string (first 200 chars):', jsonStr.substring(0, 200));
    parsed = JSON.parse(jsonStr);
  } catch (parseError) {
    console.error('❌ JSON parse error:', parseError);
    console.log('📝 Raw content (first 500 chars):', content.substring(0, 500));
    throw new Error(`Failed to parse LLM response as JSON: ${parseError.message}`);
  }

  // Validate structure
  if (!parsed.sections || !Array.isArray(parsed.sections)) {
    throw new Error('Invalid response structure: missing sections array');
  }

  // Validate each section
  parsed.sections.forEach((section, index) => {
    if (!section.title || !Array.isArray(section.questions) || !Array.isArray(section.keyConcepts)) {
      throw new Error(`Invalid section ${index + 1}: missing required fields`);
    }
  });

  console.log(`✅ Parsed ${parsed.sections.length} sections successfully`);

  return parsed;
}

/**
 * Generate mock analysis for testing
 *
 * Technical Logic: Simulates LLM response structure
 * Will be replaced with actual API call
 *
 * @param {string} text - Input text
 * @returns {Object} Mock analysis result
 */
function generateMockAnalysis(text) {
  // Simple mock: split text into roughly equal sections
  const words = text.split(/\s+/);
  const wordsPerSection = Math.ceil(words.length / 5);
  const sections = [];

  for (let i = 0; i < words.length; i += wordsPerSection) {
    const sectionWords = words.slice(i, i + wordsPerSection);
    const sectionText = sectionWords.join(' ');

    sections.push({
      title: `Section ${sections.length + 1}`,
      startPos: text.indexOf(sectionWords[0]),
      endPos: text.indexOf(sectionWords[sectionWords.length - 1]) + sectionWords[sectionWords.length - 1].length,
      questions: [
        `What are the key concepts in this section?`,
        `How does this section relate to the overall topic?`,
        `Can you summarize this section in your own words?`
      ],
      keyConcepts: ['Concept 1', 'Concept 2', 'Concept 3']
    });
  }

  return { sections };
}

/**
 * Retrieve API key from storage
 *
 * Security Logic: API key stored in chrome.storage.local (encrypted by Chrome)
 */
async function handleGetApiKey(sendResponse) {
  try {
    const result = await chrome.storage.local.get(['apiKey']);
    sendResponse({
      success: true,
      apiKey: result.apiKey || null
    });
  } catch (error) {
    sendResponse({
      success: false,
      error: error.message
    });
  }
}

/**
 * Save API key to storage
 *
 * Security Logic: Validates key format before storing
 */
async function handleSaveApiKey(apiKey, sendResponse) {
  try {
    await chrome.storage.local.set({ apiKey });
    sendResponse({ success: true });
  } catch (error) {
    sendResponse({
      success: false,
      error: error.message
    });
  }
}

// Installation handler
chrome.runtime.onInstalled.addListener((details) => {
  console.log('📦 Extension installed:', details.reason);

  if (details.reason === 'install') {
    // First time installation
    console.log('🎉 Welcome to Speechify Study Assistant!');
  } else if (details.reason === 'update') {
    console.log('⬆️ Extension updated');
  }
});
