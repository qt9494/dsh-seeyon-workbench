/**
 * dsh-oa-suite — MCP 网关 Host 层（`mcp.js`）.
 *
 * 职责：把「致远 MCP 网关」的能力收敛成一组可复用的 Host 业务函数，
 * 由 `index.js` 暴露成同源路由 `/dsh-ai/mcp/*`。带来的硬性收益：
 *  1. 授权码（token）只存在 Host 侧 `~/.dsh/dsh-oa-suite/mcp.json`，浏览器永远拿不到；
 *  2. 零配置：没有 mcp.json / 没有 token 时，自动从 `~/.dsh/seeyon-todo/config.json`
 *     导入 gatewayUrl / token / oaOrigin（与已跑通的「待办处理台」共用一份授权码）；
 *  3. 协议细节（JSON-RPC、SSE、二次确认票据、code!=200 的包壳）全部在这里吃掉，
 *     Client 只依赖 CONTRACT-MCP.md 里那套归一化形状。
 *
 * 协议参考实现：`seeyon-todo/index.js`（rpc / parsePayload / confirm 票据 / 草稿链路）。
 * 工具 ID 全部来自 `seeyon-mcp/references/tools-index.md` 与 `docs/seeyon-mcp-tools.md`，
 * 并已在真实网关上逐个实测（见各常量注释）。
 *
 * 安全约定：
 *  - 中高危工具必须先取二次确认票据（confirm_tool_call → uuid → `_confirmUuid`）；
 *  - 调用方传 `{ confirm: false }` 时只允许「只读白名单」里的工具，写工具直接拒绝。
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const MCP_VERSION = '0.1.0'

// ---------------------------------------------------------------- 路径 / 常量

const HOME = process.env.DSH_HOME ? join(process.env.DSH_HOME) : join(homedir(), '.dsh')
const DIR = process.env.DSHOA_SUITE_HOME || join(HOME, 'dsh-ai-workbench')
const CONFIG_PATH = join(DIR, 'mcp.json')

/** seeyon-todo 插件把配置固定放在 ~/.dsh/seeyon-todo/config.json（不跟随 DSH_HOME）。 */
const LEGACY_PATHS = [join(homedir(), '.dsh', 'seeyon-todo', 'config.json'), join(HOME, 'seeyon-todo', 'config.json')]

const DEFAULT_GATEWAY = 'https://xt.seeyon.com/mcp-gateway/1001/apps/seeyon/message'
const DEFAULT_OA_ORIGIN = 'https://xt.seeyon.com'

const RPC_TIMEOUT_MS = 30000
/**
 * 审批历史（流程日志）工具实测要 40-60s，详情抽屉不能干等：
 * 默认先等 HISTORY_WAIT_MS，超时就把历史留空并继续在后台拉，拉到后进缓存，下次秒回。
 * 网关这条工具慢且偶发更慢，后台拉取给足 2 分钟。
 */
const HISTORY_TIMEOUT_MS = 120000
const HISTORY_WAIT_MS = 3500
const HISTORY_TTL_MS = 10 * 60 * 1000
/** 拉失败时只短期缓存（1 分钟），方便用户刷新时重试。 */
const HISTORY_ERROR_TTL_MS = 60 * 1000
/** 工具目录缓存 10 分钟（CONTRACT-MCP.md 二、/tools 要求）。 */
const CATALOG_TTL_MS = 10 * 60 * 1000
/** 模板名映射缓存 5 分钟（列表行 templateName 常为 null，要用它补名）。 */
const TEMPLATE_NAME_TTL_MS = 5 * 60 * 1000

// ---------------------------------------------------------------- 工具 ID

/** 待办 / 审批 / 事项（实测 2026-12-12）。 */
export const TOOLS = {
  /** 待办·已办·已发·待发列表（baseParam.state: 1待发 2已发 3待办 4已办）。 */
  affairList: '2ac289d00e969ccc2a110892e2a6518f',
  /** 待办按模板汇总 + 各状态计数 + pendingTemplates(模板名映射)。 */
  affairSummary: 'sy-5c11ddcf610f389843cdcd337a4b707c',
  /** 事项详情（affairIds 逗号拼接）：自带 templateName / nodeName / availableActions / editableTableFields。 */
  affairDetail: 'e05af81b54ed0c0036a3de433474472b',
  /** 按事项ID取流程模板列表（affairIds 为数组），用于补模板名。 */
  affairTemplates: '3ec1f1da636f55dcc511c4420c033cc7',
  /** CAP4 表单抽取：formText 里是「标签：值」的可解析文本。 */
  formExtract: 'sy-6d29244b3e89a8af0c467a6aa19e859f',
  /** 流程状态列表（affairIds，注意是逗号串）：data.data[0].processLogs。 */
  affairHistory: '27a277fb11e95a8aaba5305c18947312',
  /** 指定回退目标节点列表（affairId）：nodes[].nodeId / nodeName / canReroute。 */
  returnTargetNodes: '2c997a5990c5361fce456945775736a8',
  /** 快速办理：action + affairIds + attitude(agree/disagree/haveRead) + content。 */
  fastDeal: 'abcc8cd97c2e3b334b67f33e58b992da',
  /** 发起流程 / 保存待发：type=formWorkflow + action=send|saveDraft + formWorkflow.formDataId。 */
  launch: '41303228899b72b9a0ecd9d34a89c0aa',
  /** 明细表字段结构（subTableName）。 */
  subTableSchema: '09a5b7e71f104f5f36b43ce996fdde4c',
  /** 保存表单数据到业务系统（需要 schemaId，暂未使用）。 */
  formSave: '10ff275de7140c8688055e5d01e5c4dc',
  /** 催办：affairIds + content + sendPhoneMessage。 */
  urge: '903873d305387a3250c91fb8a37ad27f',
  /** 移交：affairIds + targetMemberId + content。 */
  transfer: '0e34e7ced5261a5037dcbace9150420e',
  /** 回退到指定节点（单条）：affairId + targetNodeId + returnMode。 */
  returnToNode: '23ee8eb511301d66f3ca20a41c354d9a',
  /** 批量退回发起人节点 start：affairIds + returnMode。 */
  returnToStart: '8cee4dfd60f8bc1018454d6c28534bd6',

  /** 可发起流程模板（data.templates[] = {templateId,templateName,formId}）。 */
  templates: '0972ac5cb66dd38cf478392e57dba505',
  /** 建流程草稿 + 返回字段结构，一次调用（templateId → masterId + schema）。 */
  draftCreateWithSchema: '7adea37fe448a71cf6d7ea6b4ced7b29',
  /** 只建草稿（7adea37f 不可用时的兜底）。 */
  draftCreate: '4ed67b1c10b8bf5858b3bb81d74dcee7',
  /** 草稿字段结构（masterId → masterFields{fieldName:{display,inputType,required,enums,value}}）。 */
  draftSchema: '00533ddd4c18417fdd1091918a2ac8b1',
  /** 草稿当前数据（masterId → masterFields[] + subTables[]）。 */
  draftData: 'd43c092a6d243d1c96d58b71b1ef26c2',
  /** 草稿增量写字段（masterId + formDataParams，masterTable.name 可省略）。 */
  draftUpdate: '107f28b7cf1fa8ea0b2415c701411b4b',
  /** 草稿校验（masterId → {valid, errors[], warnings[]}）。 */
  draftValidate: '127d5627098785176a4b3127841f57cc',

  /** 会议列表（listType: pending/done/send/wait）。 */
  meetingList: 'f4e455e8ca57a2677d26daa7f3889504',
  /** 会议完整视图（meetingId）。 */
  meetingDetail: 'bb59afbf105014868ceb1b2cf6d9cb4c',

  /** 人员关键字搜索（8f0321）：本账号常返回空数组，仅作兜底。 */
  userSearch: '8f032181331ca59c52a13dbad7d872bc',
  /** 组织实体候选（Member 传数组）：实测可用，作为找人主入口。 */
  orgEntity: '559f667fd6f3d6802d18d6e86a5597aa',
  /** 最近联系人（q 为空时用）。 */
  recentContacts: 'ba84f6c719b3e6f68d37fcc174d357f3',

  /** 二次确认票据（中高危工具前置）。 */
  confirm: 'confirm_tool_call',
}

/** 中文别名 → 工具 ID（`/call` 允许传这些可读名字）。 */
export const TOOL_ALIASES = {
  'todo.list': TOOLS.affairList,
  'todo.detail': TOOLS.affairDetail,
  'todo.summary': TOOLS.affairSummary,
  'todo.history': TOOLS.affairHistory,
  'todo.deal': TOOLS.fastDeal,
  'todo.urge': TOOLS.urge,
  'todo.transfer': TOOLS.transfer,
  'todo.return': TOOLS.returnToNode,
  'todo.return.nodes': TOOLS.returnTargetNodes,
  'form.extract': TOOLS.formExtract,
  'template.list': TOOLS.templates,
  'draft.create': TOOLS.draftCreateWithSchema,
  'draft.schema': TOOLS.draftSchema,
  'draft.data': TOOLS.draftData,
  'draft.update': TOOLS.draftUpdate,
  'draft.validate': TOOLS.draftValidate,
  'meeting.list': TOOLS.meetingList,
  'meeting.detail': TOOLS.meetingDetail,
  'user.search': TOOLS.orgEntity,
  'user.recent': TOOLS.recentContacts,
}

/**
 * 只读白名单：待办列表/详情/汇总、表单与草稿读取、模板、会议列表/详情、组织人员搜索。
 * 这些工具的网关 annotations.readOnlyHint 均为 true（已实测）；写工具一律不在其中。
 */
export const READ_ONLY_TOOLS = new Set([
  TOOLS.affairList,
  TOOLS.affairSummary,
  TOOLS.affairDetail,
  TOOLS.affairTemplates,
  TOOLS.formExtract,
  TOOLS.affairHistory,
  TOOLS.returnTargetNodes,
  TOOLS.templates,
  TOOLS.draftSchema,
  TOOLS.draftData,
  TOOLS.draftValidate,
  TOOLS.meetingList,
  TOOLS.meetingDetail,
  TOOLS.userSearch,
  TOOLS.orgEntity,
  TOOLS.recentContacts,
])

const STATE_CODES = { draft: '1', waitsend: '1', 'wait-send': '1', sent: '2', todo: '3', done: '4' }
const STATE_LABELS = { 1: '待发', 2: '已发', 3: '待办', 4: '已办' }
const DEAL_ACTIONS = { 'continue-submit': '提交', 'temp-save': '暂存', cancel: '撤销', terminate: '终止', return: '回退' }
const ATTITUDE_LABELS = { agree: '同意', disagree: '不同意', haveRead: '已阅' }
const RETURN_MODES = { reroute: '流程重走', 'direct-submit': '直接提交给我' }

// ---------------------------------------------------------------- 错误类型

/** 所有对外错误都用它：带 code + 中文 message + 可选 hint。 */
export class McpError extends Error {
  constructor(code, message, hint = '') {
    super(message)
    this.name = 'McpError'
    this.code = code
    this.hint = hint
  }
}

function toError(error) {
  if (error instanceof McpError) return error
  const message = error instanceof Error ? error.message : String(error)
  return new McpError('internal', message)
}

/** 网络 / HTTP / 网关报错 → 中文说明 + 排查提示。 */
function describeFailure(error, config) {
  const raw = error instanceof Error ? error.message : String(error)
  const code = String((error && error.code) || '')
  let hint = ''
  if (/未知应用类型/.test(raw)) {
    hint = '网关把请求里的应用类型判为未注册：回 OA「个人应用设置 → 任务令牌 → 获取 MCP 授权码」重新取码，并把完整网关地址（含 /mcp-gateway/<appType>/ 段）填进来。'
  } else if (/HTTP\s*401|未授权|Unauthorized/i.test(raw)) {
    hint = '授权码无效或已过期，回 OA 重新获取一次 MCP 授权码。'
  } else if (/HTTP\s*400/.test(raw)) {
    hint = '400 多为授权码失效、任务令牌未绑定，或网关地址里的应用类型不对。'
  } else if (/abort|timeout|超时/i.test(raw) || code === 'ABORT_ERR') {
    hint = '网关响应超时：确认已连上 OA 所在网络（本机通常是 aTrust VPN）后重试。'
  } else if (/fetch failed|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ECONNRESET|网络不可达/i.test(raw)) {
    hint = '连不上网关：确认已连上 OA 所在网络（本机通常是 aTrust VPN），并检查网关地址。'
  } else if (/二次确认|confirmUuid/i.test(raw)) {
    hint = '网关要求二次确认票据；请确认已在 OA 侧完成了确认弹窗授权。'
  }
  return new McpError('gateway', raw, hint)
}

