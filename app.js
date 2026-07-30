/**
 * Ephemeral UI state. File objects never leave this page unless a user explicitly
 * downloads an output; refreshing the browser clears the entire workspace.
 */
const state = {
  files: [],
  tool: 'merge',
  isWorking: false,
};

const toolDetails = {
  merge: {
    label: 'Merge PDFs',
    description: 'Arrange your files in the order you want, then create one clean PDF.',
    button: 'Merge and download',
  },
  split: {
    label: 'Split PDF',
    description: 'Choose pages to pull into a focused new document.',
    button: 'Create extracted PDF',
  },
  compress: {
    label: 'Compress PDF',
    description: 'Create a clean, browser-optimised copy of your PDF.',
    button: 'Optimise and download',
  },
  convert: {
    label: 'Convert PDF',
    description: 'Turn every PDF page into a high-quality image on your device.',
    button: 'Convert and download',
  },
  watermark: {
    label: 'Watermark PDF',
    description: 'Add a clear text mark to every page before you send it on.',
    button: 'Watermark and download',
  },
  protect: {
    label: 'Protect PDF',
    description: 'Lock a PDF with a password using AES-256 encryption on your device.',
    button: 'Protect and download',
  },
  ask: {
    label: 'Ask your PDF',
    description: 'Ask a focused question and get an answer grounded in the document text.',
    button: 'Ask AI',
  },
  summarize: {
    label: 'Summarise PDF',
    description: 'Turn a long document into a clear, useful overview.',
    button: 'Create AI summary',
  },
  extract: {
    label: 'Extract key data',
    description: 'Identify details such as dates, amounts, contacts, and next actions.',
    button: 'Extract with AI',
  },
};

// Tool capability groups drive validation and decide which processing engine to load.
const browserTools = new Set(['merge', 'split', 'compress', 'convert', 'watermark', 'protect']);
const pdfLibTools = new Set(['merge', 'split', 'compress', 'watermark']);
const aiTools = new Set(['ask', 'summarize', 'extract']);
const activeTools = new Set([...browserTools, ...aiTools]);
// Lazy singletons prevent re-downloading or re-initialising expensive browser engines.
let pdfJsPromise;
let qpdfRunnerPromise;
let localAiPromise;
const fileInput = document.querySelector('#file-input');
const dropZone = document.querySelector('#drop-zone');
const browseButton = document.querySelector('#browse-button');
const workbench = document.querySelector('#workbench');
const fileList = document.querySelector('#file-list');
const taskSelect = document.querySelector('#task-select');
const taskDescription = document.querySelector('#task-description');
const workbenchTitle = document.querySelector('#workbench-title');
const toolOptions = document.querySelector('#tool-options');
const processButton = document.querySelector('#process-button');
const processStatus = document.querySelector('#process-status');
const aiResult = document.querySelector('#ai-result');
const toast = document.querySelector('#toast');
let toastTimer;

document.querySelector('#year').textContent = new Date().getFullYear();

function fileSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function nameWithoutExtension(fileName) {
  return fileName.replace(/\.pdf$/i, '') || 'document';
}

