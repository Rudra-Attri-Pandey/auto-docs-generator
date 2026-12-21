const firebaseAuth = require('./firebase-auth');
const express = require('express');
const cors = require('cors');
const path = require('path');
const { insertDocHistory, listDocHistory, deleteDocHistory, saveDocVectors, getDocVectors, clearDocVectors, storeMode, storageTier } = require('./db');

const app = express();

// API responses may contain user-provided data; prevent HTTP cache retention.
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});


// Baseline browser response protections; preserve existing frontend behavior.
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const PORT = process.env.PORT || 3003;

app.use(cors({ origin: (process.env.CORS_ORIGINS || 'http://localhost:3003').split(',') }));
app.use(express.json({ limit: '10mb' }));

// Degraded-mode visibility: every response names the storage tier that served
// it (X-Storage-Tier: supabase | sqlite-wasm | memory), so "sometimes the data
// disappears" is debuggable in production without guessing.
app.use((req, res, next) => {
  res.setHeader('X-Storage-Tier', storageTier());
  next();
});
// Block source/config files from being served over HTTP (defense in depth).
// Decode URL-encoded paths to prevent bypass via /%73erver.js etc.
app.use((req, res, next) => {
  let safePath;
  try { safePath = decodeURIComponent(req.path); } catch { return res.sendStatus(400); }
  if (/(^|\/)(server|supabase|db|firebase-auth|firebase-token)\.js$/i.test(safePath)
    || /(^|\/)package(-lock)?\.json$/i.test(safePath)
    || /(^|\/)\.env(\.|$)/i.test(safePath)
    || /(^|\/)vercel\.json$/i.test(safePath)
    || /(^|\/)\.git/i.test(safePath)
    || /(^|\/)account-schema\.sql$/i.test(safePath)
    || /(^|\/)FIREBASE-AUTH-ROLLOUT\.md$/i.test(safePath)
    || /(^|\/)test\//i.test(safePath)
    || /(^|\/)docs\//i.test(safePath)
    || /(^|\/)(AGENTS|ROOM|SKILL|llms)\.md$/i.test(safePath)
    || /(^|\/)llms\.txt$/i.test(safePath)) {
    return res.status(404).send('Not found');
  }
  next();
});

firebaseAuth.install(app,{requireAccount:req=>!['/health','/api/health','/styles.css','/app.js','/logo.svg','/logo.jpg','/logo.png','/favicon.ico'].includes(req.path),storageReady:require('./supabase').storageReady});
app.use('/auth',(_req,res)=>res.sendStatus(404));
app.use('/api/auth',(req,res,next)=>firebaseAuth.enabled&&req.method==='POST'?res.status(410).json({error:'Use Google sign-in instead.'}):next());

// --- Auth Middleware ---
function requireAuth(req, res, next) {
  if (firebaseAuth.enabled) {
    if (req.user) return next();
    return res.status(401).json({ error: 'Sign in with Google to continue.' });
  }
  return next();
}
app.use(express.static(path.join(__dirname)));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/index.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/styles.css', (req, res) => {
  res.sendFile(path.join(__dirname, 'styles.css'));
});

app.get('/app.js', (req, res) => {
  res.sendFile(path.join(__dirname, 'app.js'));
});

app.get('/logo.png', (req, res) => {
  res.sendFile(path.join(__dirname, 'logo.png'));
});

// Health + active store indicator (supabase | sqlite)
app.get('/health', (req, res) => {
  res.json({ ok: true, store: storeMode() });
});

function getDocumentationProvider(userApiKey) {
  const override = typeof userApiKey === 'string' ? userApiKey.trim() : '';
  const useGemini = override ? override.startsWith('AIza') : !process.env.NVIDIA_API_KEY;
  const apiKey = override || (useGemini ? process.env.GEMINI_API_KEY : process.env.NVIDIA_API_KEY);
  if (!apiKey) return null;

  return useGemini ? {
    name: 'Gemini',
    apiKey,
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    model: process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite'
  } : {
    name: 'NVIDIA',
    apiKey,
    url: 'https://integrate.api.nvidia.com/v1/chat/completions',
    model: process.env.NVIDIA_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b'
  };
}

