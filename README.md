# dsh-crawler-agent

数据爬虫课程实验项目：从 TypeScript 骨架，到一个可用的「最小 dsh core + websearch tool + TUI」。

## 目录结构

```
src/
├── core/
│   ├── types.ts       # Message / ToolCall / ToolSpec / ModelProvider 协议
│   ├── session.ts     # 会话：消息序列的追加、快照、重置
│   ├── llm.ts         # LLM 层：DeepSeek（OpenAI 兼容）与离线 Mock provider
│   ├── tools.ts       # 工具注册表：JSON Schema、参数解析、超时、异常兜底
│   ├── agent-loop.ts  # 主循环：模型 → 工具 → 模型
│   ├── agent.ts       # Agent 门面：组装 session / provider / tools / loop
│   └── presets.ts     # preset 插件管理：注册、解析、能力裁剪
├── tools/
│   ├── webFetch.ts    # 网页抓取 + HTML→文本清洗
│   └── webSearch.ts   # 多后端搜索（DuckDuckGo / Bing / Tavily）+ 合并去重
├── cli/
│   ├── fetch.ts       # 单页抓取 CLI
│   └── search.ts      # 多后端搜索 CLI
├── tui/tui.ts         # 交互式 TUI（事件流渲染 + /tools /preset /mock 命令）
└── index.ts           # 非交互入口
test/                  # node:test 单元测试（11 项）
```

## 环境

- Node.js ≥ 22.6（本项目在 Node 24.23 上开发，直接运行 .ts，无需 tsc 编译）
- 无第三方运行时依赖；测试使用 Node 内置 `node:test`

## 用法

```bash
# 单元测试
npm test

# 网页抓取
node src/cli/fetch.ts https://example.com 800

# 多后端搜索
node src/cli/search.ts "deepseek api 文档" 5

# 非交互 agent（需要 DEEPSEEK_API_KEY）
export DEEPSEEK_API_KEY=sk-xxxx
node src/index.ts "DeepSeek 官方 API 文档地址是什么？" --verbose

# 离线跑通 core（无需 key）
node src/index.ts "deepseek 官方文档地址" --mock --verbose

# 交互式 TUI
node src/tui/tui.ts
```

## DeepSeek 接入

- OpenAI 兼容端点：`https://api.deepseek.com`，模型 `deepseek-chat`
- Anthropic 兼容端点（供 Claude Code 等使用）：`https://api.deepseek.com/anthropic`
- provider 从环境变量读取：`DEEPSEEK_API_KEY`、`DEEPSEEK_BASE_URL`、`DEEPSEEK_MODEL`

## 对应实验

| 实验 | 内容 | 关键文件 |
|---|---|---|
| 实验二 | TS 骨架、node/npm 安装、测试脚本、网页 fetch | `package.json` `tsconfig.json` `src/tools/webFetch.ts` `test/` |
| 实验三 | 最小 dsh core：协议 / 会话 / LLM / 工具 / 循环 / 装配 | `src/core/*.ts` |
| 实验四 | websearch tool、多后端降级、preset 插件管理、TUI | `src/tools/webSearch.ts` `src/core/presets.ts` `src/tui/tui.ts` |

## 设计要点

- **类型擦除运行**：Node 24 直接执行 `.ts`，`erasableSyntaxOnly` 保证语法可擦除；相对导入带 `.ts` 扩展名。
- **provider 抽象**：core 只依赖 `ModelProvider.chat()`，真实 API 与离线 mock 可互换，测试不依赖网络。
- **工具安全边界**：未注册工具、非法 JSON、超时、运行时异常统一转成 `ok=false` 的 ToolResult 回填给模型。
- **多后端降级**：`Promise.allSettled` 并行请求，单后端失败不影响整体；结果按后端交错合并并按 URL 去重。
- **反爬 / JS 渲染站点**：`web_fetch` 先走桌面 UA，正文过短或被拦时自动用移动 UA 重试并取更优结果；
  同时提取 `<meta description>`、`og:*`、JSON-LD 与页面内嵌状态（`__INITIAL_STATE__` / `__NEXT_DATA__` / `RENDER_DATA` 等）。
  识别到 `js_challenge`（如抖音的 JS 虚拟机壳）、`visitor_system`（微博访客验证）、`captcha` 时，
  返回明确原因 + 可操作建议，并在正文不可用时自动回退到搜索摘要，保证 agent 仍能拿到信息。
- **preset 管理**：`PresetManager` 维护 id→preset，注册查重、解析报错带可用列表；preset 决定系统提示、工具集与 provider 工厂。
