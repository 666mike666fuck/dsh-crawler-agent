import type { AgentEvent, Message, ModelProvider } from "./types.ts";
import type { ToolRegistry } from "./tools.ts";
import { Session } from "./session.ts";
import { runAgentLoop } from "./agent-loop.ts";

export interface AgentOptions {
  provider: ModelProvider;
  tools: ToolRegistry;
  systemPrompt?: string;
  /** 防止模型无限调用工具 */
  maxSteps?: number;
  onEvent?: (event: AgentEvent) => void;
}

export interface AgentRunResult {
  answer: string;
  messages: readonly Message[];
  steps: number;
}

const DEFAULT_SYSTEM_PROMPT = [
  "你是一个数据爬虫课程里的最小 agent。",
  "你可以调用 web_search 搜索互联网，调用 web_fetch 抓取网页正文。",
  "需要事实性信息时先搜索，再抓取最相关的链接；答案里给出信息来源 URL。",
  "如果 web_fetch 对某个站点失败（例如抖音、微博等需要 JS 渲染或登录），最多换一次链接，随后直接用搜索摘要回答，不要反复重试。",
].join("\n");

/**
 * Agent 门面：把 Session、LLM provider、工具注册表与主循环组装起来。
 * 外部只需要 new Agent({...}).run(question)。
 */
export class Agent {
  private readonly provider: ModelProvider;
  private readonly tools: ToolRegistry;
  private readonly maxSteps: number;
  private readonly onEvent: (event: AgentEvent) => void;
  private readonly session: Session;

  constructor(options: AgentOptions) {
    this.provider = options.provider;
    this.tools = options.tools;
    this.maxSteps = options.maxSteps ?? 6;
    this.onEvent = options.onEvent ?? (() => {});
    this.session = new Session(options.systemPrompt ?? DEFAULT_SYSTEM_PROMPT);
  }

  get history(): readonly Message[] {
    return this.session.history;
  }

  reset(): void {
    this.session.reset();
  }

  async run(input: string, signal?: AbortSignal): Promise<AgentRunResult> {
    this.session.append({ role: "user", content: input });
    const { answer, steps } = await runAgentLoop(
      {
        session: this.session,
        provider: this.provider,
        tools: this.tools,
        maxSteps: this.maxSteps,
        onEvent: this.onEvent,
      },
      signal,
    );
    return { answer, messages: this.session.history, steps };
  }
}

