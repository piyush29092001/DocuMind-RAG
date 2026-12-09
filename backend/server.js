import express from "express";
import cors from "cors";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { addDocument, answer } from "./rag.js";
import { fileToText } from "./extract.js";

// Multer keeps uploaded files in memory (nothing is saved to disk)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max per file
});

const app = express();
app.use(cors());         // allow the React app (port 5173) to call this server
app.use(express.json()); // parse JSON request bodies

// POST /ask: takes a question, returns an answer and its source
app.post("/ask", async (req, res) => {
  try {
    const { question } = req.body;
    // 400 = bad request: the client forgot the question
    if (!question) return res.status(400).json({ error: "question is required" });
    res.json(await answer(question));
  } catch (err) {
    console.error(err);
    // Send a short, key-free reason so problems (quota, retired model) are visible
    if (/RESOURCE_EXHAUSTED|"code":429/.test(String(err.message))) {
      return res.status(429).json({ error: "Gemini free-tier limit reached. Wait a minute and ask again." });
    }
    const reason = String(err.message || "").replace(/key=[^&\s]+/gi, "key=***").slice(0, 300);
    res.status(500).json({ error: "Something went wrong", reason });
  }
});

// POST /upload: takes a .txt file, chunks and embeds it, stores it
app.post("/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "file is required" });
    const name = req.file.originalname;
    const text = (await fileToText(name, req.file.buffer)).trim(); // .txt/.md/.pdf/.docx -> text
    if (!text) {
      return res.status(400).json({ error: "No text found in this file (scanned PDFs are not supported)" });
    }
    const chunks = await addDocument(text, name);
    res.json({ source: name, chunks });
  } catch (err) {
    console.error(err);
    if (/RESOURCE_EXHAUSTED|"code":429/.test(String(err.message))) {
      return res.status(429).json({ error: "Gemini free-tier limit reached. Wait a minute and try again." });
    }
    res.status(err.status && err.status < 500 ? err.status : 500)
      .json({ error: err.status && err.status < 500 ? err.message : "Upload failed" });
  }
});

// Turn multer's "file too large" error into a clear message
app.use((err, req, res, next) => {
  if (err.code === "LIMIT_FILE_SIZE") return res.status(400).json({ error: "File is larger than 10 MB" });
  next(err);
});

// Health check for the hosting platform
app.get("/health", (req, res) => res.json({ ok: true }));

// In production, serve the built React app from frontend/dist
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(__dirname, "..", "frontend", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/(ask|upload|health)).*/, (req, res) =>
    res.sendFile(path.join(dist, "index.html"))
  );
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));