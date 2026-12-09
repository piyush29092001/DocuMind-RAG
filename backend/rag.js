// Load the .env file so process.env.GEMINI_API_KEY works
import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

// Gemini client, authenticated with the key from .env
// v1beta is where Google's "-latest" model aliases live
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, apiVersion: "v1beta" });

// Split text into overlapping pieces (chunks)
export function chunkText(text, size = 800, overlap = 100) {
  const chunks = [];
  // Move forward 700 chars each time (800 - 100), so chunks overlap by 100
  for (let i = 0; i < text.length; i += size - overlap) {
    const chunk = text.slice(i, i + size).trim();
    if (chunk) chunks.push(chunk); // skip empty chunks
  }
  return chunks;
}

// Free tier allows ~100 embeddings per minute (each text counts as one).
// Pace requests to stay under it, and wait-and-retry if Google still says 429.
const PER_MINUTE = Number(process.env.EMBED_PER_MINUTE) || 90;
const BATCH = 30;
const sent = []; // timestamps, one per text embedded in the last minute
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForRoom(n) {
  for (;;) {
    const now = Date.now();
    while (sent.length && now - sent[0] > 60_000) sent.shift();
    if (sent.length + n <= PER_MINUTE) return;
    await sleep(60_000 - (now - sent[0]) + 250); // until the oldest one expires
  }
}

// "Please retry in 48.4s" / retryDelay "48s" -> milliseconds
function retryDelayMs(err) {
  const m = String(err?.message || "").match(/retry in ([\d.]+)s|"retryDelay":"(\d+)s"/);
  return m ? Math.ceil(Number(m[1] || m[2]) * 1000) + 500 : 30_000;
}

const isRateLimit = (err) => err?.status === 429 || /RESOURCE_EXHAUSTED|"code":429/.test(String(err?.message));

// Turn texts into embeddings (lists of numbers that capture meaning)
export async function embed(texts) {
  const out = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH);
    for (let attempt = 0; ; attempt++) {
      await waitForRoom(batch.length);
      batch.forEach(() => sent.push(Date.now()));
      try {
        const res = await ai.models.embedContent({ model: "gemini-embedding-001", contents: batch });
        out.push(...res.embeddings.map((e) => e.values));
        break;
      } catch (err) {
        if (!isRateLimit(err) || attempt >= 3) throw err;
        const wait = retryDelayMs(err);
        console.log(`Embedding rate limit hit, retrying in ${Math.round(wait / 1000)}s`);
        await sleep(wait);
      }
    }
  }
  return out;
}

// Similarity score between two embeddings: near 1 = similar meaning
export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]; // how much the two vectors point the same way
    na += a[i] * a[i];  // squared length of a
    nb += b[i] * b[i];  // squared length of b
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

// In-memory storage (resets on server restart)
const store = []; // each item: { text, source, embedding }

// Chunk a document, embed the chunks, and save them with the file name
export async function addDocument(text, source) {
  const MAX_CHUNKS = 400; // ~600k chars; bigger files would take many minutes on the free tier
  // ~1500-char chunks keep the number of embeddings (and API calls) low
  const chunks = chunkText(text, 1500, 200);
  if (chunks.length > MAX_CHUNKS) {
    const err = new Error(`File is too long (${chunks.length} chunks, max ${MAX_CHUNKS})`);
    err.status = 400;
    throw err;
  }
  const embeddings = await embed(chunks);
  chunks.forEach((c, i) => {
    store.push({ text: c, source, embedding: embeddings[i] });
  });
  return chunks.length;
}

// Retrieval: find the k chunks closest in meaning to the query
export async function search(query, k = 3) {
  const [qEmb] = await embed([query]); // embed the question
  return store
    .map((item) => ({
      text: item.text,
      source: item.source,
      score: cosine(qEmb, item.embedding), // score every stored chunk
    }))
    .sort((a, b) => b.score - a.score) // best score first
    .slice(0, k);                      // keep the top k
}

// Answer models, tried in order. "gemini-flash-latest" is Google's alias for
// its current Flash model, so the app keeps working when old models retire.
// Set GEMINI_MODEL to put a specific model first.
const MODELS = [
  process.env.GEMINI_MODEL,
  "gemini-flash-latest",
  "gemini-2.5-flash",
  "gemini-flash-lite-latest",
].filter(Boolean);

let workingModel = null; // remembered once a model succeeds

// Ask Gemini which models this key can use; prefer Flash ones that generate text
async function discoverModels() {
  const found = [];
  const pager = await ai.models.list();
  for await (const m of pager) {
    const name = (m.name || "").replace(/^models\//, "");
    const canGenerate = (m.supportedActions || []).includes("generateContent");
    if (canGenerate && /flash/.test(name) && !/(image|tts|audio|live|embedding)/.test(name)) found.push(name);
  }
  // Stable models first, previews/experiments last
  return found.sort((a, b) => /preview|exp/.test(a) - /preview|exp/.test(b));
}

async function generate(prompt) {
  const errors = [];
  const tryModels = async (models) => {
    for (const model of models) {
      try {
        const res = await ai.models.generateContent({ model, contents: prompt });
        workingModel = model;
        return res;
      } catch (err) {
        console.error(`Model ${model} failed:`, err.message);
        errors.push(`${model}: ${String(err.message).slice(0, 160)}`);
      }
    }
    return null;
  };

  const preferred = [workingModel, ...MODELS].filter((m, i, a) => m && a.indexOf(m) === i);
  let res = await tryModels(preferred);
  if (res) return res;

  // None of the known names worked: look up what this key actually has
  try {
    const discovered = (await discoverModels()).filter((m) => !preferred.includes(m));
    console.log("Discovered models:", discovered.join(", "));
    res = await tryModels(discovered.slice(0, 5));
    if (res) return res;
  } catch (err) {
    errors.push(`list models: ${String(err.message).slice(0, 160)}`);
  }
  throw new Error(errors.join(" | "));
}

// Full RAG: retrieve chunks, then ask Gemini to answer from them
export async function answer(question) {
  const hits = await search(question);
  // Number each chunk and label it with its source file
  const context = hits
    .map((h, i) => `[${i + 1}] (${h.source}) ${h.text}`)
    .join("\n\n");

  // The prompt restricts Gemini to the context (this reduces hallucination)
  const prompt = `Answer the question using ONLY the context below.
If the answer is not in the context, say "I don't know based on the provided documents."

Context:
${context}

Question: ${question}`;

  const res = await generate(prompt);

  // Return the answer plus only the best-matching source file
  return { answer: res.text, sources: [hits[0]?.source].filter(Boolean) };
}