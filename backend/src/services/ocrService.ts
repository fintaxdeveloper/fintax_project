import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { pdfExtractor } from './pdfExtractor.js';

const execFileAsync = promisify(execFile);

export interface OcrLine {
  text: string;
  x: number;
  y: number;
  width: number;
}

export interface OcrPage {
  page: number;
  text: string;
  source: 'pdf_text' | 'tesseract' | 'winrt_ocr';
  imageWidth?: number;
  lines?: OcrLine[];
}

const STORAGE_DIR = path.resolve(process.cwd(), '../storage');
const OCR_CACHE_FILE = path.join(STORAGE_DIR, 'ocr_cache.json');
const CACHE_VERSION = 2;

interface OcrCacheEntry {
  v: string | number;
  saved_at: string;
  pages: OcrPage[];
}

let ocrCache: Record<string, OcrCacheEntry> | null = null;

function loadCache(): Record<string, OcrCacheEntry> {
  if (ocrCache) return ocrCache;
  try {
    ocrCache = fs.existsSync(OCR_CACHE_FILE)
      ? JSON.parse(fs.readFileSync(OCR_CACHE_FILE, 'utf-8'))
      : {};
  } catch {
    ocrCache = {};
  }
  return ocrCache!;
}

function saveCache(): void {
  try {
    if (!fs.existsSync(STORAGE_DIR)) fs.mkdirSync(STORAGE_DIR, { recursive: true });
    fs.writeFileSync(OCR_CACHE_FILE, JSON.stringify(ocrCache || {}, null, 2), 'utf-8');
  } catch (e: any) {
    console.warn('[OCR Service] Failed to save OCR cache:', e?.message);
  }
}

function detectExtFromBase64(b64: string): 'png' | 'jpg' {
  if (b64.startsWith('iVBORw0K')) return 'png';
  return 'jpg';
}

interface TesseractRuntimeInfo {
  binPath: string;
  version: string;
  langs: string[];
  valid: boolean;
  errorMsg?: string;
}

let tesseractInfoPromise: Promise<TesseractRuntimeInfo> | null = null;

async function ProbeTesseract(): Promise<TesseractRuntimeInfo> {
  const candidates = [
    ...(process.env.TESSERACT_PATH ? [process.env.TESSERACT_PATH.trim()] : []),
    'tesseract',
    'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
  ];

  let foundBin = '';
  let versionStr = '';
  for (const bin of candidates) {
    if (!bin) continue;
    if (bin.includes('\\') || bin.includes('/')) {
      if (!fs.existsSync(bin)) continue;
    }
    try {
      const { stdout, stderr } = await execFileAsync(bin, ['--version'], { timeout: 5000 });
      const combined = `${stdout || ''}\n${stderr || ''}`.trim();
      const firstLine = (combined.split(/\r?\n/)[0] || '').trim();
      versionStr = firstLine.replace(/^tesseract\s+/i, '').trim() || 'unknown';
      foundBin = bin;
      break;
    } catch {
      // try next candidate
    }
  }

  if (!foundBin) {
    const errorMsg =
      '[OCR Service] ERROR: Tesseract binary not found (checked TESSERACT_PATH, PATH, and "C:\\Program Files\\Tesseract-OCR\\tesseract.exe"). Windows OCR fallback is disabled.';
    console.error(errorMsg);
    return { binPath: '', version: '', langs: [], valid: false, errorMsg };
  }

  let langs: string[] = [];
  try {
    const { stdout, stderr } = await execFileAsync(foundBin, ['--list-langs'], { timeout: 5000 });
    const lines = `${stdout || ''}\n${stderr || ''}`
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^list of available languages/i.test(l));
    langs = lines;
  } catch (e: any) {
    const errorMsg = `[OCR Service] ERROR: Failed to list Tesseract languages (${e?.message || e}).`;
    console.error(errorMsg);
    return { binPath: foundBin, version: versionStr, langs: [], valid: false, errorMsg };
  }

  const hasDeu = langs.includes('deu');
  const hasOsd = langs.includes('osd');
  if (!hasDeu || !hasOsd) {
    const missing = [!hasDeu ? 'deu' : '', !hasOsd ? 'osd' : ''].filter(Boolean).join(', ');
    const errorMsg = `[OCR Service] ERROR: Tesseract is missing required language data (${missing}). Installed langs: ${langs.join(',') || 'none'}. Windows OCR fallback is disabled.`;
    console.error(errorMsg);
    return { binPath: foundBin, version: versionStr, langs, valid: false, errorMsg };
  }

  console.log(`[OCR Service] Engine: tesseract ${versionStr}, langs: ${langs.join(',')}`);
  return { binPath: foundBin, version: versionStr, langs, valid: true };
}

