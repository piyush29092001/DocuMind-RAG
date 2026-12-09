import { useEffect, useRef, useState } from "react";
import "./App.css";

// Same origin in production; Vite proxies to :3000 in dev.
// Set VITE_API_URL to point at a backend hosted elsewhere.
const API = import.meta.env.VITE_API_URL || "";

// File types the backend can read
const TYPES = [".txt", ".md", ".pdf", ".docx"];
const ext = (name) => name.slice(name.lastIndexOf(".")).toLowerCase();

const SUGGESTIONS = [
  "Summarize the documents",
  "What is the refund policy?",
  "When is support available?",
];

export default function App() {
  const [messages, setMessages] = useState([]); // chat history
  const [docs, setDocs] = useState([]);         // uploaded files: { name, chunks }
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  // Sidebar: open/closed and width, remembered across visits
  const isMobile = () => window.matchMedia("(max-width: 760px)").matches;
  const [sideOpen, setSideOpen] = useState(() =>
    isMobile() ? false : localStorage.getItem("sideOpen") !== "0"
  );
  const [sideWidth, setSideWidth] = useState(() => Number(localStorage.getItem("sideWidth")) || 300);
  const [resizing, setResizing] = useState(false);
  const fileRef = useRef(null);
  const endRef = useRef(null);
  const boxRef = useRef(null);

  // Keep the newest message in view
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Grow the question box with its content
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, [input]);

  async function uploadFiles(fileList) {
    const all = [...fileList];
    const files = all.filter((f) => TYPES.includes(ext(f.name)));
    const skipped = all.length - files.length;
    setError(skipped ? `Skipped ${skipped} file(s). Supported: PDF, Word (.docx), TXT, MD.` : "");
    if (!files.length) return;
    setUploading(true);
    for (const file of files) {
      const form = new FormData();
      form.append("file", file); // must match upload.single("file")
      try {
        const res = await fetch(`${API}/upload`, { method: "POST", body: form });
        const data = await res.json();
        if (!res.ok || data.error) throw new Error(data.error || "Upload failed");
        setDocs((d) => [...d.filter((x) => x.name !== data.source), { name: data.source, chunks: data.chunks, type: ext(data.source).slice(1).toUpperCase() }]);
      } catch (err) {
        setError(`${file.name}: ${err.message || "upload failed"}`);
      }
    }
    setUploading(false);
  }

  async function send(text = input) {
    const question = text.trim();
    if (!question || loading) return;
    setMessages((m) => [...m, { role: "user", text: question }]);
    setInput("");
    setLoading(true);
    try {
      const res = await fetch(`${API}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const data = await res.json();
      const unknown = data.answer?.startsWith("I don't know");
      setMessages((m) => [
        ...m,
        {
          role: "bot",
          text: data.answer || data.error || "No answer.",
          sources: unknown ? [] : data.sources,
          error: !data.answer,
        },
      ]);
    } catch {
      setMessages((m) => [...m, { role: "bot", text: "Could not reach the server.", error: true }]);
    }
    setLoading(false);
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    uploadFiles(e.dataTransfer.files);
  }

  useEffect(() => {
    if (!isMobile()) localStorage.setItem("sideOpen", sideOpen ? "1" : "0");
  }, [sideOpen]);
  useEffect(() => localStorage.setItem("sideWidth", String(sideWidth)), [sideWidth]);

  // Drag the sidebar edge to resize it (220px to 520px)
  function startResize(e) {
    e.preventDefault();
    setResizing(true);
    const move = (ev) => setSideWidth(Math.min(520, Math.max(220, ev.clientX)));
    const stop = () => {
      setResizing(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  }

  const hasDocs = docs.length > 0;

  return (
    <div
      className={`app ${sideOpen ? "side-open" : "side-closed"} ${resizing ? "resizing" : ""}`}
      style={{ "--side-w": `${sideWidth}px` }}
    >
      {/* Dark backdrop behind the sidebar on phones; tap to close */}
      <div className="backdrop" onClick={() => setSideOpen(false)} />
      <aside className="sidebar" aria-hidden={!sideOpen}>
        <button className="icon-btn side-close" onClick={() => setSideOpen(false)} aria-label="Hide sidebar" title="Hide sidebar">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M16 10l-2 2 2 2" />
          </svg>
        </button>
        <div className="brand">
          <div className="logo">D</div>
          <div>
            <h1>DocuMind</h1>
            <span>Ask your documents</span>
          </div>
        </div>

        <div
          className={`dropzone ${dragging ? "drag" : ""} ${uploading ? "busy" : ""}`}
          onClick={() => !uploading && fileRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === "Enter" && fileRef.current?.click()}
        >
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 16V4M6 10l6-6 6 6" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
          </svg>
          <strong>{uploading ? "Processing… big files can take a minute" : "Upload documents"}</strong>
          <small>PDF, Word, TXT or MD · up to 10 MB</small>
          <input
            ref={fileRef}
            type="file"
            accept={TYPES.join(",")}
            multiple
            hidden
            onChange={(e) => { uploadFiles(e.target.files); e.target.value = ""; }}
          />
        </div>

        {error && <div className="alert">{error}</div>}

        <div className="doclist">
          <h3>Documents <span>{docs.length}</span></h3>
          {!hasDocs && <p className="muted">No documents yet.</p>}
          <ul>
            {docs.map((d) => (
              <li key={d.name}>
                <span className={`fileicon ${d.type.toLowerCase()}`} aria-hidden="true">{d.type}</span>
                <div>
                  <strong title={d.name}>{d.name}</strong>
                  <small>{d.chunks} chunk{d.chunks === 1 ? "" : "s"}</small>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="footnote">Answers come only from your documents. Files reset when the server restarts.</p>
      </aside>
      <div
        className="resizer"
        onPointerDown={startResize}
        onDoubleClick={() => setSideWidth(300)}
        role="separator"
        aria-orientation="vertical"
        title="Drag to resize · double-click to reset"
      />

      <main className="chat">
        <header className="chat-head">
          <div className="head-left">
            {!sideOpen && (
              <button className="icon-btn" onClick={() => setSideOpen(true)} aria-label="Show sidebar" title="Show sidebar">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16M13 10l2 2-2 2" />
                </svg>
              </button>
            )}
            <h2>Chat</h2>
            {!sideOpen && hasDocs && <span className="doc-count">{docs.length} doc{docs.length === 1 ? "" : "s"}</span>}
          </div>
          {messages.length > 0 && (
            <button className="ghost" onClick={() => setMessages([])}>Clear chat</button>
          )}
        </header>

        <div className="messages">
          {messages.length === 0 && (
            <div className="empty">
              <div className="empty-icon">💬</div>
              <h3>{hasDocs ? "Ask anything about your documents" : "Upload a document to get started"}</h3>
              <p className="muted">
                {hasDocs
                  ? "DocuMind finds the most relevant passages and answers from them, citing the source file."
                  : "Add PDFs, Word documents or text files on the left, then ask questions here."}
              </p>
              {hasDocs && (
                <div className="chips">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} className="chip" onClick={() => send(s)}>{s}</button>
                  ))}
                </div>
              )}
            </div>
          )}

          {messages.map((m, i) => (
            <div key={i} className={`row ${m.role}`}>
              {m.role === "bot" && <div className="avatar">D</div>}
              <div className={`bubble ${m.error ? "err" : ""}`}>
                <p>{m.text}</p>
                {m.sources?.length > 0 && (
                  <div className="sources">
                    {[...new Set(m.sources)].map((s) => (
                      <span key={s} className="source">📄 {s}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="row bot">
              <div className="avatar">D</div>
              <div className="bubble typing"><i /><i /><i /></div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <textarea
            ref={boxRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
            }}
            placeholder={hasDocs ? "Ask a question about your documents…" : "Upload a document first…"}
          />
          <button type="submit" className="send" disabled={!input.trim() || loading} aria-label="Send">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        </form>
      </main>
    </div>
  );
}
