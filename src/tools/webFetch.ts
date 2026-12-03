import type { Tool, ToolResult } from "../core/types.ts";
import { webSearch } from "./webSearch.ts";

const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

const COMMON_HEADERS = {
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
};

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  middot: "·",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** 去掉 script/style/noscript，压缩空白，得到可读正文 */
export function htmlToText(html: string): string {
  const withoutBlocks = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const withBreaks = withoutBlocks
    .replace(/<\/(p|div|section|article|li|tr|h[1-6]|br)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n");
  const text = withBreaks.replace(/<[^>]+>/g, " ");
  return decodeEntities(text)
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractTitle(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? decodeEntities(m[1] ?? "").replace(/\s+/g, " ").trim() : "";
}

/** 页面 <meta> 与 JSON-LD 摘要：很多 App 站点的正文在 JS 里，但描述标签仍可用 */
export interface PageMeta {
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
  jsonLdCount: number;
}

function metaContent(html: string, attr: "name" | "property", key: string): string {
  const re = new RegExp(`<meta[^>]+${attr}=["']${key}["'][^>]+content=["']([^"']*)["']`, "i");
  const alt = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+${attr}=["']${key}["']`, "i");
  const m = re.exec(html) ?? alt.exec(html);
  return m ? decodeEntities(m[1] ?? "").replace(/\s+/g, " ").trim() : "";
}

export function extractMeta(html: string): PageMeta {
  return {
    title: extractTitle(html),
    description: metaContent(html, "name", "description"),
    ogTitle: metaContent(html, "property", "og:title"),
    ogDescription: metaContent(html, "property", "og:description"),
    jsonLdCount: (html.match(/application\/ld\+json/gi) ?? []).length,
  };
}

/**
 * 从页面内嵌的 SSR 状态里挖出可读字段。
 * 覆盖 __INITIAL_STATE__ / __NEXT_DATA__ / _ROUTER_DATA / RENDER_DATA 等常见变量。
 */
export function extractEmbeddedState(html: string): string {
  const markers = ["__INITIAL_STATE__", "__NEXT_DATA__", "_ROUTER_DATA", "RENDER_DATA", "__NUXT__"];
  const found: string[] = [];

  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx < 0) continue;

    const window = html.slice(idx + marker.length, idx + marker.length + 160);
    const eqRel = window.indexOf("=");
    const gtRel = window.indexOf(">");
    const lastLt = html.lastIndexOf("<", idx);
    const lastGt = html.lastIndexOf(">", idx);
    const insideTag = lastLt > lastGt; // 标记出现在标签属性里，例如 id="RENDER_DATA"
    let raw = "";

    if (!insideTag && eqRel >= 0 && (gtRel < 0 || eqRel < gtRel)) {
      let start = idx + marker.length + eqRel + 1;
      while (start < html.length && /\s/.test(html[start] ?? "")) start += 1;
      const first = html[start];
      if (first === "{" || first === "[") {
        const close = first === "{" ? "}" : "]";
        let depth = 0;
        let inString = false;
        let quote = "";
        for (let i = start; i < html.length && i < start + 400_000; i += 1) {
          const ch = html[i] as string;
          if (inString) {
            if (ch === "\\") i += 1;
            else if (ch === quote) inString = false;
            continue;
          }
          if (ch === '"' || ch === "'") {
            inString = true;
            quote = ch;
            continue;
          }
          if (ch === first) depth += 1;
          else if (ch === close) {
            depth -= 1;
            if (depth === 0) {
              raw = html.slice(start, i + 1);
              break;
            }
          }
        }
      } else if (first === '"') {
        const end = html.indexOf('"', start + 1);
        if (end > start) raw = html.slice(start, end + 1);
      }
    } else if (gtRel >= 0) {
      // 形如 <script id="RENDER_DATA" type="application/json">{...}</script>
      const start = idx + marker.length + gtRel + 1;
      const end = html.indexOf("</script>", start);
      if (end > start) raw = html.slice(start, end).trim();
    }

    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      const values = collectReadable(parsed, 0, new Set());
      if (values.length) found.push(...values);
    } catch {
      // RENDER_DATA 之类常是 URL 编码的 JSON
      try {
        const decoded = decodeURIComponent(raw);
        const values = collectReadable(JSON.parse(decoded), 0, new Set());
        if (values.length) found.push(...values);
      } catch {
        /* ignore */
      }
    }
  }

  return [...new Set(found)].join(" · ").slice(0, 800);
}