function getTesseractInfo(): Promise<TesseractRuntimeInfo> {
  if (!tesseractInfoPromise) {
    tesseractInfoPromise = ProbeTesseract();
  }
  return tesseractInfoPromise;
}

// Trigger startup check & log immediately when service loads (unless OCR_ENGINE=winrt)
if ((process.env.OCR_ENGINE || '').toLowerCase() !== 'winrt') {
  getTesseractInfo().catch(() => {});
}

/** Readability score: how many common German/receipt words the OCR text contains. */
function readableWordScore(text: string): number {
  const m = (text || '')
    .toLowerCase()
    .match(/\b(?:der|die|das|und|mit|für|fur|von|zum|zur|ein|eine|eur|euro|gmbh|datum|rechnung|betrag|summe|gesamt|netto|brutto|mwst|ust|straße|strasse|str|tel|fax|kauf|vertrag|fahrzeug|käufer|verkäufer|preis|bar|kasse|beleg|nr)\b/g);
  return m ? m.length : 0;
}

/** Page OCR text that is long but contains (almost) no real words -> likely scanned upside down. */
function looksGarbled(text: string): boolean {
  const t = (text || '').trim();
  return t.length >= 60 && readableWordScore(t) < 2;
}

/**
 * Parses Tesseract TSV output (`tesseract <img> stdout -l deu+eng --psm <N> tsv`)
 * into full page text, page `imageWidth`, and spatial `OcrLine[]` (`x`, `y`, `width`).
 * Also splits words that cross the 70% right-hand amount column so spatial bank statement
 * parsers (`left` < 0.70*w vs `right` >= 0.70*w) work identically to WinRT spatial lines.
 */
function parseTesseractTsv(tsvRaw: string): { text: string; imageWidth?: number; lines: OcrLine[] } {
  const rawLines = (tsvRaw || '').split(/\r?\n/);
  let imageWidth = 0;

  interface TsvWord {
    block: number;
    par: number;
    line: number;
    left: number;
    top: number;
    width: number;
    height: number;
    text: string;
  }

  const wordsByLine = new Map<string, TsvWord[]>();
  const lineOrder: string[] = [];

  for (let i = 1; i < rawLines.length; i++) {
    const row = rawLines[i];
    if (!row) continue;
    const cols = row.split('\t');
    if (cols.length < 12) continue;
    const level = parseInt(cols[0], 10);
    if (level === 1) {
      const w = parseInt(cols[8], 10);
      if (w > 0) imageWidth = w;
      continue;
    }
    if (level !== 5) continue;
    const rawWord = cols.slice(11).join('\t').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ').trim();
    if (!rawWord) continue;

    const block = parseInt(cols[2], 10) || 0;
    const par = parseInt(cols[3], 10) || 0;
    const line = parseInt(cols[4], 10) || 0;
    const left = parseInt(cols[6], 10) || 0;
    const top = parseInt(cols[7], 10) || 0;
    const width = parseInt(cols[8], 10) || 0;
    const height = parseInt(cols[9], 10) || 0;

    const key = `${block}_${par}_${line}`;
    let list = wordsByLine.get(key);
    if (!list) {
      list = [];
      wordsByLine.set(key, list);
      lineOrder.push(key);
    }
    list.push({ block, par, line, left, top, width, height, text: rawWord });
  }

  const textLines: string[] = [];
  const ocrLines: OcrLine[] = [];
  const colSplit = imageWidth > 0 ? imageWidth * 0.70 : 1680;

  for (const key of lineOrder) {
    const words = wordsByLine.get(key);
    if (!words || words.length === 0) continue;

    const fullLineText = words.map((w) => w.text).join(' ').trim();
    if (fullLineText) {
      textLines.push(fullLineText);
    }

    // Split into spatial segments if a line crosses from left column (< 0.70*w) into right amount column (>= 0.70*w)
    let seg: TsvWord[] = [];
    const flushSeg = () => {
      if (seg.length === 0) return;
      const segText = seg.map((w) => w.text).join(' ').trim();
      if (segText) {
        const first = seg[0];
        const last = seg[seg.length - 1];
        const spanWidth = Math.max(first.width, last.left + last.width - first.left);
        ocrLines.push({
          text: segText,
          x: first.left,
          y: first.top,
          width: spanWidth,
        });
      }
      seg = [];
    };

    for (const w of words) {
      if (seg.length > 0) {
        const segStartLeft = seg[0].left;
        const crossesColSplit = segStartLeft < colSplit && w.left >= colSplit;
        if (crossesColSplit) {
          flushSeg();
        }
      }
      seg.push(w);
    }
    flushSeg();
  }

  return {
    text: textLines.join('\n').trim(),
    ...(imageWidth > 0 ? { imageWidth } : {}),
    lines: ocrLines,
  };
}