function escapeHtml(value) {
  return value.replace(/[&<>'"]/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  }[char]));
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3600);
}

function setStatus(message = '') {
  processStatus.textContent = message;
}

function setAiResult(message = '') {
  aiResult.textContent = message;
  aiResult.classList.toggle('hidden', !message);
}

function renderFiles() {
  if (!state.files.length) {
    fileList.innerHTML = '<div class="empty-files">No files selected yet. Add a PDF to begin.</div>';
    return;
  }

  fileList.innerHTML = state.files.map((file, index) => {
    const ordering = state.tool === 'merge' ? `
      <button class="move-file" data-move-file="up" data-file-index="${index}" ${index === 0 ? 'disabled' : ''} aria-label="Move ${escapeHtml(file.name)} up">↑</button>
      <button class="move-file" data-move-file="down" data-file-index="${index}" ${index === state.files.length - 1 ? 'disabled' : ''} aria-label="Move ${escapeHtml(file.name)} down">↓</button>` : '';
    return `
      <div class="file-row">
        <div class="file-stamp">PDF</div>
        <div class="file-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</div>
        <div class="file-meta">${fileSize(file.size)}</div>
        <div class="file-actions">
          ${ordering}
          <button class="remove-file" data-remove-file="${index}" aria-label="Remove ${escapeHtml(file.name)}">×</button>
        </div>
      </div>`;
  }).join('');
}

function renderToolOptions() {
  const unavailable = !activeTools.has(state.tool);
  const options = {
    merge: '<p class="tool-help">Use the arrows beside each file to set the final page order.</p>',
    split: `
      <label for="page-selection">Pages for the new PDF</label>
      <input id="page-selection" value="1-3" inputmode="text" placeholder="Example: 1-3, 5, 8-10" />
      <p class="tool-help">Use commas and page ranges. The original file is never changed.</p>`,
    compress: `
      <label for="compression-level">Compression level</label>
      <select id="compression-level">
        <option value="balanced">Balanced — clear reading quality</option>
        <option value="strong">Strong — smallest file size</option>
      </select>
      <p class="tool-help">Rebuilds pages as compressed images. This reduces file size but removes selectable text, links, and editable form fields.</p>`,
    convert: `
      <label for="image-format">Image format</label>
      <select id="image-format">
        <option value="image/png">PNG — crispest output</option>
        <option value="image/jpeg">JPG — smaller files</option>
      </select>
      <label for="image-scale">Image quality</label>
      <select id="image-scale">
        <option value="1.5">Standard — 108 DPI</option>
        <option value="2">High — 144 DPI</option>
      </select>
      <p class="tool-help">Each page downloads as a separate image. Up to 20 pages at a time.</p>`,
    watermark: `
      <label for="watermark-text">Watermark text</label>
      <input id="watermark-text" value="CONFIDENTIAL" maxlength="70" placeholder="CONFIDENTIAL" />
      <p class="tool-help">Applied diagonally to every page. Basic Latin characters are supported.</p>`,
    protect: `
      <label for="pdf-password">Password</label>
      <input id="pdf-password" type="password" minlength="8" autocomplete="new-password" placeholder="At least 8 characters" />
      <label for="pdf-password-confirm">Confirm password</label>
      <input id="pdf-password-confirm" type="password" minlength="8" autocomplete="new-password" placeholder="Repeat the password" />
      <p class="tool-help">Your password stays in this browser session and is never saved.</p>`,
    ask: `
      <label for="ai-question">Your question</label>
      <input id="ai-question" type="text" maxlength="500" placeholder="What are the key payment terms?" />
      <p class="tool-help">AI runs on your device. First use prepares the AI engine; your PDF text is never uploaded or saved.</p>`,
    summarize: '<p class="tool-help">AI runs on your device. First use prepares the AI engine; your PDF text is never uploaded or saved.</p>',
    extract: '<p class="tool-help">AI runs on your device. First use prepares the AI engine; your PDF text is never uploaded or saved.</p>',
  };

  toolOptions.innerHTML = unavailable
    ? '<p class="tool-later">This tool needs its dedicated processing engine. It is planned next and is not sent anywhere from this page.</p>'
    : options[state.tool];

  processButton.disabled = unavailable || state.isWorking;
  processButton.innerHTML = unavailable
    ? 'Tool unavailable'
    : `${toolDetails[state.tool].button} <span>→</span>`;
}

/** Switches task type while preserving in-memory files and resetting task-specific UI. */
function setTool(tool) {
  state.tool = tool;
  const detail = toolDetails[tool];
  taskSelect.value = tool;
  taskDescription.textContent = detail.description;
  workbenchTitle.textContent = detail.label;
  workbench.classList.remove('hidden');
  setStatus('');
  setAiResult('');
  renderToolOptions();
  renderFiles();
}

/** Validates a dropped or selected FileList before adding PDF files to the active task. */
function addFiles(files) {
  const incoming = Array.from(files);
  const invalid = incoming.filter(file => file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'));
  const tooLarge = incoming.filter(file => file.size > 100 * 1024 * 1024);
  const accepted = incoming.filter(file => !invalid.includes(file) && !tooLarge.includes(file));

  if (accepted.length) {
    state.files.push(...accepted);
    setTool(state.tool);
    workbench.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  if (invalid.length) showToast('Please choose PDF files only.');
  if (tooLarge.length) showToast('Each PDF must be under 100 MB.');
}

function ensurePdfLibrary() {
  if (!window.PDFLib) {
    throw new Error('The local PDF engine could not load. Check your connection and try again.');
  }
}

async function loadPdf(file) {
  return window.PDFLib.PDFDocument.load(await file.arrayBuffer());
}

function downloadPdf(bytes, filename) {
  downloadBlob(new Blob([bytes], { type: 'application/pdf' }), filename);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Loads PDF.js only for features that need rendering or text extraction.
 * PDF bytes are provided directly from the File object, never from an upload URL.
 */
function getPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import('https://cdn.jsdelivr.net/npm/pdfjs-dist@5.7.284/build/pdf.min.mjs')
      .then(pdfJs => {
        pdfJs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@5.7.284/build/pdf.worker.min.mjs';
        return pdfJs;
      })
      .catch(() => {
        pdfJsPromise = undefined;
        throw new Error('The image conversion engine could not load. Check your connection and try again.');
      });
  }
  return pdfJsPromise;
}

/**
 * Creates one QPDF Web Worker for AES encryption. The app must be served from
 * localhost so the worker and its WASM assets can be loaded from node_modules.
 */
function getQpdfRunner() {
  if (!qpdfRunnerPromise) {
    qpdfRunnerPromise = import('./node_modules/qpdf-run/src/index.js')
      .then(({ createQpdfRunner }) => createQpdfRunner({
        workerUrl: new URL('./node_modules/qpdf-run/src/worker.js', window.location.href).href,
        qpdfJsUrl: new URL('./node_modules/qpdf-run/vendor/qpdf/lib/qpdf.js', window.location.href).href,
        wasmUrl: new URL('./node_modules/qpdf-run/vendor/qpdf/lib/qpdf.wasm', window.location.href).href,
        timeoutMs: 60000,
      }))
      .catch(() => {
        qpdfRunnerPromise = undefined;
        throw new Error('The password-protection engine could not load. Start ALL PDFs AI with npm start and try again.');
      });
  }
  return qpdfRunnerPromise;
}

/**
 * Extracts selectable text page-by-page and preserves the originating page number.
 * The 120,000-character and 60-page limits protect browser memory and model context.
 */
async function extractPdfText(file) {
  const pdfJs = await getPdfJs();
  const documentProxy = await pdfJs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pageCount = documentProxy.numPages;
  if (pageCount > 60) {
    await documentProxy.destroy();
    throw new Error('AI analysis supports up to 60 pages at a time. Split a longer PDF first.');
  }

  try {
    const pages = [];
    let textLength = 0;
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      setStatus(`Reading page ${pageNumber} of ${pageCount} locally…`);
      const page = await documentProxy.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items.map(item => item.str || '').join(' ').replace(/\s+/g, ' ').trim();
      const remainingLength = Math.max(0, 120000 - textLength);
      if (remainingLength > 0 && pageText) {
        const limitedText = pageText.slice(0, remainingLength);
        pages.push({ pageNumber, text: limitedText });
        textLength += limitedText.length;
      }
      page.cleanup();
    }
    const text = pages.map(page => page.text).join('\n\n').trim();
    if (!text) throw new Error('No selectable text was found. OCR for scanned PDFs is the next processing engine.');
    return { text, pages, truncated: textLength >= 120000 };
  } finally {
    await documentProxy.destroy();
  }
}

function splitSentences(text) {
  return (text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [])
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.length > 30);
}

