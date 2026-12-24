/**
 * Host 半：致远 MCP 网关代理 + AI 审单助手（大模型在 Host 侧调用）。
 *
 * 所有 /dsh-ai/mcp/* 由一个 prefix 路由统一分发，避免「prefix 抢先命中 exact」导致 404。
 */
import { mcpHealth, publicMcpConfig, readMcpConfig, writeMcpConfig, callTool } from './mcp.js'
import {
  MCP_VERSION,
  McpError,
  listTodo,
  todoDetail,
  dealAffairs,
  urgeTodos,
  transferTodos,
  returnTodos,
  listTemplates,
  createDraft,
  fillDraft,
  validateDraft,
  listMeetings,
  submitDraft,
  autoSubmitDraft,
  readDraftSubTables,
  searchUsers,
  listTools,
} from './mcp.js'
import { reviewTask } from './review.js'
import { exec } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { apply as applyVpnRoutes } from './vpn.js'
import { apply as applySkillhubRoutes } from './skillhub.js'

export const name = 'dsh-seeyon-workbench2'
export const inject = ['webServer']

const ROUTE = '/dsh-ai/mcp'
const MAX_BODY = 256 * 1024
const VERSION = '0.1.0'

// ---------------------------------------------------------------- 正文图片缓存（自由协同）
// OA 的正文图片（fileUpload.do / rest/attachment/file）要 OA 登录会话，MCP 授权码拿不到。
// 所以 Client 用 DSH 内置浏览器登录 OA → 在页面里 fetch 图片 → dataURL 发给 Host 存盘；
// 之后统一由 /dsh-ai/mcp/image/:fileId 提供（同源 <img>，不依赖 OA 会话，离线也能看）。
const IMAGE_HOME = process.env.DSH_HOME ? join(process.env.DSH_HOME) : join(homedir(), '.dsh')
const IMAGE_DIR = join(process.env.DSHOA_SUITE_HOME || join(IMAGE_HOME, 'dsh-ai-workbench'), 'images')
const IMAGE_MAX_BYTES = 20 * 1024 * 1024
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' }

function safeImageId(value) {
  return String(value == null ? '' : value).replace(/[^0-9A-Za-z_-]/g, '')
}

function findCachedImage(fileId) {
  const id = safeImageId(fileId)
  if (!id) return null
  for (const ext of Object.keys(IMAGE_TYPES)) {
    const file = join(IMAGE_DIR, id + '.' + ext)
    try {
      if (existsSync(file)) return { path: file, type: IMAGE_TYPES[ext] }
    } catch {
      /* ignore */
    }
  }
  return null
}

function dataUrlToImage(dataUrl) {
  const match = /^data:image\/(png|jpe?g|webp|gif|bmp);base64,([\s\S]+)$/i.exec(String(dataUrl || ''))
  if (!match) return null
  const extRaw = match[1].toLowerCase()
  const ext = extRaw === 'jpeg' ? 'jpg' : extRaw
  const buffer = Buffer.from(match[2], 'base64')
  if (!buffer.length || buffer.length > IMAGE_MAX_BYTES) return { error: '图片过大或为空' }
  return { type: IMAGE_TYPES[ext], ext, buffer }
}

function sendJson(response, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Content-Length': body.length,
  })
  response.end(body)
}

function isTrustedRequest(request) {
  const host = String(request.headers.host || '')
  if (!host) return false
  const origin = request.headers.origin
  if (!origin) return true
  try {
    return new URL(String(origin)).host === host
  } catch {
    return false
  }
}

function readJsonBody(request, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('请求体过大'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (!text) return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new Error('请求体不是合法 JSON'))
      }
    })
    request.on('error', reject)
  })
}

function sendError(response, error) {
  const code = error && error.code ? String(error.code) : 'internal'
  const message = error instanceof Error ? error.message : String(error)
  const hint = error && error.hint ? String(error.hint) : ''
  const status =
    code === 'args' || code === 'unknown_tool' || code === 'config' || code === 'confirm_required'
      ? 400
      : code === 'not_found'
        ? 404
        : code === 'timeout'
          ? 504
          : code === 'internal'
            ? 500
            : 502
  sendJson(response, status, { ok: false, code, message, hint })
}

