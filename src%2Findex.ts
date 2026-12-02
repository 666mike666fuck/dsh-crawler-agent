#!/usr/bin/env node
/**
 * 非交互入口：一条命令跑完 agent（实验三/四的端到端验证）
 * 用法:
 *   node src/index.ts "deepseek 官方文档地址"           # 需要 DEEPSEEK_API_KEY
 *   node src/index.ts "..." --mock                     # 离线跑通 core 链路
 *   node src/index.ts "..." --preset search-only
 */
import { Agent } from "./core/agent.ts";
import { ToolRegistry } from "./core/tools.ts";
import { createDefaultPresetManager } from "./core/presets.ts";

const argv = process.argv.slice(2);
const mock = argv.includes("--mock");
const verbose = argv.includes("--verbose");
const presetIdx = argv.indexOf("--preset");
const presetId = presetIdx >= 0 ? argv[presetIdx + 1] : "crawler";
const question = argv
  .filter((arg, index) => !arg.startsWith("--") && !(presetIdx >= 0 && index === presetIdx + 1))
  .join(" ")
  .trim();

if (!question) {
  console.error('用法: node src/index.ts "你的问题" [--mock] [--preset crawler] [--verbose]');
  process.exit(2);
}

const manager = createDefaultPresetManager();
const preset = manager.resolve(presetId);
const registry = new ToolRegistry();
for (const tool of preset.tools()) registry.register(tool);

console.log(`[preset] ${preset.id} — ${preset.title}`);
console.log(`[preset] tools: ${registry.list().map((t) => t.name).join(", ")}`);
console.log(`[provider] ${mock ? "mock (离线)" : "deepseek"}`);
console.log(`[agent] 问题: ${question}\n`);

const agent = new Agent({
  provider: preset.createProvider({ mock }),
  tools: registry,
  systemPrompt: preset.systemPrompt,
  onEvent(event) {
    if (!verbose) return;
    if (event.type === "step") console.log(`\n--- step ${event.step} ---`);
    if (event.type === "tool_call") console.log(`[tool_call] ${event.name} ${event.text}`);
    if (event.type === "tool_result") console.log(`[tool_result] ${String(event.text).slice(0, 400)}`);
  },
});

try {
  const result = await agent.run(question);
  console.log("\n=== 最终回答 ===");
  console.log(result.answer);
  console.log(`\n(steps=${result.steps})`);
} catch (err) {
  console.error(`[error] ${(err as Error).message}`);
  process.exitCode = 1;
}