function queryTerms(value) {
  const stopWords = new Set(['about', 'after', 'before', 'could', 'does', 'from', 'have', 'into', 'more', 'that', 'the', 'their', 'there', 'these', 'this', 'what', 'when', 'where', 'which', 'with', 'would', 'your']);
  return [...new Set((value.toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter(term => !stopWords.has(term)))];
}

/** Splits page text into bounded chunks so retrieval can point the model at relevant evidence. */
function documentChunks(pages, chunkLimit = 550) {
  return pages.flatMap(page => {
    const sentences = splitSentences(page.text);
    if (!sentences.length) return [{ pageNumber: page.pageNumber, text: page.text.slice(0, chunkLimit) }];
    const chunks = [];
    let chunk = '';
    for (const sentence of sentences) {
      if (chunk && `${chunk} ${sentence}`.length > chunkLimit) {
        chunks.push({ pageNumber: page.pageNumber, text: chunk });
        chunk = sentence;
      } else {
        chunk = `${chunk} ${sentence}`.trim();
      }
    }
    if (chunk) chunks.push({ pageNumber: page.pageNumber, text: chunk });
    return chunks;
  });
}

/**
 * Uses deterministic lexical retrieval before generation. Keeping the model prompt
 * small and page-labelled improves relevance and lets the UI disclose reviewed pages.
 */
function selectRelevantContext(pages, query, characterLimit = 1800) {
  const chunks = documentChunks(pages);
  const terms = queryTerms(query);
  const quotedQuery = query.toLowerCase().trim();
  const ranked = chunks.map((chunk, index) => {
    const lower = chunk.text.toLowerCase();
    const termScore = terms.reduce((score, term) => {
      const matches = lower.match(new RegExp(`\\b${term.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}\\b`, 'g')) || [];
      return score + matches.length * 4;
    }, 0);
    const phraseScore = quotedQuery.length > 8 && lower.includes(quotedQuery) ? 12 : 0;
    const factScore = (lower.match(/(?:\d{1,2}[\/-]){2}\d{2,4}|\$|₹|€|£|\b(?:shall|must|due|deadline|payment|invoice|agreement)\b/gi) || []).length;
    const positionScore = index < 2 ? 0.4 : 0;
    return { ...chunk, index, score: termScore + phraseScore + factScore + positionScore };
  });
  const selected = ranked
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, Math.min(8, ranked.length))
    .sort((a, b) => a.index - b.index);
  let text = '';
  const sourcePages = new Set();
  for (const chunk of selected) {
    const labelledChunk = `[Page ${chunk.pageNumber}] ${chunk.text}`;
    if (`${text}\n${labelledChunk}`.length > characterLimit) continue;
    text += `${text ? '\n' : ''}${labelledChunk}`;
    sourcePages.add(chunk.pageNumber);
  }
  return {
    text: text || `[Page ${pages[0].pageNumber}] ${pages[0].text.slice(0, characterLimit)}`,
    sourcePages: sourcePages.size ? [...sourcePages] : [pages[0].pageNumber],
  };
}

