/**
 * src/30-meetings.js — 「待开会议」页：来自致远 OA 的待参会列表（只读）。
 *
 * 数据：OA.mcp.meetings('pending')
 *   → { ok, listType, items: [{ id, name, startTime, endTime, place, host, status, receipt }], total }
 *
 * 字段兼容策略（网关/OA 返回什么都可能缺）：
 *   · name      ← name | title | subject | meetingName，全空 → 「未命名会议」
 *   · startTime ← startTime | beginTime | startDate，解析不了 → 「时间待定」
 *   · endTime   ← endTime | endDate，缺失 → 只显示开始时间
 *   · place     ← place | location | roomName | address，全空 → 「地点待定」
 *   · host      ← host | hostName | sponsor | creatorName，全空 → 「—」
 *   · status    ← status | statusName，归一化后保留但不上屏：右侧状态 chip 一律按起止时间算
 *                （进行中/未开始/已结束），避免和 OA 自己的状态名（未召开/待回复…）打架
 *   · receipt   ← receipt | feedbackFlagName，有值才多挂一个回执 chip
 *   时间一律走 OA.fmt.dateTime（同一套格式化），排序/判定用 Date.parse 的毫秒值。
 *
 * 三态：加载中 / 失败（Alert + 重试）/ 空（近期没有待开会议）；
 * 顶部三个统计 chip（待开 / 今天 / 本周），列表支持按会议名称客户端过滤。
 *
 * 硬性约束：IIFE、只挂 OA.pages['oa-meetings']、不用 import/require、不写 <style>、不碰 DOM。
 */

