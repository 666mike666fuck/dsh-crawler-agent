import type { Tool, ToolResult } from "../core/types.ts";

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 dsh-crawler/0.1";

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

export interface FetchResult {
  url: string;
  status: number;
  contentType: string;
  title: string;
  text: string;
  bytes: number;
  elapsedMs: number;
}

export async function fetchPage(
  url: string,
  options: { maxChars?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<FetchResult> {
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error("fetch timeout")), options.timeoutMs ?? 15_000);
  const onAbort = () => ctrl.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const resp = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
      signal: ctrl.signal,
    });
    const contentType = resp.headers.get("content-type") ?? "";
    const raw = await resp.text();
    const html = contentType.includes("html") || raw.trimStart().startsWith("<")
      ? raw
      : "";
    const text = html ? htmlToText(html) : raw.trim();
    const maxChars = options.maxChars ?? 6000;

    return {
      url: resp.url || url,
      status: resp.status,
      contentType,
      title: html ? extractTitle(html) : "",
      text: text.length > maxChars ? `${text.slice(0, maxChars)}\n…(截断)` : text,
      bytes: Buffer.byteLength(raw, "utf8"),
      elapsedMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

/** 注册给模型的 web_fetch 工具 */
export function createWebFetchTool(): Tool {
  return {
    name: "web_fetch",
    description: "抓取一个网页并返回标题与正文纯文本（最多 6000 字），用于阅读搜索结果里的具体页面。",
    timeoutMs: 25_000,
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "要抓取的完整 http(s) URL" },
        maxChars: { type: "number", description: "最多返回多少字符，默认 6000" },
      },
      required: ["url"],
      additionalProperties: false,
    },
    async run(input): Promise<ToolResult> {
      const url = String(input.url ?? "").trim();
      if (!/^https?:\/\//i.test(url)) {
        return { ok: false, content: `不是合法的 http(s) URL: ${url}` };
      }
      const maxChars = Number(input.maxChars ?? 6000);
      try {
        const page = await fetchPage(url, { maxChars });
        const header = `# ${page.title || "(无标题)"}\nURL: ${page.url}\nHTTP ${page.status} · ${page.bytes} bytes · ${page.elapsedMs}ms\n\n`;
        return { ok: page.status < 400, content: header + page.text, data: page };
      } catch (err) {
        return { ok: false, content: `抓取失败: ${(err as Error).message}` };
      }
    },
  };
}
