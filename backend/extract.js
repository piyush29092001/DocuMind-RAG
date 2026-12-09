import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";

// File types the app can read
export const SUPPORTED = [".txt", ".md", ".pdf", ".docx"];

// Turn an uploaded file (name + bytes) into plain text
export async function fileToText(name, buffer) {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  if (ext === ".docx") {
    const { value } = await mammoth.extractRawText({ buffer });
    return value;
  }
  if (ext === ".txt" || ext === ".md") return buffer.toString("utf-8");
  const err = new Error(`Unsupported file type. Use ${SUPPORTED.join(", ")}`);
  err.status = 400;
  throw err;
}