;(function () {
  var h = OA.h
  var ui = OA.ui
  var useState = OA.React.useState

  // ---------------------------------------------------------------- 基础工具

  /** 转成可见字符串：空值 / 空白一律用兜底文案，保证不会把 undefined 渲染到界面上。 */
  function text(value, fallback) {
    var fb = fallback === undefined ? '' : fallback
    if (value === undefined || value === null) return fb
    var out = String(value).trim()
    return out || fb
  }

  function pad2(value) {
    var n = Number(value)
    n = isNaN(n) ? 0 : n
    return n < 10 ? '0' + n : String(n)
  }

  /** 任意时间值 → 毫秒时间戳；解析不了返回 NaN（调用处一律先判 isNaN）。 */
  function tsOf(value) {
    if (value === undefined || value === null || value === '') return NaN
    var t = new Date(value).getTime()
    return isNaN(t) ? NaN : t
  }

  /** 某天（本地时区）的 YYYY-MM-DD，用来判断「今天」。 */
  function dayKey(value) {
    var t = tsOf(value)
    if (isNaN(t)) return ''
    var d = new Date(t)
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
  }

  function todayKey() {
    return dayKey(new Date())
  }

  /** 本周一 00:00 的毫秒时间戳（周一为一周起点）。 */
  function weekStartTs() {
    var now = new Date()
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    var offset = (d.getDay() + 6) % 7 // 周一 = 0，周日 = 6
    d.setDate(d.getDate() - offset)
    return d.getTime()
  }

  /** Host 可能直接返回数组，也可能包一层 {items} / {data:{items}}，这里统一取数组。 */
  function listOf(payload) {
    if (Array.isArray(payload)) return payload
    if (!payload || typeof payload !== 'object') return []
    var keys = ['items', 'list', 'rows', 'result', 'results', 'data']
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

  /** 归一化会议条目：只依赖契约里的字段，缺什么兜什么。 */
  function meetingOf(item, index) {
    var m = item && typeof item === 'object' ? item : {}
    var id = text(m.id, '')
    return {
      key: id || 'meeting-' + index,
      name: text(m.name || m.title || m.subject || m.meetingName, '未命名会议'),
      startTime: m.startTime || m.beginTime || m.startDate || '',
      endTime: m.endTime || m.endDate || '',
      place: text(m.place || m.location || m.roomName || m.address, '地点待定'),
      host: text(m.host || m.hostName || m.sponsor || m.creatorName, '—'),
      status: text(m.status || m.statusName, ''),
      receipt: text(m.receipt || m.feedbackFlagName, ''),
    }
  }

  /** 会议时间：「开始 ~ 结束」，缺哪个就只显示哪个。 */
  function meetingTime(meeting) {
    if (!meeting.startTime) return '时间待定'
    var start = OA.fmt.dateTime(meeting.startTime)
    if (!meeting.endTime) return start
    return start + ' ~ ' + OA.fmt.dateTime(meeting.endTime)
  }

  /** 按时间判断会议阶段：进行中 / 未开始 / 已结束；时间解析不了就给「时间待定」。 */
  function phaseOf(meeting) {
    var start = tsOf(meeting.startTime)
    var end = tsOf(meeting.endTime)
    var now = Date.now()
    if (!isNaN(end) && now > end) return { label: '已结束', kind: 'idle' }
    if (!isNaN(start) && now >= start) return { label: '进行中', kind: 'success' }
    if (!isNaN(start)) return { label: '未开始', kind: 'brand' }
    return { label: '时间待定', kind: 'idle' }
  }

  /** 开始时间升序；解析不了的排最后，避免 NaN 参与比较。 */
  function byStart(a, b) {
    var ta = tsOf(a.startTime)
    var tb = tsOf(b.startTime)
    if (isNaN(ta) && isNaN(tb)) return 0
    if (isNaN(ta)) return 1
    if (isNaN(tb)) return -1
    return ta - tb
  }

  /** meta 用 keyed span 拼，避免数组字符串子节点触发 React key 警告，视觉与 .oa-row-meta 的 gap 一致。 */
  function metaNodes(lines) {
    return lines.map(function (line, index) {
      return h('span', { key: 'm' + index }, line)
    })
  }

  // ---------------------------------------------------------------- 页面

  function MeetingsPage(props) {
    var load = OA.useLoad(function () {
      return OA.mcp.meetings('pending')
    }, [])

    var kwPair = useState('')
    var keyword = kwPair[0]
    var setKeyword = kwPair[1]

    var loading = load.loading !== false
    var meetings = listOf(load.data)
      .filter(function (item) {
        return Boolean(item)
      })
      .map(meetingOf)
      .sort(byStart)

    // 统计：待开 = 列表条数；今天 / 本周按开始时间落在哪天算
    var today = todayKey()
    var weekStart = weekStartTs()
    var weekEnd = weekStart + 7 * 24 * 60 * 60 * 1000
    var todayCount = 0
    var weekCount = 0
    meetings.forEach(function (meeting) {
      var t = tsOf(meeting.startTime)
      if (isNaN(t)) return
      if (dayKey(meeting.startTime) === today) todayCount += 1
      if (t >= weekStart && t < weekEnd) weekCount += 1
    })

    // 客户端按名称过滤（不区分大小写；只匹配名称，符合「按名称搜索」的约定）
    var lowerKeyword = String(keyword || '').trim().toLowerCase()
    var filtered = lowerKeyword
      ? meetings.filter(function (meeting) {
          return meeting.name.toLowerCase().indexOf(lowerKeyword) >= 0
        })
      : meetings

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

    // ------------------------------------------------------------ 三态：加载中
    var content
    if (loading && !load.data) {
      content = h(ui.Spinner, { block: true, text: '正在读取待开会议…' })
    } else if (load.error) {
      // ---------------------------------------------------------- 三态：失败
      content = h(
        ui.Panel,
        { key: 'error', title: '待开会议加载失败' },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
          h(ui.Alert, { kind: 'error' }, '待开会议加载失败：' + load.error),
          h(
            'div',
            { className: 'oa-muted', style: { lineHeight: 1.9 } },
            '会议数据来自致远 MCP 网关（经 Host 代理，客户端不直连网关）：',
            h('br', null),
            '· 网关未连通 / 授权码失效 / OA 未登录都会导致这里读不到数据；',
            h('br', null),
            '· 到「连接设置」页确认网关地址和 MCP 授权码，再回来点「重试」。'
          ),
          h(
            'div',
            { className: 'oa-toolbar' },
            h(ui.Btn, { variant: 'primary', icon: OA.icons.refresh, onClick: load.reload }, '重试')
          )
        )
      )
    } else {
      // ---------------------------------------------------------- 正常：统计 + 列表（含空态）
      var statsBar = h(
        'div',
        { key: 'stats', className: 'oa-toolbar', style: { flex: 'none', gap: 8 } },
        h(ui.Chip, { key: 'pending', kind: 'brand' }, '待开 ' + meetings.length + ' 场'),
        h(ui.Chip, { key: 'today', kind: 'warning' }, '今天 ' + todayCount + ' 场'),
        h(ui.Chip, { key: 'week', kind: 'idle' }, '本周 ' + weekCount + ' 场'),
        meetings.length
          ? h(
              'div',
              { key: 'search', className: 'oa-search', style: { flex: '0 1 260px', maxWidth: 260, marginLeft: 'auto' } },
              h('span', { className: 'icon' }, OA.icons.search(14)),
              h(ui.Input, {
                value: keyword,
                onChange: setKeyword,
                placeholder: '按会议名称搜索',
              })
            )
          : null
      )

      var listBody
      if (!meetings.length) {
        // 空态
        listBody = h(ui.Empty, {
          icon: OA.icons.clock,
          title: '近期没有待开会议',
          hint: '有新的会议邀请会出现在这里；也可以点右上角「刷新」重新读取',
        })
      } else if (!filtered.length) {
        // 搜索无命中（不是空列表）
        listBody = h(ui.Empty, {
          icon: OA.icons.search,
          title: '没有匹配「' + String(keyword || '').trim() + '」的会议',
          hint: '换个关键字试试，或清空搜索框看全部待开会议',
        })
      } else {
        listBody = h(
          'div',
          { className: 'oa-list' },
          filtered.map(function (meeting) {
            var phase = phaseOf(meeting)
            var meta = ['时间 ' + meetingTime(meeting), '地点 ' + meeting.place, '主持人 ' + meeting.host]
            var side = [h(ui.Chip, { key: 'phase', kind: phase.kind }, phase.label)]
            if (meeting.receipt) side.push(h(ui.Chip, { key: 'receipt', kind: 'idle' }, meeting.receipt))
            return h(ui.Row, {
              key: meeting.key,
              title: meeting.name,
              meta: metaNodes(meta),
              side: side,
            })
          })
        )
      }

      var listPanel = h(
        ui.Panel,
        {
          key: 'list',
          title: '待参会列表',
          extra: [
            h(ui.Chip, { key: 'total', kind: 'idle' }, '共 ' + meetings.length + ' 场'),
            lowerKeyword ? h(ui.Chip, { key: 'filtered', kind: 'brand' }, '筛选出 ' + filtered.length + ' 场') : null,
          ],
        },
        listBody
      )

      content = [statsBar, listPanel]
    }

    return h(
      ui.Page,
      { title: '待开会议', subtitle: '来自致远 OA 的待参会列表', actions: actions },
      content
    )
  }

  OA.pages['oa-meetings'] = MeetingsPage
})();