// Helper LLM Prompt Formatter for 7 Format Types
async function generateDocsWithLLM(code, format, userApiKey) {
  const provider = getDocumentationProvider(userApiKey);

  if (provider) {
    try {
      const fetchFn = typeof fetch !== 'undefined' ? fetch : (await import('node-fetch')).default;
      const systemPrompt = `You are DocuForge AI, an enterprise-grade Lead Technical Writer & Principal Software Architect.
Your task is to generate crystal-clear, production-ready technical outputs for developers.

Base each claim on the supplied input. Mark missing information as unavailable. Do not invent APIs, dependencies, audit scores, or past releases.

Return only the requested ${format.toUpperCase()} document. Use this format instruction: ${DOC_FORMAT_INSTRUCTIONS[format]}
Do not add unrelated deliverables, releases, dates, or version numbers. Examples must use identifiers from the input and distinguish assumptions from facts.`;

      const response = await fetchFn(provider.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${provider.apiKey}`
        },
        body: JSON.stringify({
          model: provider.model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `Source Code / Input:\n\n${code}` }
          ],
          temperature: 0.2,
          max_tokens: 3000
        }),
        signal: AbortSignal.timeout(20000)
      });

      if (!response.ok) {
        console.warn('Documentation provider rejected request:', provider.name, response.status);
      } else {
        const data = await response.json();
        if (data.choices && data.choices[0]?.message?.content) {
          return data.choices[0].message.content.trim();
        }
      }
    } catch (err) {
      console.warn('Documentation provider request failed:', provider.name, err.name);
    }
  }

  return null;
}

const DOC_FORMAT_INSTRUCTIONS = Object.freeze({
  readme: 'Write a README covering the supplied code, with a usage example and dependencies when known.',
  api: 'Describe only the APIs, signatures, return values, and errors evident in the input.',
  comments: 'Annotate the provided source while preserving its behavior.',
  architecture: 'Describe the actual input flow and show it in a fenced Mermaid diagram.',
  unittest: 'Return executable unit tests for the visible behavior, including relevant edge cases.',
  security: 'Describe potential risks supported by the source and ways to address them.',
  changelog: 'Summarize only changes shown in the supplied input. Use an Unreleased heading when version or date is unknown.'
});
app.post('/api/generate-docs', requireAuth, async (req, res) => {
  try {
    const { code, format = 'readme', title = 'Code Module', userApiKey } = req.body;
    if (typeof code !== 'string' || !code.trim()) {
      return res.status(400).json({ error: 'Source code input is required' });
    }
    if (code.length > 60000) {
      return res.status(400).json({ error: 'Source code exceeds maximum length of 60000 characters' });
    }
    if (typeof format !== 'string' || !Object.hasOwn(DOC_FORMAT_INSTRUCTIONS, format)) {
      return res.status(400).json({ error: `Invalid format. Must be one of: ${Object.keys(DOC_FORMAT_INSTRUCTIONS).join(', ')}` });
    }

    const ownerId = firebaseAuth.enabled ? req.user.id : null;

    const generatedDoc = await generateDocsWithLLM(code, format, userApiKey);
    if (!generatedDoc) {
      return res.status(503).json({ error: 'Documentation generation is unavailable. Check your AI provider configuration or try again later.' });
    }

    // Save to DB safely
    try {
      await insertDocHistory({
        title: title || 'Code Module',
        format,
        raw_code: code,
        generated_doc: generatedDoc
      }, ownerId);
      // Auto-index code & doc into RAG Vector Store
      await autoIndexDocInVectorStore(code, format, generatedDoc, ownerId);
    } catch (dbErr) {
      console.error('DB Save error:', dbErr.message);
      return res.status(500).json({ error: 'Failed to save documentation. Please try again.' });
    }

    // Build structured JSON schema representation
    const jsonSchemaDoc = {
      moduleName: title || 'Code Module',
      format: format.toUpperCase(),
      generatedAt: new Date().toISOString(),
      docLengthBytes: generatedDoc.length,
      linesCount: generatedDoc.split('\n').length,
      sections: format === 'readme' ? ['Overview', 'Highlights', 'Usage Example'] : ['Summary', 'Specs']
    };

    // Build CLI Command representation
    const cliCommand = `npx docuforge-ai generate --format=${format} --input="./src/module.js" --output="DOCUMENTATION.md"`;

    res.json({
      success: true,
      format,
      generatedDoc,
      jsonSchemaDoc,
      cliCommand
    });
  } catch (err) {
    console.error('Doc Generation Error:', err);
    res.status(500).json({ error: 'Failed to generate documentation' });
  }
});

app.get('/api/history', requireAuth, async (req, res) => {
  try {
    const ownerId = firebaseAuth.enabled ? req.user.id : null;
    const items = await listDocHistory(20, ownerId);
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch history' });
  }
});

app.delete('/api/history/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || typeof id !== 'string' || id.length > 64 || !/^[A-Za-z0-9_-]+$/.test(id)) {
      return res.status(400).json({ error: 'Invalid history id' });
    }
    const ownerId = firebaseAuth.enabled ? req.user.id : null;
    await deleteDocHistory(id, ownerId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete entry' });
  }
});

// ==========================================
// 🧠 RAG CODEBASE & TECHNICAL DOCS VECTOR ENGINE
// ==========================================

function generateDocVector(text) {
  const DIM = 128;
  const vector = new Array(DIM).fill(0);
  if (!text || typeof text !== 'string') return vector;

  const normalized = text.toLowerCase().replace(/[^a-z0-9_\$\.\s]/g, ' ');
  const words = normalized.split(/\s+/).filter(w => w.length > 1);

  let hash = 0;
  for (const word of words) {
    for (let i = 0; i < word.length; i++) {
      hash = (hash << 5) - hash + word.charCodeAt(i);
      hash |= 0;
    }
    const idx = Math.abs(hash) % DIM;
    vector[idx] += 1;
  }

  let norm = 0;
  for (let i = 0; i < DIM; i++) {
    norm += vector[i] * vector[i];
  }
  norm = Math.sqrt(norm);

  if (norm > 0) {
    for (let i = 0; i < DIM; i++) {
      vector[i] = parseFloat((vector[i] / norm).toFixed(4));
    }
  }

  return vector;
}

function cosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

// Auto-index function for generated docs
async function autoIndexDocInVectorStore(code, format, doc, ownerId) {
  try {
    const docId = `DOC_${Date.now()}`;
    const chunks = [];

    if (code && code.trim()) {
      chunks.push({
        doc_id: docId,
        title: `Raw Source Code (${format.toUpperCase()})`,
        format: 'RAW_CODE',
        chunk_text: code.slice(0, 1500),
        vector: generateDocVector(code)
      });
    }

    if (doc && doc.trim()) {
      const docLines = doc.split('\n\n');
      docLines.forEach((para, idx) => {
        if (para.trim().length > 30) {
          chunks.push({
            doc_id: docId,
            title: `Generated ${format.toUpperCase()} Section #${idx + 1}`,
            format: format.toUpperCase(),
            chunk_text: para.trim().slice(0, 1500),
            vector: generateDocVector(para)
          });
        }
      });
    }

    if (chunks.length > 0) {
      await saveDocVectors(chunks, ownerId);
    }
  } catch (err) {
    console.warn('Background auto-indexing failed:', err.message);
  }
}

