# 致远工作台 (dsh-seeyon-workbench)

DeepSeek Harness 插件：把致远 OA（V5/A8）的日常操作收进侧栏**一个入口、五个页签**，走致远官方 MCP 网关，不注入、不改 OA 页面。

A DeepSeek Harness plugin that puts Seeyon OA work into a single sidebar entry with five tabs, driven by the official Seeyon MCP gateway.

## 页签 / Tabs

| 页签 | 做什么 |
|---|---|
| **AI 待办** | 待办列表（超期/今天/全部）、按优先级与类型筛选、逐条 AI 审核、同意/驳回/批量办理、催办/移交/回退、一句话办理；**自由协同**（无表单、正文是 HTML / 图片）会展示正文文字，正文图片需在 OA 中查看（插件内不加载）；AI 审核会明确提示「图片内容需人工查看」 |
| **AI 发起** | 一句话召回模板 → 建草稿 → 智能填单 → 校验 → 提交（保存到「待发」或直接发送）；表单同时渲染主表与明细表字段，只回填用户改过的字段 |
| **待开会议** | 待参会列表：时间 / 地点 / 主持人 / 状态（进行中、未开始、已结束），支持搜索 |
| **SkillHub** | 致远技能市场目录（约 288 个技能）、分类筛选、搜索、一键安装到 `~/.agents/skills` |
| **连接设置** | MCP 网关地址 + 授权码 + **VPN 网址 / 账号 / 密码**（同一面板可编辑）、连通性测试、工具目录、**内置浏览器登录 aTrust VPN** |

右上角有深浅色切换（只影响本插件页面）。

## 依赖 / Requirements

- Windows（VPN 侧使用 aTrust 客户端与其命令行）
- 致远 OA V5/A8，且开通 MCP 网关 + 一个 MCP 授权码
- 访问 `xt.seeyon.com` 需要处在专网内，先连 aTrust VPN
- DeepSeek Harness 0.1.0-rc.1 及以上

## 安装 / Install

插件包：`dsh-seeyon-workbench-2.1.5.tgz`（已含构建产物 `client.js`，无需再构建、无需联网装依赖）。

> 如果从本仓库的 Releases 页面进入：下载同名 `dsh-seeyon-workbench-2.1.5.tgz` 即可。

1. 把 `dsh-seeyon-workbench-2.1.5.tgz` 放到本机任意目录，例如 `D:\dsh-seeyon-workbench-2.1.5.tgz`；
2. 打开 DSH → 左侧「插件」→「添加插件」→「安装第三方插件」→ 粘贴 tgz 的完整路径 → 安装；
3. 装好后侧栏出现「致远工作台」（没出现就按 `Ctrl+R` 重载，或退出 DSH 重开）。

会用命令行时也可以：

```cmd
dsh plugin --profile desktop add "D:\dsh-seeyon-workbench-2.1.5.tgz"
```

装好后在**连接设置**里填网关地址和 MCP 授权码（授权码只保存在本机 Host 侧 `~/.dsh/dsh-ai-workbench/mcp.json`，不会下发到浏览器），再按需连接 VPN。

## 配置 / Configuration

| 项 | 位置 |
|---|---|
| MCP 网关 + 授权码 | 连接设置页，或 `~/.dsh/dsh-ai-workbench/mcp.json`（首次可从 `~/.dsh/seeyon-todo/config.json` 自动导入） |
| VPN 网址 / 账号 / 密码 | 连接设置页「修改配置（OA 网关 + VPN）」面板，与 OA 地址一起保存；密码用 DPAPI 加密保存在 `~/.dsh/vpn/config.json`，留空表示不修改 |
| 主题 | 页签条右上角切换，存在浏览器 localStorage |

## 实现要点 / How it works

- Host 半（`index.js`、`mcp.js`）把 MCP 网关收敛成同源路由 `/dsh-ai/mcp/*`：模板召回、建草稿、填单、校验、提交、待办读写、会议、用户/部门检索；授权码不下发浏览器。
- 写操作走「预演 + 显式确认」：先校验并返回待补字段清单，用户补完后才提交；默认只保存到「待发」，不自动发送。
- 自由协同没有流程模板与表单字段：正文来自 content（HTML → 纯文本）和 bodyImages（图片）；图片在 OA 侧需要登录会话，插件内不加载，只提供「在 OA 中查看原文」入口；AI 审核也不会假装读过图片。
- VPN 通过 `vpn.js` + `worker.ps1` 驱动 aTrust 客户端，桌面版用内置 webview 完成登录，Web 版退回系统浏览器。
- SkillHub 目录由 `skillhub.js` 从 `skillhub.seeyon.com` 拉取并缓存，安装走 `install.js`。

## 第三方代码 / Third-party code

- `vendor/fflate.mjs` — fflate, MIT（见 `vendor/fflate-LICENSE`），用于解压技能包。
- `skillhub.js` / `install.js` 取自同一作者的 SkillHub 插件实现。

## 许可 / License

MIT