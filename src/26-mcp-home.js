/**
 * src/26-mcp-home.js — 「AI 工作台」：MCP 模式下的首页。
 *
 * 数据全部来自致远 MCP 网关（Host 路由 /dsh-oa/mcp/*），客户端不直连网关：
 *   · 今天该干什么：待办按「超期 → 今天到期 → 重要 → 其余」排序，最多 8 条
 *   · 会议提醒：待开会议最多 5 条
 *   · 一句话直达：按关键词路由到 AI 待办 / AI 发起 / 会议区
 * 网关不可用时整页降级为「致远 MCP 网关未连通 + 原因 + 重试」，不白屏、不崩。
 */

;(function () {
  var h = OA.h
  var ui = OA.ui
  var useState = OA.React.useState

  // ---------------------------------------------------------------- 基础工具

  /** 转成可见字符串：空值/空白一律用兜底文案，保证不会把 undefined 渲染到界面。 */
  function text(value, fallback) {
    var fb = fallback === undefined ? '' : fallback
    if (value === undefined || value === null) return fb
    var out = String(value).trim()
    return out || fb
  }

  function num(value) {
    var n = Number(value)
    return isNaN(n) ? 0 : n
  }

  function pad2(value) {
    var n = num(value)
    return n < 10 ? '0' + n : String(n)
  }

  /** 某天（本地时区）的 YYYY-MM-DD，用来判断「今天到期」。 */
  function dayKey(value) {
    if (value === undefined || value === null || value === '') return ''
    var d = new Date(value)
    if (isNaN(d.getTime())) return ''
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
  }

  function todayKey() {
    return dayKey(new Date())
  }

  /** 升序比较时间：解析不了的排最后，避免 NaN 参与比较。 */
  function ascTime(a, b) {
    var ta = a ? new Date(a).getTime() : NaN
    var tb = b ? new Date(b).getTime() : NaN
    if (isNaN(ta) && isNaN(tb)) return 0
    if (isNaN(ta)) return 1
    if (isNaN(tb)) return -1
    return ta - tb
  }

  /** 降序比较时间：解析不了的排最后。 */
  function descTime(a, b) {
    return ascTime(b, a)
  }

  /** Host 可能直接返回数组，也可能包一层 {ok,data} / {items}，这里统一取数组。 */
  function listOf(payload, extraKeys) {
    if (Array.isArray(payload)) return payload
    if (!payload || typeof payload !== 'object') return []
    var keys = ['data', 'items', 'list', 'result', 'results', 'rows'].concat(extraKeys || [])
    var i
    for (i = 0; i < keys.length; i += 1) {
      if (Array.isArray(payload[keys[i]])) return payload[keys[i]]
    }
    // 再深一层：{ data: { items: [] } }
    var inner = payload.data
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      for (i = 0; i < keys.length; i += 1) {
        if (Array.isArray(inner[keys[i]])) return inner[keys[i]]
      }
    }
    return []
  }

  /** 包一层：单个接口失败只影响它自己那一块，不拖垮整页。 */
  function safe(promise) {
    return Promise.resolve(promise).then(
      function (value) {
        return { ok: true, value: value }
      },
      function (e) {
        return { ok: false, error: (e && e.message) || '请求失败' }
      }
    )
  }

  /** 归一化 /mcp/health 的返回（兼容直接返回与 {ok,data} 包裹）。 */
  function healthOf(payload) {
    var raw = payload && typeof payload === 'object' ? payload : {}
    var inner =
      raw.health && typeof raw.health === 'object' && !Array.isArray(raw.health)
        ? raw.health
        : raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
          ? raw.data
          : raw
    var okRaw = inner.ok
    if (okRaw === undefined && inner !== raw) okRaw = raw.ok
    return {
      ok: okRaw === true,
      hasToken: Boolean(inner.hasToken === undefined ? raw.hasToken : inner.hasToken),
      gateway: text(inner.gateway || raw.gateway || inner.gatewayUrl || raw.gatewayUrl, ''),
      oaOrigin: text(inner.oaOrigin || raw.oaOrigin, ''),
      tools: num(inner.tools === undefined ? raw.tools : inner.tools),
      message: text(inner.message || raw.message, ''),
    }
  }

  /** 归一化待办条目（客户端只依赖契约里的这些字段）。 */
  function taskOf(item) {
    var t = item && typeof item === 'object' ? item : {}
    return {
      id: text(t.id, ''),
      title: text(t.title || t.subject || t.instanceTitle, '未命名待办'),
      templateName: text(t.templateName || t.template || t.processName, '—'),
      sender: text(t.sender || t.senderName || t.initiatorName, '—'),
      senderDept: text(t.senderDept, ''),
      importantLevel: num(t.importantLevel),
      isOverdue: t.isOverdue === true,
      deadline: t.deadline || '',
      receiveDate: t.receiveDate || t.createDate || '',
      url: text(t.url, ''),
    }
  }

  /** 归一化会议条目。 */
  function meetingOf(item) {
    var m = item && typeof item === 'object' ? item : {}
    return {
      id: text(m.id, ''),
      name: text(m.name || m.title || m.subject, '未命名会议'),
      startTime: m.startTime || m.beginTime || m.startDate || '',
      endTime: m.endTime || m.endDate || '',
      place: text(m.place || m.location || m.address, '—'),
      host: text(m.host || m.sponsor, ''),
      status: text(m.status, ''),
      receipt: text(m.receipt, ''),
    }
  }

  /** 重要程度文案（importantLevel: 0|1|2|3）。 */
  function levelOf(task) {
    if (task.importantLevel >= 3) return { label: '特急', kind: 'danger' }
    if (task.importantLevel === 2) return { label: '重要', kind: 'warning' }
    return null
  }

  /** 排序档位：0 超期 / 1 今天到期 / 2 重要 / 3 其余。 */
  function rankOf(task) {
    if (task.isOverdue) return 0
    if (task.deadline && dayKey(task.deadline) === todayKey()) return 1
    if (task.importantLevel >= 2) return 2
    return 3
  }

  /** 客户端排序：超期 → 今天到期 → importantLevel 高 → 其余。 */
  function compareTask(a, b) {
    var ra = rankOf(a)
    var rb = rankOf(b)
    if (ra !== rb) return ra - rb
    if (b.importantLevel !== a.importantLevel) return b.importantLevel - a.importantLevel
    var byDeadline = ascTime(a.deadline, b.deadline)
    if (byDeadline !== 0) return byDeadline
    return descTime(a.receiveDate, b.receiveDate)
  }

  /** 会议时间：开始 ~ 结束。 */
  function meetingTime(meeting) {
    if (!meeting.startTime) return '时间待定'
    var start = OA.fmt.dateTime(meeting.startTime)
    if (!meeting.endTime) return start
    return start + ' ~ ' + OA.fmt.dateTime(meeting.endTime)
  }

  /** 「一句话直达」的示例说法。 */
  var DIRECT_HINTS = ['打开待办', '发起请假', '查看会议']

  // ---------------------------------------------------------------- 页面

  function McpHomePage(props) {
    var ctx = props && props.ctx ? props.ctx : null
    var session = OA.useSession() || {}
    var user = session.user || {}

    // 网关健康检查 + 待办 + 会议：健康检查不过就直接整页降级
    var load = OA.useLoad(function () {
      return OA.mcp.health().then(function (raw) {
        var health = healthOf(raw)
        if (!health.ok) return { health: health, todo: [], meetings: [], todoError: '', meetingError: '' }
        return Promise.all([safe(OA.mcp.todo('state=todo&limit=8')), safe(OA.mcp.meetings('pending'))]).then(function (all) {
          return {
            health: health,
            todo: all[0].ok ? all[0].value : [],
            meetings: all[1].ok ? all[1].value : [],
            todoError: all[0].ok ? '' : all[0].error,
            meetingError: all[1].ok ? '' : all[1].error,
          }
        })
      })
    }, [])

    var inputPair = useState('')
    var directText = inputPair[0]
    var setDirectText = inputPair[1]

    var meetingPair = useState(false)
    var meetingHi = meetingPair[0]
    var setMeetingHi = meetingPair[1]

    var data = load.data || {}
    var health = data.health || null
    var loading = load.loading !== false

    // 待办：客户端排序后只展示前 8 条
    var tasks = listOf(data.todo)
      .filter(function (item) {
        return Boolean(item)
      })
      .map(taskOf)
    tasks.sort(compareTask)
    var overdueCount = tasks.filter(function (task) {
      return task.isOverdue
    }).length
    var topTasks = tasks.slice(0, 8)

    // 会议：按开始时间排，最多 5 条
    var meetings = listOf(data.meetings)
      .filter(function (item) {
        return Boolean(item)
      })
      .map(meetingOf)
      .sort(function (a, b) {
        return ascTime(a.startTime, b.startTime)
      })
      .slice(0, 5)

    // 副标题：OA 身份 + 网关连接状态（ok / hasToken / message）
    var subtitleParts = ['OA 身份 ' + text(user.name, '未识别')]
    if (health) {
      subtitleParts.push(health.ok ? 'MCP 网关已连通' : 'MCP 网关未连通')
      subtitleParts.push(health.hasToken ? '授权码已配置' : '授权码未配置')
      if (health.tools > 0) subtitleParts.push('工具 ' + health.tools + ' 个')
      if (health.message) subtitleParts.push(health.message)
    } else {
      subtitleParts.push('MCP 网关状态未知')
    }
    var subtitle = subtitleParts.join(' · ')

    var actions = [
      h(
        ui.Btn,
        {
          key: 'refresh',
          icon: OA.icons.refresh,
          disabled: loading && !load.data,
          onClick: function () {
            load.reload()
          },
        },
        loading && load.data ? '刷新中…' : '刷新'
      ),
    ]

    /** 点「一句话处理」：带上这条待办跳到 AI 待办。 */
    function handleTask(task) {
      OA.toast('已选中「' + task.title + '」，到 AI 待办里一句话处理', 'success')
      OA.nav(ctx, 'oa-mcp-todo')
    }

    /** 一句话直达：按关键词路由。 */
    function runDirect() {
      var words = String(directText || '').trim()
      if (!words) {
        OA.toast('先说说你想干什么，例如「打开待办」「发起请假」', 'info')
        return
      }
      if (/待办|审批|办理/.test(words)) {
        OA.toast('正在打开 AI 待办', 'success')
        OA.nav(ctx, 'oa-mcp-todo')
        return
      }
      if (/发起|申请|报销|请假|出差|采购|起草/.test(words)) {
        OA.toast('正在打开 AI 发起', 'success')
        OA.nav(ctx, 'oa-mcp-start')
        return
      }
      if (/会议/.test(words)) {
        setMeetingHi(true)
        OA.toast('已经把会议提醒展开在下方，共 ' + meetings.length + ' 场待开会议', 'info')
        return
      }
      OA.toast('这句我还不太懂，可以这样说：' + DIRECT_HINTS.join(' / '), 'info')
    }

    // ------------------------------------------------------------ 三态：加载中
    if (loading && !load.data) {
      return h(
        ui.Page,
        { title: 'AI 工作台', subtitle: '正在连接致远 MCP 网关…', actions: actions },
        h(ui.Spinner, { block: true, text: '正在连接致远 MCP 网关…' })
      )
    }

    // ------------------------------------------------------------ 三态：网关不可用（请求失败 或 health.ok=false）
    var downReason = ''
    if (load.error) downReason = load.error
    else if (!health) downReason = '没有取到网关状态'
    else if (!health.ok) downReason = health.message || '网关返回未连通'

    if (downReason) {
      var downDetails = []
      if (health && health.gateway) downDetails.push('网关地址：' + health.gateway)
      if (health && health.oaOrigin) downDetails.push('OA 地址：' + health.oaOrigin)
      downDetails.push('客户端不会直连网关，授权码只保存在 Host 侧（~/.dsh/dsh-oa-suite/mcp.json）。')
      return h(
        ui.Page,
        { title: 'AI 工作台', subtitle: '致远 MCP 网关未连通', actions: actions },
        h(
          ui.Panel,
          { title: '致远 MCP 网关未连通' },
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
            h(ui.Alert, { kind: 'error' }, '致远 MCP 网关未连通：' + downReason),
            health && !health.hasToken
              ? h(ui.Alert, { kind: 'warn' }, '还没有配置 MCP 授权码：请把授权码写入 Host 侧 mcp.json（或从 ~/.dsh/seeyon-todo/config.json 自动导入），再点重试。')
              : null,
            h(
              'div',
              { className: 'oa-muted', style: { lineHeight: 1.9 } },
              downDetails.map(function (line, index) {
                return h('div', { key: 'down-' + index }, '· ' + line)
              })
            ),
            h(
              'div',
              { className: 'oa-toolbar' },
              h(ui.Btn, { variant: 'primary', icon: OA.icons.refresh, onClick: load.reload }, '重试'),
              h(ui.Btn, { icon: OA.icons.todo, onClick: function () { OA.nav(ctx, 'oa-todo') } }, '先去普通待办')
            )
          )
        )
      )
    }

    // ------------------------------------------------------------ 正常渲染
    // 顶部提示条：有超期用 error，待办过多用 warn
    var banner = null
    if (overdueCount > 0) {
      banner = h(
        ui.Alert,
        { kind: 'error' },
        '有 ' + overdueCount + ' 条待办已超期' + (tasks.length > 5 ? '，当前待办共 ' + tasks.length + ' 条' : '') + '，建议先处理超期的。'
      )
    } else if (tasks.length > 5) {
      banner = h(ui.Alert, { kind: 'warn' }, '待办较多（' + tasks.length + ' 条），建议按「超期 → 今天到期 → 重要」的顺序逐条处理。')
    }

    // 「今天该干什么」列表体
    var todoBody
    if (data.todoError) {
      todoBody = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        h(ui.Alert, { kind: 'warn' }, '待办加载失败：' + data.todoError),
        h(ui.Btn, { size: 'sm', icon: OA.icons.refresh, onClick: load.reload }, '重试')
      )
    } else if (loading && !topTasks.length) {
      todoBody = h(ui.Spinner, { block: true, text: '正在读取待办…' })
    } else if (!topTasks.length) {
      todoBody = h(ui.Empty, { icon: OA.icons.check, title: '今天没有待办', hint: '网关没有返回待办，或已经全部处理完了' })
    } else {
      todoBody = h(
        'div',
        { className: 'oa-list' },
        topTasks.map(function (task, index) {
          var meta = ['模板 ' + task.templateName, '发起人 ' + task.sender, '到达 ' + OA.fmt.dateTime(task.receiveDate)]
          if (task.senderDept) meta.push(task.senderDept)
          if (task.deadline) meta.push('截止 ' + OA.fmt.dateTime(task.deadline))
          var level = levelOf(task)
          var side = []
          if (task.isOverdue) side.push(h(ui.Chip, { key: 'overdue', kind: 'danger' }, '已超期'))
          if (level) side.push(h(ui.Chip, { key: 'level', kind: level.kind }, level.label))

          return h(ui.Row, {
            key: task.id || 'task-' + index,
            title: task.title,
            meta: meta,
            side: side,
          })
        })
      )
    }

    var todoPanel = h(
      ui.Panel,
      {
        title: '今天该干什么（只读）',
        extra: [
          h(ui.Chip, { key: 'all', kind: 'idle' }, '待办 ' + tasks.length + ' 条'),
          overdueCount ? h(ui.Chip, { key: 'overdue', kind: 'danger' }, '超期 ' + overdueCount + ' 条') : null,
          h(ui.Btn, { key: 'go', size: 'sm', onClick: function () { OA.nav(ctx, 'oa-mcp-todo') } }, '全部待办'),
        ],
      },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        tasks.length > 8
          ? h('div', { className: 'oa-muted' }, '按「超期 → 今天到期 → 重要」排序，先展示前 8 条，共 ' + tasks.length + ' 条。')
          : null,
        todoBody
      )
    )

    // 会议提醒
    var meetingBody
    if (data.meetingError) {
      meetingBody = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        h(ui.Alert, { kind: 'warn' }, '会议加载失败：' + data.meetingError),
        h(ui.Btn, { size: 'sm', icon: OA.icons.refresh, onClick: load.reload }, '重试')
      )
    } else if (!meetings.length) {
      meetingBody = h(ui.Empty, { icon: OA.icons.clock, title: '暂无待开会议', hint: '有新的会议邀请会出现在这里' })
    } else {
      meetingBody = h(
        'div',
        { className: 'oa-list' },
        meetings.map(function (meeting, index) {
          var meta = [meetingTime(meeting), '地点 ' + meeting.place]
          if (meeting.host) meta.push('主持人 ' + meeting.host)
          return h(ui.Row, {
            key: meeting.id || 'meeting-' + index,
            title: meeting.name,
            meta: meta,
            side: h(ui.Chip, { kind: 'brand' }, meeting.status || '待参会'),
          })
        })
      )
    }

    var meetingPanel = h(
      ui.Panel,
      {
        title: '会议提醒',
        extra: [meetingHi ? h(ui.Chip, { key: 'hi', kind: 'brand' }, '已定位') : null, h(ui.Chip, { key: 'count', kind: 'idle' }, String(meetings.length) + ' 场')],
      },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        meetingHi ? h(ui.Alert, { kind: 'success' }, '这是「一句话直达」帮你定位到的会议提醒。') : null,
        meetingBody
      )
    )

    // 快捷入口（首页只做"看"，操作统一去 AI 待办 / AI 发起，避免功能重复）
    var quickPanel = h(
      ui.Panel,
      { title: '去哪里办事', extra: h('span', { className: 'oa-muted' }, '一个动作只在一个页面') },
      h(
        'div',
        { style: { display: 'flex', gap: 10, flexWrap: 'wrap' } },
        h(
          ui.Btn,
          { variant: 'primary', icon: OA.icons.todo, onClick: function () { OA.nav(ctx, 'oa-mcp-todo') } },
          '去 AI 待办（办理 / 批量 / 催办）'
        ),
        h(
          ui.Btn,
          { icon: OA.icons.send, onClick: function () { OA.nav(ctx, 'oa-mcp-start') } },
          '去 AI 发起（模板 / 草稿 / 提交）'
        ),
        h(
          ui.Btn,
          { icon: OA.icons.refresh, onClick: function () { OA.nav(ctx, 'oa-connect') } },
          '连接设置'
        )
      ),
      h(
        'div',
        { className: 'oa-muted', style: { marginTop: 10, lineHeight: 1.8 } },
        '首页只汇总「今天该干什么」和会议提醒；具体办理去 AI 待办，发起流程去 AI 发起。'
      )
    )

    return h(
      ui.Page,
      { title: 'AI 工作台', subtitle: subtitle, actions: actions },
      banner,
      health && !health.hasToken
        ? h(ui.Alert, { kind: 'warn' }, '授权码未配置：AI 工作台只能读健康状态，待办/会议/发起等能力需要先在 Host 侧配置 MCP 授权码。')
        : null,
      quickPanel,
      h(
        'div',
        { className: 'oa-two-col' },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 } }, todoPanel),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 } },
          meetingPanel,
          h(
            ui.Panel,
            { title: '小提示' },
            h(
              'div',
              { className: 'oa-muted', style: { lineHeight: 1.9 } },
              '· 待办排序在客户端算：超期 → 今天到期 → 重要 → 其余；',
              h('br', null),
              '· 首页只读：办理请到 AI 待办，发起请到 AI 发起（避免重复入口）；',
              h('br', null),
              '· 数据来自致远 MCP 网关，授权码只存在 Host 侧。'
            )
          )
        )
      )
    )
  }

  OA.pages['oa-mcp-home'] = McpHomePage
})();