async function runSingleTesseractPage(
  binPath: string,
  imgPath: string,
  pageNum: number,
  psm: '1' | '6'
): Promise<OcrPage> {
  try {
    const { stdout } = await execFileAsync(
      binPath,
      [imgPath, 'stdout', '-l', 'deu+eng', '--psm', psm, 'tsv'],
      {
        timeout: 60000,
        maxBuffer: 15 * 1024 * 1024,
        env: { ...process.env, OMP_THREAD_LIMIT: '1' },
      }
    );
    const parsed = parseTesseractTsv(stdout || '');
    return {
      page: pageNum,
      text: parsed.text,
      source: 'tesseract',
      ...(parsed.imageWidth ? { imageWidth: parsed.imageWidth } : {}),
      lines: parsed.lines,
    };
  } catch {
    return { page: pageNum, text: '', source: 'tesseract', lines: [] };
  }
}

async function runTesseractOnImages(imgPaths: string[]): Promise<OcrPage[]> {
  const info = await getTesseractInfo();
  if (!info.valid || !info.binPath) {
    console.error(info.errorMsg || '[OCR Service] ERROR: Tesseract is not available. Returning empty OCR pages.');
    return imgPaths.map((_, idx) => ({ page: idx + 1, text: '', source: 'tesseract', lines: [] }));
  }

  // SPEED: pages are OCR'd in parallel (OMP_THREAD_LIMIT=1, max 6 concurrent workers).
  const concurrency = Math.max(1, Math.min(6, Math.floor((os.cpus()?.length || 4) / 4)));
  const pages: OcrPage[] = new Array(imgPaths.length);
  let next = 0;

  const worker = async () => {
    while (true) {
      const i = next++;
      if (i >= imgPaths.length) return;
      const pageNum = i + 1;
      // 1. Primary pass: --psm 1 (automatic page segmentation WITH orientation & script detection)
      let best = await runSingleTesseractPage(info.binPath, imgPaths[i], pageNum, '1');
      const score1 = readableWordScore(best.text);

      // 2. Fallback pass: if --psm 1 text has readableWordScore < 2, try --psm 6 once and keep the better result
      if (score1 < 2) {
        const alt = await runSingleTesseractPage(info.binPath, imgPaths[i], pageNum, '6');
        const score6 = readableWordScore(alt.text);
        if (score6 > score1 || (score6 === score1 && alt.text.length > best.text.length)) {
          best = alt;
        }
      }

      pages[i] = best;
    }
  };

  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(concurrency, imgPaths.length) }, () => worker()));
  console.log(
    `[OCR Service] Tesseract: ${imgPaths.length} page(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s (parallel x${concurrency})`
  );
  return pages;
}