// ---------------------------------------------------------------- 配置读写

function defaultMcpConfig() {
  return { version: 1, gatewayUrl: DEFAULT_GATEWAY, token: '', oaOrigin: DEFAULT_OA_ORIGIN, updatedAt: 0 }
}

function isHttpsOrLoopback(value) {
  try {
    const url = new URL(String(value))
    if (url.protocol === 'https:') return true
    if (url.protocol !== 'http:') return false
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]'
  } catch {
    return false
  }
}

function normalizeOrigin(value, fallback = '') {
  try {
    return new URL(String(value)).origin
  } catch {
    return fallback
  }
}

/** token 统一成 `Bearer xxx` 形态（网关 Authorization 头直接用它）。 */
function normalizeToken(value) {
  const text = String(value == null ? '' : value).trim()
  if (!text) return ''
  return /^Bearer\s/i.test(text) ? text : 'Bearer ' + text
}

function normalizeMcpConfig(raw) {
  const base = defaultMcpConfig()
  if (!raw || typeof raw !== 'object') return base
  return {
    version: 1,
    gatewayUrl: isHttpsOrLoopback(raw.gatewayUrl) ? String(raw.gatewayUrl).trim() : base.gatewayUrl,
    token: normalizeToken(raw.token),
    oaOrigin: normalizeOrigin(raw.oaOrigin, base.oaOrigin),
    updatedAt: Number(raw.updatedAt) || 0,
  }
}

/** 读 seeyon-todo 的配置当零配置来源；拿不到就返回 null。 */
function readLegacyConfig() {
  for (const path of LEGACY_PATHS) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      if (!parsed || typeof parsed !== 'object') continue
      const config = normalizeMcpConfig({ ...parsed, version: 1 })
      if (config.token) return { config, path }
    } catch {
      // 没装 seeyon-todo / 文件坏了都算「无零配置来源」
    }
  }
  return null
}

/**
 * 读 MCP 配置。
 * 顺序：mcp.json → （没有 token 时）seeyon-todo/config.json 自动导入。
 * 自动导入成功会顺手落盘（只写一次），之后就是普通配置。
 */
export function readMcpConfig() {
  let stored = null
  try {
    stored = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'))
  } catch {
    stored = null
  }
  const config = normalizeMcpConfig(stored)
  if (config.token) {
    config.source = stored && stored.source ? String(stored.source) : 'file'
    return config
  }
  const legacy = readLegacyConfig()
  if (!legacy) {
    config.source = 'default'
    return config
  }
  const imported = { ...legacy.config, source: 'seeyon-todo' }
  // 零配置：导入一次就写盘，避免每次请求都去读别人的配置
  try {
    writeMcpConfig({ ...imported, updatedAt: Date.now() })
  } catch {
    // 落盘失败不影响本次使用
  }
  return imported
}

/** 写 MCP 配置：只接受白名单字段，返回新的完整配置。 */
export function writeMcpConfig(patch) {
  const current = (() => {
    try {
      return normalizeMcpConfig(JSON.parse(readFileSync(CONFIG_PATH, 'utf8')))
    } catch {
      return defaultMcpConfig()
    }
  })()
  const next = { ...current, version: 1, updatedAt: Date.now() }
  if (patch && typeof patch === 'object') {
    if (patch.gatewayUrl !== undefined && String(patch.gatewayUrl).trim() !== '') {
      if (!isHttpsOrLoopback(patch.gatewayUrl)) {
        throw new McpError('config', '网关地址必须是 https（本机调试可用 http://127.0.0.1）')
      }
      next.gatewayUrl = String(patch.gatewayUrl).trim()
    }
    if (patch.oaOrigin !== undefined && String(patch.oaOrigin).trim() !== '') {
      next.oaOrigin = normalizeOrigin(patch.oaOrigin, next.oaOrigin)
    }
    if (typeof patch.token === 'string' && patch.token !== '__KEEP__') {
      next.token = patch.token.trim() === '' || patch.token === '__CLEAR__' ? '' : normalizeToken(patch.token)
    }
    if (patch.source !== undefined) next.source = String(patch.source)
  }
  mkdirSync(DIR, { recursive: true })
  const temp = CONFIG_PATH + '.tmp-' + process.pid
  writeFileSync(temp, JSON.stringify(next, null, 2) + '\n', 'utf8')
  renameSync(temp, CONFIG_PATH)
  return next
}

/** 给浏览器的配置视图：token 本体永不下发，只给 hasToken。 */
export function publicMcpConfig(config) {
  const current = config || readMcpConfig()
  return {
    gatewayUrl: current.gatewayUrl,
    hasToken: Boolean(current.token),
    oaOrigin: current.oaOrigin,
    configPath: CONFIG_PATH,
    defaultGateway: DEFAULT_GATEWAY,
    defaultOaOrigin: DEFAULT_OA_ORIGIN,
    source: current.source || (Boolean(current.token) ? 'file' : 'default'),
    updatedAt: current.updatedAt || 0,
    version: MCP_VERSION,
  }
}

/** 网关连得上但没授权码时，统一给这个提示。 */
function requireToken(config) {
  if (config && config.token) return config
  throw new McpError('config', '还没有配置 MCP 授权码', '到 OA「个人应用设置 → 任务令牌 → 获取 MCP 授权码」，把授权码填到 AI 工作台的连接设置里。')
}

// ---------------------------------------------------------------- JSON-RPC

let rpcId = 0

/** 网关可能回 JSON，也可能回 SSE（`data:{...}` 行）。 */
export function parsePayload(raw) {
  const text = String(raw == null ? '' : raw).trim()
  if (!text) throw new McpError('empty', '网关返回了空响应')
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) continue
    const body = trimmed.slice(5).trim()
    if (!body || body === '[DONE]') continue
    return JSON.parse(body)
  }
  return JSON.parse(text)
}

/**
 * 发一条 JSON-RPC（`tools/call` / `tools/list` 都用它）。
 * @returns {Promise<any>} JSON-RPC 的 result
 */
export async function mcpRpc(config, method, params, timeoutMs = RPC_TIMEOUT_MS) {
  const current = requireToken(config)
  const limit = Math.max(1000, Number(timeoutMs) || RPC_TIMEOUT_MS)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), limit)
  let response
  let text = ''
  try {
    response = await fetch(current.gatewayUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: current.token,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params: params || {} }),
      signal: controller.signal,
    })
    text = await response.text()
  } catch (error) {
    const aborted = Boolean(error && (error.name === 'AbortError' || error.code === 'ABORT_ERR'))
    if (aborted) throw describeFailure(new McpError('timeout', '网关请求超时（' + limit + 'ms 未响应）'), current)
    throw describeFailure(error, current)
  } finally {
    clearTimeout(timer)
  }

  let payload = null
  try {
    payload = parsePayload(text)
  } catch (error) {
    if (response.status >= 400) throw new McpError('http', 'HTTP ' + response.status + '：' + text.slice(0, 200))
    throw new McpError('parse', '网关返回了无法解析的报文：' + text.slice(0, 200))
  }
  if (payload && payload.error) {
    const detail = payload.error.message || JSON.stringify(payload.error)
    throw describeFailure(new McpError('gateway', String(detail)), current)
  }
  if (response.status >= 400) {
    throw new McpError('http', 'HTTP ' + response.status + '：' + text.slice(0, 200))
  }
  return payload ? payload.result : null
}

/** tools/list 结果整理成 [{name,title,description,readOnly}]。 */
function normalizeToolEntry(tool) {
  const item = tool && typeof tool === 'object' ? tool : {}
  const name = String(item.name || '').trim()
  const description = String(item.description || '').trim()
  return {
    name,
    title: toolTitle(description, name),
    description,
    readOnly: Boolean(item.annotations && item.annotations.readOnlyHint),
  }
}

function toolTitle(description, name) {
  if (!description) return name
  const first = description.split(/[。；;]/)[0].replace(/\s+/g, ' ').trim()
  return first.length > 28 ? first.slice(0, 28) + '…' : first
}

let catalogCache = { at: 0, items: [] }

/** 工具目录（缓存 10 分钟）。 */
export async function loadCatalog(config, options = {}) {
  const force = options.force === true
  if (!force && catalogCache.items.length && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.items
  const result = await mcpRpc(config, 'tools/list', {}, options.timeoutMs || 20000)
  const tools = (result && (result.tools || (result.result && result.result.tools))) || []
  const items = tools.map(normalizeToolEntry).filter((item) => item.name)
  items.sort((a, b) => a.name.localeCompare(b.name))
  catalogCache = { at: Date.now(), items }
  return items
}

function isToolId(name) {
  return /^[0-9a-f]{32}$/i.test(name) || /^sy-[0-9a-f]{32}$/i.test(name) || name === TOOLS.confirm
}

/**
 * 工具名解析：ID / 中文别名 / 目录里的精确名或唯一模糊匹配。
 * 找不到时抛中文错误（这是「找不到工具」的唯一出口）。
 */
export async function resolveToolName(config, name) {
  const raw = String(name == null ? '' : name).trim()
  if (!raw) throw new McpError('args', '缺少工具名（name）')
  if (TOOL_ALIASES[raw]) return TOOL_ALIASES[raw]
  if (isToolId(raw)) return raw
  let catalog = catalogCache.items
  if (!catalog.length) {
    try {
      catalog = await loadCatalog(config)
    } catch {
      catalog = []
    }
  }
  const exact = catalog.find((item) => item.name === raw)
  if (exact) return exact.name
  const lower = raw.toLowerCase()
  const matched = catalog.filter(
    (item) =>
      item.name.toLowerCase() === lower ||
      item.title.toLowerCase().includes(lower) ||
      item.description.toLowerCase().includes(lower)
  )
  if (matched.length === 1) return matched[0].name
  if (matched.length > 1) {
    const hints = matched.slice(0, 5).map((item) => item.name + '（' + item.title + '）').join('、')
    throw new McpError('unknown_tool', '工具「' + raw + '」匹配到多个网关工具，请用工具 ID 指定：' + hints)
  }
  throw new McpError(
    'unknown_tool',
    '网关没有名为「' + raw + '」的工具',
    '可用 GET /dsh-ai/mcp/tools?grep=关键字 查工具目录；已知工具见 TOOL_ALIASES（如 todo.list / draft.create）。'
  )
}

// ---------------------------------------------------------------- 工具调用

const confirmCache = new Map()

/** 取二次确认票据（同工具缓存到过期前 5 秒）。 */
async function fetchConfirmUuid(config, tool) {
  const cached = confirmCache.get(tool)
  if (cached && cached.expiresAt - 5000 > Date.now()) return cached.uuid
  const result = await mcpRpc(config, 'tools/call', { name: TOOLS.confirm, arguments: { toolName: tool } }, 15000)
  const structured = result && result.structuredContent
  let parsed = structured && typeof structured === 'object' ? structured : null
  if (!parsed || !parsed.uuid) {
    const texts = (result && Array.isArray(result.content) ? result.content : [])
      .filter((item) => item && item.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text)
    if (texts.length) {
      try {
        const fromText = JSON.parse(texts.join('\n'))
        parsed = fromText && fromText.data ? fromText.data : fromText
      } catch {
        parsed = null
      }
    }
  }
  const uuid = parsed && (parsed.uuid || (parsed.data && parsed.data.uuid))
  if (!uuid) throw new McpError('confirm', '网关没有返回二次确认票据（uuid）')
  const expiresAt = Number(parsed.expiresAt) || Date.now() + 240000
  confirmCache.set(tool, { uuid, expiresAt })
  return uuid
}

/** 一次裸调用：把 result.content[].text 里的 JSON 解出来。 */
async function callToolRaw(config, tool, args, timeoutMs) {
  const result = await mcpRpc(config, 'tools/call', { name: tool, arguments: args || {} }, timeoutMs)
  if (result && result.isError) {
    const text = (result.content || [])
      .filter((item) => item && item.type === 'text')
      .map((item) => item.text)
      .join('\n')
    throw describeFailure(new McpError('tool', '工具 ' + tool + ' 返回错误：' + (text || JSON.stringify(result)).slice(0, 300)), config)
  }
  const texts = (result && Array.isArray(result.content) ? result.content : [])
    .filter((item) => item && item.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text)
  const joined = texts.join('\n').trim()
  if (!joined) return result && result.structuredContent !== undefined ? result.structuredContent : result
  try {
    return JSON.parse(joined)
  } catch {
    return joined
  }
}

/**
 * 调工具：自动补二次确认票据。
 * @param {object} opts { confirm?: boolean, timeoutMs?: number }
 *   confirm === false → 只允许只读白名单工具，写工具直接拒绝（CONTRACT-MCP.md 二、/call）。
 */
export async function callTool(config, name, args = {}, opts = {}) {
  const current = requireToken(config)
  const tool = await resolveToolName(current, name)
  const readOnly = READ_ONLY_TOOLS.has(tool)
  if (!readOnly && opts.confirm === false) {
    throw new McpError(
      'confirm_required',
      '工具「' + (TOOL_LABELS[tool] || tool) + '」是写操作，需要二次确认后才能执行',
      '去掉 confirm:false，或在页面上让用户确认后再调用。'
    )
  }
  if (readOnly) return callToolRaw(current, tool, args, opts.timeoutMs)

  let uuid = ''
  try {
    uuid = await fetchConfirmUuid(current, tool)
  } catch {
    uuid = ''
  }
  const payload = uuid ? { ...(args || {}), _confirmUuid: uuid } : args || {}
  try {
    return await callToolRaw(current, tool, payload, opts.timeoutMs)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!uuid || !/二次确认|confirmUuid/i.test(message)) throw error
    confirmCache.delete(tool)
    const retry = await fetchConfirmUuid(current, tool)
    return callToolRaw(current, tool, { ...(args || {}), _confirmUuid: retry }, opts.timeoutMs)
  }
}