/**
 * Loads the instruction-tuned browser model on first use. Browser cache is disabled
 * so model and document work remain tied to the current page session.
 */
function getLocalAiGenerator() {
  if (!localAiPromise) {
    localAiPromise = import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.2.0')
      .then(async ({ env, pipeline }) => {
        env.useBrowserCache = false;
        return pipeline('text2text-generation', 'Xenova/LaMini-Flan-T5-248M', {
          progress_callback: progress => {
            if (progress.status === 'progress' && Number.isFinite(progress.progress)) {
              setStatus(`Preparing the AI engine: ${Math.round(progress.progress)}%…`);
            } else if (progress.status === 'initiate') {
              setStatus('Preparing the AI engine…');
            }
          },
        });
      })
      .catch(() => {
        localAiPromise = undefined;
        throw new Error('The AI engine could not load. Check your connection and try again.');
      });
  }
  return localAiPromise;
}

/** Builds constrained prompts that require answers to be grounded in retrieved excerpts. */
function buildAiPrompt(mode, context, question) {
  if (mode === 'ask') {
    return `Answer using only the numbered document excerpts. If the answer is absent, say "Not found in this document." Do not make assumptions. Give a concise answer.\n\nQuestion: ${question}\n\nExcerpts:\n${context.text}`;
  }
  if (mode === 'summarize') {
    return `Write four concise bullet points from these numbered document excerpts. Include purpose, key facts, deadlines, and actions only when they appear. Do not add facts.\n\nExcerpts:\n${context.text}`;
  }
  return `Extract only the dates, amounts, contacts, obligations, and next actions that appear in these numbered document excerpts. Use concise bullet points. Do not invent information.\n\nExcerpts:\n${context.text}`;
}

