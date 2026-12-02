import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeEntities, extractTitle, htmlToText } from "../src/tools/webFetch.ts";

test("decodeEntities 处理命名实体和数字实体", () => {
  assert.equal(decodeEntities("a &amp; b &lt;tag&gt; &#65; &#x42;"), "a & b <tag> A B");
  assert.equal(decodeEntities("&nbsp;&hellip;"), " …");
});

test("extractTitle 提取并压缩空白", () => {
  assert.equal(extractTitle("<html><head><title>  DeepSeek\n 官方 </title></head></html>"), "DeepSeek 官方");
  assert.equal(extractTitle("<html></html>"), "");
});

test("htmlToText 去掉脚本样式并保留段落", () => {
  const html = `
    <html><head><style>.a{color:red}</style><script>var x = 1;</script></head>
    <body>
      <h1>标题</h1>
      <p>第一段&nbsp;文本</p>
      <div>第二段 <a href="/x">链接</a></div>
      <ul><li>条目一</li><li>条目二</li></ul>
    </body></html>`;
  const text = htmlToText(html);
  assert.ok(!text.includes("var x"), "脚本内容应被移除");
  assert.ok(!text.includes("color:red"), "样式内容应被移除");
  assert.ok(text.includes("第一段 文本"));
  assert.ok(text.includes("条目一"));
  assert.ok(text.split("\n").length >= 3, "应保留多行结构");
});