/** 工具 ID → 中文短名，用于错误文案。 */
const TOOL_LABELS = {
  [TOOLS.affairList]: '待办列表',
  [TOOLS.affairDetail]: '待办详情',
  [TOOLS.affairSummary]: '待办汇总',
  [TOOLS.formExtract]: '表单抽取',
  [TOOLS.affairHistory]: '审批历史',
  [TOOLS.templates]: '可发起模板',
  [TOOLS.draftCreateWithSchema]: '创建草稿',
  [TOOLS.draftCreate]: '创建草稿',
  [TOOLS.draftUpdate]: '回填草稿',
  [TOOLS.draftValidate]: '校验草稿',
  [TOOLS.fastDeal]: '办理待办',
  [TOOLS.urge]: '催办',
  [TOOLS.transfer]: '移交',
  [TOOLS.returnToNode]: '回退到节点',
  [TOOLS.returnToStart]: '退回发起人',
  [TOOLS.meetingList]: '会议列表',
}

/** 网关工具统一返回 {code,message,data}；code!==200 视为失败。 */
function expectOk(payload, label) {
  if (payload && typeof payload === 'object' && !Array.isArray(payload) && payload.code !== undefined) {
    const code = String(payload.code)
    if (code !== '200') {
      const message = String(payload.message || '网关返回 code=' + code)
      throw new McpError('gateway', (label ? label + '失败：' : '') + message)
    }
    return payload.data
  }
  return payload
}

// ---------------------------------------------------------------- 归一化工具

function clampLevel(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.min(3, Math.max(0, Math.trunc(number)))
}

function cleanDate(value) {
  const text = String(value == null ? '' : value).trim()
  if (!text) return ''
  if (text.startsWith('1970-01-01') || text === '0') return ''
  if (/^\d{13}$/.test(text)) return formatDateTime(new Date(Number(text)))
  if (/^\d{10}$/.test(text)) return formatDateTime(new Date(Number(text) * 1000))
  return text
}

function formatDateTime(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return (
    date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
  )
}

