import dotenv from 'dotenv';
dotenv.config();

export interface OllamaVisionRequest {
  prompt: string;
  images?: string[]; // base64 encoded
  system?: string;
  format?: 'json' | string | Record<string, any>;
  model?: string;
  temperature?: number;
}

let resolvedVisionModelCache: string | null = null;

const PREFERRED_VISION_MODEL = 'qwen2.5vl:7b';
const LEGACY_VISION_MODEL = 'minicpm-v';

let availabilityCache: { ok: boolean; until: number } | null = null;

export const ollamaClient = {
  getBaseUrl(): string {
    return process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
  },

  getVisionModel(): string {
    return resolvedVisionModelCache || process.env.OLLAMA_VISION_MODEL || PREFERRED_VISION_MODEL;
  },

  async resolveVisionModel(): Promise<string> {
    if (resolvedVisionModelCache) return resolvedVisionModelCache;
    const configured = process.env.OLLAMA_VISION_MODEL;
    try {
      const res = await fetch(`${this.getBaseUrl()}/api/tags`, {
        method: 'GET',
        signal: AbortSignal.timeout(Math.max(1000, Number(process.env.OLLAMA_PING_TIMEOUT_MS) || 8000)),
      });
      if (res.ok) {
        const data: any = await res.json();
        const names: string[] = Array.isArray(data?.models)
          ? data.models.map((m: any) => String(m?.name || '').toLowerCase())
          : [];
        const installed = (m: string) => names.some((n) => n === m.toLowerCase() || n.startsWith(m.toLowerCase()));
        // 1. the model set in .env (if it is installed), 2. qwen2.5vl:7b, 3. legacy minicpm-v
        for (const candidate of [configured, PREFERRED_VISION_MODEL, LEGACY_VISION_MODEL]) {
          if (candidate && installed(candidate)) {
            resolvedVisionModelCache = candidate;
            console.log(`[OllamaClient] Vision model: ${candidate}`);
            return resolvedVisionModelCache;
          }
        }
      }
    } catch {
      // fallback below
    }
    // Ollama not reachable right now: do not cache, try again on the next call
    return configured || PREFERRED_VISION_MODEL;
  },

  getTextModel(): string {
    return process.env.OLLAMA_TEXT_MODEL || process.env.OLLAMA_MODEL || 'qwen3.5:9b';
  },

  getModel(hasImages = false): string {
    return hasImages ? this.getVisionModel() : this.getTextModel();
  },

  isEnabled(): boolean {
    if (process.env.ENABLE_AI !== undefined) {
      return String(process.env.ENABLE_AI).toLowerCase() === 'true';
    }
    if (process.env.DISABLE_AI !== undefined) {
      return String(process.env.DISABLE_AI).toLowerCase() !== 'true';
    }
    const provider = String(process.env.AI_PROVIDER || '').toLowerCase();
    if (['none', 'off', 'disabled', 'false'].includes(provider)) {
      return false;
    }
    return true;
  },

  async isAvailable(): Promise<boolean> {
    if (!this.isEnabled()) return false;
    // Ollama may run on another machine (e.g. the office laptop over Tailscale): the first answer can take
    // a few seconds, so wait longer than 1.5 s. A good answer is remembered for 30 s, a failed one for 10 s.
    const now = Date.now();
    if (availabilityCache && availabilityCache.until > now) return availabilityCache.ok;
    const timeoutMs = Math.max(1000, Number(process.env.OLLAMA_PING_TIMEOUT_MS) || 8000);
    let ok = false;
    try {
      const res = await fetch(`${this.getBaseUrl()}/api/tags`, {
        method: 'GET',
        signal: AbortSignal.timeout(timeoutMs),
      });
      ok = res.ok;
    } catch {
      ok = false;
    }
    availabilityCache = { ok, until: now + (ok ? 30_000 : 10_000) };
    if (!ok) console.warn(`[OllamaClient] not reachable at ${this.getBaseUrl()} (waited up to ${timeoutMs} ms)`);
    return ok;
  },

  async generate(options: OllamaVisionRequest): Promise<string> {
    if (!this.isEnabled()) {
      throw new Error('[AI Disabled] AI processing is turned off (ENABLE_AI=false).');
    }
    if (!(await this.isAvailable())) {
      throw new Error('[OllamaClient] Ollama server is not reachable — skipping AI call.');
    }
    const hasImages = Boolean(options.images && options.images.length > 0);
    // Image calls always use the resolved vision model (qwen2.5vl:7b when installed). Callers pass
    // getVisionModel(), which can be a stale default before the first resolve – that sent pages to minicpm-v.
    const model = hasImages ? await this.resolveVisionModel() : options.model || this.getTextModel();
    const url = `${this.getBaseUrl()}/api/generate`;

    const body: Record<string, any> = {
      model,
      prompt: options.prompt,
      // Streaming: Ollama sends response headers immediately, so long GPU jobs (vision scans of
      // large scanned pages) never trigger Node's 5-minute UND_ERR_HEADERS_TIMEOUT.
      stream: true,
      think: false,
      // Keep models resident in VRAM between pages/uploads (avoids expensive reloads)
      keep_alive: process.env.OLLAMA_KEEP_ALIVE || '30m',
      options: {
        num_ctx: 8192,
        // receipts with many line items need room – 2048 cut JSON answers off mid-string
        num_predict: hasImages ? 4096 : 2048,
        temperature: typeof options.temperature === 'number' ? options.temperature : 0,
        seed: 42,
      },
    };

    if (options.images && options.images.length > 0) {
      body.images = options.images;
    }

    if (options.system) {
      body.system = options.system;
    }

    if (options.format) {
      body.format = options.format;
    }

    console.log(`[OllamaClient] Calling ${model} at ${url}...`);

    const timeoutMs = Number(process.env.OLLAMA_TIMEOUT_MS) || 30000;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      throw new Error(`Ollama returned status ${res.status}: ${res.statusText}`);
    }

    // Read the NDJSON stream and concatenate the generated tokens
    if (!res.body) {
      const data: any = await res.json();
      return data.response || '';
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let output = '';
    const consumeLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const chunk = JSON.parse(trimmed);
        if (chunk.error) throw new Error(`Ollama error: ${chunk.error}`);
        if (typeof chunk.response === 'string') output += chunk.response;
      } catch (e: any) {
        if (String(e?.message || '').startsWith('Ollama error')) throw e;
      }
    };
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        consumeLine(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
      }
    }
    consumeLine(buffer);
    return output;
  },

  async generateJson<T = any>(options: OllamaVisionRequest): Promise<T> {
    const raw = await this.generate({ ...options, format: options.format || 'json' });
    let cleaned = raw
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    try {
      return JSON.parse(cleaned);
    } catch (err: any) {
      console.warn('[OllamaClient] JSON direct parse failed, attempting repair...', err.message);

      // Attempt 1: Extract JSON object bounds
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        try {
          return JSON.parse(cleaned.substring(firstBrace, lastBrace + 1));
        } catch {
          // continue
        }
      }

      // Attempt 2: Repair unclosed JSON (e.g. truncated response)
      try {
        let repaired = cleaned;
        if (firstBrace !== -1) {
          repaired = repaired.substring(firstBrace);
        }
        // Remove trailing commas
        repaired = repaired.replace(/,\s*([}\]])/g, '$1');
        // Count unclosed braces and brackets
        const openBraces = (repaired.match(/\{/g) || []).length;
        const closeBraces = (repaired.match(/\}/g) || []).length;
        const openBrackets = (repaired.match(/\[/g) || []).length;
        const closeBrackets = (repaired.match(/\]/g) || []).length;

        // If in middle of a string, close quote
        const quoteCount = (repaired.match(/"/g) || []).length;
        if (quoteCount % 2 !== 0) {
          repaired += '"';
        }

        for (let i = 0; i < (openBrackets - closeBrackets); i++) {
          repaired += ']';
        }
        for (let i = 0; i < (openBraces - closeBraces); i++) {
          repaired += '}';
        }

        return JSON.parse(repaired);
      } catch (repairErr: any) {
        console.error('[OllamaClient] Failed to repair JSON response:', raw);
        throw new Error(`Ollama JSON parse error: ${err.message}`);
      }
    }
  },
};

