import type { Tool, ToolResult, ToolSpec } from "./types.ts";

/**
 * 极简工具注册表：
 * - register 注册工具（重名直接报错，避免静默覆盖）
 * - specs 暴露给模型的工具描述
 * - execute 统一做参数解析、超时和异常兜底
 */
export class ToolRegistry {
  private tools = new Map<string, Tool>();

  register(tool: Tool): this {
    if (this.tools.has(tool.name)) {
      throw new Error(`tool already registered: ${tool.name}`);
    }
    this.tools.set(tool.name, tool);
    return this;
  }

  get(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  list(): Tool[] {
    return [...this.tools.values()];
  }

  specs(): ToolSpec[] {
    return this.list().map(({ name, description, parameters }) => ({
      name,
      description,
      parameters,
    }));
  }

  async execute(name: string, rawArgs: string, signal?: AbortSignal): Promise<ToolResult> {
    const tool = this.tools.get(name);
    if (!tool) {
      return { ok: false, content: `unknown tool: ${name}` };
    }

    let input: Record<string, unknown>;
    try {
      input = rawArgs.trim() ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
    } catch (err) {
      return {
        ok: false,
        content: `invalid JSON arguments for ${name}: ${(err as Error).message}`,
      };
    }

    const timeoutMs = tool.timeoutMs ?? 20_000;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error(`tool timeout after ${timeoutMs}ms`)), timeoutMs);
    const onAbort = () => ctrl.abort(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });

    try {
      return await tool.run(input, ctrl.signal);
    } catch (err) {
      return { ok: false, content: `tool ${name} failed: ${(err as Error).message}` };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }
}
