import type { Message } from "./types.ts";

/**
 * 会话层：只负责消息序列的持有、追加、快照与回滚。
 * 与 LLM、工具执行解耦，便于单独测试与持久化（toJSON 可直接落盘为 session.json）。
 */
export class Session {
  private readonly systemPrompt: string;
  private messages: Message[] = [];

  constructor(systemPrompt: string) {
    this.systemPrompt = systemPrompt;
  }

  get history(): readonly Message[] {
    return this.messages;
  }

  get size(): number {
    return this.messages.length;
  }

  append(message: Message): void {
    this.messages.push(message);
  }

  /** 清空对话，但保留系统提示 */
  reset(): void {
    this.messages = [];
  }

  /** 导出为可落盘的纯数据快照 */
  toJSON(): { systemPrompt: string; messages: Message[] } {
    return { systemPrompt: this.systemPrompt, messages: this.messages };
  }

  /** 取出要发给模型的完整消息序列（system 在前） */
  toRequestMessages(): Message[] {
    return [{ role: "system", content: this.systemPrompt }, ...this.messages];
  }
}
