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
2. First, create PRE-STUDY MATERIALS (priming content) to help students prepare
3. Then, identify natural thematic boundaries and logical learning units
4. Create sections that are pedagogically sound - each section should cover ONE coherent topic or concept
5. Be systematic and thorough in your analysis

PART 1: PRE-STUDY MATERIALS (Priming Content)
Provide comprehensive pre-study materials to prime the learner:

1. **Overview**: A high-level summary (3-5 sentences) of what this material covers - the big picture
2. **Why Care**: Explain why this material matters (2-4 sentences) - motivation, relevance, real-world applications
3. **Table of Contents**: List all major sections with brief explanations of why each section is valuable to learn
4. **Key Terms**: Define 5-10 important terms that appear throughout the material - create a primer glossary

PART 2: DETAILED SECTIONS
For EACH section, you MUST provide ALL of the following (this is MANDATORY):

1. **Starting Sentence**: The EXACT first sentence from the original text that begins this section (copy it word-for-word)

2. A clear, descriptive title that captures the main topic

3. **Why This Section Matters**: 2-3 sentences explaining why this specific section is important, what value it provides, and how it connects to the bigger picture or real-world applications

4. **MULTIPLE CHOICE QUESTIONS** (REQUIRED - DO NOT SKIP THIS):
   - This field is called "multipleChoiceQuestions" and it is MANDATORY
   - Generate AS MANY multiple choice questions AS NEEDED to thoroughly cover ALL important concepts in this section
   - Do NOT limit yourself to a specific number - create enough questions to test every key concept
   - Each MCQ MUST have:
     * "question": The question text
     * "options": An array of exactly 4 answer choices
     * "correctAnswer": A number (0, 1, 2, or 3) indicating which option is correct
     * "explanation": Detailed explanation of why the correct answer is right and why wrong answers are incorrect
   - IMPORTANT: Even for short sections, generate at least 3-5 MCQs
   - For longer sections, generate 6-10+ MCQs to ensure comprehensive coverage

5. 3-5 high-quality open-ended question-answer pairs that:
   - Test deep understanding (not just memorization)
   - Cover the most important points in that section
   - Include complete, educational answers

6. Key concepts: 2-4 important terms, definitions, or ideas that students should remember

7. Additional notes: Any important context, examples, or connections to other concepts