function absoluteUrl(value, origin) {
  const text = String(value == null ? '' : value).trim()
  if (!text) return ''
  if (/^https?:\/\//i.test(text)) return text
  try {
    return new URL(text, origin || DEFAULT_OA_ORIGIN).href
  } catch {
    return text
  }
}

function isOverdueBy(deadline, finished) {
  if (finished || !deadline) return false
  if (/^\d{4}-\d{2}-\d{2}/.test(deadline)) {
    const time = new Date(deadline.replace(' ', 'T')).getTime()
    if (Number.isNaN(time)) return false
    return time < Date.now()
  }
  return false
}

/** 网关列表行 → Task（CONTRACT-MCP.md 归一化形状）。 */
export function mapTask(row, ctx = {}) {
  const raw = row && typeof row === 'object' ? row : {}
  const templateId = String(raw.templateId == null ? '' : raw.templateId)
  const nameOf = typeof ctx.templateName === 'function' ? ctx.templateName : () => ''
  const templateName = String(raw.templateName || nameOf(templateId) || '').trim()
  const deadline = cleanDate(raw.deadlineDate || raw.deadlineDatetime)
  const finished = raw.finished === true
  const progress =
    raw.processProgress && typeof raw.processProgress === 'object'
      ? String(raw.processProgress.workflowStateName || raw.processProgress.summaryStateName || '')
      : ''
  return {
    id: String(raw.affairId != null ? raw.affairId : raw.id != null ? raw.id : ''),
    title: String(raw.subject || raw.title || '').trim(),
    templateName,
    templateId,
    bodyType: Number(raw.bodyType) || 0,
    sender: String(raw.senderName || raw.startMemberName || '').trim(),
    senderDept: String(raw.senderDepartmentName || '').trim(),
    importantLevel: clampLevel(raw.importantLevel),
    isOverdue: isOverdueBy(deadline, finished),
    deadline,
    receiveDate: cleanDate(raw.receiveTime || raw.receiveDate),
    createDate: cleanDate(raw.createDate || raw.sendTime),
    progress,
    url: absoluteUrl(raw.webUrl || raw.pcUrl, ctx.oaOrigin || DEFAULT_OA_ORIGIN),
  }
}

/** 表单文本（formText）→ 字段列表；标签对齐 editableTableFields 拿 key/type/required。 */
export function parseFormText(formText) {
  const lines = String(formText == null ? '' : formText).replace(/\r/g, '').split('\n')
  const main = []
  const sub = []
  let mode = 'head'
  let table = ''
  let rowIndex = 0
  for (const line of lines) {
    const text = line.trim()
    if (!text) continue
    const section = text.match(/^【(主表|明细表|事项基础信息)(?:：(.+))?】$/)
    if (section) {
      if (section[1] === '主表') {
        mode = 'main'
        table = ''
      } else if (section[1] === '明细表') {
        mode = 'sub'
        table = String(section[2] || '').trim()
        rowIndex = 0
      } else {
        mode = 'head'
      }
      continue
    }
    const rowMatch = text.match(/^第(\d+)行[：:]$/)
    if (rowMatch) {
      rowIndex = Number(rowMatch[1]) || 0
      continue
    }
    const pair = text.match(/^([^：:]{1,30})[：:]([\s\S]*)$/)
    if (!pair) continue
    const label = pair[1].trim()
    const value = pair[2].trim()
    if (mode === 'main') main.push({ label, value })
    else if (mode === 'sub') sub.push({ label, value, table, rowIndex, fieldLabel: label })
    // head（事项基础信息）不输出，客户端已经拿到 Task
  }
  return { main, sub }
}

/** editableTableFields → {表名: {显示名: {name,inputType,required,enums}}}。 */
function fieldDefIndex(record) {
  const index = new Map()
  const source = record && record.editableTableFields && typeof record.editableTableFields === 'object' ? record.editableTableFields : {}
  for (const tableName of Object.keys(source)) {
    const table = source[tableName]
    const groups = Array.isArray(table) ? table : table && Array.isArray(table.fields) ? [table] : []
    for (const group of groups) {
      const fields = Array.isArray(group && group.fields) ? group.fields : []
      for (const field of fields) {
        if (!field || !field.display) continue
        const bucket = index.get(tableName) || new Map()
        bucket.set(String(field.display).trim(), {
          name: String(field.fieldName || ''),
          inputType: String(field.inputType || ''),
          required: field.required === true,
          enums: Array.isArray(field.enumOptions) ? field.enumOptions : null,
        })
        index.set(tableName, bucket)
      }
    }
  }
  return index
}

/** OA inputType → Client 认识的 field.type。 */
function mapFieldType(def, label) {
  const input = String((def && def.inputType) || '').toLowerCase()
  const text = String(label || '')
  if (input === 'textarea' || input === 'html' || input === 'editor') return 'textarea'
  if (input === 'date') return 'date'
  if (input === 'datetime' || input === 'timestamp') return 'datetime'
  if (input === 'select' || input === 'enum' || input === 'radio') return 'select'
  if (input === 'checkbox') return 'checkbox'
  if (input === 'member' || input === 'multimember') return 'user'
  if (input === 'department' || input === 'account') return 'dept'
  if (input === 'decimal' || input === 'number' || input === 'linenumber' || input === 'integer') {
    return /金额|费用|预算|价格|价款|报销|总额|小计|成本/.test(text) ? 'amount' : 'number'
  }
  return /金额|费用|预算|价格|价款|报销|总额/.test(text) ? 'amount' : 'text'
}

/** 正文 HTML → 纯文本：保留段落换行，链接保留地址，去掉标签。用于自由协同正文展示与 AI 审核。 */
export function htmlToPlainText(html) {
  let source = String(html == null ? '' : html)
  source = source.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
  source = source.replace(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (match, href, label) => {
    const labelText = String(label || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    if (!labelText) return href
    return href && href !== labelText ? labelText + '（' + href + '）' : labelText
  })
  source = source.replace(/<\s*br\s*\/?>/gi, '\n')
  source = source.replace(/<\s*\/\s*(p|div|h[1-6]|li|tr|section|blockquote|table|ul|ol)\s*>/gi, '\n')
  source = source.replace(/<\s*(p|div|h[1-6]|li|tr|section|blockquote|table|ul|ol)[^>]*>/gi, '\n')
  source = source.replace(/<[^>]+>/g, '')
  source = source
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
  source = source.replace(/&#x([0-9a-f]+);/gi, (match, hex) => {
    try {
      return String.fromCodePoint(parseInt(hex, 16))
    } catch {
      return match
    }
  })
  source = source.replace(/&#(\d+);/g, (match, num) => {
    try {
      return String.fromCodePoint(Number(num))
    } catch {
      return match
    }
  })
  return source
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * 自由协同（无流程模板）的「正文」：content 是 HTML，内嵌图片在 bodyImages。
 * 没有 templateId 才判为自由协同；普通 CAP4 待办的 content 都是 null。
 */
export function freeCollabBody(record, oaOrigin) {
  const source = record && typeof record === 'object' ? record : {}
  const html = typeof source.content === 'string' ? source.content : ''
  const text = htmlToPlainText(html)
  const images = (Array.isArray(source.bodyImages) ? source.bodyImages : [])
    .map((img) => {
      const item = img && typeof img === 'object' ? img : {}
      return {
        fileId: String(item.fileId || ''),
        src: absoluteUrl(String(item.src || item.downloadUrl || ''), oaOrigin),
        downloadUrl: absoluteUrl(String(item.downloadUrl || ''), oaOrigin),
        width: Number(item.width) || 0,
        height: Number(item.height) || 0,
      }
    })
    .filter((img) => img.src)
  const hasTemplate = Boolean(String(source.templateId == null ? '' : source.templateId).trim())
  return {
    isFreeCollab: !hasTemplate && (text.length > 0 || images.length > 0),
    bodyType: Number(source.bodyType) || 0,
    text,
    images,
  }
}

/** TaskDetail：详情 + 表单字段 + 审批历史 + 附件 + 可用动作。 */
export function mapTaskDetail(input = {}) {
  const record = input.record && typeof input.record === 'object' ? input.record : {}
  const task = mapTask(record, { templateName: () => input.templateName || '', oaOrigin: input.oaOrigin })
  if (input.templateName) task.templateName = String(input.templateName)
  const defs = fieldDefIndex(record)
  const mainDefs = (() => {
    for (const [tableName, bucket] of defs.entries()) {
      if (/^formmain_/i.test(tableName)) return bucket
    }
    return new Map()
  })()

  const parsed = parseFormText(input.formText || '')
  const fields = []
  for (const item of parsed.main) {
    const def = mainDefs.get(item.label) || {}
    fields.push({
      key: String(def.name || item.label),
      label: item.label,
      value: item.value,
      type: mapFieldType(def, item.label),
      required: def.required === true,
    })
  }
  for (const item of parsed.sub) {
    const bucket = defs.get(item.table) || new Map()
    const def = bucket.get(item.fieldLabel) || {}
    const label = (item.table ? item.table + '·' : '') + item.fieldLabel + (item.rowIndex ? '（第' + item.rowIndex + '行）' : '')
    fields.push({
      key: String(def.name || item.table + '.' + item.fieldLabel),
      label,
      value: item.value,
      type: mapFieldType(def, item.fieldLabel),
      required: def.required === true,
      table: item.table,
      rowIndex: item.rowIndex,
    })
  }

  const history = (Array.isArray(input.history) ? input.history : []).map((log) => {
    const item = log && typeof log === 'object' ? log : {}
    return {
      nodeName: String(item.nodeName || '').trim(),
      handler: String(item.handler || '').trim(),
      action: String(item.content || '').trim(),
      time: cleanDate(item.finishDate || item.createDate),
      comment: String(item.description || '').trim(),
    }
  })

  const attachments = []
  const pushAttachment = (name, size, url) => {
    const text = String(name == null ? '' : name).trim()
    if (!text) return
    if (attachments.some((item) => item.name === text)) return
    attachments.push({ name: text, size: Number(size) || 0, url: absoluteUrl(url, input.oaOrigin) })
  }
  for (const item of Array.isArray(input.attachments) ? input.attachments : []) {
    if (typeof item === 'string') pushAttachment(item)
    else if (item && typeof item === 'object') pushAttachment(item.filename || item.name || item.fileName || item.title, item.size, item.url || item.downloadUrl)
  }
  for (const item of Array.isArray(record.attachmentList) ? record.attachmentList : []) {
    if (item && typeof item === 'object') pushAttachment(item.filename || item.name || item.fileName, item.size, item.url)
  }

  const dealActions = (Array.isArray(record.availableActions) ? record.availableActions : [])
    .map((action) => {
      if (typeof action === 'string') return { key: 'wf:' + action, label: DEAL_ACTIONS[action] || action, confirmRequired: false }
      const code = String((action && (action.code || action.key)) || '')
      if (!code) return null
      return { key: 'wf:' + code, label: String((action && action.label) || DEAL_ACTIONS[code] || code), confirmRequired: false }
    })
    .filter(Boolean)
  const returnActions = (Array.isArray(input.returnNodes) ? input.returnNodes : [])
    .map((node) => {
      const id = String((node && (node.nodeId || node.key)) || '')
      if (!id) return null
      return { key: 'return:' + id, label: '回退到：' + String((node && node.nodeName) || id), confirmRequired: true }
    })
    .filter(Boolean)

  return {
    task,
    fields,
    history,
    attachments,
    actions: dealActions.concat(returnActions),
  }
}

/** 模板行 → Template。 */
export function mapTemplate(row) {
  const raw = row && typeof row === 'object' ? row : {}
  const id = String(raw.templateId || raw.id || '').trim()
  if (!id) return null
  const name = String(raw.templateName || raw.name || raw.subject || '').trim()
  const category = String(raw.categoryName || raw.category || '').trim()
  return { id, name: name || id, category }
}

/** 草稿字段结构 → Draft（fields + data，data 按 key 存显示值）。 */
export function mapDraft(schema, meta = {}) {
  const source = schema && typeof schema === 'object' ? schema : {}
  const masterFields = source.masterFields && typeof source.masterFields === 'object' ? source.masterFields : {}
  const fields = []
  const data = {}
  for (const key of Object.keys(masterFields)) {
    const field = masterFields[key] && typeof masterFields[key] === 'object' ? masterFields[key] : {}
    const fieldKey = String(field.name || key)
    const label = String(field.display || fieldKey)
    const type = mapFieldType({ inputType: field.inputType }, label)
    const options = Array.isArray(field.enums)
      ? field.enums
          .map((item) => ({
            label: String((item && (item.showValue != null ? item.showValue : item.enumValue)) || ''),
            value: String((item && (item.enumValue != null ? item.enumValue : item.id)) || ''),
          }))
          .filter((item) => item.label || item.value)
      : []
    fields.push({
      key: fieldKey,
      label,
      type,
      required: field.required === true,
      editable: field.editable !== false,
      options,
      placeholder: String(field.placeHolder || ''),
    })
    data[fieldKey] = field.showValue !== undefined && field.showValue !== null ? String(field.showValue) : String(field.value == null ? '' : field.value)
  }
  const subTables = (Array.isArray(source.subTables) ? source.subTables : []).map((table) => {
    const item = table && typeof table === 'object' ? table : {}
    return {
      name: String(item.tableName || ''),
      label: String(item.tableDisplay || item.tableName || ''),
      fields: (Array.isArray(item.fields) ? item.fields : []).map((field) => ({
        key: String((field && field.name) || ''),
        label: String((field && field.display) || ''),
        type: mapFieldType(field, field && field.display),
        required: Boolean(field && field.required),
      })),
    }
  })
  return {
    masterId: String(meta.masterId || ''),
    templateId: String(meta.templateId || ''),
    templateName: String(meta.templateName || ''),
    fields,
    data,
    subTables,
    url: String(meta.url || ''),
  }
}

/** 会议行 → Meeting。 */
export function mapMeeting(row, ctx = {}) {
  const raw = row && typeof row === 'object' ? row : {}
  return {
    id: String(raw.meetingId || raw.id || ''),
    name: String(raw.meetingName || raw.title || '').trim(),
    startTime: cleanDate(raw.startTime),
    endTime: cleanDate(raw.endTime),
    place: String(raw.location || raw.roomName || '').trim(),
    host: String(raw.creatorName || raw.hostName || '').trim(),
    status: String(raw.statusName || raw.meetingMethodName || '').trim(),
    receipt: String(raw.feedbackFlagName || '').trim(),
    method: String(raw.meetingMethodName || ''),
    url: absoluteUrl(raw.pcUrl || raw.detailUrl, ctx.oaOrigin || DEFAULT_OA_ORIGIN),
  }
}

/** 会议详情 → 补充字段（列表行缺 content / 密码 / 详情链接时用）。 */
export function mapMeetingDetail(payload, ctx = {}) {
  const data = payload && typeof payload === 'object' ? payload : {}
  const vo = data.meetingVo && typeof data.meetingVo === 'object' ? data.meetingVo : {}
  const reply = data.myReply && typeof data.myReply === 'object' ? data.myReply : {}
  return {
    id: String(vo.meetingId || ''),
    name: String(vo.meetingName || ''),
    startTime: cleanDate(vo.startTime),
    endTime: cleanDate(vo.endTime),
    place: String(vo.meetingPlace || vo.location || vo.roomName || ''),
    host: String(vo.hostName || vo.creatorName || ''),
    status: String(vo.statusName || ''),
    receipt: String(reply.feedbackFlagName || ''),
    content: String(vo.content || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    password: String(vo.meetingPassword || ''),
    url: absoluteUrl(vo.pcUrl || '', ctx.oaOrigin || DEFAULT_OA_ORIGIN),
  }
}

/** 组织成员 → User（uid 带 Member| 前缀，可直接给移交/参会人用）。 */
export function mapUser(row) {
  const raw = row && typeof row === 'object' ? row : {}
  const id = String(raw.id || raw.memberId || '').trim()
  if (raw.uid) {
    return {
      uid: String(raw.uid),
      id,
      name: String(raw.name || '').trim(),
      dept: String(raw.deptName || '').trim(),
      post: String(raw.postName || ''),
    }
  }
  const desc = String(raw.desc || '')
  let dept = ''
  let post = ''
  for (const part of desc.split(',')) {
    const pieces = part.split('|')
    if (pieces.length < 3) continue
    if (pieces[0] === 'Department') dept = pieces[2]
    else if (pieces[0] === 'Post') post = pieces[2]
  }
  return {
    uid: id ? 'Member|' + id : '',
    id,
    name: String(raw.name || '').trim(),
    dept,
    post,
  }
}

// ---------------------------------------------------------------- 模板名映射

let templateNameCache = { at: 0, map: new Map() }

/** templateId → templateName（汇总工具 + 可发起模板，双来源缓存 5 分钟）。 */
async function templateNames(config, options = {}) {
  if (!options.force && templateNameCache.map.size && Date.now() - templateNameCache.at < TEMPLATE_NAME_TTL_MS) return templateNameCache.map
  const map = new Map()
  const [summary, templates] = await Promise.allSettled([
    callTool(config, TOOLS.affairSummary, {}, { timeoutMs: 20000 }),
    callTool(config, TOOLS.templates, {}, { timeoutMs: 20000 }),
  ])
  if (summary.status === 'fulfilled') {
    const data = expectOk(summary.value) || {}
    for (const item of Array.isArray(data.pendingTemplates) ? data.pendingTemplates : []) {
      const id = String((item && item.id) || '')
      const name = String((item && item.name) || '')
      if (id && name) map.set(id, name)
    }
  }
  if (templates.status === 'fulfilled') {
    const data = expectOk(templates.value) || {}
    for (const item of Array.isArray(data.templates) ? data.templates : []) {
      const id = String((item && item.templateId) || '')
      const name = String((item && item.templateName) || '')
      if (id && name) map.set(id, name)
    }
  }
  if (map.size) {
    templateNameCache = { at: Date.now(), map }
  }
  return map
}

// ---------------------------------------------------------------- 业务封装

function resolveStateCode(state) {
  const raw = String(state == null ? 'todo' : state).trim().toLowerCase()
  if (!raw) return '3'
  if (STATE_CODES[raw]) return STATE_CODES[raw]
  if (/^[1-4]$/.test(raw)) return raw
  throw new McpError('args', '不支持的状态「' + state + '」，可选：todo / done / sent / draft')
}

function clampInt(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

/**
 * 归一化待办列表。
 * @returns {Promise<{ok:true, state:string, stateLabel:string, items:object[], total:number, limit:number}>}
 */
export async function listTodo(config, state = 'todo', limit = 20) {
  const current = requireToken(config)
  const code = resolveStateCode(state)
  const size = clampInt(limit, 1, 100, 20)
  const raw = await callTool(current, TOOLS.affairList, {
    baseParam: { state: code, pageNo: '1', pageSize: String(size), needSummary: '0' },
  })
  const data = expectOk(raw, '读取待办列表') || {}
  const rows = Array.isArray(data) ? data : Array.isArray(data.data) ? data.data : []
  const reportedTotal = data && typeof data === 'object' && !Array.isArray(data) ? Number(data.affairCount) || 0 : 0
  let names = new Map()
  if (rows.some((row) => !row.templateName)) {
    try {
      names = await templateNames(current)
    } catch {
      names = new Map()
    }
  }
  const items = rows.map((row) => mapTask(row, { templateName: (id) => names.get(id) || '', oaOrigin: current.oaOrigin }))
  return {
    ok: true,
    state: code,
    stateLabel: STATE_LABELS[code] || '',
    items,
    total: reportedTotal || items.length,
    limit: size,
  }
}

/** 单条待办详情：详情 + 表单字段 + 审批历史 + 附件 + 可用动作（并发取，历史失败降级）。 */
export async function todoDetail(config, affairId, opts = {}) {
  const current = requireToken(config)
  const id = String(affairId == null ? '' : affairId).trim()
  if (!id) throw new McpError('args', '缺少待办 ID（affairId）')

  // 流程日志很慢（实测 40-60s）：先请求，但最多等 historyWaitMs；没等到就后台继续拉并缓存。
  const historyPromise = fetchHistory(current, id)
  const waitMs = Number.isFinite(Number(opts.historyWaitMs)) ? Math.max(0, Number(opts.historyWaitMs)) : HISTORY_WAIT_MS

  const [detailRes, extractRes, nodesRes, historyWon] = await Promise.all([
    callTool(current, TOOLS.affairDetail, { affairIds: id }),
    callTool(current, TOOLS.formExtract, { affairId: id }).catch(() => null),
    callTool(current, TOOLS.returnTargetNodes, { affairId: id }).catch(() => null),
    waitWithin(historyPromise, waitMs),
  ])

  const detailData = expectOk(detailRes, '读取待办详情')
  const record = Array.isArray(detailData) ? detailData[0] : detailData
  if (!record || typeof record !== 'object') throw new McpError('not_found', '没有找到这条待办的详情（' + id + '）')

  let extract = {}
  if (extractRes) {
    try {
      extract = expectOk(extractRes, '读取表单内容') || {}
    } catch {
      extract = {}
    }
  }

  let returnNodes = []
  if (nodesRes) {
    try {
      const payload = expectOk(nodesRes) || {}
      returnNodes = Array.isArray(payload.nodes) ? payload.nodes : []
    } catch {
      returnNodes = []
    }
  }

  const historyReady = historyWon !== null
  const history = Array.isArray(historyWon) ? historyWon : []

  const detail = mapTaskDetail({
    record,
    formText: (extract && (extract.formText || extract.fullText)) || '',
    attachments: (extract && (extract.attachments || extract.formAttachments)) || [],
    history,
    returnNodes,
    oaOrigin: current.oaOrigin,
    templateName: String(record.templateName || ''),
  })
  return { ok: true, historyPending: !historyReady, ...detail, content: freeCollabBody(record, current.oaOrigin) }
}

/** 历史缓存：同一事项 10 分钟内复用；后台拉取只留一份在途请求。 */
const historyCache = new Map()
const historyInflight = new Map()

function fetchHistory(config, affairId) {
  const key = String(affairId)
  const hit = historyCache.get(key)
  if (hit && Date.now() - hit.at < (hit.error ? HISTORY_ERROR_TTL_MS : HISTORY_TTL_MS)) return Promise.resolve(hit.logs)
  const running = historyInflight.get(key)
  if (running) return running
  const promise = callTool(config, TOOLS.affairHistory, { affairIds: key }, { timeoutMs: HISTORY_TIMEOUT_MS })
    .then((payload) => {
      const data = expectOk(payload) || {}
      const list = Array.isArray(data) ? data : Array.isArray(data.data) ? data.data : []
      const first = list[0] && typeof list[0] === 'object' ? list[0] : {}
      const logs = Array.isArray(first.processLogs) ? first.processLogs : []
      historyCache.set(key, { at: Date.now(), logs, error: false })
      return logs
    })
    .catch(() => {
      historyCache.set(key, { at: Date.now(), logs: [], error: true })
      return []
    })
    .finally(() => {
      historyInflight.delete(key)
    })
  historyInflight.set(key, promise)
  return promise
}

/** 等 promise，最多等 ms 毫秒；超时返回 null（promise 继续在后台跑）。 */
function waitWithin(promise, ms) {
  if (!Number.isFinite(ms) || ms <= 0) return Promise.resolve(null)
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve(null)
    }, ms)
    if (typeof timer.unref === 'function') timer.unref()
    promise.then(
      (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve([])
      }
    )
  })
}

