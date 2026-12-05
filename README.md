# dsh-seeyon-workbench

把致远 OA 的日常操作收进一个面板：**待办处理台**、**会议**、**SkillHub 技能市场**、**aTrust VPN 一键登录**。

One panel for Seeyon work: a to-do board with summaries and batch actions, meetings, the skill catalog, and one-click aTrust VPN.

## 界面

    ┌──────────────────────────────────────────────────────────┐
    │ ▣ 致远工作台   待办 会议 skillhub              ● VPN      │
    ├──────────────────────────────────────────────────────────┤
    │ □ 全选  共 8 条                    设置 新建 刷新 批量处理 │
    │ ╭──────────────────────────────────────────────────────╮ │
    │ │ □ 周计划：四川大项目实施二组-缑云浩-2026年12月第2周  [处理] │ │
    │ │   计划标题：2026年12月第2周工作计划 · 12-07 ~ 12-11      │ │
    │ │   #工作计划                                           │ │
    │ ╰──────────────────────────────────────────────────────╯ │
    └──────────────────────────────────────────────────────────┘

- **待办**：每行带一句话摘要（从表单正文提炼），可勾选批量处理，也可单条处理
- **处理**：弹窗里选 动作（提交/暂存/回退/撤销/终止）、态度（同意/不同意/已阅）、填写意见，确认后提交
- **新建**：切到原插件面板，用它自己的新建流程（模板选择 → 填表），并注入填表助手
- **设置**：工作台内置，连接 / OA 登录 / 填表助手 / 意见模板 / 字段模板五组配置
- **会议 / skillhub / VPN**：原插件面板与 VPN 视图，样式与工作台对齐

## 原理

**Host**：`vendor/` 内是三份宿主模块的原样拷贝，`index.js` 依次 `apply(ctx)`；路由与配置目录（`~/.dsh/seeyon-todo`、`~/.dsh/vpn`）保持不变。

**Client**：`client.js` 由 `build.mjs` 拼装。头部接管 `window.__ModuleLoader__.load`，只截获这三个插件的 Client 注册（其它插件原样放行），再用一套只接管 `main` 槽的假 `ctx` 把旧面板实例化，渲染进工作台。

**视觉**：一套 CSS 变量（`--wb-*`）管亮/暗两套主题，深色跟随系统 `prefers-color-scheme`。

## 安装

    dsh plugin --profile web add github:qt9494/dsh-seeyon-workbench

或在 DSH 的「设置 → 插件」里安装本地包，重启 DSH。

> 工作台接管了 `@local/dsh-seeyon-todo` / `@local/dsh-skillhub` / `@local/dsh-vpn` 的全部接口；这三个若仍作为 bundle 加载，路由会重复注册，需先移除。

## 构建

    node build.mjs

改了 `src/ui.js` 或 `vendor/*/client.js` 之后重跑即可。

## 配置

工作台内点「设置」即可，写的是 `~/.dsh/seeyon-todo/config.json`：

| 组 | 字段 |
| --- | --- |
| 连接 | MCP 网关地址、授权码、每页条数、最大页数 |
| OA 登录 | OA 地址、用户名、密码、自动登录 |
| 填表助手 | 自动注入、默认审批态度 |
| 模板 | 意见模板、字段模板 |

VPN 的服务器与账号在 VPN 视图里配，密码用 Windows DPAPI 加密存储。

## 排障

| 现象 | 处理 |
| --- | --- |
| 面板空白「没加载出来」 | 被挂载插件的 Client 没进 bundle，检查 `vendor/` 与 `build.mjs` |
| 待办列表报网关参数错误 | 网关 schema 会变：`baseParam.*` 多为 string，会议列表的分页是 integer |
| 摘要一直不显示 | 摘要来源是 `FORM_EXTRACT`，需要有效的 MCP 授权码 |
| VPN 已连但显示未连接 | 探针必须是 `host:port`，脏值会让判定失败 |
| 新建后没有填表助手 | 设置里确认「自动注入」已开，且表单是在面板内置浏览器中打开 |

## 许可

本项目以 **MIT** 发布，见 [LICENSE](LICENSE)。

`vendor/` 下的三份代码（OA 待办台、SkillHub 面板、aTrust VPN）均为本项目作者自研，以同一 MIT 条款随本仓库分发；
其中 `vendor/dsh-skillhub/vendor/fflate.mjs` 为第三方库 [fflate](https://github.com/101arrowz/fflate)（MIT，© 2023 Arjun Barrett），
许可原文见同目录 `fflate-LICENSE`。逐项说明见 [`vendor/SOURCES.md`](vendor/SOURCES.md)。