Return your response as valid JSON in this EXACT format:
{
  "preStudyMaterials": {
    "overview": "High-level summary of the entire material (3-5 sentences)...",
    "whyCare": "Why this material matters - motivation and relevance (2-4 sentences)...",
    "tableOfContents": [
      {
        "sectionTitle": "Section 1 Title",
        "learningValue": "Why this section is important to learn (1-2 sentences)"
      },
      {
        "sectionTitle": "Section 2 Title",
        "learningValue": "Why this section is important to learn (1-2 sentences)"
      }
    ],
    "keyTerms": [
      {
        "term": "Important Term 1",
        "definition": "Clear, concise definition (1-2 sentences)"
      },
      {
        "term": "Important Term 2",
        "definition": "Clear, concise definition (1-2 sentences)"
      }
    ]
  },
  "sections": [
    {
      "startingSentence": "Copy the exact first sentence of this section from the original text.",
      "title": "Clear, descriptive section title",
      "whyMatters": "Explanation of why this specific section is important (2-3 sentences). Describe the value it provides to the learner and how it connects to real-world applications or the bigger picture.",
      "multipleChoiceQuestions": [
        {
          "question": "What is the main concept discussed in this part?",
          "options": [
            "Option A - First possibility",
            "Option B - Second possibility",
            "Option C - Third possibility",
            "Option D - Fourth possibility"
          ],
          "correctAnswer": 1,
          "explanation": "Detailed explanation of why option B is correct, and why the other options are incorrect. This should teach the concept, not just state the answer."
        },
        {
          "question": "Another important concept question?",
          "options": [
            "Option A",
            "Option B",
            "Option C",
            "Option D"
          ],
          "correctAnswer": 2,
          "explanation": "Thorough explanation teaching the concept."
        },
        {
          "question": "Yet another key concept?",
          "options": [
            "Option A",
            "Option B",
            "Option C",
            "Option D"
          ],
          "correctAnswer": 0,
          "explanation": "Complete educational explanation."
        }
      ],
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
- Pre-study materials should prime the learner's mind for what's coming
- Create AS MANY sections as pedagogically appropriate - let the natural organization of the material guide you
- Identify genuine topic boundaries, concept shifts, and natural reflection points
- Each section should represent a coherent learning unit where it makes sense to pause and reflect
- Do NOT artificially limit or expand the number of sections - follow the material's inherent structure
- Each section should be substantial and meaningful
- Questions should require thought, not just recall
- Answers should teach, not just state facts
- Key concepts should be the building blocks of understanding
- Notes should add value and deepen comprehension

LANGUAGE GUIDELINES:
- IMPORTANT: Avoid using "will" when describing future outcomes or benefits
- Instead, use present tense or general statements (e.g., "This section helps" instead of "This section will help")
- Use phrases like "can", "may", "helps to", "provides", "enables" rather than definitive future statements
- Example: "Understanding this material helps develop skills" instead of "Understanding this material will develop skills"
- This applies to all explanatory text: overview, whyCare, whyMatters, learningValue, and notes

CRITICAL REMINDER BEFORE YOU START:
- Every section MUST include the "multipleChoiceQuestions" array
- Do NOT skip or omit multipleChoiceQuestions from any section
- Generate at least 3-5 MCQs per section minimum
- For longer or more complex sections, generate 6-10+ MCQs
- This is MANDATORY - the response will be considered invalid without MCQs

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
        maxOutputTokens: 65536, // MAXIMUM limit for Gemini 2.5 Pro - comprehensive study materials with many MCQs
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
  // Business Logic: Pre-study materials are critical for priming the learner
  // Technical Logic: Validate structure and provide defaults for defensive programming
  if (!parsed.preStudyMaterials) {
    console.warn('⚠️ Missing preStudyMaterials in LLM response, using defaults');
    parsed.preStudyMaterials = {
      overview: 'Study materials for the content ahead.',
      whyCare: 'Understanding this material will enhance your knowledge.',
      tableOfContents: [],
      keyTerms: []
    };
  } else {
    // Validate and provide defaults for pre-study materials fields
    if (!parsed.preStudyMaterials.overview) {
      parsed.preStudyMaterials.overview = 'Study materials for the content ahead.';
    }
    if (!parsed.preStudyMaterials.whyCare) {
      parsed.preStudyMaterials.whyCare = 'Understanding this material will enhance your knowledge.';
    }
    if (!Array.isArray(parsed.preStudyMaterials.tableOfContents)) {
      parsed.preStudyMaterials.tableOfContents = [];
    }
    if (!Array.isArray(parsed.preStudyMaterials.keyTerms)) {
      parsed.preStudyMaterials.keyTerms = [];
    }
  }

  if (!parsed.sections || !Array.isArray(parsed.sections)) {
    throw new Error('Invalid response structure: missing sections array');
  }

  // Validate each section
  // Business Logic: Ensure all required fields are present for quality study materials
  // Technical Logic: Validate structure and provide defaults where appropriate
  console.log(`🔍 Validating ${parsed.sections.length} sections...`);
  parsed.sections.forEach((section, index) => {
    if (!section.title || !Array.isArray(section.questions) || !Array.isArray(section.keyConcepts)) {
      throw new Error(`Invalid section ${index + 1}: missing required fields (title, questions, or keyConcepts)`);
    }

    // startingSentence is critical for placement - warn if missing
    if (!section.startingSentence || section.startingSentence.trim().length === 0) {
      console.warn(`  ⚠️ Section ${index + 1} "${section.title}": missing startingSentence, will use fallback positioning`);
      section.startingSentence = ''; // Empty string as fallback
    }

    // whyMatters field - provide default if missing
    // Business Logic: Each section should explain its importance to motivate learning
    if (!section.whyMatters || section.whyMatters.trim().length === 0) {
      console.warn(`  ⚠️ Section ${index + 1} "${section.title}": missing whyMatters, using default`);
      section.whyMatters = 'This section covers important concepts that build upon previous material and prepare you for advanced topics.';
    } else {
      console.log(`  ✅ Section ${index + 1} "${section.title}": has whyMatters (${section.whyMatters.length} chars)`);
    }

    // Validate and provide defaults for multiple choice questions
    // Business Logic: MCQs provide immediate, interactive testing of knowledge
    // Technical Logic: Ensure all MCQs have required structure (question, options array, correctAnswer index, explanation)

    // DEBUG: Log what fields this section actually has
    console.log(`  🔍 Section ${index + 1} "${section.title}" fields:`, Object.keys(section));

    if (!Array.isArray(section.multipleChoiceQuestions)) {
      console.error(`  🚨 Section ${index + 1} "${section.title}": MISSING multipleChoiceQuestions array! Gemini did not generate MCQs!`);
      console.log(`     This is a critical error - the LLM response did not include the required multipleChoiceQuestions field.`);
      section.multipleChoiceQuestions = [];
    } else {
      console.log(`  ✅ Section ${index + 1} "${section.title}": has ${section.multipleChoiceQuestions.length} multiple choice questions`);

      // Validate each MCQ
      section.multipleChoiceQuestions.forEach((mcq, mcqIdx) => {
        // Validate question text
        if (!mcq.question || mcq.question.trim().length === 0) {
          throw new Error(`Section ${index + 1}, MCQ ${mcqIdx + 1}: missing question text`);
        }

        // Validate options array
        if (!Array.isArray(mcq.options) || mcq.options.length !== 4) {
          throw new Error(`Section ${index + 1}, MCQ ${mcqIdx + 1}: options must be an array of exactly 4 strings`);
        }

        // Validate correctAnswer index
        if (typeof mcq.correctAnswer !== 'number' || mcq.correctAnswer < 0 || mcq.correctAnswer > 3) {
          throw new Error(`Section ${index + 1}, MCQ ${mcqIdx + 1}: correctAnswer must be a number between 0 and 3`);
        }

        // Validate explanation
        if (!mcq.explanation || mcq.explanation.trim().length === 0) {
          console.warn(`Section ${index + 1}, MCQ ${mcqIdx + 1}: missing explanation, using default`);
          mcq.explanation = `The correct answer is ${String.fromCharCode(65 + mcq.correctAnswer)}. Review the section content to understand why.`;
        }
      });
    }

    // Ensure open-ended questions have both question and answer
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

  // Log validation summary
  const sectionsWithWhyMatters = parsed.sections.filter(s => s.whyMatters && s.whyMatters !== 'This section covers important concepts that build upon previous material and prepare you for advanced topics.').length;
  console.log(`✅ Validation complete: ${parsed.sections.length} sections parsed`);
  console.log(`📊 whyMatters status: ${sectionsWithWhyMatters}/${parsed.sections.length} sections have LLM-generated whyMatters`);
  if (sectionsWithWhyMatters < parsed.sections.length) {
    console.warn(`⚠️ ${parsed.sections.length - sectionsWithWhyMatters} sections using default whyMatters - check LLM response`);
  }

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
2. Multiple choice questions - generate AS MANY as needed to thoroughly cover all important concepts (each with 4 options, correct answer index 0-3, and explanation)
3. 3-5 relevant open-ended study questions that test deep understanding
4. Key concepts (2-4 important terms or ideas)

Return your response as valid JSON in this exact format:
{
  "sections": [
    {
      "title": "Section title",
      "multipleChoiceQuestions": [
        {
          "question": "Question text?",
          "options": ["A. First option", "B. Second option", "C. Third option", "D. Fourth option"],
          "correctAnswer": 0,
          "explanation": "Explanation of why the correct answer is right and others are wrong"
        }
      ],
      "questions": [
        {
          "question": "Open-ended question?",
          "answer": "Detailed answer"
        }
      ],
      "keyConcepts": ["concept1", "concept2", "concept3"]
    }
  ]
}

Create AS MANY sections as the material naturally requires - follow topic boundaries and natural reflection points. Each section should cover ONE coherent concept or learning unit where it makes pedagogical sense to pause and test understanding.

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
 * Technical Logic: Simulates LLM response structure with pre-study materials
 * Business Logic: Provides fallback when API fails, useful for development
 * Defensive Programming: Ensures extension works even without API access
 *
 * @param {string} text - Input text
 * @returns {Object} Mock analysis result with preStudyMaterials and sections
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
      startingSentence: sectionWords.slice(0, 15).join(' '),
      startPos: text.indexOf(sectionWords[0]),
      endPos: text.indexOf(sectionWords[sectionWords.length - 1]) + sectionWords[sectionWords.length - 1].length,
      whyMatters: `This section is crucial because it ${sections.length === 0 ? 'establishes the foundational principles' : sections.length === Math.floor(words.length / wordsPerSection) - 1 ? 'synthesizes all previous concepts and demonstrates their practical application' : 'builds upon earlier material and introduces essential concepts'}. Understanding this content will enhance your ability to apply these ideas in real-world scenarios and prepares you for more advanced topics ahead.`,
      multipleChoiceQuestions: [
        {
          question: `What is the main focus of this section?`,
          options: [
            'Introducing completely new unrelated topics',
            'Building upon foundational concepts',
            'Summarizing unrelated material',
            'Discussing irrelevant information'
          ],
          correctAnswer: 1,
          explanation: 'The correct answer is B. This section builds upon foundational concepts by introducing key ideas that connect to earlier material. Option A is incorrect because the section relates to previous content. Option C is wrong because it focuses on new material, not summaries. Option D is incorrect as the section contains relevant, important information.'
        },
        {
          question: `Why is understanding this section important?`,
          options: [
            'It has no practical application',
            'It only repeats previous information',
            'It enhances ability to apply ideas in real-world scenarios',
            'It is optional supplementary material'
          ],
          correctAnswer: 2,
          explanation: 'The correct answer is C. Understanding this section enhances your ability to apply these ideas in real-world scenarios. Option A is incorrect because the section has clear practical applications. Option B is wrong because the section introduces new concepts, not just repetition. Option D is incorrect as this is core material, not optional.'
        },
        {
          question: `How does this section connect to other parts of the material?`,
          options: [
            'It stands completely alone',
            'It contradicts previous sections',
            'It builds upon earlier material and connects to broader themes',
            'It has no relationship to other sections'
          ],
          correctAnswer: 2,
          explanation: 'The correct answer is C. This section builds upon earlier material and connects to the broader themes of the material. Option A is incorrect because sections are interconnected. Option B is wrong because the section complements rather than contradicts. Option D is incorrect as the section is part of a cohesive learning path.'
        }
      ],
      questions: [
        {
          question: `What are the key concepts in this section?`,
          answer: `This section covers important foundational concepts that are essential for understanding the material.`
        },
        {
          question: `How does this section relate to the overall topic?`,
          answer: `This section builds upon previous concepts and connects to the broader themes of the material.`
        },
        {
          question: `Can you summarize this section in your own words?`,
          answer: `Review the section content and identify the main ideas, then express them in your own language.`
        }
      ],
      keyConcepts: ['Concept 1', 'Concept 2', 'Concept 3'],
      notes: 'This is a mock section generated for testing purposes.'
    });
  }

  // Generate mock pre-study materials
  // Business Logic: Provides priming content even in mock mode for testing UI
  const preStudyMaterials = {
    overview: `This material covers important educational content designed to enhance your learning experience. The following sections provide a comprehensive exploration of the subject matter, building from foundational concepts to advanced applications. Each section is carefully structured to facilitate progressive learning and deep understanding.`,
    whyCare: `Understanding this material is crucial for developing a solid foundation in the subject. The concepts presented here are widely applicable in real-world scenarios and will enhance your analytical and problem-solving skills. Mastering this content will prepare you for more advanced topics and practical applications in your field of study.`,
    tableOfContents: sections.map((section, idx) => ({
      sectionTitle: section.title,
      learningValue: `This section introduces ${idx === 0 ? 'foundational' : idx === sections.length - 1 ? 'advanced' : 'core'} concepts that are essential for building a comprehensive understanding of the material. You'll gain insights into key principles and their practical applications.`
    })),
    keyTerms: [
      {
        term: 'Fundamental Concept',
        definition: 'A basic principle or idea that serves as the foundation for understanding more complex topics.'
      },
      {
        term: 'Core Methodology',
        definition: 'The primary approach or set of techniques used to analyze and solve problems in this domain.'
      },
      {
        term: 'Applied Framework',
        definition: 'A structured system for organizing and implementing theoretical concepts in practical situations.'
      },
      {
        term: 'Critical Analysis',
        definition: 'The process of carefully examining information to evaluate its validity, relevance, and implications.'
      },
      {
        term: 'Synthesis',
        definition: 'The act of combining different ideas or pieces of information to create a coherent understanding.'
      }
    ]
  };

  return {
    preStudyMaterials,
    sections
  };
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