const READABLE_KEYS = /^(title|desc|description|name|content|text|summary|note|caption|subtitle)$/i;

function collectReadable(value: unknown, depth: number, seen: Set<string>): string[] {
  if (depth > 4 || value === null || value === undefined) return [];
  if (typeof value === "string") {
    const s = value.replace(/\s+/g, " ").trim();
    if (s.length < 4 || s.length > 200 || seen.has(s)) return [];
    if (/^https?:\/\//i.test(s)) return [];
    seen.add(s);
    return [s];
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).flatMap((v) => collectReadable(v, depth + 1, seen));
  }
  if (typeof value === "object") {
    const out: string[] = [];
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (READABLE_KEYS.test(key)) out.push(...collectReadable(v, depth + 1, seen));
      else if (depth < 2 && typeof v === "object") out.push(...collectReadable(v, depth + 1, seen));
      if (out.length >= 8) break;
    }
    return out;
  }
  return [];
}

export type BlockReason = "js_challenge" | "visitor_system" | "captcha" | "empty" | null;

export interface FetchResult {
  url: string;
  status: number;
  contentType: string;
  title: string;
  text: string;
  bytes: number;
  elapsedMs: number;
  meta: PageMeta;
  /** 正文之外的可读补充（内嵌状态 / 描述标签） */
  fallbackText: string;
  blocked: BlockReason;
  quality: "ok" | "thin" | "blocked";
  notes: string[];
  ua: "desktop" | "mobile";
}

/** 识别常见的反爬/JS 壳页面 */
export function detectBlock(html: string, text: string): { reason: BlockReason; note: string } {
  if (html.includes("_$jsvmprt") || html.includes("jsvmprt")) {
    return { reason: "js_challenge", note: "页面是 JS 虚拟机壳（如抖音），正文由前端脚本渲染" };
  }
  if (/Sina Visitor System/i.test(html)) {
    return { reason: "visitor_system", note: "命中新浪访客验证系统，需要 cookie" };
  }
  if (
    text.length < 200 &&
    /(人机验证|验证码|滑动验证|captcha|security check|访问过于频繁|请稍后再试|安全验证)/i.test(html)
  ) {
    return { reason: "captcha", note: "命中人机验证/限流页面" };
  }
  if (text.length < 40) {
    return { reason: "empty", note: "HTML 里几乎没有正文，内容可能在脚本或接口中" };
  }
  return { reason: null, note: "" };
}

export function qualityOf(text: string, blocked: BlockReason): FetchResult["quality"] {
  if (blocked === "js_challenge" || blocked === "visitor_system" || blocked === "captcha") return "blocked";
  if (text.length < 200) return "thin";
  return "ok";
}

function score(result: FetchResult): number {
  const base = result.status < 400 ? 500 : 0;
  const blockedPenalty = result.blocked ? -1000 : 0;
  return base + blockedPenalty + result.text.length + result.fallbackText.length * 0.5;
}

