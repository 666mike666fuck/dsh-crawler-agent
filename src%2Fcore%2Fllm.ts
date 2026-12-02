import type { ChatRequest, ChatResponse, Message, ModelProvider, ToolCall } from "./types.ts";

interface DeepSeekToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

interface DeepSeekMessage {
  role: string;
  content: string | null;
  tool_calls?: DeepSeekToolCall[];
  tool_call_id?: string;
}

export interface DeepSeekOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

function toDeepSeekMessages(messages: Message[]): DeepSeekMessage[] {
  return messages.map((m) => {
    if (m.role === "tool") {
      return { role: "tool", content: m.content, tool_call_id: m.toolCallId ?? "" };
    }
    if (m.role === "assistant" && m.toolCalls?.length) {
      return {
        role: "assistant",
        content: m.content || null,
        tool_calls: m.toolCalls.map((c) => ({
          id: c.id,
          type: "function" as const,
          function: { name: c.name, arguments: c.arguments },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });
}

function fromDeepSeekToolCalls(calls: DeepSeekToolCall[] | undefined): ToolCall[] {
  if (!calls?.length) return [];
  return calls.map((c) => ({
    id: c.id,
    name: c.function.name,
    arguments: c.function.arguments,
  }));
}

/**
 * LLM 层：把 DeepSeek（OpenAI 兼容）与离线 mock 统一成 ModelProvider。
 * core 只依赖 ModelProvider.chat()，不关心底层是真实 API 还是回放。
 */
export class DeepSeekProvider implements ModelProvider {
  readonly name = "deepseek";
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(options: DeepSeekOptions = {}) {
    const key = options.apiKey ?? process.env.DEEPSEEK_API_KEY ?? "";
    if (!key) {
      throw new Error(
        "缺少 DEEPSEEK_API_KEY。请先 `export DEEPSEEK_API_KEY=sk-...`，或使用 --mock 离线模式。",
      );
    }
    this.apiKey = key;
    this.baseUrl = options.baseUrl ?? process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com";
    this.model = options.model ?? process.env.DEEPSEEK_MODEL ?? "deepseek-chat";
  }

  async chat(request: ChatRequest, signal?: AbortSignal): Promise<ChatResponse> {
    const body = {
      model: this.model,
      messages: toDeepSeekMessages(request.messages),
      temperature: request.temperature ?? 0.2,
      tools: request.tools.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: t.parameters },
      })),
    };

    const resp = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    });

    if (!resp.ok) {
      const detail = await resp.text();
      throw new Error(`DeepSeek API ${resp.status}: ${detail.slice(0, 300)}`);
    }

    const json = (await resp.json()) as {
      choices: { message: DeepSeekMessage }[];
      usage?: { prompt_tokens: number; completion_tokens: number };
    };
    const choice = json.choices[0];
    if (!choice) throw new Error("DeepSeek API 返回了空的 choices");

    return {
      message: {
        role: "assistant",
        content: choice.message.content ?? "",
        toolCalls: fromDeepSeekToolCalls(choice.message.tool_calls),
      },
      usage: json.usage
        ? { promptTokens: json.usage.prompt_tokens, completionTokens: json.usage.completion_tokens }
        : undefined,
    };
  }
}

/**
 * 离线 provider：第一轮固定发起一次 web_search，拿到工具结果后拼一段摘要。
 * 用于没有 API key 时跑通 core 全链路，以及单元测试。
 */
export class MockProvider implements ModelProvider {
  readonly name = "mock";
  private callSeq = 0;

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const last = request.messages[request.messages.length - 1];
    const userText = [...request.messages].reverse().find((m) => m.role === "user")?.content ?? "";

    if (last?.role === "tool") {
      const lines = last.content.split("\n").filter(Boolean).slice(0, 5);
      const answer = [
        `【mock 模式】已收到工具 ${last.name} 的结果，共 ${lines.length} 行摘要：`,
        ...lines.map((l, i) => `${i + 1}. ${l.slice(0, 160)}`),
        "（配置 DEEPSEEK_API_KEY 后同一套 core 会改由 DeepSeek 生成回答）",
      ].join("\n");
      return { message: { role: "assistant", content: answer } };
    }

    const hasSearch = request.tools.some((t) => t.name === "web_search");
    if (hasSearch) {
      const call: ToolCall = {
        id: `mock-call-${++this.callSeq}`,
        name: "web_search",
        arguments: JSON.stringify({ query: userText.slice(0, 80), limit: 5 }),
      };
      return {
        message: {
          role: "assistant",
          content: `我先搜索一下「${userText}」`,
          toolCalls: [call],
        },
      };
    }

    return { message: { role: "assistant", content: `【mock】没有可用工具，收到：${userText}` } };
  }
}

/** provider 工厂：preset 通过它决定使用真实 API 还是离线回放 */
export function createProvider(options: { mock: boolean }): ModelProvider {
  return options.mock ? new MockProvider() : new DeepSeekProvider();
}
