import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decodeEntities,
  detectBlock,
  extractEmbeddedState,
  extractMeta,
  extractTitle,
  htmlToText,
  qualityOf,
} from "../src/tools/webFetch.ts";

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

test("extractMeta 解析 description 与 og 标签（属性顺序无关）", () => {
  const html = `
    <html><head>
      <title>小红书 - 你的生活兴趣社区</title>
      <meta name="description" content="小红书是年轻人的生活方式平台">
      <meta content="标题来自 og" property="og:title">
      <meta property="og:description" content="og 描述">
      <script type="application/ld+json">{"@type":"VideoObject"}</script>
    </head></html>`;
  const meta = extractMeta(html);
  assert.equal(meta.title, "小红书 - 你的生活兴趣社区");
  assert.equal(meta.description, "小红书是年轻人的生活方式平台");
  assert.equal(meta.ogTitle, "标题来自 og");
  assert.equal(meta.ogDescription, "og 描述");
  assert.equal(meta.jsonLdCount, 1);
});

test("detectBlock 识别抖音 JS 壳 / 微博访客系统 / 验证码页 / 空正文", () => {
  assert.equal(detectBlock('<script>var glb;(glb="undefined"==typeof window?global:window)._$jsvmprt=function(){}', "").reason, "js_challenge");
  assert.equal(detectBlock("<title>Sina Visitor System</title>", "请稍候").reason, "visitor_system");
  assert.equal(detectBlock("<div>请完成人机验证后继续</div>", "请完成人机验证后继续").reason, "captcha");
  assert.equal(detectBlock("<div>hi</div>", "hi").reason, "empty");
  assert.equal(detectBlock("<article>" + "正文".repeat(200) + "</article>", "正文".repeat(200)).reason, null);
});

test("qualityOf 区分 ok / thin / blocked", () => {
  assert.equal(qualityOf("x".repeat(500), null), "ok");
  assert.equal(qualityOf("短", null), "thin");
  assert.equal(qualityOf("", "js_challenge"), "blocked");
});

test("extractEmbeddedState 从 __INITIAL_STATE__ 挖出可读字段", () => {
  const state = {
    noteDetailMap: {
      "123": {
        title: "周末去哪玩",
        desc: "海口骑楼老街一日游攻略",
        user: { nickname: "小明" },
      },
    },
  };
  const html = `<script>window.__INITIAL_STATE__=${JSON.stringify(state)};</script>`;
  const text = extractEmbeddedState(html);
  assert.ok(text.includes("周末去哪玩"), text);
  assert.ok(text.includes("海口骑楼老街一日游攻略"), text);
});

test("extractEmbeddedState 支持 URL 编码的 RENDER_DATA", () => {
  const payload = encodeURIComponent(JSON.stringify({ page: { title: "抖音热点榜", desc: "实时热点" } }));
  const html = `<script id="RENDER_DATA" type="application/json">${payload}</script>`;
  const text = extractEmbeddedState(html);
  assert.ok(text.includes("抖音热点榜"), text);
});
