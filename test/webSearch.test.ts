import assert from "node:assert/strict";
import { test } from "node:test";
import {
  dedupeHits,
  normalizeDdgUrl,
  parseBing,
  parseDuckDuckGo,
} from "../src/tools/webSearch.ts";

const DDG_HTML = `
<div class="result results_links results_links_deep web-result">
  <div class="links_main links_deep result__body">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fapi-docs.deepseek.com%2F&amp;rut=1">DeepSeek API Docs</a>
    </h2>
    <a class="result__snippet" href="#">官方 API 文档，包含 chat completions 说明</a>
  </div>
</div>
<div class="result results_links results_links_deep web-result">
  <div class="links_main links_deep result__body">
    <h2 class="result__title">
      <a rel="nofollow" class="result__a" href="https://platform.deepseek.com/">DeepSeek 开放平台</a>
    </h2>
    <a class="result__snippet" href="#">控制台与 API key 管理</a>
  </div>
</div>`;

const BING_HTML = `
<ol id="b_results">
  <li class="b_algo"><h2><a href="https://www.deepseek.com/">DeepSeek</a></h2><p>深度求索官网</p></li>
  <li class="b_algo"><h2><a href="https://api-docs.deepseek.com/zh-cn/">API 文档</a></h2><p>中文文档</p></li>
</ol>`;

test("parseDuckDuckGo 解析标题/链接/摘要并还原重定向", () => {
  const hits = parseDuckDuckGo(DDG_HTML);
  assert.equal(hits.length, 2);
  assert.equal(hits[0]?.url, "https://api-docs.deepseek.com/");
  assert.equal(hits[0]?.title, "DeepSeek API Docs");
  assert.ok(hits[0]?.snippet.includes("chat completions"));
  assert.equal(hits[0]?.backend, "duckduckgo");
});

test("parseBing 解析 b_algo 结果", () => {
  const hits = parseBing(BING_HTML);
  assert.equal(hits.length, 2);
  assert.equal(hits[1]?.url, "https://api-docs.deepseek.com/zh-cn/");
  assert.equal(hits[1]?.snippet, "中文文档");
});

test("normalizeDdgUrl 处理非重定向链接与非法链接", () => {
  assert.equal(normalizeDdgUrl("https://example.com/a"), "https://example.com/a");
  assert.equal(normalizeDdgUrl("//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fb"), "https://example.com/b");
});

test("dedupeHits 按 URL 去重并截断", () => {
  const hits = [
    { title: "a", url: "https://example.com/x/", snippet: "", backend: "duckduckgo" },
    { title: "a2", url: "https://example.com/x#top", snippet: "", backend: "bing" },
    { title: "b", url: "https://example.com/y", snippet: "", backend: "bing" },
  ];
  const merged = dedupeHits(hits, 5);
  assert.equal(merged.length, 2);
  assert.equal(merged[0]?.title, "a");
  assert.equal(dedupeHits(hits, 1).length, 1);
});
