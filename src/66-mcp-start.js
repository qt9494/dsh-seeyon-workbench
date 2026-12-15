/**
 * src/66-mcp-start.js — 「AI 发起」：对话式发起流程。
 *
 * 左：自然语言输入 → 抽关键词 → /mcp/templates 召回模板（卡片可点选，最多 20 个）
 * 右：草稿卡 —— 模板名、masterId、字段列表（可编辑 FormView）、AI 智能填单、校验、去 OA 提交
 * 全部数据来自致远 MCP 网关（Host 路由 /dsh-oa/mcp/*），客户端不直连。
 */

;(function () {
  var h = OA.h
  var ui = OA.ui
  var useState = OA.React.useState
  var useEffect = OA.React.useEffect
  var useRef = OA.React.useRef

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

  function dateStr(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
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

  /** 剥掉 {ok,data} 外壳，拿到业务对象。 */
  function innerOf(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {}
    if (payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)) return payload.data
    return payload
  }

  function messageOf(e) {
    var msg = String((e && e.message) || e || '').trim()
    return msg || '未知错误'
  }

  /** 404 / 未实现之类的「能力还没上线」，用于优雅降级提示。 */
  function unavailable(e) {
    var msg = messageOf(e)
    return /404|不存在|未实现|暂不可用|未开通|not\s*found|501/i.test(msg)
  }

  /** 200 里包着 {ok:false,message} 的情况。 */
  function payloadError(payload) {
    if (payload && typeof payload === 'object' && payload.ok === false) {
      return text(payload.message || (payload.error && payload.error.message), 'MCP 能力暂不可用')
    }
    return ''
  }

  // ---------------------------------------------------------------- 数据归一化

  function optionOf(op) {
    if (op && typeof op === 'object') return { label: text(op.label || op.name || op.value, '—'), value: op.value === undefined ? op.label : op.value }
    return { label: text(op, '—'), value: op }
  }

  function fieldOf(item, index) {
    var f = item && typeof item === 'object' ? item : {}
    var key = text(f.key || f.name || f.id, 'field_' + index)
    return {
      key: key,
      label: text(f.label || f.title || f.name, '字段' + (index + 1)),
      type: text(f.type, 'text'),
      required: f.required === true,
      options: Array.isArray(f.options) ? f.options.map(optionOf) : [],
      placeholder: text(f.placeholder, ''),
      colspan: f.colspan === 2 ? 2 : undefined,
    }
  }

  /** 召回模板归一化：只保留能建草稿（有 id）的。 */
  function templatesOf(payload) {
    return listOf(payload, ['templates'])
      .filter(function (item) {
        return Boolean(item)
      })
      .map(function (item, index) {
        var t = item && typeof item === 'object' ? item : {}
        return {
          id: text(t.id || t.templateId || t.key, ''),
          name: text(t.name || t.title, '未命名模板' + (index + 1)),
          category: text(t.category, ''),
        }
      })
      .filter(function (t) {
        return Boolean(t.id)
      })
  }

  /** 草稿归一化（兼容直接返回与 {ok,data} 包裹）。 */
  function draftOf(payload) {
    // Host 返回的草稿是 {ok, masterId, templateId, templateName, fields, data}：
    // 顶层有 masterId 时以顶层为准，避免 innerOf 被 data 字段带偏。
    var top = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}
    var inner = top.masterId || top.masterID ? top : innerOf(payload)
    var fields = Array.isArray(inner.fields) ? inner.fields.filter(Boolean).map(fieldOf) : []
    var data = inner.data && typeof inner.data === 'object' && !Array.isArray(inner.data) ? inner.data : {}
    return {
      masterId: text(inner.masterId || inner.masterID || inner.id, ''),
      templateId: text(inner.templateId, ''),
      templateName: text(inner.templateName || inner.name || inner.title, '未命名模板'),
      fields: fields,
      data: data,
      url: text(inner.url || inner.formUrl || inner.link, ''),
    }
  }

  /** 校验结果归一化：{ok, errors:[], message}。 */
  function validateOf(payload) {
    var inner = innerOf(payload)
    var errors = []
    var collect = function (value) {
      if (!Array.isArray(value)) return
      value.forEach(function (item) {
        if (item === undefined || item === null) return
        if (typeof item === 'object') {
          var line = text(item.message || item.label || item.key || item.name, '')
          if (line) errors.push(line)
          return
        }
        var plain = text(item, '')
        if (plain) errors.push(plain)
      })
    }
    collect(inner.errors)
    collect(inner.messages)
    collect(inner.problems)
    var ok = inner.ok === undefined ? errors.length === 0 : inner.ok !== false && errors.length === 0
    return { ok: ok, errors: errors, message: text(inner.message, '') }
  }

  /** 回填结果归一化：{ok, filled:[], fields:{}} 都可能出现。 */
  function filledOf(payload) {
    var inner = innerOf(payload)
    var source = {}
    var candidates = [inner.fields, inner.values, inner.data]
    for (var i = 0; i < candidates.length; i += 1) {
      var c = candidates[i]
      if (c && typeof c === 'object' && !Array.isArray(c)) {
        source = c
        break
      }
    }
    if (!Object.keys(source).length) source = inner
    return source
  }

  /** 网关回填里点了名但没给值的字段（有些实现只回 {"filled":["金额"]}）。 */
  function filledLabelsOf(payload) {
    var inner = innerOf(payload)
    var raw = inner.filled || inner.filledFields || inner.labels
    if (!Array.isArray(raw)) return []
    return raw
      .map(function (item) {
        if (item && typeof item === 'object') return text(item.label || item.key || item.name, '')
        return text(item, '')
      })
      .filter(function (label) {
        return Boolean(label)
      })
  }

  function isFillable(value) {
    if (value === undefined || value === null || value === '') return false
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return true
    if (Array.isArray(value)) return value.length > 0
    return false
  }

  /** 把网关回填的 {中文名/字段 key: 值} 落到当前表单字段的 key 上。 */
  function keyedFilled(fields, payload) {
    var source = filledOf(payload)
    var out = {}
    ;(fields || []).forEach(function (field) {
      if (!field || !field.key) return
      var tips = [field.key, field.label]
      for (var i = 0; i < tips.length; i += 1) {
        var tip = tips[i]
        if (!tip) continue
        if (!Object.prototype.hasOwnProperty.call(source, tip)) continue
        var value = source[tip]
        if (!isFillable(value)) continue
        out[field.key] = value
        return
      }
    })
    return out
  }

  // ---------------------------------------------------------------- 本地启发式填单

  var RE = {
    amount: /(金额|费用|预算|单价|总额|价格|报销|人民币)/,
    reason: /(事由|原因|说明|内容|事项|摘要|用途|描述|备注)/,
    place: /(出差地|目的地|地点|城市|地址|前往|出差城市)/,
    person: /(人员|申请人|出差人|负责人|经办|姓名|联系人|审批人)/,
    title: /(标题|主题|名称)/,
    date: /(日期|时间|起止|开始|结束|截止|期限)/,
  }

  function extractAmount(words) {
    var m = /(\d+(?:\.\d{1,2})?)\s*(?:元|块钱|块|rmb|RMB|人民币)/i.exec(words)
    if (m) return Number(m[1])
    m = /(?:¥|￥)\s*(\d+(?:\.\d{1,2})?)/.exec(words)
    if (m) return Number(m[1])
    m = /(?:金额|报销|预算|费用)[^\d]{0,6}(\d+(?:\.\d{1,2})?)/.exec(words)
    if (m) return Number(m[1])
    return null
  }

  function mondayOf(date) {
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
    var dow = d.getDay()
    var diff = dow === 0 ? -6 : 1 - dow
    d.setDate(d.getDate() + diff)
    return d
  }

  /** 解析「下周三 / 本周五 / 周一」这类相对说法。 */
  function resolveWeekday(words) {
    var m = /(下|本|这|上)?(?:周|星期|礼拜)([一二三四五六日天])/.exec(words)
    if (!m) return null
    var order = ['一', '二', '三', '四', '五', '六', '日']
    var name = m[2] === '天' ? '日' : m[2]
    var index = order.indexOf(name)
    if (index < 0) return null
    var weeks = m[1] === '下' ? 1 : m[1] === '上' ? -1 : 0
    var base = mondayOf(new Date())
    base.setDate(base.getDate() + weeks * 7 + index)
    return base
  }

  function extractDate(words) {
    var m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(words)
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3])
    m = /(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(words)
    if (m) return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3])
    m = /(\d{1,2})月(\d{1,2})[日号]/.exec(words)
    if (m) return new Date().getFullYear() + '-' + pad2(m[1]) + '-' + pad2(m[2])
    var rel = { 大后天: 3, 后天: 2, 明天: 1, 明日: 1, 今天: 0, 今日: 0, 当天: 0 }
    for (var key in rel) {
      if (words.indexOf(key) < 0) continue
      var d = new Date()
      d.setDate(d.getDate() + rel[key])
      return dateStr(d)
    }
    var weekday = resolveWeekday(words)
    if (weekday) return dateStr(weekday)
    return ''
  }

  function extractPlace(words) {
    var m = /(?:目的地|出差地|地点)[是为：:]?\s*([\u4e00-\u9fa5]{2,12})/.exec(words)
    if (m) return m[1]
    m = /(?:去|到|前往)\s*([\u4e00-\u9fa5]{2,8}?)(?:出差|开会|办事|培训|参加|学习|拜访|出差|驻场)/.exec(words)
    if (m) return m[1]
    m = /(?:去|到|前往)\s*([\u4e00-\u9fa5]{2,8})(?:[，,。;；\s]|$)/.exec(words)
    if (m) return m[1]
    return ''
  }

  function extractReason(words) {
    var m = /(?:事由|原因|因为|说明|用途|为了)[是为：:，,]?\s*([^，。；;、\n]{2,40})/.exec(words)
    if (m) return m[1].trim()
    var cleaned = words.replace(/^(帮我|请|麻烦|我要|我想|需要)+/, '').replace(/[。！!\s]+$/g, '').trim()
    return cleaned.length > 40 ? cleaned.slice(0, 40) : cleaned
  }

  function extractPerson(words, fallback) {
    var m = /(?:申请人|经办人|出差人|负责人|联系人|审批人)[是为：:]?\s*([\u4e00-\u9fa5A-Za-z]{2,10})/.exec(words)
    if (m) return m[1]
    return fallback || ''
  }

  /** 本地启发式填单：label 关键词 → 金额 / 日期 / 事由 / 地点 / 人员 / 标题。 */
  function smartFill(fields, words, options) {
    var opts = options || {}
    var info = {
      amount: extractAmount(words),
      date: extractDate(words),
      reason: extractReason(words),
      place: extractPlace(words),
      person: extractPerson(words, opts.userName),
      title: String(words || '').replace(/[。！!\s]+$/g, '').trim(),
    }
    if (info.title.length > 30) info.title = info.title.slice(0, 30)
    var out = {}
    ;(fields || []).forEach(function (field) {
      if (!field || !field.key) return
      if (field.type === 'checkbox' || field.type === 'attachment' || field.type === 'file') return
      var label = String(field.label || '')
      var value
      if (RE.amount.test(label) || field.type === 'amount' || field.type === 'number') value = info.amount
      else if (RE.reason.test(label) || field.type === 'textarea') value = info.reason
      else if (RE.place.test(label)) value = info.place
      else if (RE.person.test(label) || field.type === 'user' || field.type === 'dept') value = info.person
      else if (RE.date.test(label) || field.type === 'date' || field.type === 'datetime') value = info.date
      else if (RE.title.test(label)) value = info.title
      if (!isFillable(value)) return
      if (field.type === 'select' || field.type === 'radio') {
        var hit = null
        ;(field.options || []).forEach(function (op) {
          if (hit) return
          if (String(op.value) === String(value) || String(op.label) === String(value)) hit = op
        })
        if (!hit) return
        value = hit.value
      }
      if (field.type === 'date' && typeof value === 'string' && value.length > 10) value = value.slice(0, 10)
      if (field.type === 'number' && typeof value === 'string') value = Number(value)
      out[field.key] = value
    })
    return out
  }

  /** key→值 映射转成网关要的「中文名→值」映射。 */
  function labelMapOf(fields, keyed) {
    var out = {}
    ;(fields || []).forEach(function (field) {
      if (!field || !field.key) return
      if (!Object.prototype.hasOwnProperty.call(keyed, field.key)) return
      var value = keyed[field.key]
      if (!isFillable(value)) return
      out[field.label] = value
    })
    return out
  }

  function labelOfKey(fields, key) {
    var hit = (fields || []).filter(function (field) {
      return field && field.key === key
    })[0]
    return hit ? hit.label : String(key)
  }

  /** 自然语言 → 模板召回关键词。 */
  var KEYWORDS = ['出差', '报销', '请假', '加班', '采购', '用款', '合同', '会议', '用车', '名片', '入职', '离职', '转正', '调岗', '付款', '开票', '借款', '招待', '培训', '供应商', '固定资产', '报修', '用印', '公出']

  function keywordOf(words) {
    var raw = String(words || '')
    for (var i = 0; i < KEYWORDS.length; i += 1) {
      if (raw.indexOf(KEYWORDS[i]) >= 0) return KEYWORDS[i]
    }
    var cleaned = raw
      .replace(/帮我|请你|请|我要|我想|需要|麻烦|发起|申请|一张|一个|一下|办理|提交|流程|表单|单据|单/g, '')
      .replace(/[，。！？、,.!?：:；;\s]/g, '')
    return cleaned.slice(0, 8)
  }

  /** 对话示例（首次进入的引导 chips）。 */
  var EXAMPLES = ['帮我发起一张出差申请，下周三到周五去杭州', '我要报销 1280 元差旅费', '帮研发部张伟发起一个请假申请']

  // ---------------------------------------------------------------- 页面

  function McpStartPage(props) {
    var ctx = props && props.ctx ? props.ctx : null
    var session = OA.useSession() || {}
    var user = session.user || {}
    var userName = text(user.name, '我')

    var inputPair = useState('')
    var input = inputPair[0]
    var setInput = inputPair[1]

    var messagesPair = useState([
      {
        role: 'assistant',
        text: '你好，我是 AI 发起助手。告诉我你要办什么事，我会帮你选模板、建草稿、填好字段。比如「帮我发起一张出差申请，下周三到周五去杭州」。',
      },
    ])
    var messages = messagesPair[0]
    var setMessages = messagesPair[1]

    var templatesPair = useState([])
    var templates = templatesPair[0]
    var setTemplates = templatesPair[1]

    var tplBusyPair = useState(false)
    var tplBusy = tplBusyPair[0]
    var setTplBusy = tplBusyPair[1]

    var tplErrPair = useState('')
    var tplErr = tplErrPair[0]
    var setTplErr = tplErrPair[1]

    var queryPair = useState('')
    var lastQuery = queryPair[0]
    var setLastQuery = queryPair[1]

    var pickedPair = useState('')
    var pickedId = pickedPair[0]
    var setPickedId = pickedPair[1]

    var draftPair = useState(null)
    var draft = draftPair[0]
    var setDraft = draftPair[1]

    var draftDataPair = useState({})
    var draftData = draftDataPair[0]
    var setDraftData = draftDataPair[1]

    var draftBusyPair = useState(false)
    var draftBusy = draftBusyPair[0]
    var setDraftBusy = draftBusyPair[1]

    var draftErrPair = useState('')
    var draftErr = draftErrPair[0]
    var setDraftErr = draftErrPair[1]

    var aiTextPair = useState('')
    var aiText = aiTextPair[0]
    var setAiText = aiTextPair[1]

    var aiBusyPair = useState(false)
    var aiBusy = aiBusyPair[0]
    var setAiBusy = aiBusyPair[1]

    var aiErrPair = useState('')
    var aiErr = aiErrPair[0]
    var setAiErr = aiErrPair[1]

    var aiInfoPair = useState(null)
    var aiInfo = aiInfoPair[0]
    var setAiInfo = aiInfoPair[1]

    var validatePair = useState(null)
    var validateInfo = validatePair[0]
    var setValidateInfo = validatePair[1]

    var validateBusyPair = useState(false)
    var validateBusy = validateBusyPair[0]
    var setValidateBusy = validateBusyPair[1]
    var submitBusyPair = useState(false)
    var submitBusy = submitBusyPair[0]
    var setSubmitBusy = submitBusyPair[1]
    var submitErrPair = useState('')
    var submitErr = submitErrPair[0]
    var setSubmitErr = submitErrPair[1]
    var submitInfoPair = useState(null)
    var submitInfo = submitInfoPair[0]
    var setSubmitInfo = submitInfoPair[1]
    var sendArmPair = useState(false)
    var sendArmed = sendArmPair[0]
    var setSendArmed = sendArmPair[1]
    var baselinePair = useState({})
    var baseline = baselinePair[0]
    var setBaseline = baselinePair[1]
    var subTablesPair = useState([])
    var subTables = subTablesPair[0]
    var setSubTables = subTablesPair[1]
    var pendingPair = useState([])
    var pendingFields = pendingPair[0]
    var setPendingFields = pendingPair[1]
    var pendingMsgPair = useState('')
    var pendingMsg = pendingMsgPair[0]
    var setPendingMsg = pendingMsgPair[1]
    var focusPair = useState('')
    var focusKey = focusPair[0]
    var setFocusKey = focusPair[1]

    var validateErrPair = useState('')
    var validateErr = validateErrPair[0]
    var setValidateErr = validateErrPair[1]

    var seqRef = useRef(0)
    var mountedRef = useRef(true)

    // 组件卸载后不再 setState
    useEffect(function () {
      mountedRef.current = true
      return function () {
        mountedRef.current = false
      }
    }, [])

    function pushMessage(role, content) {
      var one = { role: role, text: text(content, '—') }
      setMessages(function (prev) {
        return (Array.isArray(prev) ? prev : []).concat([one])
      })
    }

    /** 召回模板：q 为空表示列前 20 个。 */
    function loadTemplates(q, fromChat) {
      var seq = ++seqRef.current
      var keyword = String(q || '').trim()
      setLastQuery(keyword)
      setTplBusy(true)
      setTplErr('')
      OA.mcp
        .templates(keyword)
        .then(function (resp) {
          if (!mountedRef.current || seq !== seqRef.current) return
          var list = templatesOf(resp).slice(0, 20)
          setTemplates(list)
          setTplBusy(false)
          if (!fromChat) return
          pushMessage(
            'assistant',
            list.length
              ? '为你召回 ' + list.length + ' 个可发起模板，点一个我就用它建草稿。'
              : '没找到匹配的模板，换个说法试试（例如「出差」「报销」「请假」）。'
          )
        })
        .catch(function (e) {
          if (!mountedRef.current || seq !== seqRef.current) return
          setTemplates([])
          setTplBusy(false)
          var message = messageOf(e)
          setTplErr(unavailable(e) ? 'MCP 能力暂不可用（模板召回）：' + message : '模板召回失败：' + message)
          if (fromChat) pushMessage('assistant', '模板召回暂时不可用，稍后再试或直接说想办什么事。')
        })
    }

    // 首次进入：先拉一批模板，方便点选
    useEffect(function () {
      loadTemplates('', false)
    }, [])

    function send() {
      var words = String(input || '').trim()
      if (!words) {
        OA.toast('先说说要发起什么，例如「出差申请」', 'info')
        return
      }
      pushMessage('user', words)
      setInput('')
      loadTemplates(keywordOf(words), true)
    }

    /** 点选模板 → 建草稿。 */
    function pickTemplate(tpl) {
      if (!tpl || !tpl.id || draftBusy) return
      setPickedId(tpl.id)
      setDraftBusy(true)
      setDraftErr('')
      OA.mcp
        .draft(tpl.id)
        .then(function (resp) {
          if (!mountedRef.current) return
          var failure = payloadError(resp)
          if (failure) {
            setDraftErr(failure)
            OA.toast(failure, 'error')
            return
          }
          var next = draftOf(resp)
          if (!next.masterId) {
            setDraftErr('MCP 没有返回草稿主键（masterId），暂时没法继续填单')
            OA.toast('草稿创建失败：缺少 masterId', 'error')
            return
          }
          setDraft(next)
          setDraftData(Object.assign({}, next.data || {}))
          setBaseline(Object.assign({}, next.data || {}))
          // 明细表字段（发起阶段的必填明细也要能填）
          if (OA.mcp.subtables && next.masterId) {
            OA.mcp
              .subtables(next.masterId)
              .then(function (res) {
                var info = res && res.data ? res.data : res
                var tables = (info && info.tables) || []
                setSubTables(tables)
                var merge = {}
                for (var ti = 0; ti < tables.length; ti += 1) {
                  var table = tables[ti] || {}
                  var list = table.fields || []
                  for (var fi = 0; fi < list.length; fi += 1) {
                    var field = list[fi] || {}
                    if (field.key && field.value) merge[field.key] = field.value
                  }
                }
                if (Object.keys(merge).length) {
                  setDraftData(function (prev) {
                    return Object.assign({}, prev || {}, merge)
                  })
                }
              })
              .catch(function () {
                setSubTables([])
              })
          }
          // 草稿一建好就把「必填为空」的字段标出来
          var missing = []
          var draftFields = next.fields || []
          for (var fi = 0; fi < draftFields.length; fi += 1) {
            var f = draftFields[fi] || {}
            if (f.required !== true) continue
            var value = (next.data || {})[f.key]
            if (value === undefined || value === null || String(value).trim() === '') {
              missing.push({ key: f.key, label: f.label || f.key, message: '必填项未填写' })
            }
          }
          setPendingFields(missing)
          setPendingMsg(missing.length ? '这个模板有 ' + missing.length + ' 个必填项，填完再提交（点标签可定位）' : '')
          setAiErr('')
          setAiInfo(null)
          setAiText('')
          setValidateInfo(null)
          setValidateErr('')
          pushMessage('assistant', '已按「' + next.templateName + '」建好草稿（字段 ' + next.fields.length + ' 个），右边可以直接填。')
          OA.toast('草稿创建成功，共 ' + next.fields.length + ' 个字段', 'success')
        })
        .catch(function (e) {
          if (!mountedRef.current) return
          var message = messageOf(e)
          setDraftErr(unavailable(e) ? 'MCP 能力暂不可用（建草稿）：' + message : '建草稿失败：' + message)
          OA.toast(unavailable(e) ? 'MCP 能力暂不可用，请稍后重试' : '建草稿失败：' + message, 'error')
        })
        .then(function () {
          if (mountedRef.current) setDraftBusy(false)
        })
    }

    function retryDraft() {
      var tpl = templates.filter(function (item) {
        return item.id === pickedId
      })[0]
      if (tpl) pickTemplate(tpl)
      else loadTemplates(lastQuery, false)
    }

    /** AI 智能填单：先本地启发式填，再请网关回填一次（有就合并）。 */
    function runSmartFill() {
      if (!draft || aiBusy) return
      var words = String(aiText || '').trim()
      if (!words) {
        setAiErr('先用一句话说清要办的事，例如「下周三到周五去杭州出差，预算 3000 元」')
        OA.toast('请先输入描述', 'error')
        return
      }
      var fields = draft.fields || []
      if (!fields.length) {
        setAiErr('这个模板没有可填写的字段')
        return
      }
      setAiErr('')
      setValidateInfo(null)
      var rawMap = smartFill(fields, words, { userName: userName })
      // 已经由 OA 自动带出 / 用户已填的字段不再覆盖
      var localMap = {}
      var localKeys = []
      Object.keys(rawMap).forEach(function (k) {
        var existing = draftData && draftData[k]
        if (existing !== undefined && existing !== null && String(existing).trim() !== '') return
        localMap[k] = rawMap[k]
        localKeys.push(k)
      })
      var skippedFilled = Object.keys(rawMap).length - localKeys.length
      if (localKeys.length) {
        setDraftData(function (prev) {
          return Object.assign({}, prev || {}, localMap)
        })
        setAiInfo({ filled: localKeys.map(function (key) { return labelOfKey(fields, key) }) })
      }
      if (!draft.masterId) {
        if (!localKeys.length) {
          setAiErr('没从这句话里识别出可填字段，请手动填写或换个说法')
          OA.toast('没有识别到可填写的字段', 'info')
        }
        return
      }
      setAiBusy(true)
      OA.mcp
        .fill(draft.masterId, labelMapOf(fields, localMap), { onlyEmpty: true })
        .then(function (resp) {
          if (!mountedRef.current) return
          var kMap = keyedFilled(fields, resp)
          var keys = Object.keys(kMap)
          if (keys.length) {
            setDraftData(function (prev) {
              return Object.assign({}, prev || {}, kMap)
            })
            setAiInfo({ filled: keys.map(function (key) { return labelOfKey(fields, key) }) })
            OA.toast('MCP 已回填 ' + keys.length + ' 个字段', 'success')
            return
          }
          var labels = filledLabelsOf(resp)
          if (labels.length) {
            setAiInfo({ filled: labels })
            OA.toast('MCP 已回填：' + labels.join('、') + '（请到 OA 草稿里确认取值）', 'success')
            return
          }
          if (!localKeys.length) {
            setAiInfo(null)
            setAiErr('没有识别到可填写的字段，请手动补充')
            OA.toast('没有识别到可填写的字段，请手动补充', 'info')
          } else {
            OA.toast('本地已填入 ' + localKeys.length + ' 个字段（MCP 未返回额外字段）', 'success')
          }
        })
        .catch(function (e) {
          if (!mountedRef.current) return
          var message = messageOf(e)
          if (localKeys.length) {
            OA.toast('本地已填入 ' + localKeys.length + ' 个字段；MCP 回填暂不可用（' + message + '）', 'info')
          } else {
            setAiErr(unavailable(e) ? 'MCP 能力暂不可用（智能填单）：' + message : 'MCP 智能填单失败：' + message)
            OA.toast('MCP 智能填单暂不可用，请手动填写', 'error')
          }
        })
        .then(function () {
          if (mountedRef.current) setAiBusy(false)
        })
    }

    /** 校验草稿。 */
    function runValidate() {
      if (!draft || validateBusy) return
      if (!draft.masterId) {
        setValidateErr('草稿还没有 masterId，不能校验')
        return
      }
      setValidateBusy(true)
      setValidateErr('')
      OA.mcp
        .validate(draft.masterId)
        .then(function (resp) {
          if (!mountedRef.current) return
          var failure = payloadError(resp)
          if (failure) {
            setValidateErr(failure)
            OA.toast(failure, 'error')
            return
          }
          var info = validateOf(resp)
          setValidateInfo(info)
          // 校验结果 → 待补清单（按 fieldXXXX 定位到表单里的字段）
          var list = []
          var errors = (info && info.errors) || []
          for (var i = 0; i < errors.length; i += 1) {
            var row = errors[i] || {}
            var key = String(row.fieldName || row.field || '')
            if (!key) continue
            var label = key
            for (var j = 0; j < fields.length; j += 1) {
              if (fields[j] && fields[j].key === key) { label = fields[j].label || key; break }
            }
            list.push({ key: key, label: label, message: String(row.message || '') })
          }
          setPendingFields(list)
          setPendingMsg(list.length ? '还有 ' + list.length + ' 项需要你补（点下面的标签可定位）' : '')
          if (list.length) setFocusKey(list[0].key)
          OA.toast(info.ok ? '校验通过，可以提交了' : '校验未通过，共 ' + info.errors.length + ' 个问题', info.ok ? 'success' : 'error')
        })
        .catch(function (e) {
          if (!mountedRef.current) return
          var message = messageOf(e)
          setValidateErr(unavailable(e) ? 'MCP 能力暂不可用（校验）：' + message : '校验失败：' + message)
          OA.toast('校验暂不可用，可以先手动核对字段', 'error')
        })
        .then(function () {
          if (mountedRef.current) setValidateBusy(false)
        })
    }

    /**
     * 提交草稿到 OA（走 MCP，不依赖浏览器里的 OA 会话）。
     * action: 'saveDraft' 存到「待发」；'send' 直接发起流程（二次确认）。
     */
    function submitToOa(action) {
      if (!draft || !draft.masterId) {
        OA.toast('还没有草稿（masterId 为空），先选一个模板', 'error')
        return
      }
      if (submitBusy) return
      var real = action === 'send' ? 'send' : 'saveDraft'
      if (real === 'send' && !sendArmed) {
        setSendArmed(true)
        OA.toast('再点一次「确认发送」才会真正发起流程', 'warn')
        return
      }

      setSubmitErr('')
      setSubmitBusy(true)
      setPendingFields([])
      setPendingMsg('')

      // 界面上手填/改过的值先写回草稿（枚举按中文标签自动映射成 id）
      var currentForm = {}
      var allData = draftData && typeof draftData === 'object' ? draftData : {}
      Object.keys(allData).forEach(function (k) {
        var before = baseline ? baseline[k] : undefined
        var now = allData[k]
        var changed = String(before === undefined || before === null ? '' : before) !== String(now === undefined || now === null ? '' : now)
        if (k.indexOf('.') > 0 || changed) {
          if (now !== undefined && now !== null && String(now).trim() !== '') currentForm[k] = now
        }
      })
      var writeBack =
        Object.keys(currentForm).length && OA.mcp.fill
          ? OA.mcp.fill(draft.masterId, currentForm).then(function (res) {
              var info = res && res.data ? res.data : res
              if (info && info.subTableError) {
                OA.toast('明细表写入失败：' + String(info.subTableError).slice(0, 60), 'warn')
              }
              return info
            })
          : Promise.resolve()

      var request = writeBack.then(function () {
        return OA.mcp.submit(draft.masterId, {
          action: real,
          templateId: draft.templateId,
          processName: draft.templateName,
          autoFill: false,
        })
      })

      // 兜底超时：接口再慢也不能让按钮一直转
      var guard = new Promise(function (resolve, reject) {
        setTimeout(function () {
          reject(new Error('提交超时（90 秒），可能已在后台执行；请点「校验」或稍后刷新草稿状态'))
        }, 90000)
      })

      Promise.race([request, guard])
        .then(function (res) {
          var data = res && res.data ? res.data : res
          if (data && data.ok === false) {
            var list = (Array.isArray(data.needsInput) ? data.needsInput : []).filter(Boolean)
            setPendingFields(list)
            var msg = data.message || '还有字段需要补充'
            setPendingMsg(msg)
            setSubmitErr(msg)
            if (list.length) {
              setFocusKey(list[0].key)
              OA.toast('还有 ' + list.length + ' 项要补，已在下方标红', 'warn')
            } else {
              OA.toast(msg, 'warn')
            }
            return
          }
          // 接口返回 { ok, action, submission:{affairId, summaryId, subject, message} }
          var info = data && data.submission ? data.submission : data || {}
          setSubmitInfo(info)
          setPendingFields([])
          setPendingMsg('')
          OA.toast(info.message || '已提交到 OA', 'success')
        })
        .catch(function (e) {
          var msg = (e && e.message) || '提交失败'
          setSubmitErr(msg)
          OA.toast('提交失败：' + msg.slice(0, 60), 'error')
        })
        .then(function () {
          setSubmitBusy(false)
          setSendArmed(false)
        })
    }
    /**
     * 打开 OA 草稿页：交给 Host 用「系统默认浏览器」打开，
     * 这样沿用你平时登录 OA 的那个浏览器会话，不会出现「被迫下线」。
     */
    function openInOa() {
      if (!draft || !draft.url) {
        OA.toast('MCP 没有返回草稿链接，请用上面的「保存到 OA 待发」', 'info')
        return
      }
      OA.mcp
        .openExternal(draft.url)
        .then(function () {
          OA.toast('已用系统默认浏览器打开 OA 草稿', 'success')
        })
        .catch(function (e) {
          var msg = (e && e.message) || '打开失败'
          // Host 不支持时退回普通新窗口（客户端浏览器可能没有 OA 会话）
          try {
            window.open(draft.url, '_blank', 'noopener,noreferrer')
            OA.toast('已在客户端窗口打开；如果 OA 提示被迫下线，请复制链接到平时登录 OA 的浏览器里打开', 'warn')
          } catch (err) {
            OA.toast('打开失败：' + msg, 'error')
          }
        })
    }

    /** 复制草稿链接，粘到自己浏览器里即可继续填。 */
    function copyLink() {
      if (!draft || !draft.url) {
        OA.toast('没有可复制的链接', 'error')
        return
      }
      var done = function () { OA.toast('链接已复制，粘贴到已登录 OA 的浏览器即可', 'success') }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(draft.url).then(done).catch(function () {
            OA.toast('复制失败，链接：' + draft.url, 'info')
          })
          return
        }
      } catch (e) {
        /* ignore */
      }
      OA.toast('请手动复制：' + draft.url, 'info')
    }

    // ------------------------------------------------------------ 渲染：对话区

    var chatPanel = h(
      ui.Panel,
      {
        title: '一句话发起',
        extra: h('span', { className: 'oa-muted' }, '自然语言描述 → 召回模板 → 建草稿'),
      },
      h(
        'div',
        { className: 'oa-chat-panel', style: { border: 0 } },
        h(
          'div',
          { className: 'oa-chat-log' },
          (Array.isArray(messages) ? messages : []).map(function (msg, index) {
            var isUser = msg && msg.role === 'user'
            return h(
              'div',
              { key: 'msg-' + index, className: 'oa-bubble' + (isUser ? ' user' : '') },
              h(ui.Avatar, { name: isUser ? userName : 'AI', size: 'sm' }),
              h('div', { className: 'oa-bubble-body' }, text(msg && msg.text, '—'))
            )
          })
        ),
        h(
          'div',
          { className: 'oa-chat-input' },
          h(
            'div',
            { className: 'oa-suggest' },
            EXAMPLES.map(function (example) {
              return h(
                'button',
                {
                  key: example,
                  type: 'button',
                  className: 'oa-suggest-chip',
                  onClick: function () {
                    setInput(example)
                  },
                },
                example
              )
            })
          ),
          h(ui.Input, {
            value: input,
            placeholder: '例如「帮我发起一张出差申请，下周三到周五去杭州」',
            onChange: setInput,
            onKeyDown: function (event) {
              if (event && event.key === 'Enter') send()
            },
          }),
          h(
            'div',
            { className: 'oa-chat-actions' },
            h(ui.Btn, { variant: 'ghost', size: 'sm', onClick: function () { loadTemplates(lastQuery, false) } }, '重刷模板'),
            h(ui.Btn, { variant: 'primary', icon: OA.icons.send, disabled: tplBusy, onClick: send }, tplBusy ? '召回中…' : '发送')
          )
        )
      )
    )

    // ------------------------------------------------------------ 渲染：模板召回

    var tplBody
    if (tplBusy && !templates.length) {
      tplBody = h(ui.Spinner, { block: true, text: '正在召回可用模板…' })
    } else if (tplErr) {
      tplBody = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        h(ui.Alert, { kind: 'warn' }, tplErr),
        h(ui.Btn, { size: 'sm', icon: OA.icons.refresh, onClick: function () { loadTemplates(lastQuery, false) } }, '重试')
      )
    } else if (!templates.length) {
      tplBody = h(ui.Empty, { icon: OA.icons.search, title: '没有召回模板', hint: '换个说法试试，比如「出差申请」「报销」' })
    } else {
      tplBody = h(
        'div',
        { className: 'oa-panelgrid' },
        templates.map(function (tpl, index) {
          var busyThis = draftBusy && pickedId === tpl.id
          return h(
            'button',
            {
              key: tpl.id || 'tpl-' + index,
              type: 'button',
              className: 'oa-proccard',
              disabled: draftBusy,
              onClick: function () {
                pickTemplate(tpl)
              },
            },
            h('div', { className: 'oa-proccard-name' }, tpl.name),
            h('div', { className: 'oa-proccard-meta' }, busyThis ? '正在建草稿…' : (tpl.category || '点击用它建草稿'))
          )
        })
      )
    }

    var tplPanel = h(
      ui.Panel,
      {
        title: '召回的模板',
        extra: [tplBusy ? h(ui.Spinner, { key: 'busy', text: '召集中…' }) : null, h(ui.Chip, { key: 'count', kind: 'idle' }, templates.length + ' 个')],
      },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        lastQuery ? h('div', { className: 'oa-muted' }, '召回关键词：' + lastQuery + ' · 最多展示 20 个') : h('div', { className: 'oa-muted' }, '还没发送过描述，先展示默认前 20 个模板'),
        tplBody
      )
    )

    // ------------------------------------------------------------ 渲染：草稿卡

    function kvRow(key, value) {
      return h(
        'div',
        { className: 'oa-kv-row' },
        h('span', { className: 'oa-kv-key' }, key),
        h('span', { className: 'oa-kv-val' }, text(value, '—'))
      )
    }

    var draftBody
    if (draftBusy && !draft) {
      draftBody = h(ui.Spinner, { block: true, text: '正在创建草稿…' })
    } else if (draftErr && !draft) {
      draftBody = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        h(ui.Alert, { kind: 'warn' }, draftErr),
        pickedId ? h(ui.Btn, { size: 'sm', icon: OA.icons.refresh, onClick: retryDraft }, '重试') : null
      )
    } else if (!draft) {
      draftBody = h(ui.Empty, { icon: OA.icons.doc, title: '还没有草稿', hint: '在左边说一句话，或点一个模板开始' })
    } else {
      var fields = draft.fields || []
    var subFieldList = []
    for (var sti = 0; sti < subTables.length; sti += 1) {
      var st = subTables[sti] || {}
      var stFields = st.fields || []
      for (var sfi = 0; sfi < stFields.length; sfi += 1) {
        var sf = stFields[sfi] || {}
        if (!sf.key) continue
        subFieldList.push({
          key: sf.key,
          label: (st.tableDisplay ? st.tableDisplay + ' · ' : '') + (sf.label || sf.fieldName || sf.key),
          type: sf.type || 'text',
          required: sf.required === true,
          options: sf.options || [],
          colspan: undefined,
        })
      }
    }
    // 草稿返回里已带明细字段时，避免重复渲染（按 key 去重）
    var seenKeys = {}
    var allFields = []
    ;((fields || []).concat(subFieldList)).forEach(function (item) {
      if (!item || !item.key) return
      if (seenKeys[item.key]) return
      seenKeys[item.key] = true
      allFields.push(item)
    })
      var aiFilled = (aiInfo && aiInfo.filled) || []
      draftBody = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h(
          'div',
          { className: 'oa-kv' },
          kvRow('模板名称', draft.templateName),
          kvRow('masterId', text(draft.masterId, '—')),
          kvRow('字段数量', fields.length + ' 个')
        ),
        draftErr ? h(ui.Alert, { kind: 'warn' }, draftErr) : null,        pendingMsg || pendingFields.length
          ? h(
              'div',
              { className: 'oa-alert oa-alert-error', style: { display: 'flex', flexDirection: 'column', gap: 8 } },
              h('div', null, pendingMsg || '还有字段需要补充'),
              pendingFields.length
                ? h(
                    'div',
                    { className: 'oa-toolbar', style: { flexWrap: 'wrap' } },
                    pendingFields.map(function (item, index) {
                      var key = String((item && item.key) || '')
                      var label = String((item && item.label) || key)
                      return h(
                        'button',
                        {
                          key: 'pend-' + index,
                          type: 'button',
                          className: 'oa-chip oa-chip-danger',
                          style: { cursor: 'pointer' },
                          title: (item && item.message) || '点击定位到该字段',
                          onClick: function () {
                            setFocusKey(key)
                          },
                        },
                        label
                      )
                    })
                  )
                : null
            )
          : null,
        h('div', { style: { borderTop: '1px solid var(--oa-line)', paddingTop: 12 } },
          fields.length || allFields.length
            ? h(ui.FormView, {
                fields: allFields,
                data: draftData || {},
                invalid: pendingMap,
                focusKey: focusKey,
                onChange: function (next) {
                  setDraftData(next)
                  if (validateInfo) setValidateInfo(null)
                },
              })
            : h(ui.Empty, { icon: OA.icons.doc, title: '该模板没有可填字段', hint: '可以直接去 OA 提交' })
        ),
        h('div', { style: { borderTop: '1px solid var(--oa-line)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 } },
          h('div', { className: 'oa-field-label' }, 'AI 智能填单'),
          h(ui.Textarea, {
            value: aiText,
            rows: 3,
            placeholder: '例如「下周三到周五去杭州出差，预算 3000 元，事由是参加供应商大会」',
            disabled: aiBusy,
            onChange: function (value) {
              setAiText(value)
              if (aiErr) setAiErr('')
            },
          }),
          h(
            'div',
            { className: 'oa-toolbar' },
            h(
              ui.Btn,
              { variant: 'primary', size: 'sm', icon: OA.icons.ai, disabled: aiBusy, onClick: runSmartFill },
              aiBusy ? '填单中…' : '智能填单'
            ),
            h(ui.Btn, { size: 'sm', icon: OA.icons.check, disabled: validateBusy, onClick: runValidate }, validateBusy ? '校验中…' : '校验'),
            aiText || aiInfo
              ? h(
                  ui.Btn,
                  {
                    variant: 'ghost',
                    size: 'sm',
                    onClick: function () {
                      setAiText('')
                      setAiErr('')
                      setAiInfo(null)
                    },
                  },
                  '清空'
                )
              : null
          ),
          aiErr ? h(ui.Alert, { kind: 'warn' }, aiErr) : null,
          aiFilled.length ? h(ui.Alert, { kind: 'success' }, '已填入：' + aiFilled.join('、') + '（可继续手动修改）') : null,
          validateErr ? h(ui.Alert, { kind: 'warn' }, validateErr) : null,
          validateInfo
            ? validateInfo.ok
              ? h(ui.Alert, { kind: 'success' }, validateInfo.message || '校验通过，字段都齐了')
              : h(ui.Alert, { kind: 'warn' }, '校验未通过：' + (validateInfo.errors.length ? validateInfo.errors.join('；') : validateInfo.message || '有字段不合法'))
            : null
        ),
        h(
          ui.Btn,
          {
            variant: 'primary',
            block: true,
            icon: OA.icons.check,
            disabled: submitBusy,
            onClick: function () {
              submitToOa('saveDraft')
            },
          },
          submitBusy ? '提交中…' : '保存到 OA 待发'
        ),
        h(
          ui.Btn,
          {
            block: true,
            icon: OA.icons.send,
            disabled: submitBusy,
            onClick: function () {
              submitToOa('send')
            },
          },
          sendArmed ? '确认发送（会真的发起流程）' : '直接发送'
        ),
        h(
          'div',
          { className: 'oa-toolbar' },
          h(
            ui.Btn,
            { size: 'sm', icon: OA.icons.doc, disabled: submitBusy, onClick: openInOa },
            '用默认浏览器打开'
          ),
          h(ui.Btn, { size: 'sm', icon: OA.icons.search, onClick: copyLink }, '复制链接'),
          submitInfo && (submitInfo.affairId || submitInfo.summaryId)
            ? h(ui.Chip, { kind: 'success' }, '已提交：' + (submitInfo.subject || submitInfo.affairId || submitInfo.summaryId))
            : null
        ),
        submitErr ? h(ui.Alert, { kind: 'error' }, submitErr) : null,
        h(
          'div',
          { className: 'oa-muted', style: { lineHeight: 1.8 } },
          '提交走 MCP 网关、用你的 OA 授权码，不依赖浏览器里有没有登录 OA；',
          h('br', null),
          '「保存到 OA 待发」= 存成待发协同，你可以在 OA 里再核对后发送；「直接发送」= 立刻发起流程（会通知审批人）。',
          h('br', null),
          '若点「在浏览器打开」后 OA 提示「被迫下线 / 与服务器失去连接」，说明那个浏览器没有有效 OA 会话（单点登录），用上面两个提交按钮即可。'
        )
      )
    }

    var pendingMap = {}
    for (var pi = 0; pi < pendingFields.length; pi += 1) {
      var item = pendingFields[pi]
      if (item && item.key) pendingMap[item.key] = true
    }
    var draftPanel = h(
      ui.Panel,
      {
        title: '草稿',
        extra: [
          draft && draft.masterId ? h(ui.Chip, { key: 'mid', kind: 'brand' }, 'masterId ' + draft.masterId) : null,
          draftBusy ? h(ui.Spinner, { key: 'busy', text: '创建中…' }) : null,
        ],
      },
      draftBody
    )

    return h(
      ui.Page,
      {
        title: 'AI 发起',
        subtitle: '用一句话说清要办的事：AI 召回模板、建草稿、填字段，校验后去 OA 提交',
        actions: [
          h(
            ui.Btn,
            {
              key: 'refresh',
              icon: OA.icons.refresh,
              disabled: tplBusy,
              onClick: function () {
                loadTemplates(lastQuery, false)
              },
            },
            '刷新模板'
          ),
          h(
            ui.Btn,
            {
              key: 'classic',
              icon: OA.icons.send,
              onClick: function () {
                OA.nav(ctx, 'oa-start')
              },
            },
            '普通发起'
          ),
        ],
      },
      h(
        'div',
        { className: 'oa-chat' },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 } },
          chatPanel,
          tplPanel
        ),
        h('div', { style: { minWidth: 0 } }, draftPanel)
      )
    )
  }

  OA.pages['oa-mcp-start'] = McpStartPage
})();