// RAG Endpoint 1: Index Code & Docs Batch
app.post('/api/rag/index-code', requireAuth, async (req, res) => {
  try {
    const ownerId = firebaseAuth.enabled ? req.user.id : null;
    const { code_text, format, title } = req.body;
    if (!code_text || !code_text.trim()) {
      return res.status(400).json({ error: 'Code or documentation text is required' });
    }

    const docId = `MANUAL_${Date.now()}`;
    const paragraphs = code_text.split(/\n\s*\n/).filter(p => p.trim().length > 15);
    const chunks = [];

    for (let i = 0; i < paragraphs.length; i++) {
      const pText = paragraphs[i].trim();
      chunks.push({
        doc_id: docId,
        title: title || `Indexed Code Chunk #${i + 1}`,
        format: (format || 'CODE_BATCH').toUpperCase(),
        chunk_text: pText,
        vector: generateDocVector(pText)
      });
    }

    await saveDocVectors(chunks, ownerId);

    res.json({
      success: true,
      message: `Successfully indexed ${chunks.length} code/doc chunks into ${storeMode() === 'supabase' ? 'Supabase' : 'WASM'} vector store`,
      indexedCount: chunks.length
    });
  } catch (err) {
    console.error('RAG Code Indexing Error:', err);
    res.status(500).json({ error: 'Failed to index code into RAG database' });
  }
});