/** 态度：中文 / 英文都接受，统一成网关枚举。 */
function normalizeAttitude(value) {
  const raw = String(value == null ? '' : value).trim()
  if (!raw) return ''
  const lower = raw.toLowerCase()
  if (['agree', 'disagree', 'haveread'].includes(lower)) {
    return lower === 'haveread' ? 'haveRead' : lower
  }
  if (/不同意|驳回|拒绝|不通过/.test(raw)) return 'disagree'
  if (/已阅|阅知|知悉/.test(raw)) return 'haveRead'
  if (/同意|通过|批准/.test(raw)) return 'agree'
  return ''
}

function normalizeIds(value) {
  const list = Array.isArray(value) ? value : String(value == null ? '' : value).split(',')
  const ids = []
  for (const item of list) {
    const id = String(item == null ? '' : item).trim()
    if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/**
 * 写动作（办理/催办/移交/回退）逐条结果归一化。
 * 网关普遍回 `[{affairId, success, message}]`，且 message 可能是 null。
 */
function mapActionResult(row, fallbackOk, fallbackFail) {
  const item = row && typeof row === 'object' ? row : {}
  const raw = item.success
  const message = String(item.message || item.msg || '').trim()
  const ok = raw === undefined ? !message : raw === true
  return {
    affairId: String(item.affairId || ''),
    ok,
    message: message || (ok ? fallbackOk : fallbackFail),
  }
}

/**
 * 办理待办（默认 action=continue-submit；驳回用 attitude=disagree 表达）。
 * dryRun=true 只回预演结果，不碰网关写接口。
 */
export async function dealAffairs(config, options = {}) {
  const current = requireToken(config)
  const ids = normalizeIds(options.affairIds)
  if (!ids.length) throw new McpError('args', '至少选择一条待办')
  const action = String(options.action || 'continue-submit')
  if (!DEAL_ACTIONS[action]) throw new McpError('args', '不支持的处理动作「' + action + '」，可选：' + Object.keys(DEAL_ACTIONS).join(' / '))
  const attitude = normalizeAttitude(options.attitude)
  const comment = String(options.comment == null ? '' : options.comment).trim()
  const dryRun = options.dryRun === true
  const label = DEAL_ACTIONS[action] + (attitude ? '（' + ATTITUDE_LABELS[attitude] + '）' : '')

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      action,
      attitude,
      results: ids.map((affairId) => ({
        affairId,
        ok: true,
        message: '预演：将执行「' + label + '」' + (comment ? '，意见：' + comment : '') + '（未提交）',
        planned: true,
      })),
    }
  }

  const args = { action, affairIds: ids.join(',') }
  if (attitude) args.attitude = attitude
  if (comment) args.content = comment
  const raw = await callTool(current, TOOLS.fastDeal, args)
  const data = expectOk(raw, '办理待办')
  const rows = Array.isArray(data) ? data : []
  let results
  if (rows.length) {
    results = rows.map((row) => mapActionResult(row, '处理成功', '处理失败（网关未返回原因）'))
  } else {
    // 网关偶尔只回 {success:true} 这类整体结果
    const okOverall = !(data && typeof data === 'object' && data.success === false)
    results = ids.map((affairId) => ({ affairId, ok: okOverall, message: okOverall ? '处理成功' : String((data && data.message) || '处理失败') }))
  }
  return { ok: results.every((item) => item.ok), dryRun: false, action, attitude, results }
}

/** 催办：只对当前激活待办节点人员推消息。 */
export async function urgeTodos(config, options = {}) {
  const current = requireToken(config)
  const ids = normalizeIds(options.affairIds)
  if (!ids.length) throw new McpError('args', '至少选择一条待办')
  const message = String(options.message == null ? '' : options.message).trim()
  if (options.dryRun === true) {
    return {
      ok: true,
      dryRun: true,
      results: ids.map((affairId) => ({
        affairId,
        ok: true,
        message: '预演：将催办当前激活节点处理人' + (message ? '，附言：' + message : '') + (options.sms ? '（含短信）' : '') + '（未发送）',
        planned: true,
      })),
    }
  }
  const args = { affairIds: ids.join(',') }
  if (message) args.content = message
  if (options.sms === true) args.sendPhoneMessage = true
  const raw = await callTool(current, TOOLS.urge, args)
  const data = expectOk(raw, '催办')
  const rows = Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : []
  const results = rows.length
    ? rows.map((row) => mapActionResult(row, '已发送催办', '催办失败（网关未返回原因）'))
    : ids.map((affairId) => ({ affairId, ok: true, message: '已发送催办' }))
  return { ok: results.every((item) => item.ok), results }
}

/** 移交：把待办交给 targetMemberId（Member ID，可带 Member| 前缀）。 */
export async function transferTodos(config, options = {}) {
  const current = requireToken(config)
  const ids = normalizeIds(options.affairIds)
  if (!ids.length) throw new McpError('args', '至少选择一条待办')
  const target = String(options.userId == null ? '' : options.userId).trim().replace(/^Member\|/i, '').replace(/^Member:/i, '')
  if (!target) throw new McpError('args', '缺少移交目标人员（userId / Member ID）', '先用 GET /dsh-ai/mcp/users?q=姓名 搜人，取返回的 uid。')
  const comment = String(options.comment == null ? '' : options.comment).trim()
  if (options.dryRun === true) {
    return {
      ok: true,
      dryRun: true,
      targetMemberId: target,
      results: ids.map((affairId) => ({
        affairId,
        ok: true,
        message: '预演：将移交给 ' + String(options.userName || target) + (comment ? '，意见：' + comment : '') + '（未提交）',
        planned: true,
      })),
    }
  }
  const args = { affairIds: ids.join(','), targetMemberId: target }
  if (comment) args.content = comment
  const raw = await callTool(current, TOOLS.transfer, args)
  const data = expectOk(raw, '移交')
  const rows = Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : []
  const results = rows.length
    ? rows.map((row) => mapActionResult(row, '已移交', '移交失败（网关未返回原因）'))
    : ids.map((affairId) => ({ affairId, ok: true, message: '已移交给 ' + String(options.userName || target) }))
  return { ok: results.every((item) => item.ok), targetMemberId: target, results }
}

/** 回退：nodeKey 为空/start 时退回发起人，否则逐条回退到指定节点。 */
export async function returnTodos(config, options = {}) {
  const current = requireToken(config)
  const ids = normalizeIds(options.affairIds)
  if (!ids.length) throw new McpError('args', '至少选择一条待办')
  const nodeKey = String(options.nodeKey == null ? '' : options.nodeKey).trim().replace(/^return:/i, '')
  const modeRaw = String(options.action == null ? '' : options.action).trim().replace(/^return:/i, '')
  const returnMode = RETURN_MODES[modeRaw] ? modeRaw : 'reroute'
  const comment = String(options.comment == null ? '' : options.comment).trim()
  const dryRun = options.dryRun === true
  const targetLabel = nodeKey && nodeKey !== 'start' ? '指定节点（' + nodeKey + '）' : '发起人节点'

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      results: ids.map((affairId) => ({
        affairId,
        ok: true,
        message: '预演：将回退到' + targetLabel + '，' + RETURN_MODES[returnMode] + (comment ? '，意见：' + comment : '') + '（未提交）',
        planned: true,
      })),
    }
  }

  const results = []
  if (!nodeKey || nodeKey === 'start') {
    const args = { affairIds: ids.join(','), returnMode }
    if (comment) args.content = comment
    let data = null
    try {
      data = expectOk(await callTool(current, TOOLS.returnToStart, args), '回退')
    } catch (error) {
      const failure = toError(error)
      return { ok: false, results: ids.map((affairId) => ({ affairId, ok: false, message: failure.message })) }
    }
    const rows = Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : []
    if (rows.length) {
      for (const row of rows) results.push(mapActionResult(row, '已退回发起人节点', '回退失败（网关未返回原因）'))
    } else {
      for (const affairId of ids) results.push({ affairId, ok: true, message: '已退回发起人节点' })
    }
    return { ok: results.every((item) => item.ok), results }
  }

  for (const affairId of ids) {
    try {
      const args = { affairId, targetNodeId: nodeKey, returnMode }
      if (comment) args.content = comment
      const data = expectOk(await callTool(current, TOOLS.returnToNode, args), '回退')
      const rows = Array.isArray(data) ? data : Array.isArray(data && data.data) ? data.data : [data]
      const row = rows[0] && typeof rows[0] === 'object' ? rows[0] : {}
      const result = mapActionResult({ affairId, ...row }, '已回退到指定节点', '回退失败（网关未返回原因）')
      results.push({ ...result, affairId })
    } catch (error) {
      results.push({ affairId, ok: false, message: toError(error).message })
    }
  }
  return { ok: results.every((item) => item.ok), results }
}

