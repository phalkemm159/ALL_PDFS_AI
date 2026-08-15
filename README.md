# ALL PDFs AI

A privacy-first frontend MVP for a PDF utility web app. **Every PDF task, made intelligent.** Uploaded files are held only in browser memory for the current page session; the interface deliberately has no history, cloud storage, or sharing features.

## Live Working Link ::
Click : https://all-pdfs-ai.onrender.com

## Run locally

Install the browser-local password tool, then start the included static server:

```powershell
npm.cmd install
npm.cmd start
```

Open `http://localhost:4173` in a modern browser. Opening `index.html` directly is not supported because PDF encryption runs in a local browser worker.

## Architecture

| Area | Responsibility |
| --- | --- |
| `index.html` | Semantic page structure and all task controls. |
| `styles.css` | Desktop, tablet, and mobile layout with touch-friendly task controls. |
| `app.js` | Session state, file validation, PDF processing, local AI retrieval, and downloads. |
| `server.mjs` | Small same-origin static server for the password-protection worker and WebAssembly asset. |
| `assets/all-pdfs-ai-mark.svg` | Application mark used in the header and footer. |

### Processing flow

1. The user selects a PDF, which remains in browser memory for this page session.
2. The chosen tool loads only the browser engine it requires.
3. The result is generated in memory and downloaded through a temporary Blob URL.
4. Refreshing or closing the page removes the active workspace and its results.

### Important implementation notes

- Merge, split, convert, watermark, and compression use browser-side PDF bytes only.
- Compression rasterises pages before JPEG re-encoding. It measures the output and never downloads a larger file, but intentionally removes searchable text, links, and forms.
- Password protection uses QPDF compiled to WebAssembly in a Web Worker; passwords are not stored.
- AI first extracts selectable page text, retrieves page-labelled evidence, then generates an answer from that evidence. Image-only PDFs require OCR before they can be analysed.

### Private AI tools

Ask, summarise, and extract details run through an on-device model directly in the browser. No API key is needed and PDF text is never uploaded. The AI engine is prepared on first use, so an internet connection is needed at that point; model caching is disabled to keep the workspace session-only.

## Current scope

- Responsive landing page and tool selection flow
- Drag-and-drop PDF picker with file validation (PDF only, 100 MB per file)
- Active-task workspace with files kept in memory only
- Real local PDF processing for merge, selected-page extraction, measured PDF compression, PDF-to-image conversion, text watermarks, and AES-256 password protection
- On-device AI answers, summaries, and key-data extraction

The first PDF operations run wholly in the browser with [pdf-lib](https://pdf-lib.js.org/), [PDF.js](https://mozilla.github.io/pdf.js/), [qpdf-run](https://github.com/RabbitHols/qpdf-run), and [Transformers.js](https://github.com/huggingface/transformers.js). The document itself is not uploaded to a server. Compression rebuilds PDF pages as JPEG images and reports the measured saving; this removes searchable text, links, and forms. The QPDF WebAssembly encryption runtime is served locally from the installed dependency, and the on-device AI model runs in the browser without storing document content.

## Verification

Use these checks after changing the application:

```powershell
node --check app.js
node --check server.mjs
git diff --check
```
