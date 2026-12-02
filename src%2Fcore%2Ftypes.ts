/**
 * 最小 core 的基础类型定义。
 * 只依赖标准库，保证可以被 TUI、CLI 和测试共同复用。
 */

export type Role = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  /** 原始 JSON 参数（模型给出的字符串，执行前由 registry 解析） */
  arguments: string;
}

export interface Message {
  role: Role;
  content: string;
  /** assistant 消息里模型请求调用的工具 */
  toolCalls?: ToolCall[];
  /** tool 消息对应的调用 id */
  toolCallId?: string;
  name?: string;
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema，交给模型做参数约束 */
  parameters: Record<string, unknown>;
  /** 单次调用的超时时间，毫秒 */
  timeoutMs?: number;
}

export interface ToolResult {
  ok: boolean;
  /** 回填给模型的内容，保持纯文本，方便模型消费 */
  content: string;
  /** 结构化结果，供 TUI/日志使用 */
  data?: unknown;
}

export interface Tool extends ToolSpec {
  run(input: Record<string, unknown>, signal?: AbortSignal): Promise<ToolResult>;
}

export interface ChatRequest {
  messages: Message[];
  tools: ToolSpec[];
  temperature?: number;
}

export interface ChatResponse {
  message: Message;
  usage?: { promptTokens: number; completionTokens: number };
}

export interface ModelProvider {
  readonly name: string;
  chat(request: ChatRequest, signal?: AbortSignal): Promise<ChatResponse>;
}

export interface AgentEvent {
  type: "step" | "tool_call" | "tool_result" | "assistant" | "done" | "error";
  step?: number;
  name?: string;
  text?: string;
  data?: unknown;
}