function queryOf(request) {
  return new URL(String(request.url || '/'), 'http://localhost').searchParams
}

export function apply(ctx) {
  const disposers = []

  disposers.push(
    ctx.webServer.register({
      kind: 'prefix',
      path: ROUTE,
      handler: async (request, response) => {
        if (!isTrustedRequest(request)) {
          return sendJson(response, 403, { ok: false, code: 'FORBIDDEN', message: '只允许同源调用' })
        }
        try {
          await dispatch(request, response)
        } catch (error) {
          sendError(response, error)
        }
      },
    })
  )

  async function dispatch(request, response) {
    const pathname = String(request.url || '/').split('?')[0]
    const rest = pathname.slice(ROUTE.length).replace(/^\/+/, '').replace(/\/+$/, '')
    const parts = rest.split('/').filter(Boolean)
    const head = String(parts[0] || '').toLowerCase()
    const method = String(request.method || 'GET').toUpperCase()
    const q = queryOf(request)
    const config = readMcpConfig()

    // GET /image/:fileId —— 已缓存的正文图片（同源 <img> 用）
    if (head === 'image' && parts.length === 2) {
      if (method !== 'GET' && method !== 'HEAD') return sendJson(response, 405, { ok: false, code: 'method', message: '只支持 GET' })
      const found = findCachedImage(parts[1])
      if (!found) return sendJson(response, 404, { ok: false, code: 'not_found', message: '正文图片还没下载到本机' })
      try {
        const bytes = readFileSync(found.path)
        response.writeHead(200, { 'Content-Type': found.type, 'Content-Length': bytes.length, 'Cache-Control': 'private, max-age=600' })
        response.end(method === 'HEAD' ? undefined : bytes)
      } catch (error) {
        return sendJson(response, 500, { ok: false, code: 'internal', message: '读取图片失败：' + (error && error.message) })
      }
      return
    }

    // POST /image-cache  { fileId, dataUrl } —— 把内置浏览器抓到的正文图片存到本机
    if (head === 'image-cache' && parts.length === 1) {
      if (method !== 'POST') return sendJson(response, 405, { ok: false, code: 'method', message: '请用 POST' })
      const body = await readJsonBody(request, 32 * 1024 * 1024)
      const fileId = safeImageId(body.fileId)
      if (!fileId) return sendJson(response, 400, { ok: false, code: 'args', message: '缺少 fileId' })
      const image = dataUrlToImage(body.dataUrl)
      if (!image) return sendJson(response, 400, { ok: false, code: 'args', message: 'dataUrl 不是合法图片' })
      if (image.error) return sendJson(response, 400, { ok: false, code: 'args', message: image.error })
      try {
        mkdirSync(IMAGE_DIR, { recursive: true })
        writeFileSync(join(IMAGE_DIR, fileId + '.' + image.ext), image.buffer)
        return sendJson(response, 200, { ok: true, fileId, size: image.buffer.length, url: '/dsh-ai/mcp/image/' + encodeURIComponent(fileId) })
      } catch (error) {
        return sendJson(response, 500, { ok: false, code: 'internal', message: '保存图片失败：' + (error && error.message) })
      }
    }

    // GET /health
    if (head === 'health' && parts.length === 1) {
      const health = await mcpHealth(config)
      return sendJson(response, 200, { ...health, clientVersion: VERSION, mcpVersion: MCP_VERSION })
    }

    // GET|POST /config
    if (head === 'config' && parts.length === 1) {
      if (method === 'GET') return sendJson(response, 200, { ok: true, config: publicMcpConfig(config) })
      const body = await readJsonBody(request)
      const next = writeMcpConfig({ gatewayUrl: body.gatewayUrl, token: body.token, oaOrigin: body.oaOrigin })
      return sendJson(response, 200, { ok: true, config: publicMcpConfig(next) })
    }

    // GET /tools
    if (head === 'tools' && parts.length === 1) {
      const data = await listTools(config, q.get('grep') || '')
      return sendJson(response, 200, data)
    }

    // POST /call
    if (head === 'call' && parts.length === 1) {
      const body = await readJsonBody(request)
      const toolName = String(body.name == null ? '' : body.name).trim()
      if (!toolName) throw new McpError('args', '缺少工具名')
      const args = body.args && typeof body.args === 'object' ? body.args : {}
      const confirm = body.confirm === false ? false : true
      const data = await callTool(config, toolName, args, { confirm })
      return sendJson(response, 200, { ok: true, data })
    }

    // GET /todo  |  GET /todo/:id
    if (head === 'todo') {
      if (parts.length === 1) {
        const data = await listTodo(config, q.get('state') || 'todo', Number(q.get('limit')) || 20)
        return sendJson(response, 200, data)
      }
      const id = decodeURIComponent(parts[1] || '')
      if (!id) throw new McpError('args', '缺少待办 ID')
      const data = await todoDetail(config, id, { history: q.get('history') === '1' })
      return sendJson(response, 200, data)
    }

    // POST /review  AI 审单助手（大模型，Host 侧调用）
    if (head === 'review' && parts.length === 1) {
      const body = await readJsonBody(request)
      const affairId = String(body.affairId == null ? '' : body.affairId).trim()
      if (!affairId) throw new McpError('args', '缺少待办 ID（affairId）')
      const detail = await todoDetail(config, affairId, { historyWaitMs: 1500 })
      const result = await reviewTask(detail.task || {}, detail.fields || [], detail.history || [], detail.content || null)
      return sendJson(response, 200, { ok: true, ...result })
    }

    // POST /deal
    if (head === 'deal' && parts.length === 1) {
      const body = await readJsonBody(request)
      const data = await dealAffairs(config, {
        affairIds: body.affairIds,
        action: body.action,
        comment: body.comment,
        attitude: body.attitude,
        dryRun: body.dryRun !== false,
      })
      return sendJson(response, 200, data)
    }

    // POST /urge /transfer /return
    if (head === 'urge' && parts.length === 1) {
      const body = await readJsonBody(request)
      const data = await urgeTodos(config, { affairIds: body.affairIds, message: body.message, dryRun: body.dryRun !== false })
      return sendJson(response, 200, data)
    }
    if (head === 'transfer' && parts.length === 1) {
      const body = await readJsonBody(request)
      const data = await transferTodos(config, {
        affairIds: body.affairIds,
        userId: body.userId,
        comment: body.comment,
        dryRun: body.dryRun !== false,
      })
      return sendJson(response, 200, data)
    }
    if (head === 'return' && parts.length === 1) {
      const body = await readJsonBody(request)
      const data = await returnTodos(config, {
        affairIds: body.affairIds,
        nodeKey: body.nodeKey,
        action: body.action,
        comment: body.comment,
        dryRun: body.dryRun !== false,
      })
      return sendJson(response, 200, data)
    }

    // GET /templates
    if (head === 'templates' && parts.length === 1) {
      const data = await listTemplates(config, q.get('q') || '')
      return sendJson(response, 200, data)
    }

    // POST /draft  |  POST /draft/:masterId/fill  |  POST /draft/:masterId/validate
    if (head === 'draft') {
      if (parts.length === 1) {
        const body = await readJsonBody(request)
        if (method !== 'POST') throw new McpError('args', '请用 POST 建草稿')
        const data = await createDraft(config, body.templateId)
        return sendJson(response, 200, data)
      }
      const masterId = decodeURIComponent(parts[1] || '')
      const op = String(parts[2] || '').toLowerCase()
      if (!masterId) throw new McpError('args', '缺少草稿 ID')
      const body = await readJsonBody(request)
      if (op === 'fill') return sendJson(response, 200, await fillDraft(config, masterId, body.fields, { onlyEmpty: body.onlyEmpty === true }))
      if (op === 'validate') return sendJson(response, 200, await validateDraft(config, masterId))
      if (op === 'subtables') return sendJson(response, 200, await readDraftSubTables(config, masterId))
      if (op === 'submit') {
        // 自动补全必填/明细字段 → 校验 → 调 launch 接口发送（或存待发）
        const result = await autoSubmitDraft(config, masterId, {
          action: body.action,
          autoFill: body.autoFill === true,
          templateId: body.templateId,
          processName: body.processName,
          postscript: body.postscript,
        })
        return sendJson(response, 200, result)
      }
      throw new McpError('not_found', '未知的草稿操作：' + op)
    }

    // POST /open  用系统默认浏览器打开 OA 链接（沿用用户平时登录 OA 的会话，避免「被迫下线」）
    if (head === 'open' && parts.length === 1) {
      const body = await readJsonBody(request)
      const target = String(body.url == null ? '' : body.url).trim()
      if (!/^https?:\/\//i.test(target)) throw new McpError('args', '只支持 http/https 链接')
      const oaOrigin = String(config.oaOrigin || '').replace(/\/+$/, '')
      let host = ''
      try {
        host = new URL(target).host
      } catch {
        throw new McpError('args', '链接格式不正确')
      }
      const allowed = /(^|\.)seeyon\.com$/i.test(host) || (oaOrigin && target.startsWith(oaOrigin))
      if (!allowed) throw new McpError('args', '只允许打开致远 OA 域名的链接：' + host)
      const platform = process.platform
      const command =
        platform === 'win32'
          ? 'start "" "' + target.replace(/"/g, '%22') + '"'
          : platform === 'darwin'
            ? 'open "' + target.replace(/"/g, '\\"') + '"'
            : 'xdg-open "' + target.replace(/"/g, '\\"') + '"'
      await new Promise((resolve, reject) => {
        exec(command, { windowsHide: true, shell: platform === 'win32' ? 'cmd.exe' : '/bin/sh' }, (error) => {
          if (error) reject(new McpError('internal', '调用系统浏览器失败：' + error.message))
          else resolve()
        })
      })
      return sendJson(response, 200, { ok: true, opened: target, via: 'system-default-browser' })
    }
    // GET /meetings  |  GET /users
    if (head === 'meetings' && parts.length === 1) {
      const data = await listMeetings(config, q.get('listType') || 'pending')
      return sendJson(response, 200, data)
    }
    if (head === 'users' && parts.length === 1) {
      const data = await searchUsers(config, q.get('q') || '')
      return sendJson(response, 200, data)
    }

    throw new McpError('not_found', '未知的 MCP 路由：/' + rest)
  }

  // VPN：复用 dsh-vpn 的 Host 实现（aTrust 登录/隧道判定/诊断），路由仍是 /vpn/api/*
  let disposeVpn = null
  try {
    disposeVpn = applyVpnRoutes(ctx)
  } catch (error) {
    // VPN 不可用不影响 MCP 主流程
    console.error('[dsh-ai-workbench] vpn routes failed:', error && error.message)
  }

  // SkillHub：复用 dsh-skillhub 的 Host 实现（/dsh-skillhub/api/{catalog,health,install}）。
  // 路由由 skillhub.js 自己的 ctx.effect 注册，销毁随 Context 回收，这里只需触发一次挂载。
  try {
    applySkillhubRoutes(ctx)
  } catch (error) {
    // SkillHub 不可用不影响 MCP 主流程
    console.error('[dsh-ai-workbench] skillhub routes failed:', error && error.message)
  }

  ctx.effect(() => () => {
    if (typeof disposeVpn === 'function') {
      try {
        disposeVpn()
      } catch {
        /* 忽略 */
      }
    }
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        /* 忽略 */
      }
    }
  }, 'dsh-ai-workbench: routes')
}
