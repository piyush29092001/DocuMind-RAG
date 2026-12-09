# DocuMind: RAG Document Q&A Assistant

Upload documents (PDF, Word, TXT, Markdown) and ask questions about them in a chat UI. Answers come only from your documents, with the source file shown. If the answer isn't in the documents, the app says "I don't know".

## How it works
1. **Upload:** a document is split into overlapping chunks, and each chunk is converted to an embedding with the Gemini API.
2. **Ask:** the question is embedded, and the top 3 most similar chunks are found with cosine similarity.
3. **Answer:** the chunks and the question go to Gemini with a prompt that restricts it to that context.

## Tech stack
Node.js, Express, React (Vite), Gemini API (embeddings and answers), Multer, unpdf, mammoth, Jest

## Run locally
1. Get a free Gemini API key at https://aistudio.google.com/apikey

2. Backend:
```bash
cd backend
npm install
echo "GEMINI_API_KEY=your_key_here" > .env
node server.js
```

3. Frontend (in a second terminal):
```bash
cd frontend
npm install
npm run dev
```

4. Open http://localhost:5173 (Vite forwards API calls to the backend on port 3000), upload `backend/policy.txt` and `backend/about.txt`, and ask questions.

## Deploy (Render, free)
The Express server also serves the built React app, so it deploys as one web service.
1. Push this repo to GitHub.
2. On https://render.com choose **New > Blueprint** and pick this repo (it reads `render.yaml`).
3. Enter your `GEMINI_API_KEY` when asked, then deploy.

Or by hand: build command `npm run build`, start command `npm start`, env var `GEMINI_API_KEY`.

## API
- `POST /upload`: upload a `.pdf`, `.docx`, `.txt` or `.md` file up to 10 MB (form field `file`)
- `POST /ask`: body `{ "question": "..." }`, returns `{ answer, sources }`

## Tests
```bash
cd backend
npm test
```

## Limitations
Documents are stored in memory and reset when the server restarts. Scanned (image-only) PDFs have no text layer and are not supported. A vector database would be the next improvement.