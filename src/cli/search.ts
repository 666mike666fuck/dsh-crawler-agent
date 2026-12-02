#!/usr/bin/env node
/**
 * 多后端搜索 CLI（实验四：websearch tool 的底层能力）
 * 用法: node src/cli/search.ts "关键词" [limit]
 */
import { webSearch } from "../tools/webSearch.ts";

const [, , ...args] = process.argv;
const limitArg = args.find((a) => /^\d+$/.test(a));
const query = args.filter((a) => a !== limitArg).join(" ").trim();

if (!query) {
  console.error('用法: node src/cli/search.ts "关键词" [limit]');
  process.exit(2);
}

console.log(`[search] query="${query}" backends=duckduckgo,bing`);
const t0 = Date.now();
const { hits, errors } = await webSearch(query, { limit: Number(limitArg ?? 5) });

hits.forEach((hit, i) => {
  console.log(`\n${i + 1}. ${hit.title}`);
  console.log(`   URL: ${hit.url}`);
  console.log(`   摘要: ${hit.snippet.slice(0, 200)}`);
  console.log(`   来源: ${hit.backend}`);
});
if (errors.length) console.log(`\n[search] 部分后端失败: ${errors.join(" | ")}`);
console.log(`\n[search] 共 ${hits.length} 条，用时 ${Date.now() - t0}ms`);