async function runWinRtOcrBatch(imgPaths: string[], tag = ''): Promise<OcrPage[]> {
  if (imgPaths.length === 0) return [];
  const tmpDir = path.dirname(imgPaths[0]);
  const listPath = path.join(tmpDir, `files${tag}.json`);
  const scriptPath = path.join(tmpDir, `run_ocr${tag}.ps1`);
  fs.writeFileSync(listPath, JSON.stringify(imgPaths), 'utf-8');

  // Batch WinRT OCR script with 300-dpi upscale + grayscale contrast preprocessing + spatial line boxes
  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name.StartsWith('IAsyncOperation')
})[0]
Function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  if (-not $netTask.Wait(10000)) { throw "WinRT async task timed out" }
  $netTask.Result
}
[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null
$langs = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
$deLang = $langs | Where-Object { $_.LanguageTag -like 'de*' } | Select-Object -First 1
$engine = if ($deLang) {
  [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($deLang)
} else {
  [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}
$files = Get-Content -Raw -Encoding UTF8 '${listPath.replace(/\\/g, '\\\\')}' | ConvertFrom-Json
$out = @()
foreach ($fp in $files) {
  $text = ''
  $linesArr = @()
  $imgW = 0
  try {
    $fs = [System.IO.File]::OpenRead($fp)
    $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $imgW = [int]$decoder.PixelWidth
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $fs.Dispose()
    $text = ($result.Lines | ForEach-Object { $_.Text }) -join "\`n"
    if ($text) {
      $text = $text -replace '[\x00-\x08\x0B\x0C\x0E-\x1F]', ' '
    }
    foreach ($ln in $result.Lines) {
      $w0 = $ln.Words | Select-Object -First 1
      if ($w0) {
        $lTxt = ($ln.Text -replace '[\x00-\x08\x0B\x0C\x0E-\x1F]', ' ').Trim()
        if ($lTxt) {
          $linesArr += [PSCustomObject]@{
            text = $lTxt
            x = [int]$w0.BoundingRect.X
            y = [int]$w0.BoundingRect.Y
            width = [int]$w0.BoundingRect.Width
          }
        }
      }
    }
  } catch {
    $text = ''
  }
  $out += [PSCustomObject]@{ file = $fp; text = $text; imageWidth = $imgW; lines = $linesArr }
}
$out | ConvertTo-Json -Depth 5 -Compress
`.trim();

  fs.writeFileSync(scriptPath, psScript, 'utf-8');

  try {
    const { stdout } = await execFileAsync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-MTA', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { timeout: 300000, maxBuffer: 25 * 1024 * 1024 }
    );
    const trimmed = (stdout || '').trim();
    if (!trimmed) return imgPaths.map((_, idx) => ({ page: idx + 1, text: '', source: 'winrt_ocr' }));
    const sanitized = trimmed.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]+/g, ' ');
    const parsed = JSON.parse(sanitized);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return arr.map((item: any, idx: number) => ({
      page: idx + 1,
      text: String(item?.text || '').trim(),
      source: 'winrt_ocr' as const,
      ...(item?.imageWidth ? { imageWidth: Number(item.imageWidth) } : {}),
      ...(Array.isArray(item?.lines) ? { lines: item.lines } : {}),
    }));
  } catch (err: any) {
    console.warn('[OCR Service] WinRT batch OCR error:', err?.message);
    return imgPaths.map((_, idx) => ({ page: idx + 1, text: '', source: 'winrt_ocr' }));
  }
}

async function runWinRtOcrChunked(imgPaths: string[]): Promise<OcrPage[]> {
  const CHUNK = 6;
  const PARALLEL = 3;
  const chunks: Array<{ start: number; paths: string[] }> = [];
  for (let i = 0; i < imgPaths.length; i += CHUNK) chunks.push({ start: i, paths: imgPaths.slice(i, i + CHUNK) });
  const out: OcrPage[] = new Array(imgPaths.length);
  let next = 0;
  const t0 = Date.now();
  const worker = async () => {
    while (true) {
      const ci = next++;
      if (ci >= chunks.length) return;
      const { start, paths } = chunks[ci];
      const res = await runWinRtOcrBatch(paths, `_c${ci}`);
      for (let j = 0; j < paths.length; j++) {
        const r = res[j] || { page: 0, text: '', source: 'winrt_ocr' as const };
        out[start + j] = { ...r, page: start + j + 1 };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, chunks.length) }, () => worker()));
  const emptyPages = out.filter((p) => !p.text).length;
  console.log(
    `[OCR Service] WinRT OCR: ${imgPaths.length} page(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s (${chunks.length} chunk(s), ${emptyPages} empty)`
  );
  return out;
}

/** Writes 180°-rotated copies of the page images (Windows System.Drawing) and returns their paths. */
async function rotateImages180(imgPaths: string[]): Promise<string[]> {
  if (imgPaths.length === 0 || process.platform !== 'win32') return [];
  const tmpDir = path.dirname(imgPaths[0]);
  const pairs = imgPaths.map((p) => ({ src: p, dst: `${p}.r180.png` }));
  const listPath = path.join(tmpDir, 'rotate_files.json');
  const scriptPath = path.join(tmpDir, 'rotate180.ps1');
  fs.writeFileSync(listPath, JSON.stringify(pairs), 'utf-8');
  const ps = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$pairs = Get-Content -Raw -Encoding UTF8 '${listPath.replace(/\\/g, '\\\\')}' | ConvertFrom-Json
foreach ($p in $pairs) {
  try {
    $img = [System.Drawing.Image]::FromFile($p.src)
    $img.RotateFlip([System.Drawing.RotateFlipType]::Rotate180FlipNone)
    $img.Save($p.dst, [System.Drawing.Imaging.ImageFormat]::Png)
    $img.Dispose()
  } catch { }
}
`.trim();
  fs.writeFileSync(scriptPath, ps, 'utf-8');
  try {
    await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
      timeout: 120000,
    });
  } catch (e: any) {
    console.warn('[OCR Service] rotate180 notice:', e?.message);
  }
  return pairs.map((p) => (fs.existsSync(p.dst) ? p.dst : ''));
}

/** Prints the read text of every page (capped per page so a huge scan cannot flood the log). */
function printOcrText(filePath: string, pages: OcrPage[]): void {
  if (process.env.OCR_PRINT === '0') return;
  const name = path.basename(filePath);
  const MAX = Number(process.env.OCR_PRINT_MAX_CHARS) || 8000;
  if (!pages || pages.length === 0) {
    console.log(`[OCR TEXT] ${name}: no text read (0 pages)`);
    return;
  }
  for (const p of pages) {
    const text = p.text || '';
    const shown = text.length > MAX ? `${text.slice(0, MAX)}\n... (${text.length - MAX} more chars cut)` : text;
    console.log(`[OCR TEXT] ${name} | page ${p.page} | source ${p.source} | ${text.length} chars\n${shown}\n[OCR TEXT END] ${name} | page ${p.page}`);
  }
}

export const ocrService = {
  /**
   * Extracts per-page text from a digital PDF, scanned PDF, or image completely offline on CPU.
   * Priority:
   *  1. SHA-256 + engine OCR cache (`storage/ocr_cache.json`)
   *  2. Digital PDF text (`pdf-parse-fork`) if substantive digital text exists
   *  3. Local Tesseract (`-l deu+eng --psm 1` with `--psm 6` fallback + TSV spatial lines)
   *  4. Windows Native WinRT OCR ONLY when `OCR_ENGINE=winrt` is explicitly set
   */
  /**
   * Reads a PDF / image and ALWAYS prints the text that was read to the server log
   * ([OCR TEXT] lines in `pm2 logs fintax-backend`), so every booking can be traced back to what was read.
   * Set OCR_PRINT=0 to switch the printing off.
   */
  async extractPages(
    filePath: string,
    mimeType?: string,
    checksum?: string,
    opts?: { forceRefresh?: boolean; requireSpatial?: boolean }
  ): Promise<OcrPage[]> {
    const pages = await this.extractPagesRaw(filePath, mimeType, checksum, opts);
    printOcrText(filePath, pages);
    return pages;
  },

  async extractPagesRaw(
    filePath: string,
    mimeType?: string,
    checksum?: string,
    opts?: { forceRefresh?: boolean; requireSpatial?: boolean }
  ): Promise<OcrPage[]> {
    if (!fs.existsSync(filePath)) return [];

    const hash =
      checksum ||
      crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');

    const useWinRt = (process.env.OCR_ENGINE || '').toLowerCase() === 'winrt' && process.platform === 'win32';
    const engineTag = useWinRt ? `${CACHE_VERSION}_winrt` : `${CACHE_VERSION}_tesseract`;
    const cacheKey = `${hash}_${engineTag}`;

    const cache = loadCache();
    const cached = cache[cacheKey];
    const hasSpatial = cached?.pages?.some((p) => Array.isArray(p.lines) && p.lines.length > 0);
    if (
      !opts?.forceRefresh &&
      (!opts?.requireSpatial || hasSpatial) &&
      cached &&
      cached.v === engineTag &&
      Array.isArray(cached.pages) &&
      cached.pages.length > 0
    ) {
      return cached.pages;
    }

    const isPdf = pdfExtractor.isPdf(filePath, mimeType);

    // Digital PDF text fast-path
    if (isPdf) {
      const digitalText = await pdfExtractor.extractText(filePath);
      if (digitalText && digitalText.length > 80) {
        let rawPages = digitalText.split(/\f/).map((t) => t.trim()).filter(Boolean);
        // pdf-parse marks no page breaks: read the pages one by one, so a digital receipt bundle
        // (one receipt per page) is split into its receipts like a scanned one.
        if (rawPages.length <= 1) {
          const perPage = await pdfExtractor.extractPageTexts(filePath);
          if (perPage.length > 1 && perPage.join('').trim().length > 80) rawPages = perPage.map((t) => t.trim());
        }
        const pages: OcrPage[] = (rawPages.length > 0 ? rawPages : [digitalText]).map((text, idx) => ({
          page: idx + 1,
          text,
          source: 'pdf_text',
        }));
        cache[cacheKey] = { v: engineTag, saved_at: new Date().toISOString(), pages };
        saveCache();
        return pages;
      }
    }

    // Extract page images for scanned PDF or single image
    let base64Images: string[] = [];
    if (isPdf) {
      base64Images = pdfExtractor.extractEmbeddedImages(filePath, 200);
    } else {
      base64Images = [fs.readFileSync(filePath).toString('base64')];
    }

    if (base64Images.length === 0) return [];

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fintax_ocr_'));
    const imgPaths: string[] = [];
    try {
      for (let i = 0; i < base64Images.length; i++) {
        const b64 = base64Images[i];
        const ext = detectExtFromBase64(b64);
        const outFile = path.join(tmpDir, `page_${String(i + 1).padStart(3, '0')}.${ext}`);
        fs.writeFileSync(outFile, Buffer.from(b64, 'base64'));
        imgPaths.push(outFile);
      }

      let pages: OcrPage[] = [];
      if (useWinRt) {
        console.log(`[OCR Service] Running offline CPU WinRT OCR (OCR_ENGINE=winrt) on ${imgPaths.length} page(s) of ${path.basename(filePath)}...`);
        pages = await runWinRtOcrChunked(imgPaths);
      } else {
        console.log(`[OCR Service] Running Tesseract CPU OCR on ${imgPaths.length} page(s) of ${path.basename(filePath)}...`);
        pages = await runTesseractOnImages(imgPaths);
      }

      // Upside-down scans: if any page still looksGarbled after PSM 1 / PSM 6, rotate 180° and re-read
      // with the active OCR engine, keeping whichever version contains more real words.
      if (process.platform === 'win32') {
        const garbledIdx = pages.map((p, i) => (p && looksGarbled(p.text) ? i : -1)).filter((i) => i >= 0);
        if (garbledIdx.length > 0) {
          const rotated = await rotateImages180(garbledIdx.map((i) => imgPaths[i]));
          const okIdx = garbledIdx.filter((_, k) => rotated[k]);
          const okPaths = rotated.filter(Boolean);
          if (okPaths.length > 0) {
            const reread = useWinRt ? await runWinRtOcrChunked(okPaths) : await runTesseractOnImages(okPaths);
            let fixed = 0;
            okIdx.forEach((pageIdx, k) => {
              const r = reread[k];
              if (r && readableWordScore(r.text) > readableWordScore(pages[pageIdx].text)) {
                pages[pageIdx] = { ...r, page: pageIdx + 1 };
                fixed++;
              }
            });
            console.log(`[OCR Service] Upside-down check: ${garbledIdx.length} garbled page(s), ${fixed} fixed by 180° rotation`);
          }
        }
      }

      if (pages.some((p) => p.text.length > 0)) {
        cache[cacheKey] = { v: engineTag, saved_at: new Date().toISOString(), pages };
        saveCache();
      }
      return pages;
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup errors
      }
    }
  },
};