/** Runs the complete private AI path: extract -> retrieve -> generate -> show sources. */
async function runAiTool() {
  if (state.files.length !== 1) throw new Error('Choose one PDF for AI analysis at a time.');
  const question = state.tool === 'ask' ? document.querySelector('#ai-question').value.trim() : '';
  if (state.tool === 'ask' && !question) throw new Error('Ask a question about the PDF first.');

  const extracted = await extractPdfText(state.files[0]);
  const retrievalQuery = state.tool === 'ask'
    ? question
    : state.tool === 'extract'
      ? 'date amount payment invoice deadline contact obligation action'
      : 'summary purpose deadline action key fact';
  const context = selectRelevantContext(extracted.pages, retrievalQuery);
  setStatus('Loading the AI engine locally…');
  const generator = await getLocalAiGenerator();
  setStatus('Analysing this document on your device…');
  const output = await generator(buildAiPrompt(state.tool, context, question), {
    max_new_tokens: 220,
    do_sample: false,
  });
  const result = output?.[0]?.generated_text?.trim();
  if (!result) throw new Error('The local AI model returned an empty response.');
  const sourceNote = context.sourcePages.length ? `\n\nReviewed pages: ${context.sourcePages.join(', ')}` : '';
  setAiResult(`${result}${sourceNote}`);
  return `${toolDetails[state.tool].label} is ready.${extracted.truncated ? ' The first 120,000 characters were analysed.' : ''}`;
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('This page could not be converted to an image.'));
    }, type, type === 'image/jpeg' ? (quality ?? 0.92) : undefined);
  });
}

function parsePageSelection(value, pageCount) {
  const selection = value.trim();
  if (!selection) throw new Error('Enter at least one page or page range.');
  const pageIndexes = [];
  const used = new Set();

  for (const part of selection.split(',')) {
    const token = part.trim();
    if (!token) throw new Error('Remove the empty item from your page selection.');
    const range = token.match(/^(\d+)\s*-\s*(\d+)$/);
    const single = token.match(/^\d+$/);
    let start;
    let end;
    if (range) {
      start = Number(range[1]);
      end = Number(range[2]);
    } else if (single) {
      start = Number(token);
      end = start;
    } else {
      throw new Error('Use page numbers like 1-3, 5, 8-10.');
    }

    if (start < 1 || end < start || end > pageCount) {
      throw new Error(`Choose pages between 1 and ${pageCount}.`);
    }
    for (let page = start; page <= end; page += 1) {
      if (!used.has(page)) {
        used.add(page);
        pageIndexes.push(page - 1);
      }
    }
  }
  return pageIndexes;
}

async function mergePdfs() {
  if (state.files.length < 2) throw new Error('Add at least two PDFs to merge them.');
  const output = await window.PDFLib.PDFDocument.create();
  for (const file of state.files) {
    const source = await loadPdf(file);
    const copiedPages = await output.copyPages(source, source.getPageIndices());
    copiedPages.forEach(page => output.addPage(page));
  }
  downloadPdf(await output.save({ useObjectStreams: true }), 'all-pdfs-ai-merged.pdf');
  return `${state.files.length} PDFs merged and downloaded.`;
}

async function splitPdf() {
  if (state.files.length !== 1) throw new Error('Choose one PDF to extract pages from.');
  const source = await loadPdf(state.files[0]);
  const selected = parsePageSelection(document.querySelector('#page-selection').value, source.getPageCount());
  const output = await window.PDFLib.PDFDocument.create();
  const pages = await output.copyPages(source, selected);
  pages.forEach(page => output.addPage(page));
  downloadPdf(await output.save({ useObjectStreams: true }), `${nameWithoutExtension(state.files[0].name)}-pages.pdf`);
  return `${selected.length} page${selected.length === 1 ? '' : 's'} extracted and downloaded.`;
}

/**
 * Attempts balanced compression first, with an automatic stronger retry only when
 * the first output is not smaller. Outputs that are larger than the source are never downloaded.
 */
async function compressPdf() {
  if (state.files.length !== 1) throw new Error('Choose one PDF to optimise at a time.');
  const selectedLevel = document.querySelector('#compression-level').value;
  const profiles = {
    balanced: { label: 'balanced', scale: 1.35, quality: 0.72 },
    strong: { label: 'strong', scale: 0.96, quality: 0.5 },
  };
  let output = await createCompressedPdf(state.files[0], profiles[selectedLevel]);
  if (selectedLevel === 'balanced' && output.length >= state.files[0].size) {
    setStatus('Balanced compression was not smaller. Trying strong compression locally…');
    output = await createCompressedPdf(state.files[0], profiles.strong);
  }
  if (output.length >= state.files[0].size) {
    throw new Error('This PDF is already compact. Even the strongest browser compression would make it larger, so no file was downloaded.');
  }
  const saved = Math.round((1 - output.length / state.files[0].size) * 100);
  downloadPdf(output, `${nameWithoutExtension(state.files[0].name)}-compressed.pdf`);
  return `Compressed by ${saved}% and downloaded.`;
}

