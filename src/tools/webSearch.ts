import type { Tool, ToolResult } from "../core/types.ts";
import { decodeEntities } from "./webFetch.ts";

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 dsh-crawler/0.1";

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  backend: string;
}

export interface SearchOptions {
  limit?: number;
  timeoutMs?: number;
  backends?: string[];
  signal?: AbortSignal;
}

type Backend = { name: string; search(query: string, signal: AbortSignal): Promise<SearchHit[]> };

function stripTags(input: string): string {
  return decodeEntities(input.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** DuckDuckGo 重定向链接还原：//duckduckgo.com/l/?uddg=<encoded> */
export function normalizeDdgUrl(href: string): string {
  const full = href.startsWith("//") ? `https:${href}` : href;
  try {
    const u = new URL(full);
    const uddg = u.searchParams.get("uddg");
    return uddg ? decodeURIComponent(uddg) : full;
  } catch {
    return full;
  }
}

export function parseDuckDuckGo(html: string, limit = 10): SearchHit[] {
  const hits: SearchHit[] = [];
  const blocks = html.split(/<div[^>]+class="[^"]*result\b[^"]*"[^>]*>/i).slice(1);
  for (const block of blocks) {
    const link = /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
    if (!link) continue;
    const snippet = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(a|div|span)>/i.exec(block);
    hits.push({
      title: stripTags(link[2] ?? ""),
      url: normalizeDdgUrl(link[1] ?? ""),
      snippet: snippet ? stripTags(snippet[1] ?? "") : "",
      backend: "duckduckgo",
    });
    if (hits.length >= limit) break;
  }
  return hits;
}

export function parseBing(html: string, limit = 10): SearchHit[] {
  const hits: SearchHit[] = [];
  const blocks = html.split(/<li class="b_algo"/i).slice(1);
  for (const block of blocks) {
    const link = /<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
    if (!link) continue;
    const para = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(block);
    hits.push({
      title: stripTags(link[2] ?? ""),
      url: decodeEntities(link[1] ?? ""),
      snippet: para ? stripTags(para[1] ?? "") : "",
      backend: "bing",
    });
    if (hits.length >= limit) break;
  }
  return hits;
}

const duckduckgo: Backend = {
  name: "duckduckgo",
  async search(query, signal) {
    const resp = await fetch("https://html.duckduckgo.com/html/", {
      method: "POST",
      headers: {
        "user-agent": USER_AGENT,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ q: query }).toString(),
      signal,
    });
    if (!resp.ok) throw new Error(`duckduckgo HTTP ${resp.status}`);
    return parseDuckDuckGo(await resp.text());
  },
};

const bing: Backend = {
  name: "bing",
  async search(query, signal) {
    const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=zh-CN`;
    const resp = await fetch(url, { headers: { "user-agent": USER_AGENT }, signal });
    if (!resp.ok) throw new Error(`bing HTTP ${resp.status}`);
    return parseBing(await resp.text());
  },
};

/** 可选：Tavily（需要 TAVILY_API_KEY），作为第三方 agent search 后端 */
const tavily: Backend = {
  name: "tavily",
  async search(query, signal) {
    const key = process.env.TAVILY_API_KEY;
    if (!key) return [];
    const resp = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ api_key: key, query, max_results: 5 }),
      signal,
    });
    if (!resp.ok) throw new Error(`tavily HTTP ${resp.status}`);
    const json = (await resp.json()) as { results?: { title: string; url: string; content: string }[] };
    return (json.results ?? []).map((r) => ({
      title: r.title,
      url: r.url,
      snippet: r.content.slice(0, 240),
      backend: "tavily",
    }));
  },
};

const ALL_BACKENDS: Backend[] = [duckduckgo, bing, tavily];

export function dedupeHits(hits: SearchHit[], limit: number): SearchHit[] {
  const seen = new Set<string>();
  const merged: SearchHit[] = [];
  for (const hit of hits) {
    const key = hit.url.replace(/[#?].*$/, "").replace(/\/$/, "").toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(hit);
    if (merged.length >= limit) break;
  }
  return merged;
}

/**
 * 多后端并行搜索：任一后端失败不影响其它后端。
 * 结果按后端顺序交错合并后去重，保证首条来自主后端。
 */
export async function webSearch(query: string, options: SearchOptions = {}): Promise<{
  hits: SearchHit[];
  errors: string[];
}> {
  const limit = options.limit ?? 5;
  const names = options.backends ?? ["duckduckgo", "bing"];
  const selected = ALL_BACKENDS.filter((b) => names.includes(b.name));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error("search timeout")), options.timeoutMs ?? 15_000);
  const onAbort = () => ctrl.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const settled = await Promise.allSettled(selected.map((b) => b.search(query, ctrl.signal)));
    const errors: string[] = [];
    const perBackend: SearchHit[][] = [];
    settled.forEach((res, i) => {
      const name = selected[i]?.name ?? "unknown";
      if (res.status === "fulfilled") perBackend.push(res.value);
      else errors.push(`${name}: ${(res.reason as Error).message}`);
    });

    const interleaved: SearchHit[] = [];
    const maxLen = Math.max(0, ...perBackend.map((r) => r.length));
    for (let i = 0; i < maxLen; i += 1) {
      for (const list of perBackend) {
        const hit = list[i];
        if (hit) interleaved.push(hit);
      }
    }
    return { hits: dedupeHits(interleaved, limit), errors };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}

export function createWebSearchTool(): Tool {
  return {
    name: "web_search",
    description: "用 DuckDuckGo / Bing 多后端并行搜索互联网，返回标题、URL 和摘要，用于定位信息源。",
    timeoutMs: 25_000,
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "搜索关键词" },
        limit: { type: "number", description: "返回条数，默认 5" },
      },
      required: ["query"],
      additionalProperties: false,
    },
    async run(input): Promise<ToolResult> {
      const query = String(input.query ?? "").trim();
      if (!query) return { ok: false, content: "query 不能为空" };
      const limit = Math.min(Math.max(Number(input.limit ?? 5), 1), 10);
      try {
        const { hits, errors } = await webSearch(query, { limit });
        const lines = hits.map(
          (h, i) => `${i + 1}. ${h.title}\n   ${h.url}\n   ${h.snippet}`,
        );
        const warn = errors.length ? `\n\n[部分后端失败] ${errors.join(" | ")}` : "";
        return {
          ok: hits.length > 0,
          content: hits.length
            ? `搜索「${query}」命中 ${hits.length} 条：\n${lines.join("\n")}${warn}`
            : `搜索「${query}」没有命中结果。${warn}`,
          data: { hits, errors },
        };
      } catch (err) {
        return { ok: false, content: `搜索失败: ${(err as Error).message}` };
      }
    },
  };
}
