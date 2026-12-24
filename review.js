/**
 * AI 审单助手：优先调用 DSH 侧配置的大模型（火山方舟 deepseek），失败回落本地规则。
 *
 * 为什么在 Host 层调用：
 *  - 模型 Key 在 DSH 凭据里（~/.credentials.yaml 或环境变量），不能下发浏览器；
 *  - Client 只拿结构化结论，避免把单据正文塞进浏览器再回传。
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const HOME = process.env.DSH_HOME ? join(process.env.DSH_HOME) : join(homedir(), '.dsh')

const DEFAULT_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3'
const DEFAULT_MODEL = 'deepseek-v4-1-flash-261017'
const KEY_ENVS = ['DEEPSEEK_V4_1_FLASH_261017_API_KEY', 'ARK_API_KEY', 'DEEPSEEK_API_KEY']

function readKeyFromCredentials() {
  const file = join(HOME, '.credentials.yaml')
  let text = ''
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return ''
  }
  for (const name of KEY_ENVS) {
    const re = new RegExp('^\\s*' + name + '\\s*:\\s*(.+)$', 'm')
    const m = text.match(re)
    if (m) {
      const value = m[1].trim().replace(/^["']|["']$/g, '')
      if (value) return value
    }
  }
  return ''
}

function resolveLlm() {
  let apiKey = ''
  for (const name of KEY_ENVS) {
    const value = process.env[name]
    if (value) {
      apiKey = value
      break
    }
  }
  if (!apiKey) apiKey = readKeyFromCredentials()
  return { apiKey, baseUrl: DEFAULT_BASE_URL, model: DEFAULT_MODEL }
}

function clamp(value, max) {
  const text = String(value == null ? '' : value)
  return text.length > max ? text.slice(0, max) + '…' : text
}

/** 本地规则：没有模型 Key 或模型调用失败时的兜底。 */
export function reviewByRules(task, fields, history) {
  const list = Array.isArray(fields) ? fields : []
  const empty = list.filter((f) => f && f.required && (f.value === undefined || f.value === null || String(f.value).trim() === ''))
  const amountField = list.find((f) => f && /金额|费用|预算|合计|价税/.test(String(f.label || '')))
  const amount = amountField ? Number(String(amountField.value).replace(/[^\d.]/g, '')) : NaN
  const attachments = list.filter((f) => f && /附件|文件|发票|凭证/.test(String(f.label || '')))
  const hasAttachment = attachments.some((f) => f && String(f.value || '').trim())
  const overdue = Boolean(task && task.isOverdue)
  const checklist = [
    { label: '必填字段完整度', ok: empty.length === 0, tip: empty.length ? '缺：' + empty.map((f) => f.label).join('、') : list.length + '/' + list.length + ' 项齐全' },
    {
      label: '金额合理性',
      ok: !(Number.isFinite(amount) && amount > 50000),
      tip: Number.isFinite(amount) ? '金额 ' + amount + ' 元' + (amount > 50000 ? '，超过 5 万需重点关注' : '，处于常规范围') : '未识别到金额字段',
    },
    { label: '附件材料', ok: hasAttachment, tip: hasAttachment ? '已上传附件' : '未发现附件字段或未上传' },
    { label: '时效', ok: !overdue, tip: overdue ? '已超期，建议尽快处理' : '未超期' },
  ]
  const risks = []
  if (empty.length) risks.push({ level: 'high', title: '缺少必填字段', detail: empty.map((f) => f.label).join('、') })
  if (Number.isFinite(amount) && amount > 50000) risks.push({ level: 'high', title: '金额较大', detail: '金额 ' + amount + ' 元，建议核对预算与附件' })
  if (!hasAttachment) risks.push({ level: 'medium', title: '附件缺失', detail: '未发现附件材料，必要时退回补充' })
  if (overdue) risks.push({ level: 'medium', title: '已超期', detail: '该事项已超过到达时限' })
  const verdict = risks.some((r) => r.level === 'high') ? 'warn' : risks.length ? 'warn' : 'pass'
  const suggestion =
    verdict === 'pass'
      ? '材料齐全、金额正常，同意。'
      : '材料基本齐全，但' + risks.map((r) => r.title).join('、') + '，请确认后处理。'
  return {
    engine: 'rules',
    verdict,
    summary: '共 ' + list.length + ' 个字段，' + (risks.length ? '发现 ' + risks.length + ' 个关注点' : '未发现明显风险') + '。',
    checklist,
    risks,
    suggestion,
  }
}

