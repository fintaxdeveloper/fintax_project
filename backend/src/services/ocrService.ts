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
const CACHE_VERSION = 1;

interface OcrCacheEntry {
  v: number;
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

async function hasTesseract(): Promise<boolean> {
  try {
    await execFileAsync('tesseract', ['--version'], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function runTesseractOnImages(imgPaths: string[]): Promise<OcrPage[]> {
  // SPEED: pages are OCR'd in parallel (same Tesseract command and output per page as before, only faster).
  // Each Tesseract process is limited to 1 thread so several pages can run side by side on the CPU cores.
  const concurrency = Math.max(1, Math.min(6, Math.floor((os.cpus()?.length || 4) / 4)));
  const pages: OcrPage[] = new Array(imgPaths.length);
  let next = 0;
  const worker = async () => {
    while (true) {
      const i = next++;
      if (i >= imgPaths.length) return;
      try {
        const { stdout } = await execFileAsync('tesseract', [imgPaths[i], 'stdout', '-l', 'deu+eng', '--psm', '6'], {
          timeout: 60000,
          maxBuffer: 10 * 1024 * 1024,
          env: { ...process.env, OMP_THREAD_LIMIT: '1' },
        });
        pages[i] = { page: i + 1, text: (stdout || '').trim(), source: 'tesseract' };
      } catch {
        pages[i] = { page: i + 1, text: '', source: 'tesseract' };
      }
    }
  };
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(concurrency, imgPaths.length) }, () => worker()));
  console.log(`[OCR Service] Tesseract: ${imgPaths.length} page(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s (parallel x${concurrency})`);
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

/**
 * Large scanned PDFs (e.g. a 20-40 page Bankbelege bundle) used to run as ONE PowerShell batch with a 2-minute
 * timeout: the batch was killed, every page came back empty and the bundle produced 0 Beleg records.
 * Now pages are OCR'd in chunks of 6, 3 chunks in parallel, each with its own timeout.
 */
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

export const ocrService = {
  /**
   * Extracts per-page text from a digital PDF, scanned PDF, or image completely offline on CPU.
   * Priority:
   *  1. SHA-256 OCR cache (`storage/ocr_cache.json`)
   *  2. Digital PDF text (`pdf-parse-fork`) if substantive digital text exists
   *  3. Local Tesseract (`-l deu+eng`) if installed on PATH
   *  4. Windows Native WinRT OCR (`Windows.Media.Ocr.OcrEngine`) batch CPU scan
   */
  async extractPages(
    filePath: string,
    mimeType?: string,
    checksum?: string,
    opts?: { forceRefresh?: boolean; requireSpatial?: boolean }
  ): Promise<OcrPage[]> {
    if (!fs.existsSync(filePath)) return [];

    const hash =
      checksum ||
      crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');

    const cache = loadCache();
    const cached = cache[hash];
    const hasSpatial = cached?.pages?.some((p) => Array.isArray(p.lines) && p.lines.length > 0);
    if (
      !opts?.forceRefresh &&
      (!opts?.requireSpatial || hasSpatial) &&
      cached &&
      cached.v === CACHE_VERSION &&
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
        const rawPages = digitalText.split(/\f/).map((t) => t.trim()).filter(Boolean);
        const pages: OcrPage[] = (rawPages.length > 0 ? rawPages : [digitalText]).map((text, idx) => ({
          page: idx + 1,
          text,
          source: 'pdf_text',
        }));
        cache[hash] = { v: CACHE_VERSION, saved_at: new Date().toISOString(), pages };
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
      if (await hasTesseract()) {
        console.log(`[OCR Service] Running Tesseract CPU OCR on ${imgPaths.length} page(s) of ${path.basename(filePath)}...`);
        pages = await runTesseractOnImages(imgPaths);
      } else if (process.platform === 'win32') {
        console.log(`[OCR Service] Running offline CPU WinRT OCR on ${imgPaths.length} page(s) of ${path.basename(filePath)}...`);
        pages = await runWinRtOcrChunked(imgPaths);
      }

      // Upside-down scans: OCR text is garbage (e.g. "nz jnu ueump wetuujnwe") -> rotate 180° and read again,
      // keep whichever version contains more real words.
      if (process.platform === 'win32') {
        const garbledIdx = pages.map((p, i) => (p && looksGarbled(p.text) ? i : -1)).filter((i) => i >= 0);
        if (garbledIdx.length > 0) {
          const rotated = await rotateImages180(garbledIdx.map((i) => imgPaths[i]));
          const okIdx = garbledIdx.filter((_, k) => rotated[k]);
          const okPaths = rotated.filter(Boolean);
          if (okPaths.length > 0) {
            const reread = await runWinRtOcrChunked(okPaths);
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
        cache[hash] = { v: CACHE_VERSION, saved_at: new Date().toISOString(), pages };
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