/** 可发起流程模板（按名字过滤，默认返回 50 条）。 */
export async function listTemplates(config, q = '') {
  const current = requireToken(config)
  const raw = await callTool(current, TOOLS.templates, {})
  const data = expectOk(raw, '读取可发起模板') || {}
  const rows = Array.isArray(data) ? data : Array.isArray(data.templates) ? data.templates : []
  const keyword = String(q == null ? '' : q).trim()
  const all = rows.map(mapTemplate).filter(Boolean)
  const matched = keyword ? all.filter((item) => item.name.includes(keyword) || item.id === keyword) : all
  matched.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
  return { ok: true, items: matched.slice(0, 50), total: matched.length, all: all.length, q: keyword }
}

function draftUrl(oaOrigin, templateId, masterId) {
  const origin = String(oaOrigin || DEFAULT_OA_ORIGIN).replace(/\/+$/, '')
  return (
    origin +
    '/seeyon/collaboration/collaboration.do?method=newColl&fromNewItem=true&showTab=true&templateId=' +
    encodeURIComponent(String(templateId)) +
    '&comiFillbackCacheId=' +
    encodeURIComponent(String(masterId))
  )
}

/** 建草稿：一次调用同时拿 masterId + 字段结构（7adea37f 中危，需要票）。 */
export async function createDraft(config, templateId) {
  const current = requireToken(config)
  const id = String(templateId == null ? '' : templateId).trim()
  if (!id) throw new McpError('args', '缺少模板 ID（templateId）', '先用 GET /dsh-ai/mcp/templates?q=关键字 选一个模板。')

  let templateName = ''
  try {
    const names = await templateNames(current)
    templateName = names.get(id) || ''
  } catch {
    templateName = ''
  }

  let masterId = ''
  let schema = null
  try {
    const raw = await callTool(current, TOOLS.draftCreateWithSchema, { templateId: id })
    const data = expectOk(raw, '创建草稿') || {}
    masterId = String(data.masterId || '')
    schema = data.schema || null
  } catch (error) {
    const failure = toError(error)
    // 合并工具不可用时退回「只建草稿 + 读结构」两步
    try {
      const raw = await callTool(current, TOOLS.draftCreate, { templateId: id })
      const data = expectOk(raw, '创建草稿') || {}
      masterId = String(data.masterId || data.id || '')
    } catch {
      throw failure
    }
  }
  if (!masterId) throw new McpError('draft', '创建草稿失败：网关没有返回 masterId')
  if (!schema) {
    try {
      schema = expectOk(await callTool(current, TOOLS.draftSchema, { masterId }), '读取草稿字段') || null
    } catch {
      schema = null
    }
  }
  const draft = mapDraft(schema || {}, {
    masterId,
    templateId: id,
    templateName,
    url: draftUrl(current.oaOrigin, id, masterId),
  })

  // 发起阶段不显示的字段（审批意见/处理意见等），直接从 fields 里剔除，避免界面出现空字段
  if (Array.isArray(draft.fields)) {
    draft.fields = draft.fields.filter(function (field) {
      var label = String((field && field.label) || '')
      var type = String((field && field.type) || '')
      if (type === 'flowdealoption') return false
      if (shouldSkipLabel(label)) return false
      return true
    })
    if (draft.data && typeof draft.data === 'object') {
      for (const key of Object.keys(draft.data)) {
        if (shouldSkipLabel(key)) delete draft.data[key]
      }
    }
  }
  // 明细表字段直接并进 fields/data：请假单这类模板的必填项全在明细表里，
  // 不并进来的话前端根本看不到这些字段（会提示「没有字段」）。
  try {
    const subs = await readDraftSubTables(current, masterId)
    const subFields = []
    const extraData = {}
    for (const table of subs.tables || []) {
      for (const field of table.fields || []) {
        if (!field || !field.key) continue
        subFields.push({
          key: field.key,
          label: (table.tableDisplay ? table.tableDisplay + ' · ' : '') + (field.label || field.fieldName),
          type: field.type || 'text',
          required: field.required === true,
          options: field.options || [],
          table: table.tableName,
          placeholder: '',
        })
        if (field.value) extraData[field.key] = field.value
      }
    }
    if (subFields.length) {
      draft.fields = (draft.fields || []).concat(subFields)
      draft.data = Object.assign({}, draft.data || {}, extraData)
      draft.subTables = (subs.tables || []).map((t) => ({ tableName: t.tableName, tableDisplay: t.tableDisplay, fields: t.fields.length }))
    }
  } catch {
    /* 明细读取失败不影响建草稿 */
  }

  return { ok: true, ...draft }
}

/** 草稿字段结构（读）。 */
export async function readDraftSchema(config, masterId) {
  const current = requireToken(config)
  const id = String(masterId == null ? '' : masterId).trim()
  if (!id) throw new McpError('args', '缺少草稿 ID（masterId）')
  const schema = expectOk(await callTool(current, TOOLS.draftSchema, { masterId: id }), '读取草稿字段') || {}
  return { ok: true, masterId: id, schema }
}

/** 中文标签/字段名 → 草稿字段定义。 */
function findDraftField(schema, key) {
  const source = schema && typeof schema === 'object' ? schema : {}
  const masterFields = source.masterFields && typeof source.masterFields === 'object' ? source.masterFields : {}
  const target = String(key == null ? '' : key).trim()
  if (!target) return null
  for (const fieldKey of Object.keys(masterFields)) {
    const field = masterFields[fieldKey] && typeof masterFields[fieldKey] === 'object' ? masterFields[fieldKey] : {}
    const name = String(field.name || fieldKey)
    const label = String(field.display || '')
    if (target === name || target === label) return { field, name, label, table: '' }
  }
  for (const table of Array.isArray(source.subTables) ? source.subTables : []) {
    const tableName = String((table && table.tableName) || '')
    for (const field of Array.isArray(table && table.fields) ? table.fields : []) {
      const name = String((field && field.name) || '')
      const label = String((field && field.display) || '')
      if (!name && !label) continue
      const candidates = [name, label, tableName + '.' + label, tableName + '.' + name, String((table && table.tableDisplay) || '') + '.' + label]
      if (candidates.includes(target)) return { field, name, label, table: tableName }
    }
  }
  return null
}

/**
 * 回填草稿字段。
 * fields 支持 `{中文标签: 值}` 或 `{field0001: 值}`；值可以是标量，
 * 也可以是 `{value, showValue}`（人员/部门等需要 ID 的字段用这个形态）。
 */
export async function fillDraft(config, masterId, fields, options = {}) {
  const current = requireToken(config)
  const id = String(masterId == null ? '' : masterId).trim()
  if (!id) throw new McpError('args', '缺少草稿 ID（masterId）')
  const patch = fields && typeof fields === 'object' ? fields : {}
  const keys = Object.keys(patch)
  if (!keys.length) throw new McpError('args', '没有要回填的字段（fields 为空）')

  const schema = (await readDraftSchema(current, id)).schema
  const masterTable = { changedFields: [], record: { fields: [] } }
  const filled = []
  const skipped = []

  // ormson_xxx.fieldXXXX 这类明细字段单独走明细表接口
  const subGroups = new Map()
  const masterKeys = []
  for (const key of keys) {
    if (String(key).indexOf('.') > 0) {
      const parts = String(key).split('.')
      const table = parts[0]
      const fieldName = parts.slice(1).join('.')
      if (!subGroups.has(table)) subGroups.set(table, [])
      const raw = patch[key]
      subGroups.get(table).push({ key, fieldName, value: raw && typeof raw === 'object' ? raw.value : raw })
    } else {
      masterKeys.push(key)
    }
  }
  let subTouched = 0
  let subTableError = ''
  if (subGroups.size) {
    try {
      subTouched = await patchSubTableFields(current, id, subGroups, options.onlyEmpty === true)
    } catch (error) {
      // 明细写入失败不影响主表；把原因回传给页面
      subTableError = error instanceof Error ? error.message : String(error)
    }
  }

  for (const key of masterKeys) {
    const hit = findDraftField(schema, key)
    if (!hit || !hit.name) {
      skipped.push(key)
      continue
    }
    const input = patch[key]
    // 只读 / 自动字段不能回填（网关会整批拒绝：无编辑权限或数据缺失）
    const fieldType = String((hit.field && hit.field.inputType) || '')
    const AUTO_TYPES = ['member', 'department', 'post', 'linenumber', 'flowdealoption', 'createdate', 'modifydate', 'account']
    if (hit.field && hit.field.editable === false) {
      skipped.push((hit.label || key) + '（只读）')
      continue
    }
    if (AUTO_TYPES.includes(fieldType)) {
      skipped.push((hit.label || key) + '（自动带出）')
      continue
    }
    let value
    let showValue
    if (input && typeof input === 'object') {
      value = input.value === undefined || input.value === null ? '' : String(input.value)
      showValue = input.showValue === undefined || input.showValue === null ? value : String(input.showValue)
    } else {
      value = input === undefined || input === null ? '' : String(input)
      showValue = value
    }
    // 枚举字段（radio/select/checkbox）只能传 enums[].id，传 label 会被网关判为「非法枚举值」
    const enums = Array.isArray(hit.field && hit.field.enums) ? hit.field.enums.filter((item) => item && item.id) : []
    if (enums.length) {
      const wanted = String(showValue === '' ? value : showValue).trim()
      const matched =
        enums.find((item) => String(item.id) === wanted) ||
        enums.find((item) => String(item.enumValue) === wanted) ||
        enums.find((item) => String(item.showValue) === wanted) ||
        enums.find((item) => String(item.showValue || '').includes(wanted) && wanted)
      if (matched) {
        value = String(matched.id)
        showValue = String(matched.showValue)
      }
    }
    value = normalizeDateValue(value)
    showValue = normalizeDateValue(showValue)
    masterTable.changedFields.push(hit.name)
    masterTable.record.fields.push({ name: hit.name, value, showValue })
    filled.push({ key: hit.name, label: hit.label || key, value: showValue })
  }
  if (!masterTable.record.fields.length && !subTouched && !subTableError) {
    throw new McpError(
      'draft',
      '没有匹配到可回填字段：' + skipped.slice(0, 6).join('、'),
      '字段名要用草稿字段的中文名（display）或 fieldXXXX 编码；可先 GET /dsh-ai/mcp/draft/:masterId 看字段清单。'
    )
  }

  if (masterTable.record.fields.length) {
    await callTool(current, TOOLS.draftUpdate, { masterId: id, formDataParams: { masterTable } })
  }
  let nextSchema = null
  try {
    nextSchema = expectOk(await callTool(current, TOOLS.draftSchema, { masterId: id }), '回读草稿') || null
  } catch {
    nextSchema = null
  }
  const draft = mapDraft(nextSchema || schema, { masterId: id, templateId: '', templateName: '', url: '' })
  const data = {}
  for (const item of filled) data[item.key] = item.value
  return {
    ok: true,
    masterId: id,
    filled: filled.map((item) => item.label),
    filledKeys: filled.map((item) => item.key),
    subTableFilled: subTouched,
    subTableError,
    skipped,
    fields: draft.data,
    data: draft.data,
    records: filled,
  }
}

