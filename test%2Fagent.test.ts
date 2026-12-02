import assert from "node:assert/strict";
import { test } from "node:test";
import { Agent } from "../src/core/agent.ts";
import { ToolRegistry } from "../src/core/tools.ts";
import { MockProvider } from "../src/core/llm.ts";
import { createDefaultPresetManager } from "../src/core/presets.ts";
import type { AgentEvent, Tool } from "../src/core/types.ts";

const fakeSearch: Tool = {
  name: "web_search",
  description: "测试用搜索工具",
  parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  async run(input) {
    return {
      ok: true,
      content: `1. DeepSeek 官网\n   https://www.deepseek.com/\n   命中：${String(input.query)}`,
      data: { query: input.query },
    };
  },
};

test("agent 循环：模型请求工具 -> 执行 -> 回填 -> 给出回答", async () => {
  const registry = new ToolRegistry().register(fakeSearch);
  const events: AgentEvent[] = [];
  const agent = new Agent({
    provider: new MockProvider(),
    tools: registry,
    onEvent: (e) => events.push(e),
  });

  const result = await agent.run("deepseek 官网");

  assert.equal(result.steps, 2);
  assert.ok(result.answer.includes("https://www.deepseek.com/"));
  assert.equal(result.messages.filter((m) => m.role === "tool").length, 1);
  assert.deepEqual(
    events.map((e) => e.type),
    ["step", "assistant", "tool_call", "tool_result", "step", "assistant", "done"],
  );
});

test("工具参数非法时返回 ok=false 且不抛异常", async () => {
  const registry = new ToolRegistry().register(fakeSearch);
  const result = await registry.execute("web_search", "{not json");
  assert.equal(result.ok, false);
  assert.ok(result.content.includes("invalid JSON"));
});

test("未注册的工具给出明确错误", async () => {
  const registry = new ToolRegistry();
  const result = await registry.execute("nope", "{}");
  assert.equal(result.ok, false);
  assert.ok(result.content.includes("unknown tool"));
});

test("preset 管理：注册、解析与工具集裁剪", () => {
  const manager = createDefaultPresetManager();
  assert.deepEqual(manager.list().map((p) => p.id), ["crawler", "search-only"]);
  assert.deepEqual(manager.resolve("crawler").tools().map((t) => t.name), ["web_search", "web_fetch"]);
  assert.deepEqual(manager.resolve("search-only").tools().map((t) => t.name), ["web_search"]);
  assert.throws(() => manager.resolve("missing"), /unknown preset/);
  assert.throws(() => manager.register(manager.resolve("crawler")), /already registered/);
});

