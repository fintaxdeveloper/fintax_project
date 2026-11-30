import fs from 'fs';
import path from 'path';

const REF_DIR = path.resolve(process.cwd(), '../testdata/reference');
const SRC_DIR = path.resolve(process.cwd(), 'src');

// Standard constants for code constructs, buffer lengths, timeouts, and years
const CODE_INFRA_NUMBERS = new Set<number>([
  16, 36, 65, 90, 99, 100, 200, 250, 300, 400, 401, 403, 404, 500, 600, 1000, 1200, 1400,
  1500, 1600, 2000, 3000, 3500, 5000, 7000, 8000, 8080, 9700, 10000, 20000, 50000, 100000, 250000
]);

// Target person names extracted from reference files that must NEVER appear in src/
const TARGET_PERSON_NAMES = new Set<string>([
  'schiller', 'glasen', 'rullani', 'lobert', 'siegel', 'epper', 'liszaj',
  'hassan', 'zeller', 'kilb', 'wessel', 'monteiro', 'birkner', 'avalon',
  'soheil', 'yelda', 'nadia', 'qayumi'
]);

export interface AntiHardcodeResult {
  passed: boolean;
  violations: Array<{
    file: string;
    line: number;
    type: 'VIN' | 'PERSON_NAME' | 'REFERENCE_AMOUNT';
    token: string;
    snippet: string;
  }>;
}

export function runAntiHardcodeCheck(): AntiHardcodeResult {
  const violations: AntiHardcodeResult['violations'] = [];

  // 1. Gather all reference amounts and VINs from testdata/reference/*.csv
  const refAmounts = new Set<number>();
  const refVins = new Set<string>();

  if (fs.existsSync(REF_DIR)) {
    const refFiles = fs.readdirSync(REF_DIR).filter((f) => f.endsWith('.csv'));
    for (const rf of refFiles) {
      const content = fs.readFileSync(path.join(REF_DIR, rf), 'utf-8');
      const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/).slice(2);
      for (const line of lines) {
        if (!line.trim()) continue;
        const cols = line.split(';').map((c) => c.replace(/^"|"$/g, '').trim());
        const amtStr = cols[0];
        if (amtStr) {
          const num = parseFloat(amtStr.replace(/\./g, '').replace(',', '.'));
          // Amounts with cents are always distinctive. Whole euros are only distinctive from 1.000 € upward and when
          // not a round thousand (15, 80, 115, 9000, 30000 collide with page coords, timeouts, account numbers).
          const hasCents = Math.abs(num * 100 - Math.round(num) * 100) > 0.5;
          const distinctive = hasCents ? num > 10 : num >= 1000 && num % 1000 !== 0;
          if (distinctive && !CODE_INFRA_NUMBERS.has(num)) {
            refAmounts.add(Math.round(num * 100) / 100);
          }
        }
        const bText = `${cols[10] || ''} ${cols[13] || ''}`;
        const vinMatch = bText.match(/\b[A-HJ-NPR-Z0-9]{17}\b/g);
        if (vinMatch) {
          vinMatch.forEach((v) => refVins.add(v.toUpperCase()));
        }
      }
    }
  }

  // 2. Scan all .ts files under src/
  function scanDir(dir: string) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const ent of entries) {
      const fullPath = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        scanDir(fullPath);
      } else if (ent.isFile() && (ent.name.endsWith('.ts') || ent.name.endsWith('.js'))) {
        checkFile(fullPath);
      }
    }
  }

  function checkFile(filePath: string) {
    if (filePath.endsWith('datevExtfTemplates.ts')) return;
    const relPath = path.relative(process.cwd(), filePath);
    const content = fs.readFileSync(filePath, 'utf-8');
    const lines = content.split(/\r?\n/);

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const lineNum = lineIdx + 1;
      const rawLine = lines[lineIdx];
      const trimmed = rawLine.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
        continue;
      }
      const codePart = rawLine.replace(/\/\/.*$/, '');

      // Check VINs
      for (const vin of refVins) {
        if (codePart.includes(vin)) {
          violations.push({
            file: relPath,
            line: lineNum,
            type: 'VIN',
            token: vin,
            snippet: trimmed,
          });
        }
      }

      // Check Person Names
      for (const name of TARGET_PERSON_NAMES) {
        const re = new RegExp(`\\b${name}\\b`, 'i');
        if (re.test(codePart)) {
          violations.push({
            file: relPath,
            line: lineNum,
            type: 'PERSON_NAME',
            token: name,
            snippet: trimmed,
          });
        }
      }

      // Check Reference Amounts (numeric literals > 10)
      for (const amt of refAmounts) {
        const amtStr = String(amt);
        const escaped = amtStr.replace('.', '\\.');
        const re = new RegExp(`\\b${escaped}\\b`);
        if (re.test(codePart)) {
          // Skip if in a non-accounting context like buffer length or string radix
          if (/slice\(|substring\(|timeout\(|Date\.now|toString\(/i.test(codePart)) continue;
          violations.push({
            file: relPath,
            line: lineNum,
            type: 'REFERENCE_AMOUNT',
            token: amtStr,
            snippet: trimmed,
          });
        }
      }
    }
  }

  scanDir(SRC_DIR);

  return {
    passed: violations.length === 0,
    violations,
  };
}

if (process.argv[1] && process.argv[1].endsWith('antiHardcode.ts')) {
  const res = runAntiHardcodeCheck();
  if (res.passed) {
    console.log('[Anti-Hardcode] PASS: 0 person names, 0 VINs, 0 reference amounts found in src/ ✅');
    process.exit(0);
  } else {
    console.error(`[Anti-Hardcode] FAILED: Found ${res.violations.length} hardcoded violations in src/:`);
    for (const v of res.violations) {
      console.error(`  - ${v.file}:${v.line} [${v.type}] "${v.token}" in: ${v.snippet}`);
    }
    process.exit(1);
  }
}