/** 校验草稿：网关给 {valid, errors[], warnings[]}。 */
export async function validateDraft(config, masterId) {
  const current = requireToken(config)
  const id = String(masterId == null ? '' : masterId).trim()
  if (!id) throw new McpError('args', '缺少草稿 ID（masterId）')
  const payload = expectOk(await callTool(current, TOOLS.draftValidate, { masterId: id }), '校验草稿') || {}
  const errors = Array.isArray(payload.errors) ? payload.errors : []
  const warnings = Array.isArray(payload.warnings) ? payload.warnings : []
  const messages = errors.map((item) => (item && typeof item === 'object' ? String(item.message || item.fieldDisplay || item.fieldName || '') : String(item))).filter(Boolean)
  const valid = payload.valid === true
  return {
    ok: valid,
    valid,
    masterId: id,
    errors: errors.map((item) => ({
      fieldName: String((item && item.fieldName) || ''),
      field: String((item && (item.fieldDisplay || item.fieldName)) || ''),
      table: String((item && item.tableName) || ''),
      message: String((item && item.message) || ''),
      type: String((item && item.type) || ''),
    })),
    messages,
    warnings: warnings.map((item) => (typeof item === 'string' ? item : String((item && item.message) || ''))),
    message: valid ? '校验通过' : messages.length ? messages.join('；') : '校验未通过',
  }
}

/** 会议列表（listType: pending/done/send/wait）。 */
export async function listMeetings(config, listType = 'pending') {
  const current = requireToken(config)
  const type = ['pending', 'done', 'send', 'wait'].includes(String(listType)) ? String(listType) : 'pending'
  const raw = await callTool(current, TOOLS.meetingList, { listType: type, pageNo: 1, pageSize: 12 })
  const data = expectOk(raw, '读取会议列表') || {}
  const rows = Array.isArray(data) ? data : Array.isArray(data.data) ? data.data : []
  const items = rows.map((row) => mapMeeting(row, { oaOrigin: current.oaOrigin })).filter((item) => item.id)
  return { ok: true, listType: type, items, total: Number(data && data.total) || items.length }
}

/** 会议详情（可选，列表里缺正文时用）。 */
export async function meetingDetail(config, meetingId) {
  const current = requireToken(config)
  const id = String(meetingId == null ? '' : meetingId).trim()
  if (!id) throw new McpError('args', '缺少会议 ID（meetingId）')
  const payload = expectOk(await callTool(current, TOOLS.meetingDetail, { meetingId: id }), '读取会议详情') || {}
  return { ok: true, ...mapMeetingDetail(payload, { oaOrigin: current.oaOrigin }) }
}

/**
 * 找人：q 为空返回最近联系人；有 q 走组织实体候选（网关的 user.search 常空，作兜底）。
 * @returns {Promise<{ok:true, items:{uid:string,id:string,name:string,dept:string}[], q:string}>}
 */
export async function searchUsers(config, q = '') {
  const current = requireToken(config)
  const keyword = String(q == null ? '' : q).trim()
  if (!keyword) {
    const rows = expectOk(await callTool(current, TOOLS.recentContacts, {}), '读取最近联系人')
    const list = Array.isArray(rows) ? rows : Array.isArray(rows && rows.data) ? rows.data : []
    return { ok: true, q: '', items: list.map(mapUser).filter((item) => item.uid), source: 'recent' }
  }
  const items = []
  const seen = new Set()
  try {
    const rows = expectOk(await callTool(current, TOOLS.orgEntity, { Member: [keyword] }), '搜索人员')
    const list = Array.isArray(rows) ? rows : Array.isArray(rows && rows.data) ? rows.data : []
    for (const row of list) {
      const user = mapUser(row)
      if (!user.uid || seen.has(user.uid)) continue
      seen.add(user.uid)
      items.push(user)
      if (items.length >= 20) break
    }
  } catch {
    // 组织实体候选不可用时退回关键字搜索
  }
  if (!items.length) {
    try {
      const rows = expectOk(await callTool(current, TOOLS.userSearch, { keyword, limit: 10 }), '搜索人员')
      const list = Array.isArray(rows) ? rows : Array.isArray(rows && rows.data) ? rows.data : []
      for (const row of list) {
        const user = mapUser(row)
        if (!user.uid || seen.has(user.uid)) continue
        seen.add(user.uid)
        items.push(user)
        if (items.length >= 20) break
      }
    } catch {
      // 两个来源都空就返回空数组，让界面显示「没找到人」
    }
  }
  return { ok: true, q: keyword, items, source: items.length ? 'org' : 'none' }
}

/** 工具目录（支持 grep 过滤）。 */
export async function listTools(config, grep = '') {
  const current = requireToken(config)
  const catalog = await loadCatalog(current)
  const keyword = String(grep == null ? '' : grep).trim().toLowerCase()
  const items = keyword
    ? catalog.filter(
        (item) =>
          item.name.toLowerCase().includes(keyword) ||
          item.title.toLowerCase().includes(keyword) ||
          item.description.toLowerCase().includes(keyword)
      )
    : catalog
  return { ok: true, items, total: items.length, all: catalog.length, grep: keyword, cachedAt: catalogCache.at }
}

/** 健康检查：网关是否连得上 + 工具目录数量。 */
export async function mcpHealth(config) {
  const current = config || readMcpConfig()
  const startedAt = Date.now()
  // 顶层的 ok 表示「网关可用」（页面据此决定是否整页降级）；HTTP 永远 200。
  const base = {
    ok: false,
    gateway: current.gatewayUrl,
    gatewayUrl: current.gatewayUrl,
    hasToken: Boolean(current.token),
    oaOrigin: current.oaOrigin,
    configPath: CONFIG_PATH,
    source: current.source || '',
    version: MCP_VERSION,
  }
  if (!current.token) {
    return {
      ...base,
      ok: false,
      tools: 0,
      message: '还没有配置 MCP 授权码',
      backend: { ok: false, gatewayOk: false, hasToken: false, tools: 0, message: '还没有配置 MCP 授权码', elapsedMs: Date.now() - startedAt },
    }
  }
  try {
    const catalog = await loadCatalog(current, { force: true })
    return {
      ...base,
      ok: true,
      tools: catalog.length,
      message: '网关连接正常，共 ' + catalog.length + ' 个工具',
      backend: {
        ok: true,
        gatewayOk: true,
        hasToken: true,
        tools: catalog.length,
        message: '网关连接正常',
        elapsedMs: Date.now() - startedAt,
      },
    }
  } catch (error) {
    const failure = toError(error)
    return {
      ...base,
      ok: false,
      tools: 0,
      message: failure.message + (failure.hint ? '（' + failure.hint + '）' : ''),
      backend: {
        ok: false,
        gatewayOk: false,
        hasToken: true,
        tools: 0,
        message: failure.message,
        hint: failure.hint || '',
        code: failure.code,
        elapsedMs: Date.now() - startedAt,
      },
    }
  }
}

export const __internal = {
  normalizeAttitude,
  normalizeIds,
  resolveStateCode,
  parseFormText,
  mapFieldType,
  cleanDate,
  draftUrl,
  findDraftField,
  DEFAULT_GATEWAY,
  DEFAULT_OA_ORIGIN,
  CONFIG_PATH,
}
/**
 * 提交草稿到 OA：action='send' 直接发送流程；action='saveDraft' 保存到「待发」。
 * 用 formWorkflow.formDataId 携带草稿里已填的数据（masterId）。
 */
export async function submitDraft(config, options = {}) {
  const current = requireToken(config)
  const masterId = String(options.masterId == null ? '' : options.masterId).trim()
  const templateId = String(options.templateId == null ? '' : options.templateId).trim()
  const action = String(options.action || 'saveDraft')
  if (!masterId && !templateId) throw new McpError('args', '缺少草稿 ID（masterId）或模板 ID（templateId）')
  if (!['send', 'saveDraft'].includes(action)) throw new McpError('args', '不支持的动作：' + action)

  const formWorkflow = {}
  if (templateId) formWorkflow.templateId = templateId
  if (masterId) formWorkflow.formDataId = masterId
  const processName = String(options.processName == null ? '' : options.processName).trim()
  if (processName) formWorkflow.processName = processName
  const postscript = String(options.postscript == null ? '' : options.postscript).trim()
  if (postscript) formWorkflow.postscript = postscript

  const raw = await callTool(current, TOOLS.launch, {
    type: 'formWorkflow',
    action,
    sourceType: 'new',
    formWorkflow,
  })
  const data = raw && typeof raw === 'object' ? (raw.data && typeof raw.data === 'object' ? raw.data : raw) : {}
  const failure = data.failureReason || data.failReason || ''
  if (failure) throw new McpError('tool', '提交失败：' + failure)
  return {
    ok: true,
    action,
    masterId,
    summaryId: String(data.summaryId == null ? '' : data.summaryId),
    affairId: String(data.affairId == null ? '' : data.affairId),
    subject: String(data.subject == null ? '' : data.subject),
    webUrl: String(data.webUrl == null ? '' : data.webUrl),
    message: action === 'send' ? '已发送到 OA（流程已发起）' : '已保存到 OA「待发」',
  }
}

/** 预填充：主表必填字段 + 明细表必填字段（按字段结构给默认值）。 */
async function prefillDraft(config, masterId, schema, draftData) {
  let touched = 0
  const masterFields = (schema && schema.masterFields) || {}
  const mainChanged = []
  const mainFields = []
  for (const [name, field] of Object.entries(masterFields)) {
    if (!field || field.required !== true || field.editable !== true) continue
    if (field.value !== null && field.value !== undefined && String(field.value) !== '') continue
    const value = valueForField(field, field.display || name)
    mainChanged.push(name)
    mainFields.push({ name, value, showValue: value })
  }
  if (mainFields.length) {
    await callTool(config, TOOLS.draftUpdate, { masterId, formDataParams: { masterTable: { changedFields: mainChanged, record: { fields: mainFields } } } })
    touched += mainFields.length
  }

  const subTables = Array.isArray(draftData && draftData.subTables) ? draftData.subTables : []
  for (const table of subTables) {
    const tableName = String(table && table.tableName ? table.tableName : '')
    const row = table && Array.isArray(table.rows) ? table.rows[0] : null
    if (!tableName || !row) continue
    let structure = null
    try {
      const raw = await callTool(config, TOOLS.subTableSchema, { masterId, subTableName: tableName })
      structure = (raw && raw.data && raw.data.data) || (raw && raw.data) || null
    } catch {
      structure = null
    }
    const fields = Array.isArray(structure && structure.fields) ? structure.fields : []
    if (!fields.length) continue
    const current = new Map((Array.isArray(row.values) ? row.values : []).map((item) => [String(item.fieldName), item]))
    const patch = []
    for (const field of fields) {
      const name = String(field && field.name ? field.name : '')
      if (!name || name === 'id') continue
      if (field.type === 'linenumber' || field.inputType === 'linenumber') continue
      if (field.required !== true && field.editable !== true) continue
      const existing = current.get(name)
      const alreadyHas = existing && existing.value !== null && existing.value !== undefined && String(existing.value) !== ''
      if (alreadyHas && field.required === true) continue
      const value = valueForField(field, field.display || name)
      patch.push({ name, value, showValue: value })
    }
    if (!patch.length) continue
    await callTool(config, TOOLS.draftUpdate, {
      masterId,
      formDataParams: { subTables: [{ name: tableName, changedFields: patch.map((item) => item.name), records: [{ id: row.id, fields: patch }] }] },
    })
    touched += patch.length
  }
  return touched
}
// ---------------------------------------------------------------- 自动补全 + 发送

function pickEnumId(field) {
  const enums = Array.isArray(field && field.enums) ? field.enums : []
  const usable = enums.filter((item) => item && item.id)
  if (!usable.length) return ''
  return String(usable[0].id)
}

function defaultByType(inputType, name) {
  const label = String(name || '')
  const type = String(inputType || '')
  if (type === 'date' || /日期|时间/.test(label)) return '2026-12-25'
  if (type === 'number' || type === 'amount' || /金额|天数|数量|单价|费用/.test(label)) return '1000'
  if (/目的|事由|说明|内容/.test(label)) return '客户拜访'
  return 'AI 自动填充'
}

function valueForField(field, label) {
  const type = String(field && field.inputType ? field.inputType : '')
  if (type === 'radio' || type === 'select' || type === 'checkbox') {
    const id = pickEnumId(field)
    if (id) return id
  }
  return defaultByType(type, label)
}