/**
 * Rasterises every page then embeds a JPEG into a new PDF. This creates reliable
 * image compression but intentionally cannot preserve selectable text, links, or forms.
 */
async function createCompressedPdf(file, profile) {
  const pdfJs = await getPdfJs();
  const sourceBytes = new Uint8Array(await file.arrayBuffer());
  const source = await pdfJs.getDocument({ data: sourceBytes }).promise;
  const pageCount = source.numPages;
  if (pageCount > 60) {
    await source.destroy();
    throw new Error('Compress up to 60 pages at a time to keep this browser session responsive.');
  }

  const output = await window.PDFLib.PDFDocument.create();
  try {
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      setStatus(`Compressing page ${pageNumber} of ${pageCount} at ${profile.label} quality…`);
      const sourcePage = await source.getPage(pageNumber);
      const outputViewport = sourcePage.getViewport({ scale: 1 });
      const renderViewport = sourcePage.getViewport({ scale: profile.scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(renderViewport.width);
      canvas.height = Math.ceil(renderViewport.height);
      const context = canvas.getContext('2d', { alpha: false });
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await sourcePage.render({ canvas, viewport: renderViewport }).promise;
      const image = await canvasToBlob(canvas, 'image/jpeg', profile.quality);
      const embeddedImage = await output.embedJpg(await image.arrayBuffer());
      const outputPage = output.addPage([outputViewport.width, outputViewport.height]);
      outputPage.drawImage(embeddedImage, {
        x: 0,
        y: 0,
        width: outputViewport.width,
        height: outputViewport.height,
      });
      sourcePage.cleanup();
    }
    return await output.save({ useObjectStreams: true });
  } finally {
    await source.destroy();
  }
}

async function convertPdf() {
  if (state.files.length !== 1) throw new Error('Choose one PDF to convert at a time.');
  const pdfJs = await getPdfJs();
  const outputType = document.querySelector('#image-format').value;
  const scale = Number(document.querySelector('#image-scale').value);
  const source = new Uint8Array(await state.files[0].arrayBuffer());
  const documentProxy = await pdfJs.getDocument({ data: source }).promise;
  const pageCount = documentProxy.numPages;
  if (pageCount > 20) {
    await documentProxy.destroy();
    throw new Error('Convert up to 20 pages at a time to keep this browser session responsive.');
  }

  try {
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      setStatus(`Rendering page ${pageNumber} of ${pageCount} locally…`);
      const page = await documentProxy.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d', { alpha: false });
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, viewport }).promise;
      const extension = outputType === 'image/png' ? 'png' : 'jpg';
      const image = await canvasToBlob(canvas, outputType);
      downloadBlob(image, `${nameWithoutExtension(state.files[0].name)}-page-${pageNumber}.${extension}`);
      page.cleanup();
    }
  } finally {
    await documentProxy.destroy();
  }
  return `${pageCount} page${pageCount === 1 ? '' : 's'} converted and downloaded.`;
}

async function watermarkPdf() {
  if (state.files.length !== 1) throw new Error('Choose one PDF to watermark at a time.');
  const watermark = document.querySelector('#watermark-text').value.trim();
  if (!watermark) throw new Error('Add text for your watermark.');
  if (/[^\x20-\x7E]/.test(watermark)) throw new Error('Use basic Latin characters in the watermark for now.');

  const source = await loadPdf(state.files[0]);
  const font = await source.embedFont(window.PDFLib.StandardFonts.HelveticaBold);
  source.getPages().forEach(page => {
    const { width, height } = page.getSize();
    const fontSize = Math.max(24, Math.min(62, Math.min(width, height) * 0.105));
    const textWidth = font.widthOfTextAtSize(watermark, fontSize);
    page.drawText(watermark, {
      x: (width - textWidth) / 2,
      y: height / 2,
      size: fontSize,
      font,
      color: window.PDFLib.rgb(0.88, 0.2, 0.14),
      opacity: 0.26,
      rotate: window.PDFLib.degrees(-35),
    });
  });
  downloadPdf(await source.save({ useObjectStreams: true }), `${nameWithoutExtension(state.files[0].name)}-watermarked.pdf`);
  return 'Watermarked PDF downloaded.';
}