function normalizeLlmResult(raw, fields) {
  if (!raw || typeof raw !== 'object') return null
  const verdictRaw = String(raw.verdict || '').toLowerCase()
  const verdict = ['pass', 'warn', 'reject'].includes(verdictRaw) ? verdictRaw : ''
  if (!verdict) return null
  const checklist = Array.isArray(raw.checklist)
    ? raw.checklist
        .filter((item) => item && typeof item === 'object')
        .map((item) => ({ label: clamp(item.label, 40), ok: Boolean(item.ok), tip: clamp(item.tip, 120) }))
    : []
  const risks = Array.isArray(raw.risks)
    ? raw.risks
        .filter((item) => item && typeof item === 'object')
        .map((item) => ({
          level: ['high', 'medium', 'low'].includes(String(item.level)) ? String(item.level) : 'medium',
          title: clamp(item.title, 40),
          detail: clamp(item.detail, 160),
        }))
    : []
  return {
    engine: 'llm',
    verdict,
    summary: clamp(raw.summary, 200),
    checklist: checklist.length ? checklist : reviewByRules({}, fields, []).checklist,
    risks,
    suggestion: clamp(raw.suggestion, 300),
  }
}

function extractJson(text) {
  const source = String(text || '').trim()
  const fenced = source.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = fenced ? fenced[1] : source
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(body.slice(start, end + 1))
  } catch {
    return null
  }
}

async function callLlm(llm, messages, timeoutMs = 45000, jsonMode = true) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(llm.baseUrl.replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + llm.apiKey },
      body: JSON.stringify({
        model: llm.model,
        messages,
        temperature: 0,
        max_tokens: 2200,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: controller.signal,
    })
    const text = await response.text()
    if (!response.ok) throw new Error('模型返回 HTTP ' + response.status + '：' + text.slice(0, 200))
    const payload = JSON.parse(text)
    const content = payload && payload.choices && payload.choices[0] && payload.choices[0].message && payload.choices[0].message.content
    return content || ''
  } finally {
    clearTimeout(timer)
  }
}

const REVIEW_CACHE = new Map()
const REVIEW_TTL_MS = 5 * 60 * 1000

/**
 * 自由协同（无表单模板、正文是 HTML / 图片）的审核结论：
 * 没有字段可核，图片内容模型读不到 —— 明确说「需人工查看」，不编造「缺附件」「字段齐全」之类的结论。
 */
export function reviewFreeCollab(task, content) {
  const c = content && typeof content === 'object' ? content : {}
  const images = Array.isArray(c.images) ? c.images : []
  const text = String(c.text || '').trim()
  const overdue = Boolean(task && task.isOverdue)
  const checklist = [{ label: '表单字段', ok: null, tip: '自由协同没有表单字段，以正文为准' }]
  if (text) checklist.push({ label: '正文文字', ok: null, tip: '已读取 ' + text.length + ' 字' })
  if (images.length) {
    checklist.push({ label: '正文图片', ok: null, tip: '正文含 ' + images.length + ' 张图片，AI 无法识别图片内容' })
  }
  checklist.push({ label: '办理时效', ok: !overdue, tip: overdue ? '已超期，建议尽快处理' : '未超期' })

  const risks = []
  if (images.length) {
    risks.push({
      level: 'medium',
      title: '正文含图片，AI 未读取',
      detail:
        '这条自由协同的正文里有 ' +
        images.length +
        ' 张图片；模型只能看到文字，无法核对图片内容，请到 OA 里查看原图后再判断。',
    })
  } else if (!text) {
    risks.push({ level: 'medium', title: '正文无法解析', detail: '没有读到自由协同的正文，请到 OA 中查看原文。' })
  }
  if (overdue) risks.push({ level: 'medium', title: '办理超期', detail: '该事项已超过到达时限，建议优先处理。' })

  const summary =
    '自由协同（无表单字段）' +
    (text ? '，正文 ' + text.length + ' 字' : '') +
    (images.length ? '，正文图片 ' + images.length + ' 张' : '') +
    '；AI 无法读取图片内容，请人工查看正文后判断。'
  const suggestion = images.length
    ? '这是自由协同，正文是图片；请先在 OA 里查看正文图片，确认内容后再决定同意或驳回。'
    : '这是自由协同，没有表单字段；请阅读正文后人工判断是否同意。'
  return {
    engine: 'rules',
    verdict: 'warn',
    summary,
    checklist,
    risks,
    suggestion,
    note: '自由协同无表单字段，未调用模型；图片内容需人工查看',
  }
}