// RAG Endpoint 2: Query Codebase & Technical Docs
app.post('/api/rag/query-docs', requireAuth, async (req, res) => {
  try {
    const ownerId = firebaseAuth.enabled ? req.user.id : null;
    const { query, top_k } = req.body;
    if (!query || !query.trim()) {
      return res.status(400).json({ error: 'Natural language query is required' });
    }

    const k = parseInt(top_k) || 5;
    const queryVector = generateDocVector(query);
    const allVectors = await getDocVectors(ownerId);

    if (allVectors.length === 0) {
      return res.json({
        success: true,
        answer: "No code or documentation has been indexed yet. Use the Indexer panel to upload your codebase or generate docs to automatically build your vector store!",
        citations: [],
        totalIndexed: 0
      });
    }

    const scored = allVectors.map(item => ({
      ...item,
      score: cosineSimilarity(queryVector, item.vector)
    }));

    scored.sort((a, b) => b.score - a.score);
    const topMatches = scored.slice(0, k);

    const contextStr = topMatches.map((m, idx) => `[Source ${idx + 1} - ${m.format} - ${m.title}]:\n${m.chunk_text}`).join('\n\n');

    let answerText = '';
    const provider = getDocumentationProvider();

    if (provider) {
      try {
        const fetchFn = typeof fetch !== 'undefined' ? fetch : (await import('node-fetch')).default;
        const ragPrompt = `You are DocuForge AI Code Assistant.
Answer the developer's technical question based STRICTLY on the retrieved code and documentation snippets below.
If the context does not contain enough info, state clearly what is missing based on retrieved snippets.

Retrieved Codebase Context:
${contextStr}

Developer Question: ${query}`;

        const llmRes = await fetchFn(provider.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${provider.apiKey}`
          },
          body: JSON.stringify({
            model: provider.model,
            messages: [{ role: 'user', content: ragPrompt }],
            temperature: 0.1,
            max_tokens: 1500
          }),
          signal: AbortSignal.timeout(20000)
        });

        if (llmRes.ok) {
          const data = await llmRes.json();
          if (data.choices && data.choices[0]?.message?.content) {
            answerText = data.choices[0].message.content.trim();
          }
        }
      } catch (err) {
        console.warn('RAG LLM Synthesis fallback:', err.message);
      }
    }

    if (!answerText) {
      answerText = `Based on your indexed codebase context:\n\n` + 
        topMatches.map((m, idx) => `• [${m.format} - ${m.title}]: "${m.chunk_text.slice(0, 180)}..."`).join('\n\n');
    }

    const citations = topMatches.map((m, idx) => ({
      citation_id: `CIT-${idx + 1}`,
      title: m.title,
      format: m.format,
      text: m.chunk_text,
      similarity_pct: (m.score * 100).toFixed(1),
      created_at: m.created_at
    }));

    res.json({
      success: true,
      query,
      answer: answerText,
      citations,
      totalIndexed: allVectors.length
    });
  } catch (err) {
    console.error('RAG Code Query Error:', err);
    res.status(500).json({ error: 'Failed to process RAG code query' });
  }
});

// RAG Endpoint 3: Stats
app.get('/api/rag/stats', requireAuth, async (req, res) => {
  try {
    const ownerId = firebaseAuth.enabled ? req.user.id : null;
    const allVectors = await getDocVectors(ownerId);
    res.json({
      success: true,
      totalIndexed: allVectors.length,
      lastIndexedAt: allVectors.length > 0 ? allVectors[0].created_at : null
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch RAG stats' });
  }
});

// RAG Endpoint 4: Clear DB
app.post('/api/rag/clear', requireAuth, async (req, res) => {
  try {
    const ownerId = firebaseAuth.enabled ? req.user.id : null;
    await clearDocVectors(ownerId);
    res.json({ success: true, message: 'RAG Code Vector DB cleared successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to clear RAG database' });
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`DocuForge AI Server running at http://localhost:${PORT} | Store: ${storeMode() === 'supabase' ? 'Supabase PostgREST' : 'local SQLite (dev)'}`);
  });
}

module.exports = app;

