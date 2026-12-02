import type { AgentEvent, ModelProvider } from "./types.ts";
import type { Session } from "./session.ts";
import type { ToolRegistry } from "./tools.ts";

export interface AgentLoopOptions {
  session: Session;
  provider: ModelProvider;
  tools: ToolRegistry;
  maxSteps?: number;
  onEvent?: (event: AgentEvent) => void;
}

export interface AgentLoopResult {
  answer: string;
  steps: number;
}

/**
 * Agent 主循环：模型 -> 工具 -> 模型。
 * 单独成文件，方便替换策略（例如多 agent、并行工具调用）。
 */
export async function runAgentLoop(
  options: AgentLoopOptions,
  signal?: AbortSignal,
): Promise<AgentLoopResult> {
  const { session, provider, tools } = options;
  const maxSteps = options.maxSteps ?? 6;
  const onEvent = options.onEvent ?? (() => {});

  for (let step = 1; step <= maxSteps; step += 1) {
    onEvent({ type: "step", step });

    const response = await provider.chat(
      { messages: session.toRequestMessages(), tools: tools.specs(), temperature: 0.2 },
      signal,
    );
    const message = response.message;
    session.append(message);
    onEvent({ type: "assistant", step, text: message.content });

    const calls = message.toolCalls ?? [];
    if (calls.length === 0) {
      onEvent({ type: "done", step, text: message.content });
      return { answer: message.content, steps: step };
    }

    for (const call of calls) {
      onEvent({ type: "tool_call", step, name: call.name, text: call.arguments });
      const result = await tools.execute(call.name, call.arguments, signal);
      session.append({
        role: "tool",
        toolCallId: call.id,
        name: call.name,
        content: result.content,
      });
      onEvent({ type: "tool_result", step, name: call.name, text: result.content, data: result });
    }
  }

  const answer = `已达到最大推理步数（${maxSteps}），请缩小问题范围后重试。`;
  onEvent({ type: "error", text: answer });
  return { answer, steps: maxSteps };
}