/** 审单：try 大模型 → 失败回落规则（同一单据 5 分钟内复用结果）。 */
export async function reviewTask(task, fields, history, content) {
  const cacheKey = String((task && task.id) || '') + '|' + (fields || []).length
  const cached = REVIEW_CACHE.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  if (content && typeof content === 'object' && content.isFreeCollab) {
    return remember(cacheKey, reviewFreeCollab(task, content))
  }
  const llm = resolveLlm()
  const ruleResult = reviewByRules(task, fields, history)
  if (!llm.apiKey) return remember(cacheKey, { ...ruleResult, engine: 'rules', note: '未配置模型 Key，使用规则引擎' })

  const fieldLines = (Array.isArray(fields) ? fields : [])
    .slice(0, 60)
    .map((f) => '- ' + (f.label || f.key || '字段') + '：' + clamp(f.value === undefined || f.value === '' ? '（空）' : f.value, 120))
    .join('\n')
  const histLines = (Array.isArray(history) ? history : [])
    .slice(0, 12)
    .map((h) => '- ' + (h.nodeName || '') + ' ' + (h.handler || '') + ' ' + (h.action || '') + (h.time ? ' @' + h.time : ''))
    .join('\n')

  const messages = [
    {
      role: 'system',
      content:
        '你是企业 OA 的审批审核助手。基于单据字段与流转记录，给出审核建议。只输出一个 json 对象（不要解释、不要 markdown），字段：' +
        '{"verdict":"pass|warn|reject","summary":"一句话结论","checklist":[{"label":"检查项","ok":true,"tip":"说明"}],' +
        '"risks":[{"level":"high|medium|low","title":"风险标题","detail":"说明"}],"suggestion":"可直接填进审批意见的建议话术"}。' +
        '要求：verdict=pass 表示建议通过；warn 表示需关注但可处理；reject 表示建议驳回（材料严重缺失或明显违规）。' +
        'checklist 3~5 项（tip 不超过 30 字），risks 可为空数组。不要输出 HTML、不要编造字段，必须输出完整合法的 json。',
    },
    {
      role: 'user',
      content:
        '单据标题：' + clamp(task && task.title, 120) +
        '\n模板：' + clamp(task && task.templateName, 40) +
        '\n发起人：' + clamp(task && task.sender, 40) +
        '\n到达时间：' + clamp(task && task.receiveDate, 30) +
        (task && task.isOverdue ? '\n状态：已超期' : '') +
        '\n\n表单字段：\n' + (fieldLines || '（无）') +
        '\n\n流转记录：\n' + (histLines || '（无）'),
    },
  ]

  let lastError = ''
  // 模型偶发超时/输出不稳，重试两次再回落，避免用户点一次就拿到规则结果。
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const content = await callLlm(llm, messages, attempt === 0 ? 40000 : 30000, attempt === 0)
      const parsed = extractJson(content)
      const normalized = normalizeLlmResult(parsed, fields)
      if (normalized) return remember(cacheKey, normalized)
      lastError = '模型输出无法解析：' + String(content || '').slice(0, 80)
    } catch (error) {
      lastError = error && error.message ? error.message.slice(0, 120) : '未知错误'
    }
  }
  return remember(cacheKey, { ...ruleResult, engine: 'rules', note: '模型调用失败，已回落规则引擎：' + lastError })
}
function remember(key, value) {
  REVIEW_CACHE.set(key, { value, expiresAt: Date.now() + REVIEW_TTL_MS })
  return value
}
