#!/usr/bin/env node
/**
 * 单页抓取 CLI（实验二：网页 fetch 任务）
 * 用法: node src/cli/fetch.ts https://example.com [maxChars]
 */
import { fetchPage } from "../tools/webFetch.ts";

const [, , rawUrl, rawMax] = process.argv;
if (!rawUrl) {
  console.error("用法: node src/cli/fetch.ts <url> [maxChars]");
  process.exit(2);
}

const url = rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`;
const maxChars = Number(rawMax ?? 800);

console.log(`[fetch] GET ${url}`);
const t0 = Date.now();
const page = await fetchPage(url, { maxChars });
console.log(`[fetch] HTTP ${page.status} ${page.contentType} ${page.bytes} bytes in ${page.elapsedMs}ms`);
console.log(`[fetch] title: ${page.title || "(无)"}`);
console.log(`[fetch] 正文前 ${Math.min(maxChars, page.text.length)} 字：`);
console.log("-".repeat(60));
console.log(page.text);
console.log("-".repeat(60));
console.log(`[fetch] done in ${Date.now() - t0}ms`);
