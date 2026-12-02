import type { ModelProvider, Tool } from "./types.ts";
import { MockProvider, DeepSeekProvider } from "./llm.ts";
import { createWebSearchTool } from "../tools/webSearch.ts";
import { createWebFetchTool } from "../tools/webFetch.ts";

/**
 * preset = 一个可复用的“系统提示 + 工具集 + provider 工厂”组合。
 * 对应 dsh 里的 preset 插件管理：注册 -> 解析 -> 由 preset 组装 agent。
 */
export interface Preset {
  id: string;
  title: string;
  description: string;
  systemPrompt: string;
  tools(): Tool[];
  createProvider(options: { mock: boolean }): ModelProvider;
}

export class PresetManager {
  private presets = new Map<string, Preset>();

  register(preset: Preset): this {
    if (this.presets.has(preset.id)) throw new Error(`preset already registered: ${preset.id}`);
    this.presets.set(preset.id, preset);
    return this;
  }

  resolve(id: string): Preset {
    const preset = this.presets.get(id);
    if (!preset) throw new Error(`unknown preset: ${id}（可用: ${[...this.presets.keys()].join(", ")}）`);
    return preset;
  }

  list(): Preset[] {
    return [...this.presets.values()];
  }
}

const BASE_PROMPT = [
  "你是一个数据爬虫课程里的最小 agent。",
  "需要事实性信息时先调用 web_search 搜索，再对最相关的 1-2 个链接调用 web_fetch 阅读正文。",
  "回答使用中文，并列出信息来源 URL；不要编造未在网页中出现的内容。",
].join("\n");

export const crawlerPreset: Preset = {
  id: "crawler",
  title: "爬虫检索 agent",
  description: "web_search + web_fetch 的标准组合，适合回答需要联网核实的问题。",
  systemPrompt: BASE_PROMPT,
  tools: () => [createWebSearchTool(), createWebFetchTool()],
  createProvider: ({ mock }) => (mock ? new MockProvider() : new DeepSeekProvider()),
};

export const searchOnlyPreset: Preset = {
  id: "search-only",
  title: "纯搜索",
  description: "只注册 web_search，演示 preset 对工具集的裁剪能力。",
  systemPrompt: `${BASE_PROMPT}\n本次只允许使用 web_search，不要抓取网页。`,
  tools: () => [createWebSearchTool()],
  createProvider: ({ mock }) => (mock ? new MockProvider() : new DeepSeekProvider()),
};

export function createDefaultPresetManager(): PresetManager {
  return new PresetManager().register(crawlerPreset).register(searchOnlyPreset);
}