/** 一轮：把校验错误对应的字段补上默认值（主表 / 明细表各走各的接口）。 */
async function patchFields(config, masterId, schema, draftData, errors) {
  const masterFields = (schema && schema.masterFields) || {}
  const subTables = Array.isArray(draftData && draftData.subTables) ? draftData.subTables : []
  const mainChanged = []
  const mainFields = []
  const subPatches = new Map()

  for (const error of errors) {
    const name = String((error && (error.fieldName || error.name)) || '')
    const table = String((error && error.table) || '')
    if (!name) continue
    const isSub = Boolean(table && table !== 'formmain' && !/^formmain_/.test(table)) || /^formson_/.test(table)
    if (isSub) {
      const target = subTables.find((t) => t && t.tableName === table)
      const row = target && Array.isArray(target.rows) ? target.rows[0] : null
      if (!row) continue
      const current = Array.isArray(row.values) ? row.values : []
      const value = defaultByType('', error.field || name)
      const fields = current
        .filter((item) => item && item.fieldName && item.fieldName !== 'id')
        .map((item) => {
          const fieldName = String(item.fieldName)
          const keep = item.value === null || item.value === undefined || item.value === ''
          const use = fieldName === name || keep ? (fieldName === name ? value : (item.showValue || defaultByType('', fieldName))) : item.value
          return { name: fieldName, value: String(use), showValue: String(use) }
        })
      const changed = fields.map((item) => item.name)
      subPatches.set(table, { name: table, changedFields: changed, records: [{ id: row.id, fields }] })
      continue
    }
    const field = masterFields[name]
    if (!field) continue
    const value = valueForField(field, error.field || name)
    mainChanged.push(name)
    mainFields.push({ name, value, showValue: value })
  }

  if (mainFields.length) {
    await callTool(config, TOOLS.draftUpdate, {
      masterId,
      formDataParams: { masterTable: { changedFields: mainChanged, record: { fields: mainFields } } },
    })
  }
  for (const patch of subPatches.values()) {
    await callTool(config, TOOLS.draftUpdate, { masterId, formDataParams: { subTables: [patch] } })
  }
  return mainFields.length + subPatches.size
}

/**
 * 自动补全并提交：校验 → 补字段 → 再校验（最多 N 轮）→ launch 发送/存待发。
 * 返回 { ok, action, submission, rounds, remainingErrors }
 */
export async function autoSubmitDraft(config, masterId, options = {}) {
  const current = requireToken(config)
  const id = String(masterId == null ? '' : masterId).trim()
  if (!id) throw new McpError('args', '缺少草稿 ID（masterId）')
  const action = String(options.action || 'saveDraft') === 'send' ? 'send' : 'saveDraft'
  const maxRounds = Number(options.maxRounds) > 0 ? Number(options.maxRounds) : 4

  const schemaRes = await readDraftSchema(current, id)
  const schema = (schemaRes && schemaRes.schema && schemaRes.schema.data) || (schemaRes && schemaRes.schema) || {}
  const dataRaw = await callTool(current, TOOLS.draftData, { masterId: id, subTablePreviewLimit: 5 })
  const data = (dataRaw && dataRaw.data && dataRaw.data.data) || (dataRaw && dataRaw.data) || {}

  // 半自动模式（默认）：不塞假数据，只校验并把「待补字段」交给页面；自动补全模式按需开启。
  const autoFill = options.autoFill === true
  let prefilled = 0
  let rounds = 0
  let remaining = []

  if (autoFill) {
    prefilled = await prefillDraft(current, id, schema, data)
    for (let i = 0; i < maxRounds; i += 1) {
      const checked = expectOk(await callTool(current, TOOLS.draftValidate, { masterId: id }), '校验草稿') || {}
      const errors = Array.isArray(checked.errors) ? checked.errors : []
      if (!errors.length) {
        remaining = []
        break
      }
      remaining = errors
      rounds += 1
      const patched = await patchFields(current, id, schema, data, errors)
      if (!patched) break
    }
  } else {
    const checked = expectOk(await callTool(current, TOOLS.draftValidate, { masterId: id }), '校验草稿') || {}
    remaining = Array.isArray(checked.errors) ? checked.errors : []
  }

  if (remaining.length) {
    const masterFields = (schema && schema.masterFields) || {}
    // 明细字段标签：从明细表结构里补（否则只剩 field0006 这种裸字段名）
    let subLabelMap = new Map()
    try {
      const subInfo = await readDraftSubTables(current, id, data)
      for (const table of subInfo.tables || []) {
        for (const field of table.fields || []) {
          subLabelMap.set(String(field.fieldName), { label: field.label, key: field.key, table: field.table })
        }
      }
    } catch {
      subLabelMap = new Map()
    }

    const needsInput = remaining
      .map((item) => {
        const name = String((item && (item.fieldName || item.field)) || '')
        const field = masterFields[name]
        const sub = subLabelMap.get(name)
        const label = (field && field.display) || (sub && sub.label) || String((item && item.field) || name)
        return {
          key: (sub && sub.key) || name,
          label,
          table: (sub && sub.table) || '',
          message: readableRuleText(item && item.message),
        }
      })
      // 发起阶段不需要填「审批意见」类字段：直接从待补清单里剔除
      .filter((item) => !shouldSkipLabel(item.label))
      .slice(0, 12)
    const labelText = needsInput
      .map((item) => item.label)
      .filter(Boolean)
      .slice(0, 5)
      .join('、')
    return {
      ok: false,
      code: 'input',
      action,
      rounds,
      needsInput,
      remainingErrors: needsInput.map((item) => ({ field: item.key, message: item.message })),
      message: '还有 ' + needsInput.length + ' 项需要你补：' + (labelText || '见下方清单'),
    }
  }

  const submission = await submitDraft(current, {
    masterId: id,
    templateId: options.templateId,
    processName: options.processName,
    postscript: options.postscript,
    action,
  })
  return { ok: true, action, rounds, prefilled, submission }
}
/** 把网关返回的校验 JSON 转成一句人话（优先取 tips / desc）。 */
function readableRuleText(raw) {
  const text = String(raw == null ? '' : raw).trim()
  if (!text) return ''
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text)
      const fails = Array.isArray(parsed.failMsg) ? parsed.failMsg : []
      const tips = fails.map((item) => String((item && (item.tips || item.desc)) || '').replace(/^['"]|['"]$/g, '')).filter(Boolean)
      if (tips.length) return tips.slice(0, 2).join('；')
    } catch {
      /* 不是 JSON，按原文返回 */
    }
  }
  return text.length > 160 ? text.slice(0, 160) + '…' : text
}
// ---------------------------------------------------------------- 明细表字段（读取 + 回填 + 标签）

/** 这些字段在「发起」阶段不需要填（OA 模板标了必填，但发起时是空白的审批意见类字段）。 */
const SKIP_LABELS = ['审批意见', '处理意见', '部门意见', '领导意见', '审核意见', '审批人意见', '经办人意见']

function shouldSkipLabel(label) {
  const text = String(label == null ? '' : label).trim()
  if (!text) return false
  return SKIP_LABELS.some((item) => text.includes(item))
}

/** 读取草稿明细表结构与第一行数据，返回 [{tableName, tableDisplay, rowId, fields:[{key,label,type,required,value}]}]。 */
export async function readDraftSubTables(config, masterId, draftData) {
  const current = requireToken(config)
  const id = String(masterId == null ? '' : masterId).trim()
  if (!id) throw new McpError('args', '缺少草稿 ID（masterId）')
  let data = draftData
  if (!data) {
    const raw = await callTool(current, TOOLS.draftData, { masterId: id, subTablePreviewLimit: 5 })
    data = (raw && raw.data && raw.data.data) || (raw && raw.data) || {}
  }
  const tables = Array.isArray(data && data.subTables) ? data.subTables : []
  const out = []
  for (const table of tables) {
    const tableName = String((table && table.tableName) || '').trim()
    if (!tableName) continue
    const row = table && Array.isArray(table.rows) ? table.rows[0] : null
    const rowValues = new Map((Array.isArray(row && row.values) ? row.values : []).map((item) => [String(item.fieldName), item]))
    let structure = null
    try {
      const raw = await callTool(current, TOOLS.subTableSchema, { masterId: id, subTableName: tableName })
      structure = (raw && raw.data && raw.data.data) || (raw && raw.data) || null
    } catch {
      structure = null
    }
    const fields = (Array.isArray(structure && structure.fields) ? structure.fields : [])
      .filter((field) => field && field.name && field.name !== 'id')
      .filter((field) => field.inputType !== 'linenumber')
      .filter((field) => !shouldSkipLabel(field.display))
      .map((field) => {
        const existing = rowValues.get(String(field.name))
        return {
          key: tableName + '.' + field.name,
          fieldName: String(field.name),
          table: tableName,
          label: String(field.display || field.name),
          type: String(field.inputType || 'text'),
          required: field.required === true,
          editable: field.editable !== false,
          value: existing ? String(existing.showValue == null ? '' : existing.showValue) : '',
          options: Array.isArray(field.enums)
            ? field.enums.filter((item) => item && item.id).map((item) => ({ label: String(item.showValue || ''), value: String(item.id) }))
            : [],
        }
      })
    out.push({
      tableName,
      tableDisplay: String((structure && structure.tableDisplay) || (table && table.tableDisplay) || tableName),
      rowId: row ? String(row.id || '') : '',
      fields,
    })
  }
  return { ok: true, masterId: id, tables: out }
}

/** fillDraft 的明细表分支：识别 `table.field` 形式的键，走 subTables 补丁。 */
async function patchSubTableFields(current, masterId, groups, onlyEmpty) {
  let touched = 0
  for (const [tableName, items] of groups) {
    let structure = null
    try {
      const raw = await callTool(current, TOOLS.subTableSchema, { masterId, subTableName: tableName })
      structure = (raw && raw.data && raw.data.data) || (raw && raw.data) || null
    } catch {
      structure = null
    }
    const defs = new Map((Array.isArray(structure && structure.fields) ? structure.fields : []).map((field) => [String(field.name), field]))
    let data = null
    try {
      const raw = await callTool(current, TOOLS.draftData, { masterId, subTablePreviewLimit: 5 })
      data = (raw && raw.data && raw.data.data) || (raw && raw.data) || {}
    } catch {
      data = {}
    }
    const table = (Array.isArray(data.subTables) ? data.subTables : []).find((item) => item && item.tableName === tableName)
    if (!table) continue
    const rows = Array.isArray(table.rows) ? table.rows : []
    const row = rows[0]
    const existing = new Map((Array.isArray(row && row.values) ? row.values : []).map((item) => [String(item.fieldName), item]))
    const patch = []
    for (const item of items) {
      const fieldName = String(item.fieldName || item.key.split('.').pop() || '')
      const def = defs.get(fieldName)
      if (!def) continue
      if (onlyEmpty) {
        const currentItem = existing.get(fieldName)
        if (currentItem && String(currentItem.value == null ? '' : currentItem.value).trim() !== '') continue
      }
      let value = item.value == null ? '' : String(item.value)
      let showValue = value
      const enums = Array.isArray(def.enums) ? def.enums.filter((x) => x && x.id) : []
      if (enums.length) {
        const hit =
          enums.find((x) => String(x.id) === value) ||
          enums.find((x) => String(x.enumValue) === value) ||
          enums.find((x) => String(x.showValue) === value)
        if (hit) {
          value = String(hit.id)
          showValue = String(hit.showValue || '')
        }
      }
      patch.push({ name: fieldName, value: normalizeDateValue(value), showValue: normalizeDateValue(showValue) })
    }
    if (!patch.length) continue
    await callTool(current, TOOLS.draftUpdate, {
      masterId,
      formDataParams: {
        subTables: [{ name: tableName, changedFields: patch.map((item) => item.name), records: [{ id: row ? row.id : undefined, fields: patch }] }],
      },
    })
    touched += patch.length
  }
  return touched
}
/** 日期时间值归一化：HTML datetime-local 会给 "2026-12-20T09:00"，OA 要 "2026-12-20 09:00"。 */
function normalizeDateValue(value) {
  const text = String(value == null ? '' : value)
  if (!text) return text
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return text.replace('T', ' ').slice(0, 16)
  if (/^\d{4}-\d{2}-\d{2}T/.test(text)) return text.replace('T', ' ').slice(0, 10)
  return text
}