async function fetchOnce(
  url: string,
  ua: "desktop" | "mobile",
  options: { maxChars?: number; timeoutMs?: number; signal?: AbortSignal },
): Promise<FetchResult> {
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error("fetch timeout")), options.timeoutMs ?? 15_000);
  const onAbort = () => ctrl.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const resp = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": ua === "desktop" ? DESKTOP_UA : MOBILE_UA, ...COMMON_HEADERS },
      signal: ctrl.signal,
    });
    const contentType = resp.headers.get("content-type") ?? "";
    const raw = await resp.text();
    const isHtml = contentType.includes("html") || raw.trimStart().startsWith("<");
    const html = isHtml ? raw : "";
    const text = html ? htmlToText(html) : raw.trim();
    const meta = html ? extractMeta(html) : { title: "", description: "", ogTitle: "", ogDescription: "", jsonLdCount: 0 };
    const embedded = html ? extractEmbeddedState(html) : "";
    const fallbackText = [meta.description || meta.ogDescription, embedded].filter(Boolean).join(" · ").slice(0, 800);
    const { reason, note } = html ? detectBlock(html, text) : { reason: null, note: "" };
    const quality = qualityOf(text, reason);
    const maxChars = options.maxChars ?? 6000;

    return {
      url: resp.url || url,
      status: resp.status,
      contentType,
      title: meta.title || meta.ogTitle,
      text: text.length > maxChars ? `${text.slice(0, maxChars)}\n…(截断)` : text,
      bytes: Buffer.byteLength(raw, "utf8"),
      elapsedMs: Date.now() - started,
      meta,
      fallbackText,
      blocked: reason,
      quality,
      notes: note ? [note] : [],
      ua,
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * 抓取页面：先桌面 UA，正文不足/被拦时再用移动 UA 重试一次，取更好的结果。
 * 返回值带 quality / blocked / meta，方便上层决定是否降级到搜索摘要。
 */
export async function fetchPage(
  url: string,
  options: { maxChars?: number; timeoutMs?: number; signal?: AbortSignal; mobileFallback?: boolean } = {},
): Promise<FetchResult> {
  const desktop = await fetchOnce(url, "desktop", options);
  if (desktop.quality === "ok" || options.mobileFallback === false) return desktop;

  const mobile = await fetchOnce(url, "mobile", options).catch(() => null);
  if (mobile && score(mobile) > score(desktop)) {
    mobile.notes.push("桌面 UA 抓取效果差，已自动改用移动 UA");
    return mobile;
  }
  return desktop;
}

/** 正文不可用时，用搜索摘要兜底（取标题/域名作为查询词） */
async function searchFallback(page: FetchResult, signal?: AbortSignal): Promise<string> {
  const host = (() => {
    try {
      return new URL(page.url).host.replace(/^www\./, "");
    } catch {
      return page.url;
    }
  })();
  const query = (page.title || page.meta.ogTitle || host).slice(0, 60);
  try {
    const { hits } = await webSearch(query, { limit: 3, timeoutMs: 8_000, signal });
    if (!hits.length) return "";
    const lines = hits.map((h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet.slice(0, 160)}`);
    return `\n\n[搜索兜底] 正文不可直接抓取，以下是「${query}」的搜索摘要：\n${lines.join("\n")}`;
  } catch {
    return "";
  }
}

/** 注册给模型的 web_fetch 工具 */
export function createWebFetchTool(): Tool {
  return {
    name: "web_fetch",
    description:
      "抓取一个网页并返回标题与正文纯文本（最多 6000 字）。对抖音、微博、小红书等 JS 渲染/反爬站点会自动改用移动 UA、" +
      "提取页面描述与内嵌状态，并在正文不可用时给出原因并回退到搜索摘要。",
    timeoutMs: 35_000,
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "要抓取的完整 http(s) URL" },
        maxChars: { type: "number", description: "最多返回多少字符，默认 6000" },
        searchFallback: { type: "boolean", description: "正文抓不到时是否回退到搜索摘要，默认 true" },
      },
      required: ["url"],
      additionalProperties: false,
    },
    async run(input, signal): Promise<ToolResult> {
      const url = String(input.url ?? "").trim();
      if (!/^https?:\/\//i.test(url)) {
        return { ok: false, content: `不是合法的 http(s) URL: ${url}` };
      }
      const maxChars = Number(input.maxChars ?? 6000);
      try {
        const page = await fetchPage(url, { maxChars });
        const header = [
          `# ${page.title || "(无标题)"}`,
          `URL: ${page.url}`,
          `HTTP ${page.status} · ${page.bytes} bytes · ${page.elapsedMs}ms · ua=${page.ua} · quality=${page.quality}`,
        ].join("\n");

        const parts = [header];
        if (page.text.trim()) {
          parts.push("", page.text);
        } else if (page.fallbackText) {
          parts.push("", `[页面摘要] ${page.fallbackText}`);
        }

        if (page.quality !== "ok") {
          const why = page.blocked ?? (page.text.length < 200 ? "正文过短" : "未知");
          parts.push(
            "",
            `[抓取提示] 该页面正文不可直接获取（原因：${why}${page.notes.length ? "，" + page.notes.join("；") : ""}）。`,
            "可选做法：1) 用 web_search 搜索标题或站点，读摘要；2) 换用官方 API / m. 站点 / 分享链接；3) 若必须正文，需要浏览器渲染或登录态。",
            "注意：同一站点不要重复调用 web_fetch，已有摘要时直接据此作答。",
          );
          if (page.meta.description && !page.text.includes(page.meta.description)) {
            parts.push(`[meta 描述] ${page.meta.description}`);
          }
          if (input.searchFallback !== false) {
            parts.push(await searchFallback(page, signal));
          }
        }

        return { ok: page.status < 400 && page.quality !== "blocked", content: parts.join("\n"), data: page };
      } catch (err) {
        return { ok: false, content: `抓取失败: ${(err as Error).message}` };
      }
    },
  };
}