/** Encrypts one PDF locally with QPDF's AES-256 command-line-compatible arguments. */
async function protectPdf() {
  if (state.files.length !== 1) throw new Error('Choose one PDF to protect at a time.');
  const password = document.querySelector('#pdf-password').value;
  const confirmation = document.querySelector('#pdf-password-confirm').value;
  if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
  if (password !== confirmation) throw new Error('Your password confirmation does not match.');

  setStatus('Loading the local encryption engine…');
  const qpdf = await getQpdfRunner();
  setStatus('Applying AES-256 encryption in this browser…');
  const protectedPdf = await qpdf.runOne({
    input: new Uint8Array(await state.files[0].arrayBuffer()),
    inputName: 'input.pdf',
    outputName: 'protected.pdf',
    args: ['--encrypt', password, password, '256', '--', 'input.pdf', 'protected.pdf'],
  });
  downloadPdf(protectedPdf, `${nameWithoutExtension(state.files[0].name)}-protected.pdf`);
  return 'AES-256 protected PDF downloaded.';
}

/** Dispatches the selected task to its engine and verifies PDF-Lib only when needed. */
async function processCurrentTool() {
  if (pdfLibTools.has(state.tool)) ensurePdfLibrary();
  const actions = {
    merge: mergePdfs,
    split: splitPdf,
    compress: compressPdf,
    convert: convertPdf,
    watermark: watermarkPdf,
    protect: protectPdf,
    ask: runAiTool,
    summarize: runAiTool,
    extract: runAiTool,
  };
  return actions[state.tool]();
}

function setWorking(isWorking) {
  state.isWorking = isWorking;
  processButton.disabled = isWorking || !activeTools.has(state.tool);
  processButton.innerHTML = isWorking
    ? 'Working locally…'
    : `${toolDetails[state.tool].button} <span>→</span>`;
}

browseButton.addEventListener('click', event => {
  event.stopPropagation();
  fileInput.click();
});
dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    fileInput.click();
  }
});
fileInput.addEventListener('change', event => {
  addFiles(event.target.files);
  fileInput.value = '';
});

['dragenter', 'dragover'].forEach(eventName => dropZone.addEventListener(eventName, event => {
  event.preventDefault();
  dropZone.classList.add('is-dragging');
}));
['dragleave', 'drop'].forEach(eventName => dropZone.addEventListener(eventName, event => {
  event.preventDefault();
  dropZone.classList.remove('is-dragging');
}));
dropZone.addEventListener('drop', event => addFiles(event.dataTransfer.files));

document.querySelectorAll('[data-tool]').forEach(button => button.addEventListener('click', () => {
  setTool(button.dataset.tool);
  workbench.scrollIntoView({ behavior: 'smooth', block: 'center' });
}));
document.querySelector('[data-scroll-to]').addEventListener('click', () => {
  document.querySelector('#upload-zone').scrollIntoView({ behavior: 'smooth', block: 'center' });
});
taskSelect.addEventListener('change', event => setTool(event.target.value));

fileList.addEventListener('click', event => {
  const removeButton = event.target.closest('[data-remove-file]');
  const moveButton = event.target.closest('[data-move-file]');
  if (removeButton) {
    state.files.splice(Number(removeButton.dataset.removeFile), 1);
    renderFiles();
    return;
  }
  if (moveButton) {
    const index = Number(moveButton.dataset.fileIndex);
    const target = moveButton.dataset.moveFile === 'up' ? index - 1 : index + 1;
    [state.files[index], state.files[target]] = [state.files[target], state.files[index]];
    renderFiles();
  }
});

processButton.addEventListener('click', async () => {
  if (!state.files.length) {
    document.querySelector('#upload-zone').scrollIntoView({ behavior: 'smooth', block: 'center' });
    showToast('Add at least one PDF to continue.');
    return;
  }
  setWorking(true);
  setStatus('Processing in this browser. Your file is not uploaded.');
  try {
    const result = await processCurrentTool();
    setStatus(result);
    showToast(result);
  } catch (error) {
    const message = error?.message || 'We could not process that PDF.';
    setStatus(message);
    showToast(message);
  } finally {
    setWorking(false);
  }
});
