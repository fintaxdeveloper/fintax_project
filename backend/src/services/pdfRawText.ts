/**
 * Fallback text reader for VECTOR PDFs (no scan inside) when pdf-parse fails, e.g. ReportLab PDFs with
 * ASCII85 + Flate streams ("Command token too long"). Used by kassenbuchService. Scans still go to Tesseract.
 */
import fs from 'fs';
import zlib from 'zlib';

/** Decodes ASCII85 (Adobe) data. */
function ascii85Decode(input: string): Buffer {
  const s = input.replace(/\s+/g, '').replace(/^<~/, '').replace(/~>$/, '');
  const out: number[] = [];
  let group: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === 'z' && group.length === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    const code = ch.charCodeAt(0) - 33;
    if (code < 0 || code > 84) continue;
    group.push(code);
    if (group.length === 5) {
      let v = 0;
      for (const c of group) v = v * 85 + c;
      out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
      group = [];
    }
  }
  if (group.length > 0) {
    const n = group.length;
    while (group.length < 5) group.push(84);
    let v = 0;
    for (const c of group) v = v * 85 + c;
    const bytes = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    out.push(...bytes.slice(0, n - 1));
  }
  return Buffer.from(out);
}

function decodePdfString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c !== '\\') {
      out += c;
      continue;
    }
    const n = raw[++i];
    if (n === undefined) break;
    if (n === 'n') out += '\n';
    else if (n === 'r') out += '\r';
    else if (n === 't') out += '\t';
    else if (n === 'b' || n === 'f') out += '';
    else if (/[0-7]/.test(n)) {
      let oct = n;
      while (oct.length < 3 && /[0-7]/.test(raw[i + 1] || '')) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else if (n === '\r' || n === '\n') {
      if (n === '\r' && raw[i + 1] === '\n') i++;
    } else out += n;
  }
  return out;
}

/**
 * Fallback text extractor for vector PDFs (e.g. ReportLab / own generated PDFs) when pdf-parse fails.
 * Decodes Flate / ASCII85 content streams and rebuilds text lines from the text positioning operators.
 */
export function extractPdfTextRaw(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  const bin = buf.toString('latin1');
  const pages: string[] = [];
  const streamRe = /<<([\s\S]*?)>>\s*stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = streamRe.exec(bin))) {
    const dict = m[1];
    const start = m.index + m[0].length;
    const end = bin.indexOf('endstream', start);
    if (end < 0) break;
    if (/\/Subtype\s*\/Image|\/Type\s*\/XObject|\/Length1|\/FontFile/.test(dict)) continue;
    let data: Buffer = buf.subarray(start, end);
    const filters = (dict.match(/\/Filter\s*(\[[^\]]*\]|\/\w+)/)?.[1] || '').match(/\/\w+/g) || [];
    try {
      for (const f of filters) {
        if (f === '/ASCII85Decode' || f === '/A85') data = ascii85Decode(data.toString('latin1'));
        else if (f === '/FlateDecode' || f === '/Fl') data = zlib.inflateSync(data);
        else throw new Error('unsupported filter ' + f);
      }
    } catch {
      continue;
    }
    const content = data.toString('latin1');
    if (!/\bBT\b/.test(content)) continue;

    type Item = { x: number; y: number; text: string };
    const items: Item[] = [];
    let x = 0;
    let y = 0;
    let lineX = 0;
    let lineY = 0;
    let leading = 0;
    const tokRe = /\((?:\\[\s\S]|[^\\)])*\)|\[(?:\((?:\\[\s\S]|[^\\)])*\)|[^\]])*\]|-?\d*\.?\d+|\/[^\s/\[\]()<>]+|[A-Za-z'"*]+/g;
    const stack: string[] = [];
    let t: RegExpExecArray | null;
    while ((t = tokRe.exec(content))) {
      const tok = t[0];
      if (/^-?\d*\.?\d+$/.test(tok) || tok.startsWith('(') || tok.startsWith('[') || tok.startsWith('/')) {
        stack.push(tok);
        continue;
      }
      const num = (k: number) => Number(stack[stack.length - k]);
      switch (tok) {
        case 'BT':
          x = y = lineX = lineY = 0;
          break;
        case 'Td':
        case 'TD':
          lineX += num(2);
          lineY += num(1);
          if (tok === 'TD') leading = -num(1);
          x = lineX;
          y = lineY;
          break;
        case 'Tm':
          lineX = num(2);
          lineY = num(1);
          x = lineX;
          y = lineY;
          break;
        case 'TL':
          leading = num(1);
          break;
        case 'T*':
          lineY -= leading;
          x = lineX;
          y = lineY;
          break;
        case 'Tj':
        case "'":
        case '"': {
          if (tok !== 'Tj') {
            lineY -= leading;
            x = lineX;
            y = lineY;
          }
          const s = stack[stack.length - 1] || '';
          if (s.startsWith('(')) items.push({ x, y, text: decodePdfString(s.slice(1, -1)) });
          break;
        }
        case 'TJ': {
          const arr = stack[stack.length - 1] || '';
          const parts = arr.match(/\((?:\\[\s\S]|[^\\)])*\)/g) || [];
          items.push({ x, y, text: parts.map((p) => decodePdfString(p.slice(1, -1))).join('') });
          break;
        }
        default:
          break;
      }
      stack.length = 0;
    }
    if (items.length === 0) continue;
    items.sort((a, b) => (Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x));
    const lines: string[] = [];
    let curY = Number.NaN;
    let cur: string[] = [];
    for (const it of items) {
      if (!Number.isNaN(curY) && Math.abs(it.y - curY) > 2) {
        lines.push(cur.join(' '));
        cur = [];
      }
      curY = Number.isNaN(curY) || Math.abs(it.y - curY) > 2 ? it.y : curY;
      cur.push(it.text);
    }
    if (cur.length) lines.push(cur.join(' '));
    pages.push(lines.join('\n'));
  }
  return pages.join('\f');
}
