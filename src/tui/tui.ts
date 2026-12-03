#!/usr/bin/env node
/**
 * 极简 TUI（实验四）：readline + 彩色事件流
 * 命令：
 *   /help                 帮助
 *   /tools                当前 preset 的工具
 *   /preset <id>          切换 preset
 *   /mock on|off          切换离线/真实 provider
 *   /clear                清空上下文
 *   /exit                 退出
 */
import readline from "node:readline";
import { Agent } from "../core/agent.ts";
import { ToolRegistry } from "../core/tools.ts";
import { createDefaultPresetManager } from "../core/presets.ts";

const C = {
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  cyan: (s: string) => `\x1b[36m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
};

const manager = createDefaultPresetManager();
let presetId = process.env.DSH_PRESET ?? "crawler";
let mock = process.env.DSH_MOCK === "1" || !process.env.DEEPSEEK_API_KEY;

function buildAgent(): { agent: Agent; registry: ToolRegistry } {
  const preset = manager.resolve(presetId);
  const registry = new ToolRegistry();
  for (const tool of preset.tools()) registry.register(tool);
  const agent = new Agent({
    provider: preset.createProvider({ mock }),
    tools: registry,
    systemPrompt: preset.systemPrompt,
    onEvent(event) {
      if (event.type === "step") process.stdout.write(C.dim(`\r· step ${event.step} `));
      if (event.type === "tool_call") {
        process.stdout.write(`\n${C.cyan("[tool]")} ${event.name} ${C.dim(String(event.text).slice(0, 120))}\n`);
      }
      if (event.type === "tool_result") {
        const text = String(event.text ?? "");
        const firstLine = text.split("\n").slice(0, 3).join("\n  ");
        process.stdout.write(`${C.yellow("[result]")} ${firstLine.slice(0, 300)}\n`);
      }
      if (event.type === "error") process.stdout.write(`\n${C.red("[error]")} ${event.text}\n`);
    },
  });
  return { agent, registry };
}

let current = buildAgent();

console.log(C.bold("dsh-crawler-agent TUI") + C.dim(` · preset=${presetId} · provider=${mock ? "mock" : "deepseek"}`));
console.log(C.dim("/help 查看命令，直接输入问题即可"));
console.log(C.dim("─".repeat(64)));

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: C.green("你> ") });
rl.prompt();

let busy = false;

rl.on("line", async (line) => {
  const input = line.trim();
  if (!input) return rl.prompt();

  if (input.startsWith("/")) {
    const [cmd, arg] = input.split(/\s+/, 2);
    if (cmd === "/exit" || cmd === "/quit") return rl.close();
    if (cmd === "/help") {
      console.log("/tools | /preset <id> | /mock on|off | /clear | /exit");
    } else if (cmd === "/tools") {
      console.log(C.dim("tools: ") + current.registry.list().map((t) => t.name).join(", "));
    } else if (cmd === "/preset") {
      try {
        manager.resolve(arg ?? "");
        presetId = arg ?? presetId;
        current = buildAgent();
        console.log(C.dim(`preset -> ${presetId}`));
      } catch (err) {
        console.log(C.red((err as Error).message));
      }
    } else if (cmd === "/mock") {
      mock = arg === "on" ? true : arg === "off" ? false : !mock;
      current = buildAgent();
      console.log(C.dim(`mock -> ${mock}`));
    } else if (cmd === "/clear") {
      current.agent.reset();
      console.log(C.dim("上下文已清空"));
    } else {
      console.log(C.red(`未知命令: ${cmd}`));
    }
    return rl.prompt();
  }

  if (busy) {
    console.log(C.red("上一条还在处理中…"));
    return rl.prompt();
  }

  busy = true;
  const started = Date.now();
  try {
    const result = await current.agent.run(input);
    console.log(`\n${C.bold("助手>")} ${result.answer}\n${C.dim(`(${result.steps} steps, ${Date.now() - started}ms)`)}`);
  } catch (err) {
    console.log(C.red(`请求失败: ${(err as Error).message}`));
  } finally {
    busy = false;
    if (inputClosed) { exitIfClosed(); return; }
    rl.prompt();
  }
});

let inputClosed = false;
rl.on("close", () => {
  inputClosed = true;
  if (busy) {
    console.log(C.dim("\n(输入已结束，等待当前回答完成…)"));
    return;
  }
  console.log(C.dim("\nbye"));
  process.exit(0);
});

// 处理完一轮后，如果输入已经关闭（例如通过管道喂入问题），直接退出
function exitIfClosed() {
  if (inputClosed && !busy) {
    console.log(C.dim("\nbye"));
    process.exit(0);
  }
}

