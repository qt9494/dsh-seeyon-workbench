/**
 * src/36-mcp-todo.js — AI 待办中心（MCP 版，左侧「AI 待办」）。
 *
 * 数据全部来自致远 MCP 网关（Host 代理）：OA.mcp.todo / detail / deal / users。
 * 组成：
 *   - 列表：筛选（全部/超期/今天/重要/按模板）、多选、超期红标、点行开右侧详情抽屉。
 *   - 详情抽屉（表单页助手）：单据信息 + 只读表单 + 审批历史 + 本地 AI 审核建议
 *     + 审批面板（意见/态度/同意/驳回，先预演再二次确认）+ 催办/移交/回退入口。
 *   - 一句话办理：「同意，费用合理」→ 解析态度与意见 → 预演卡片 → 确认执行。
 *   - 批量处理：统一意见/态度 → dryRun 预演 → 逐条确认提交 → 逐条结果。
 *
 * 硬性约束：IIFE、只挂 OA.pages['oa-mcp-todo']、不用 import/require、不写 <style>、不碰 DOM。
 * 所有写操作都是「预演 + 显式确认」两段式，任何接口异常只降级提示，不让页面崩。
 */

;(function () {
  var h = OA.h
  var ui = OA.ui
  var useState = OA.React.useState
  var useEffect = OA.React.useEffect
  var useMemo = OA.React.useMemo
  var useRef = OA.React.useRef

  // ---------------------------------------------------------------- 常量

  /** 办理动作：网关 fast-deal-affair.action，同意/驳回都走提交，用态度区分意见。 */
  var DEAL_ACTION = 'continue-submit'

  /** 态度编码：与网关 fast-deal-affair.attitude 枚举一致，界面只显示中文。 */
  var ATTITUDES = [
    { value: 'agree', label: '同意' },
    { value: 'disagree', label: '不同意' },
    { value: 'haveRead', label: '已阅' },
  ]

  var ATTITUDE_LABEL = { agree: '同意', disagree: '不同意', haveRead: '已阅' }

  /** AI 审核结论 → 文案与配色。 */
  var VERDICT_MAP = {
    pass: { label: '建议通过', kind: 'success' },
    warn: { label: '需关注', kind: 'warning' },
    reject: { label: '建议驳回', kind: 'danger' },
  }

  /** 风险等级 → 文案与配色。 */
  var RISK_MAP = {
    high: { label: '高风险', kind: 'danger', bar: '#e5484d', bg: 'rgba(229,72,77,.07)' },
    medium: { label: '需关注', kind: 'warning', bar: '#f79009', bg: 'rgba(247,144,9,.08)' },
    low: { label: '提示', kind: 'idle', bar: '#8f959e', bg: 'rgba(143,149,158,.08)' },
  }

  /** 三个「其他动作」的元信息：路由未实现时按「能力暂不可用」降级。 */
  var ACTION_META = {
    urge: { title: '催办', route: '/mcp/urge', submitLabel: '发送催办', hint: '催办会向当前节点处理人推送消息' },
    transfer: { title: '移交', route: '/mcp/transfer', submitLabel: '确认移交', hint: '把这条待办移交给其他人处理' },
    return: { title: '回退', route: '/mcp/return', submitLabel: '确认回退', hint: '把流程退回到指定节点，请谨慎操作' },
  }

  // ---------------------------------------------------------------- 通用工具

  /** 数组兜底：接口返回非数组时当作空数组，绝不把 undefined 丢给 React。 */
  function safeList(value) {
    if (Array.isArray(value)) {
      return value.filter(function (item) {
        return item !== null && item !== undefined
      })
    }
    return []
  }

  /** 文本兜底：null/undefined/空串统一「—」。 */
  function text(value, fallback) {
    var empty = fallback === undefined ? '—' : fallback
    if (value === undefined || value === null || value === '') return empty
    return String(value)
  }

  /** 自由协同：没有流程模板（templateId 为空）+ bodyType=10（HTML 正文）。 */
  function isFreeCollabTask(task) {
    if (!task || typeof task !== 'object') return false
    if (String(task.templateId || '').trim()) return false
    return Number(task.bodyType) === 10
  }

  /** 空值判断（含空数组、空对象）。 */
  function isEmptyValue(value) {
    if (value === undefined || value === null || value === '') return true
    if (Array.isArray(value)) return value.length === 0
    if (typeof value === 'object') return Object.keys(value).length === 0
    return false
  }

  /** 时间转毫秒；解析不了返回 null。 */
  function toTime(value) {
    if (value === undefined || value === null || value === '') return null
    if (value instanceof Date) {
      var dateTime = value.getTime()
      return isNaN(dateTime) ? null : dateTime
    }
    if (typeof value === 'number') return isNaN(value) ? null : value
    var parsed = new Date(value)
    var time = parsed.getTime()
    return isNaN(time) ? null : time
  }

  function sameDay(left, right) {
    return (
      left.getFullYear() === right.getFullYear() &&
      left.getMonth() === right.getMonth() &&
      left.getDate() === right.getDate()
    )
  }

  /** 超期天数：截止时间在过去时为正数，未来时为负数（即还剩几天），无截止时间为 null。 */
  function overdueDays(task) {
    var item = task || {}
    var deadline = toTime(item.deadline)
    if (deadline === null) return null
    return Math.ceil((Date.now() - deadline) / 86400000)
  }

  function isOverdue(task) {
    if (!task) return false
    if (task.isOverdue === true) return true
    var days = overdueDays(task)
    return days !== null && days > 0
  }

  function isTodayTask(task) {
    if (!task) return false
    var time = toTime(task.deadline)
    if (time === null) time = toTime(task.receiveDate)
    if (time === null) time = toTime(task.createDate)
    if (time === null) return false
    return sameDay(new Date(time), new Date())
  }

  /** 重要程度：网关 importantLevel 0/1/2/3，2 以上算重要。 */
  function isImportant(task) {
    if (!task) return false
    var level = Number(task.importantLevel)
    if (isNaN(level)) return false
    return level >= 2
  }

  /** 到达时间：优先 receiveDate，其次 createDate。 */
  function arrivalOf(task) {
    if (!task) return null
    return task.receiveDate || task.createDate || null
  }

  /** 列表接口可能直接返回数组，也可能包在 items/tasks/list/data 里。 */
  function listOf(raw) {
    if (Array.isArray(raw)) return safeList(raw)
    if (!raw || typeof raw !== 'object') return []
    if (Array.isArray(raw.items)) return safeList(raw.items)
    if (Array.isArray(raw.tasks)) return safeList(raw.tasks)
    if (Array.isArray(raw.list)) return safeList(raw.list)
    if (Array.isArray(raw.rows)) return safeList(raw.rows)
    if (raw.data && raw.data !== raw) return listOf(raw.data)
    return []
  }

  /** 详情接口兜底：兼容 {task,fields,...} 与 {ok,data:{...}} 两种返回。 */
  function detailOf(raw) {
    if (!raw || typeof raw !== 'object') return {}
    if (raw.data && typeof raw.data === 'object' && raw.data !== raw) {
      if (raw.data.task || raw.data.fields || raw.data.history) return raw.data
    }
    return raw
  }

  /** 归一化逐条办理结果。 */
  function resultsOf(raw) {
    if (!raw || typeof raw !== 'object') return []
    var list = safeList(raw.results)
    if (!list.length && raw.data && typeof raw.data === 'object') list = safeList(raw.data.results)
    return list.map(function (item) {
      var row = item && typeof item === 'object' ? item : {}
      var ok
      if (row.ok !== undefined) ok = row.ok === true
      else if (row.success !== undefined) ok = row.success === true
      else ok = false
      return {
        affairId: row.affairId || row.id || '',
        ok: ok,
        message: row.message || row.msg || row.reason || '',
      }
    })
  }

  /** 一次 dryRun / 正式提交的归一化结论。 */
  function dealOutcome(raw) {
    return {
      ok: !(raw && raw.ok === false),
      results: resultsOf(raw),
    }
  }

  /** 逐条结果 toast（成功/失败原因）。 */
  function toastResults(results, fallback) {
    var list = safeList(results)
    if (!list.length) {
      OA.toast(fallback || '办理完成', 'success')
      return
    }
    list.forEach(function (item) {
      var ok = item.ok === true
      OA.toast((ok ? '成功：' : '失败：') + text(item.message, ok ? '已提交' : '未成功'), ok ? 'success' : 'error')
    })
  }

  /** 「一句话办理」态度识别：先判断否定词，避免「不同意」被当成「同意」。 */
  function detectAttitude(raw) {
    var value = String(raw || '')
    var disagreeWords = ['不同意', '驳回', '退回', '拒绝', '不予通过']
    var i
    for (i = 0; i < disagreeWords.length; i += 1) {
      if (value.indexOf(disagreeWords[i]) >= 0) return 'disagree'
    }
    var readWords = ['已阅', '阅知', '知悉']
    for (i = 0; i < readWords.length; i += 1) {
      if (value.indexOf(readWords[i]) >= 0) return 'haveRead'
    }
    var agreeWords = ['同意', '通过', '准予', '批准', '可以']
    for (i = 0; i < agreeWords.length; i += 1) {
      if (value.indexOf(agreeWords[i]) >= 0) return 'agree'
    }
    // 单个「可」也算同意，但必须是独立的一个词
    if (/(^|[，,。；;\s：:])可([，,。；;\s]|$)/.test(value)) return 'agree'
    return ''
  }

  /** 解析一句话：返回 {ok, attitude, attitudeLabel, comment, reason}。 */
  function parseOneLine(raw) {
    var source = String(raw || '').trim()
    if (!source) {
      return { ok: false, attitude: '', attitudeLabel: '', comment: '', reason: '先输入一句话，例如「同意，费用合理」' }
    }
    var attitude = detectAttitude(source)
    if (!attitude) {
      return {
        ok: false,
        attitude: '',
        attitudeLabel: '',
        comment: source,
        reason: '没识别到态度词（同意 / 驳回 / 已阅），请补一个态度词再预演',
      }
    }
    var comment = source
      .replace(/不同意|驳回|退回|拒绝|不予通过|已阅|阅知|知悉|同意|通过|准予|批准|可以/g, ' ')
      .replace(/[，,。；;、:：!！?？]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return { ok: true, attitude: attitude, attitudeLabel: ATTITUDE_LABEL[attitude], comment: comment, reason: '' }
  }

  /** 数值兜底：'¥12,000.00 元' → 12000；解析不了返回 null。 */
  function numOf(value) {
    if (value === undefined || value === null || value === '') return null
    if (typeof value === 'number') return isNaN(value) ? null : value
    var cleaned = String(value).replace(/[,，\s¥￥元]/g, '')
    if (!cleaned) return null
    var num = Number(cleaned)
    return isNaN(num) ? null : num
  }

  /** 字段名列表，超过 limit 用「等 N 项」收尾。 */
  function labelList(fields, limit) {
    var names = safeList(fields).map(function (field) {
      if (!field || typeof field !== 'object') return '未命名字段'
      return text(field.label || field.key || field.name, '未命名字段')
    })
    var max = limit || 3
    if (names.length <= max) return names.join('、')
    return names.slice(0, max).join('、') + ' 等 ' + names.length + ' 项'
  }

  /** 表单字段 → ui.FormView 需要的 {fields, data}。 */
  function formPair(fields) {
    var list = []
    var data = {}
    safeList(fields).forEach(function (field, index) {
      if (!field || typeof field !== 'object') return
      var key = field.key || field.name || 'field_' + index
      list.push({
        key: key,
        label: text(field.label || field.name, key),
        type: field.type || 'text',
        required: field.required === true,
        options: safeList(field.options),
        colspan: field.colspan,
        placeholder: field.placeholder,
      })
      data[key] = field.value
    })
    return { fields: list, data: data }
  }

  /** 审批历史 → ui.Timeline 需要的 items。 */
  function timelineOf(history) {
    var LABELS = {
      approve: '同意',
      reject: '驳回',
      submit: '提交',
      withdraw: '撤销',
      return: '回退',
      skip: '跳过',
      cancel: '撤销',
      terminate: '终止',
      'temp-save': '暂存',
      'continue-submit': '提交',
    }
    return safeList(history).map(function (item) {
      var row = item && typeof item === 'object' ? item : {}
      var action = row.action || ''
      var label = row.actionLabel || LABELS[String(action)] || String(action || '操作')
      return {
        action: action,
        actionLabel: label,
        userName: row.handler || row.userName || row.user || '系统',
        at: row.time || row.at || row.receivedTime || null,
        nodeName: row.nodeName || '',
        comment: row.comment || row.content || '',
      }
    })
  }

  // ---------------------------------------------------------------- AI 审核建议（本地规则，无 LLM）

  /**
   * 本地「AI 审核建议」：检查必填项、金额（>5 万提示）、附件、超期天数、审批轨迹，
   * 输出 verdict + 检查清单 + 风险点 + 一句建议意见。纯函数，不调用任何模型。
   */
  function buildAiReview(input) {
    var detail = input || {}
    var task = detail.task || {}
    var fields = safeList(detail.fields)
    var attachments = safeList(detail.attachments)
    var history = safeList(detail.history)
    var checklist = []
    var risks = []

    // 0) 自由协同：没有表单字段，正文可能是 HTML / 图片 —— 不套用「必填/附件」那套规则
    var contentInfo = detail.content && typeof detail.content === 'object' ? detail.content : null
    if (contentInfo && contentInfo.isFreeCollab) {
      var freeImages = safeList(contentInfo.images)
      var freeText = String(contentInfo.text || '').trim()
      var freeChecklist = [{ label: '表单字段', ok: null, tip: '自由协同没有表单字段，以正文为准' }]
      if (freeText) freeChecklist.push({ label: '正文文字', ok: null, tip: '已读取 ' + freeText.length + ' 字' })
      if (freeImages.length) {
        freeChecklist.push({ label: '正文图片', ok: null, tip: '正文含 ' + freeImages.length + ' 张图片，AI 无法识别图片内容' })
      }
      var freeDays = overdueDays(task)
      var freeOverdue = freeDays !== null ? freeDays > 0 : task.isOverdue === true
      freeChecklist.push({
        label: '办理时效',
        ok: !freeOverdue,
        tip: freeOverdue ? (freeDays !== null && freeDays > 0 ? '已超期 ' + freeDays + ' 天' : '已标记超期') : '未超期',
      })
      var freeRisks = []
      if (freeImages.length) {
        freeRisks.push({
          level: 'medium',
          title: '正文含图片，AI 未读取',
          detail: '这条自由协同的正文里有 ' + freeImages.length + ' 张图片；AI 只能看文字，无法核对图片内容，请到 OA 里查看原图后再判断。',
        })
      } else if (!freeText) {
        freeRisks.push({ level: 'medium', title: '正文无法解析', detail: '没有读到自由协同的正文，请到 OA 中查看原文。' })
      }
      if (freeOverdue) freeRisks.push({ level: 'medium', title: '办理超期', detail: '该事项已超过到达时限，建议优先处理。' })
      return {
        verdict: 'warn',
        checklist: freeChecklist,
        risks: freeRisks,
        summary:
          '自由协同（无表单字段）' +
          (freeText ? '，正文 ' + freeText.length + ' 字' : '') +
          (freeImages.length ? '，正文图片 ' + freeImages.length + ' 张' : '') +
          '；AI 无法读取图片内容，请人工查看正文后判断。',
        suggestion: freeImages.length
          ? '这是自由协同，正文是图片；请先在 OA 里查看正文图片，确认内容后再决定同意或驳回。'
          : '这是自由协同，没有表单字段；请阅读正文后人工判断是否同意。',
      }
    }

    // 1) 必填字段
    var requiredFields = fields.filter(function (field) {
      return field && field.required === true
    })
    var emptyFields = fields.filter(function (field) {
      return field && isEmptyValue(field.value)
    })
    var missingRequired = requiredFields.filter(function (field) {
      return isEmptyValue(field.value)
    })
    if (requiredFields.length) {
      checklist.push({
        label: '必填字段（' + requiredFields.length + ' 项）',
        ok: missingRequired.length === 0,
        tip: missingRequired.length ? '缺失：' + labelList(missingRequired) : '均已填写',
      })
      if (missingRequired.length) {
        risks.push({
          level: 'high',
          title: '必填字段为空',
          detail: labelList(missingRequired) + ' 未填写，不满足提交要求，建议退回补充。',
        })
      }
    } else if (fields.length) {
      checklist.push({
        label: '字段完整性（表单未标注必填）',
        ok: emptyFields.length ? null : true,
        tip: emptyFields.length ? '有 ' + emptyFields.length + ' 个字段为空：' + labelList(emptyFields) : '全部字段已填写',
      })
    } else {
      checklist.push({ label: '表单字段', ok: null, tip: '详情没有返回表单字段，无法核对内容' })
    }

    // 2) 金额异常（超过 5 万提示）
    var amountFields = fields.filter(function (field) {
      if (!field) return false
      if (field.type === 'amount' || field.type === 'number') return true
      return /金额|费用|预算|价格|价款|报销|总额|小计|成本/.test(String(field.label || ''))
    })
    var bigAmounts = []
    var badAmounts = []
    if (!amountFields.length) {
      checklist.push({ label: '金额检查', ok: null, tip: '未发现金额类字段' })
    } else {
      amountFields.forEach(function (field) {
        if (isEmptyValue(field.value)) return
        var num = numOf(field.value)
        if (num === null) {
          badAmounts.push(field)
          return
        }
        if (num > 50000) bigAmounts.push({ field: field, num: num })
      })
      checklist.push({
        label: '金额检查（超 5 万提示）',
        ok: badAmounts.length ? false : bigAmounts.length ? null : true,
        tip: badAmounts.length
          ? '金额格式异常：' + labelList(badAmounts)
          : bigAmounts.length
            ? '超过 5 万：' +
              bigAmounts
                .slice(0, 3)
                .map(function (item) {
                  return text(item.field.label || item.field.key) + ' ' + OA.fmt.money(item.num)
                })
                .join('；')
            : '未发现超过 5 万的金额',
      })
      if (badAmounts.length) {
        risks.push({
          level: 'medium',
          title: '金额格式异常',
          detail: labelList(badAmounts) + ' 不是可识别的金额，建议核对后重新填写。',
        })
      }
      bigAmounts.forEach(function (item) {
        risks.push({
          level: item.num > 200000 ? 'high' : 'medium',
          title: '金额较大',
          detail:
            text(item.field.label || item.field.key) +
            ' 为 ' +
            OA.fmt.money(item.num) +
            '，超过 5 万，建议核对预算、合同与审批依据。',
        })
      })
    }

    // 3) 附件缺失
    checklist.push({
      label: '附件材料',
      ok: attachments.length > 0,
      tip: attachments.length ? '共 ' + attachments.length + ' 个附件' : '未上传任何附件',
    })
    if (!attachments.length) {
      risks.push({
        level: 'medium',
        title: '缺少附件',
        detail: '该单据没有任何附件；若流程要求上传凭证/合同，建议先让发起人补齐。',
      })
    }

    // 4) 超期天数
    var days = overdueDays(task)
    var overdue = days !== null ? days > 0 : task.isOverdue === true
    var timeTip
    if (days === null) timeTip = overdue ? '已标记超期（无截止时间）' : '未标记超期'
    else if (days > 0) timeTip = '已超期 ' + days + ' 天'
    else timeTip = '距截止还有 ' + Math.max(0, -days) + ' 天'
    checklist.push({ label: '办理时效', ok: !overdue, tip: timeTip })
    if (overdue) {
      risks.push({
        level: days !== null && days >= 3 ? 'high' : 'medium',
        title: '办理超期',
        detail: days !== null ? '已超期 ' + days + ' 天，建议优先处理。' : '任务已标记超期，建议优先处理。',
      })
    }

    // 5) 审批轨迹
    checklist.push({
      label: '审批轨迹',
      ok: history.length ? true : null,
      tip: history.length ? history.length + ' 条处理记录' : '暂无处理记录',
    })

    // 结论：必填缺失 → 建议驳回；有风险点 → 需关注；否则建议通过
    var verdict = 'pass'
    if (missingRequired.length) verdict = 'reject'
    else if (risks.length) verdict = 'warn'

    var summaryParts = []
    summaryParts.push('模板「' + text(task.templateName, '未知模板') + '」')
    summaryParts.push('表单 ' + fields.length + ' 个字段')
    summaryParts.push(attachments.length + ' 个附件')
    summaryParts.push(missingRequired.length ? '必填缺失 ' + missingRequired.length + ' 项' : '必填项已齐')
    summaryParts.push(overdue ? (days !== null ? '已超期 ' + days + ' 天' : '已标记超期') : '未超期')
    if (bigAmounts.length) summaryParts.push(bigAmounts.length + ' 项金额超过 5 万')
    var summary = summaryParts.join('，') + '。'

    var suggestion
    if (verdict === 'reject') {
      suggestion = '建议驳回：' + labelList(missingRequired) + ' 未填写，请补充完整材料后重新提交。'
    } else if (verdict === 'warn') {
      suggestion =
        '建议先核对' +
        risks
          .slice(0, 2)
          .map(function (risk) {
            return risk.title
          })
          .join('、') +
        '，确认无误后再同意。'
    } else {
      suggestion = '同意，单据信息完整，金额与附件未发现异常，可按正常流程流转。'
    }

    return { verdict: verdict, checklist: checklist, risks: risks, summary: summary, suggestion: suggestion }
  }

  // ---------------------------------------------------------------- 小组件

  /** 态度选择：同意 / 不同意 / 已阅（值为网关枚举码）。 */
  function AttitudeBar(props) {
    return h(
      'div',
      { className: 'oa-toolbar' },
      h('span', { className: 'oa-muted' }, '态度'),
      ATTITUDES.map(function (item) {
        var active = (props.value || 'agree') === item.value
        return h(
          ui.Btn,
          {
            key: item.value,
            size: 'sm',
            variant: active ? 'primary' : undefined,
            disabled: props.disabled,
            onClick: function () {
              if (props.onChange) props.onChange(item.value)
            },
          },
          item.label
        )
      })
    )
  }

  /** 键值行：字段缺失统一兜底成「—」。 */
  function KV(props) {
    return h(
      'div',
      { className: 'oa-kv-row' },
      h('span', { className: 'oa-kv-key' }, text(props.k, '') + '：'),
      h('span', { className: 'oa-kv-val' }, text(props.v))
    )
  }

  /** 逐条结果列表：预演结果、批量结果、一句话结果共用。 */
  function ResultList(props) {
    var results = safeList(props.results)
    var titleById = props.titleById || {}
    if (!results.length) {
      return h('div', { className: 'oa-muted' }, props.emptyText || '接口没有返回逐条结果')
    }
    return h(
      'div',
      { className: 'oa-list' },
      results.map(function (item, index) {
        var row = item || {}
        var ok = row.ok === true
        var title = titleById[String(row.affairId)] || '事项 ' + text(row.affairId, '—')
        return h(
          'div',
          { key: 'res-' + index, className: 'oa-row' },
          h(
            'span',
            { className: 'oa-row-main' },
            h('span', null, text(title, '未命名待办')),
            h('span', { className: 'oa-row-meta' }, text(row.message, ok ? '已完成' : '未成功'))
          ),
          h('span', { className: 'oa-row-side' }, h(ui.Chip, { kind: ok ? 'success' : 'danger' }, ok ? '成功' : '失败'))
        )
      })
    )
  }

  /** AI 审核建议展示区（本地规则结果）。 */
  function AiBlock(props) {
    var ai = props.ai
    if (!ai) {
      return h(
        'div',
        { className: 'oa-muted', style: { lineHeight: 1.7 } },
        '点右上角「AI 审核建议」，会调用本地配置的大模型结合单据字段与流转记录给出结论；模型不可用时自动回退本地规则。'
      )
    }
    var verdict = VERDICT_MAP[ai.verdict] || VERDICT_MAP.warn
    var checklists = safeList(ai.checklist)
    var risks = safeList(ai.risks)
    return h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
      h(
        'div',
        { className: 'oa-toolbar' },
        h(ui.Chip, { kind: verdict.kind }, verdict.label),
        h(ui.Chip, { kind: ai.engine === 'llm' ? 'brand' : 'idle' }, ai.engine === 'llm' ? '大模型' : '规则引擎')
      ),
      h('div', { style: { fontSize: 12.5, lineHeight: 1.7 } }, text(ai.summary, '暂无摘要')),
      checklists.length
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
            h('div', { className: 'oa-muted' }, '检查清单（' + checklists.length + ' 项）'),
            checklists.map(function (item, index) {
              var row = item || {}
              var mark = row.ok === true ? '✔' : row.ok === false ? '✘' : '•'
              var color = row.ok === true ? '#0f9d58' : row.ok === false ? '#c8383c' : 'var(--oa-text-3)'
              return h(
                'div',
                { key: 'ck-' + index, style: { display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, lineHeight: 1.65 } },
                h('span', { style: { color: color, fontWeight: 700, flex: 'none' } }, mark),
                h(
                  'span',
                  { style: { minWidth: 0 } },
                  h('span', null, text(row.label, '检查项')),
                  row.tip ? h('span', { className: 'oa-muted', style: { marginLeft: 6 } }, text(row.tip)) : null
                )
              )
            })
          )
        : null,
      risks.length
        ? h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
            h('div', { className: 'oa-muted' }, '风险点（' + risks.length + ' 项）'),
            risks.map(function (item, index) {
              var risk = item || {}
              var level = RISK_MAP[String(risk.level || '').toLowerCase()] || RISK_MAP.low
              return h(
                'div',
                {
                  key: 'rk-' + index,
                  style: {
                    background: level.bg,
                    borderLeft: '3px solid ' + level.bar,
                    borderRadius: 8,
                    padding: '8px 10px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 3,
                  },
                },
                h(
                  'div',
                  { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600 } },
                  h('span', { style: { color: level.bar, flex: 'none' } }, level.label),
                  h('span', { style: { minWidth: 0 } }, text(risk.title, '未命名风险'))
                ),
                risk.detail ? h('div', { style: { fontSize: 11.5, color: 'var(--oa-text-2)', lineHeight: 1.6 } }, text(risk.detail)) : null
              )
            })
          )
        : null,
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
        h('div', { className: 'oa-muted' }, '建议意见'),
        h(
          'div',
          {
            style: {
              background: 'var(--oa-surface-2)',
              borderRadius: 8,
              padding: '8px 10px',
              fontSize: 12.5,
              lineHeight: 1.7,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            },
          },
          text(ai.suggestion, '暂无建议')
        ),
        props.canFill
          ? h(
              ui.Btn,
              {
                size: 'sm',
                icon: OA.icons.check,
                onClick: function () {
                  if (props.onFill) props.onFill(text(ai.suggestion, ''))
                  OA.toast('已填入审批意见框', 'success')
                },
              },
              '填入意见框'
            )
          : null
      )
    )
  }

  // ---------------------------------------------------------------- 一句话办理

  function OneLinePanel(props) {
    var inputState = useState('')
    var input = inputState[0]
    var setInput = inputState[1]
    var busyState = useState('')
    var busy = busyState[0]
    var setBusy = busyState[1]
    var resultState = useState(null)
    var result = resultState[0]
    var setResult = resultState[1]

    var targets = safeList(props.targets).map(String)
    var titles = safeList(props.titles)
    var parsed = useMemo(function () {
      return parseOneLine(input)
    }, [input])

    function run(dryRun) {
      if (busy) return
      if (!targets.length) {
        OA.toast('先勾选待办，或打开一条待办详情再办理', 'info')
        return
      }
      if (!parsed.ok) {
        OA.toast(parsed.reason || '这句话还没解析出态度', 'error')
        return
      }
      setBusy(dryRun ? 'preview' : 'submit')
      setResult(null)
      OA.mcp
        .deal({
          affairIds: targets,
          action: DEAL_ACTION,
          comment: parsed.comment || '',
          attitude: parsed.attitude,
          dryRun: Boolean(dryRun),
        })
        .then(function (raw) {
          setBusy('')
          var outcome = dealOutcome(raw)
          setResult({ dryRun: Boolean(dryRun), ok: outcome.ok, results: outcome.results })
          if (dryRun) {
            OA.toast(outcome.ok ? '服务端预演完成，可以点「确认执行」提交' : '预演返回异常，请看逐条结果', outcome.ok ? 'info' : 'error')
            return
          }
          if (outcome.ok) {
            toastResults(outcome.results, '一句话办理完成')
            if (typeof OA.session.refresh === 'function') OA.session.refresh()
          } else {
            OA.toast('办理未全部成功，请看下面的逐条结果', 'error')
          }
          if (props.onDone) props.onDone()
        })
        .catch(function (e) {
          setBusy('')
          OA.toast('办理失败：' + ((e && e.message) || '请求失败'), 'error')
        })
    }

    var card = null
    if (String(input || '').trim()) {
      var headline
      if (!targets.length) {
        headline = '还没有选择要办理的待办：请勾选列表项，或先打开一条待办详情'
      } else if (!parsed.ok) {
        headline = '预演卡片：' + (parsed.reason || '这句话还没解析出态度')
      } else {
        headline =
          '将对 ' +
          targets.length +
          ' 条待办执行：' +
          parsed.attitudeLabel +
          '，意见：' +
          (parsed.comment || '（未填写）')
      }
      var targetLine =
        targets.length === 0
          ? ''
          : '目标：' + (targets.length === 1 ? '「' + text(titles[0], '未命名待办') + '」' : targets.length + ' 条待办')
      card = h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            background: 'var(--oa-surface-2)',
            borderRadius: 10,
            padding: '10px 12px',
          },
        },
        h(
          'div',
          { className: 'oa-muted' },
          '预演卡片（本地解析，尚未提交任何写操作）'
        ),
        h('div', { style: { fontSize: 13, lineHeight: 1.7 } }, headline),
        targetLine ? h('div', { className: 'oa-muted' }, targetLine) : null,
        h(
          'div',
          { className: 'oa-toolbar' },
          h(
            ui.Btn,
            {
              size: 'sm',
              icon: OA.icons.ai,
              disabled: Boolean(busy) || !parsed.ok || !targets.length,
              onClick: function () { run(true) },
            },
            busy === 'preview' ? '预演中…' : '服务端预演'
          ),
          h(
            ui.Btn,
            {
              size: 'sm',
              variant: 'primary',
              icon: OA.icons.check,
              disabled: Boolean(busy) || !parsed.ok || !targets.length,
              onClick: function () { run(false) },
            },
            busy === 'submit' ? '提交中…' : '确认执行'
          ),
          h('span', { className: 'oa-muted' }, '「确认执行」会真实提交，请先核对预演卡片')
        )
      )
    }

    return h(
      ui.Panel,
      { title: '一句话办理', extra: h('span', { className: 'oa-muted' }, '解析 → 预演 → 确认执行') },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        h(ui.Input, {
          value: input,
          placeholder: '例如：同意，费用合理 / 驳回，金额超出预算',
          onChange: setInput,
          onKeyDown: function (event) {
            // 回车只做预演，真正的写操作必须点「确认执行」
            if (event && event.key === 'Enter' && parsed.ok && targets.length) run(true)
          },
        }),
        h(
          'div',
          { className: 'oa-muted' },
          '态度词：「同意 / 通过 / 可以」→ 同意；「驳回 / 不同意 / 退回」→ 驳回；「已阅」→ 已阅。其余文字会作为审批意见。'
        ),
        card,
        result
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
              h('div', { className: 'oa-muted' }, result.dryRun ? '服务端预演结果' : '办理结果'),
              h(ResultList, { results: result.results, titleById: props.titleById || {} })
            )
          : null
      )
    )
  }

  // ---------------------------------------------------------------- 其他动作（催办 / 移交 / 回退）

  function ActionModal(props) {
    var kind = props.kind || 'urge'
    var meta = ACTION_META[kind] || ACTION_META.urge
    var commentState = useState('')
    var comment = commentState[0]
    var setComment = commentState[1]
    var smsState = useState(false)
    var sms = smsState[0]
    var setSms = smsState[1]
    var keywordState = useState('')
    var keyword = keywordState[0]
    var setKeyword = keywordState[1]
    var usersState = useState([])
    var users = usersState[0]
    var setUsers = usersState[1]
    var searchingState = useState(false)
    var searching = searchingState[0]
    var setSearching = searchingState[1]
    var targetState = useState(null)
    var target = targetState[0]
    var setTarget = targetState[1]
    var nodeState = useState('')
    var nodeKey = nodeState[0]
    var setNodeKey = nodeState[1]
    var busyState = useState(false)
    var busy = busyState[0]
    var setBusy = busyState[1]
    var errorState = useState('')
    var error = errorState[0]
    var setError = errorState[1]
    var timer = useRef(null)

    useEffect(function () {
      return function () {
        if (timer.current) clearTimeout(timer.current)
      }
    }, [])

    function runSearch(query) {
      setSearching(true)
      OA.mcp
        .users(query)
        .then(function (raw) {
          setSearching(false)
          setUsers(listOf(raw).slice(0, 8))
        })
        .catch(function (e) {
          setSearching(false)
          setUsers([])
          setError('人员搜索失败：' + ((e && e.message) || '请求失败'))
        })
    }

    function onKeyword(value) {
      setKeyword(value)
      if (timer.current) clearTimeout(timer.current)
      var query = String(value || '').trim()
      if (!query) {
        setUsers([])
        return
      }
      timer.current = setTimeout(function () {
        runSearch(query)
      }, 320)
    }

    var nodeOptions = safeList(props.actions).map(function (action) {
      var row = action && typeof action === 'object' ? action : {}
      return { label: text(row.label || row.key, '未命名节点'), value: String(row.key || row.label || '') }
    })

    function submit() {
      if (busy) return
      var affairId = String(props.id || '')
      if (!affairId) {
        setError('缺少事项 ID，无法提交')
        return
      }
      var body = { affairIds: [affairId] }
      if (kind === 'transfer') {
        if (!target) {
          setError('请先搜索并选择要移交给谁')
          return
        }
        body.userId = target.uid || target.id || ''
        body.userName = target.name || ''
        body.comment = String(comment || '').trim()
      } else if (kind === 'return') {
        if (!nodeKey) {
          setError('请选择要回退到的节点')
          return
        }
        body.nodeKey = nodeKey
        body.action = nodeKey
        body.comment = String(comment || '').trim()
      } else {
        body.message = String(comment || '').trim()
        body.sms = Boolean(sms)
      }
      setBusy(true)
      setError('')
      OA.req(meta.route, { method: 'POST', body: body })
        .then(function (raw) {
          setBusy(false)
          var ok = !(raw && raw.ok === false)
          if (!ok) {
            setError('网关返回未成功：' + text(raw && raw.message, '未返回原因') + '（该能力是否可用取决于网关工具开放）')
            OA.toast('能力暂不可用', 'error')
            return
          }
          OA.toast(meta.title + '已提交', 'success')
          if (props.onDone) props.onDone()
        })
        .catch(function (e) {
          setBusy(false)
          // 404 / 未实现都走这里：保留弹窗，只提示能力暂不可用
          setError('能力暂不可用：' + ((e && e.message) || '请求失败') + '（该能力是否可用取决于网关工具开放）')
          OA.toast('能力暂不可用', 'error')
        })
    }

    var body = []
    body.push(
      h(
        ui.Alert,
        { kind: 'warn', key: 'hint' },
        '该能力是否可用取决于网关工具开放；若未开放会提示「能力暂不可用」，弹窗不会关闭，也不会影响其他操作。'
      )
    )
    body.push(h('div', { className: 'oa-muted', key: 'desc' }, meta.hint + '。事项：' + text(props.taskTitle, '未命名待办')))

    if (kind === 'transfer') {
      body.push(
        h('div', { key: 'search', style: { display: 'flex', flexDirection: 'column', gap: 8 } },
          h(ui.Input, { value: keyword, placeholder: '搜索人员姓名或部门', onChange: onKeyword }),
          searching ? h(ui.Spinner, { text: '搜索中…' }) : null,
          users.length
            ? h(
                'div',
                { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
                users.map(function (user, index) {
                  var row = user || {}
                  var id = row.uid || row.id || row.name || index
                  var active = target && (target.uid || target.id || target.name) === id
                  return h(
                    ui.Btn,
                    {
                      key: 'u-' + index,
                      size: 'sm',
                      variant: active ? 'primary' : undefined,
                      onClick: function () { setTarget(row) },
                    },
                    text(row.name, '未命名') + (row.dept ? '（' + text(row.dept) + '）' : '')
                  )
                })
              )
            : keyword.trim()
              ? h('div', { className: 'oa-muted' }, '没有搜到人员，换个关键词试试')
              : h('div', { className: 'oa-muted' }, '输入姓名后会调 OA.mcp.users 搜索')
        ),
        h('div', { key: 'cmt' }, h(ui.Textarea, { value: comment, rows: 2, placeholder: '移交说明（可选）', onChange: setComment }))
      )
    } else if (kind === 'return') {
      body.push(
        h('div', { key: 'node' },
          h('div', { className: 'oa-muted', style: { marginBottom: 6 } }, '回退节点（来自详情 actions）'),
          nodeOptions.length
            ? h(ui.Select, { value: nodeKey, options: nodeOptions, placeholder: '选择回退节点', onChange: setNodeKey })
            : h(ui.Empty, { title: '没有可选的回退节点', hint: '当前节点可能不支持回退，或网关未返回可用动作' })
        ),
        h('div', { key: 'cmt' }, h(ui.Textarea, { value: comment, rows: 2, placeholder: '回退说明（可选）', onChange: setComment }))
      )
    } else {
      body.push(
        h('div', { key: 'msg' }, h(ui.Textarea, { value: comment, rows: 2, placeholder: '催办说明（可选，例如：请尽快审批，今天需要付款）', onChange: setComment })),
        h(
          'label',
          { key: 'sms', className: 'oa-switch' },
          h('input', { type: 'checkbox', checked: sms, onChange: function () { setSms(!sms) } }),
          h('span', { className: 'oa-switch-track' }),
          h('span', { className: 'oa-switch-text' }, sms ? '同时发短信' : '仅站内消息')
        )
      )
    }
    if (error) body.push(h(ui.Alert, { kind: 'error', key: 'err' }, error))

    return h(
      ui.Modal,
      {
        title: meta.title + ' · ' + text(props.taskTitle, '待办'),
        onClose: function () {
          if (busy) {
            OA.toast('提交中，请稍候…', 'info')
            return
          }
          props.onClose()
        },
        footer: [
          h(ui.Btn, { key: 'cancel', onClick: props.onClose, disabled: busy }, '取消'),
          h(ui.Btn, { key: 'submit', variant: 'primary', onClick: submit, disabled: busy }, busy ? '提交中…' : meta.submitLabel),
        ],
      },
      body
    )
  }

  // ---------------------------------------------------------------- 详情抽屉（表单页助手）

  function TaskDrawer(props) {
    var id = String(props.id || '')
    var load = OA.useLoad(function () {
      if (!id) return Promise.resolve(null)
      return OA.mcp.detail(id)
    }, [id])

    var commentState = useState('')
    var comment = commentState[0]
    var setComment = commentState[1]
    var attitudeState = useState('agree')
    var attitude = attitudeState[0]
    var setAttitude = attitudeState[1]
    var armedState = useState('')
    var armed = armedState[0]
    var setArmed = armedState[1]
    var busyState = useState('')
    var busy = busyState[0]
    var setBusy = busyState[1]
    var resultState = useState(null)
    var result = resultState[0]
    var setResult = resultState[1]
    var aiState = useState(null)
    var ai = aiState[0]
    var setAi = aiState[1]
    var aiBusyState = useState(false)
    var aiBusy = aiBusyState[0]
    var setAiBusy = aiBusyState[1]
    var submittedState = useState(false)
    var submitted = submittedState[0]
    var setSubmitted = submittedState[1]
    var actionState = useState('')
    var actionKind = actionState[0]
    var setActionKind = actionState[1]
    // 正文图片加载失败（当前窗口没有 OA 会话）时，显示「到 OA 查看」的提示
    var failedBodyImagesState = useState({})
    var failedBodyImages = failedBodyImagesState[0]
    var setFailedBodyImages = failedBodyImagesState[1]
    // 正文图片缓存版本（保存到本机后 +1，让 <img> 重新加载）+ 是否打开「内置浏览器登录 OA 下载图片」弹窗
    var imgTickState = useState(0)
    var imgTick = imgTickState[0]
    var setImgTick = imgTickState[1]
    var imgModalState = useState(false)
    var imgModal = imgModalState[0]
    var setImgModal = imgModalState[1]

    var detail = detailOf(load.data)
    var task = detail.task || props.task || {}
    var fields = safeList(detail.fields)
    var history = safeList(detail.history)
    var attachments = safeList(detail.attachments)
    var actions = safeList(detail.actions)
    var form = formPair(fields)
    var days = overdueDays(task)
    var overdue = isOverdue(task)
    var title = text(task.title || detail.title, '未命名待办')
    // 自由协同正文（content 为 HTML；图片在 bodyImages）
    var content = detail.content && typeof detail.content === 'object' ? detail.content : null
    var contentText = content ? String(content.text || '').trim() : ''
    var contentImages = content ? safeList(content.images) : []
    var isFreeCollab = Boolean(content && content.isFreeCollab) || isFreeCollabTask(task)
    var hasBody = contentText.length > 0 || contentImages.length > 0
    var canEmbedBrowser = (function () {
      try {
        var d = window.dshDesktop
        return Boolean(d && d.protocolVersion === 1 && d.browser && typeof d.browser.acquire === 'function')
      } catch (e) {
        return false
      }
    })()

    function onChangeComment(value) {
      setComment(value)
      if (armed) {
        setArmed('')
        setResult(null)
      }
    }

    /** 提交办理：第一次点只做 dryRun 预演，第二次点才真正提交。 */
    function submitDeal(kind) {
      if (busy || submitted) return
      var nextAttitude = kind === 'approve' ? 'agree' : 'disagree'
      var isPreview = armed !== kind
      setBusy(kind)
      OA.mcp
        .deal({
          affairIds: [id],
          action: DEAL_ACTION,
          comment: String(comment || '').trim(),
          attitude: nextAttitude,
          dryRun: isPreview,
        })
        .then(function (raw) {
          setBusy('')
          var outcome = dealOutcome(raw)
          setResult({ kind: kind, dryRun: isPreview, ok: outcome.ok, results: outcome.results })
          if (isPreview) {
            // 预演通过才进入「二次确认」状态；预演失败则保留结果，让用户改意见
            setArmed(outcome.ok ? kind : '')
            setAttitude(nextAttitude)
            OA.toast(
              outcome.ok
                ? '预演完成，确认无误请再点一次「确认' + (kind === 'approve' ? '同意' : '驳回') + '」'
                : '预演未通过，请先看下面的预演结果',
              outcome.ok ? 'info' : 'error'
            )
            return
          }
          setArmed('')
          if (outcome.ok) {
            setSubmitted(true)
            toastResults(outcome.results, kind === 'approve' ? '已同意，流程继续流转' : '已驳回，流程已退回')
            if (typeof OA.session.refresh === 'function') OA.session.refresh()
          } else {
            OA.toast('提交未成功，请看下面的逐条结果', 'error')
          }
          if (props.onChanged) props.onChanged()
        })
        .catch(function (e) {
          setBusy('')
          setArmed('')
          var message = (e && e.message) || '请求失败'
          OA.toast((isPreview ? '预演失败：' : '提交失败：') + message, 'error')
        })
    }

    function runAi() {
      if (aiBusy) return
      setAiBusy(true)
      var affairId = task && task.id
      if (!affairId) {
        setAiBusy(false)
        OA.toast('缺少单据 ID，无法调用大模型', 'error')
        return
      }
      OA.mcp
        .review(affairId)
        .then(function (res) {
          var data = res && res.data ? res.data : res
          if (data && data.verdict) {
            setAi({
              verdict: data.verdict,
              checklist: data.checklist || [],
              risks: data.risks || [],
              summary: data.summary || '',
              suggestion: data.suggestion || '',
              engine: data.engine || 'llm',
              note: data.note || '',
            })
            OA.toast(data.engine === 'llm' ? 'AI 审核建议已生成（大模型）' : 'AI 审核建议已生成（规则引擎）', 'info')
            return
          }
          throw new Error('模型未返回有效结论')
        })
        .catch(function (e) {
          var next = buildAiReview({
            task: task,
            fields: fields,
            history: history,
            attachments: attachments,
            content: detail.content || null,
          })
          next.engine = 'rules'
          setAi(next)
          OA.toast('大模型暂不可用，已用本地规则生成：' + ((e && e.message) || '').slice(0, 40), 'warn')
        })
        .then(function () {
          setAiBusy(false)
        })
    }

    var approveLabel = busy === 'approve' ? '预演中…' : armed === 'approve' ? '确认同意' : '同意'
    var rejectLabel = busy === 'reject' ? '预演中…' : armed === 'reject' ? '确认驳回' : '驳回'

    var infoPanel = h(
      ui.Panel,
      {
        title: '单据信息',
        extra: overdue ? h(ui.Chip, { kind: 'danger' }, days !== null && days > 0 ? '超期 ' + days + ' 天' : '超期') : h(ui.Chip, { kind: 'success' }, '未超期'),
        key: 'info',
      },
      h(
        'div',
        { className: 'oa-kv' },
        h(KV, { k: '标题', v: title }),
        h(KV, { k: '模板', v: text(task.templateName || detail.templateName, isFreeCollab ? '自由协同' : '未知模板') }),
        h(KV, { k: '发起人', v: text(task.sender || detail.sender, '未知发起人') }),
        h(KV, { k: '到达时间', v: OA.fmt.dateTime(arrivalOf(task)) }),
        h(KV, {
          k: '超期',
          v: overdue ? (days !== null && days > 0 ? '已超期 ' + days + ' 天' : '已标记超期') : '未超期',
        }),
        task.deadline ? h(KV, { k: '截止时间', v: OA.fmt.dateTime(task.deadline) }) : null,
        h(KV, { k: '事项 ID', v: text(task.id || id) })
      )
    )

    // 自由协同的正文（HTML → 文字 + bodyImages 里的图片）；普通表单待办通常没有正文
    var bodyPanel = hasBody
      ? h(
          ui.Panel,
          { title: '正文' + (isFreeCollab ? '（自由协同）' : ''), key: 'body' },
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
            contentText
              ? h('div', { style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.8, fontSize: 13.5 } }, contentText)
              : null,
            contentImages.length
              ? h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
                  h('div', { className: 'oa-muted' }, '正文图片 ' + contentImages.length + ' 张'),
                  contentImages.map(function (image, index) {
                    var item = image && typeof image === 'object' ? image : {}
                    var fileId = String(item.fileId || '')
                    var source = String(item.src || item.downloadUrl || '')
                    var failed = Boolean(failedBodyImages && failedBodyImages[index])
                    // 先走本机缓存（Host 同源路由）；没缓存过会 404 → onError → failed=true
                    var cachedSrc = fileId
                      ? '/dsh-ai/mcp/image/' + encodeURIComponent(fileId) + '?v=' + encodeURIComponent(String(imgTick || ''))
                      : ''
                    var displaySrc = cachedSrc || source
                    return h(
                      'div',
                      { key: 'body-img-' + index, style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                      failed
                        ? h(
                            ui.Alert,
                            { kind: 'warn' },
                            '正文图片还没下载到本机。' +
                              (canEmbedBrowser
                                ? '点下面「下载并查看图片」：用 DSH 内置浏览器登录 OA 后会自动抓取并保存，之后直接显示。'
                                : '当前是 Web 版没有内置浏览器，请点「在 OA 中查看原文」用已登录的浏览器查看。')
                          )
                        : displaySrc
                          ? h('img', {
                              src: displaySrc,
                              alt: '正文图片 ' + (index + 1),
                              style: {
                                maxWidth: '100%',
                                height: 'auto',
                                borderRadius: 8,
                                border: '1px solid var(--oa-line)',
                                display: 'block',
                              },
                              onError: function () {
                                setFailedBodyImages(function (prev) {
                                  var next = Object.assign({}, prev || {})
                                  next[index] = true
                                  return next
                                })
                              },
                            })
                          : h('div', { className: 'oa-muted' }, '第 ' + (index + 1) + ' 张图片没有可用地址'),
                      h(
                        'div',
                        { className: 'oa-toolbar' },
                        canEmbedBrowser
                          ? h(
                              ui.Btn,
                              {
                                variant: failed ? 'primary' : undefined,
                                size: 'sm',
                                onClick: function () {
                                  setImgModal(true)
                                },
                              },
                              failed ? '下载并查看图片（内置浏览器登录 OA）' : '重新下载图片'
                            )
                          : null,
                        source
                          ? h(ui.Btn, { size: 'sm', onClick: function () { OA.mcp.openExternal(source) } }, '在新窗口打开图片')
                          : null,
                        h(ui.Btn, { size: 'sm', onClick: function () { OA.mcp.openExternal(task.url) } }, '在 OA 中查看原文')
                      )
                    )
                  })
                )
              : null,
            h(
              'div',
              { className: 'oa-muted', style: { lineHeight: 1.7 } },
              '正文里的图片需要 OA 登录会话才能下载；点「下载并查看图片」用 DSH 内置浏览器登录 OA 一次，插件会把图片保存到本机并直接显示。'
            )
          )
        )
      : null

    var formPanel =
      isFreeCollab && !form.fields.length
        ? null
        : h(
            ui.Panel,
            { title: '表单内容（只读）', key: 'form' },
            load.loading && !load.data
              ? h(ui.Spinner, { block: true })
              : form.fields.length
                ? h(ui.FormView, { fields: form.fields, data: form.data, readonly: true })
                : h(ui.Empty, { title: '没有读到表单字段', hint: '网关可能只返回了审批信息，可看右侧审批历史' })
          )

    var attachPanel = h(
      ui.Panel,
      { title: '附件（' + attachments.length + '）', key: 'attach' },
      attachments.length
        ? h(
            'div',
            { className: 'oa-list' },
            attachments.map(function (attachment, index) {
              var row = attachment && typeof attachment === 'object' ? attachment : {}
              return h(
                'div',
                { key: 'att-' + index, className: 'oa-row' },
                h(
                  'span',
                  { className: 'oa-row-main' },
                  h('span', null, text(row.name || row.fileName, '未命名附件')),
                  row.size !== undefined && row.size !== null
                    ? h('span', { className: 'oa-row-meta' }, '大小 ' + text(row.size))
                    : null
                ),
                h('span', { className: 'oa-row-side' }, h(ui.Chip, { kind: 'idle' }, '附件'))
              )
            })
          )
        : h(
            'div',
            { className: 'oa-muted' },
            isFreeCollab ? '自由协同没有独立附件；正文里的图片见「正文」面板。' : '该单据没有附件；AI 审核会把「无附件」列为需关注项。'
          )
    )

    var historyPanel = h(
      ui.Panel,
      { title: '审批历史', extra: h('span', { className: 'oa-muted' }, history.length + ' 条'), key: 'history' },
      load.loading && !load.data ? h(ui.Spinner, { block: true }) : h(ui.Timeline, { items: timelineOf(history) })
    )

    var aiPanel = h(
      ui.Panel,
      {
        title: 'AI 审单助手',
        extra: h(ui.Btn, { size: 'sm', icon: OA.icons.ai, onClick: runAi }, ai ? '重新审核建议' : 'AI 审核建议'),
        key: 'ai',
      },
      h(AiBlock, {
        ai: ai,
        canFill: !submitted,
        onFill: function (value) {
          onChangeComment(value)
        },
      })
    )

    var approvalPanel = h(
      ui.Panel,
      { title: '审批处理', key: 'approval' },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        submitted
          ? h(ui.Alert, { kind: 'success' }, '这条待办已提交办理，可关闭抽屉查看刷新后的列表。')
          : null,
        h(ui.Textarea, {
          value: comment,
          rows: 3,
          placeholder: '填写审批意见（可选，驳回时建议写明原因）',
          onChange: onChangeComment,
        }),
        h(AttitudeBar, {
          value: attitude,
          disabled: Boolean(busy) || submitted,
          onChange: function (value) {
            setAttitude(value)
            if (armed) {
              setArmed('')
              setResult(null)
            }
          },
        }),
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h(
            'div',
            { className: 'oa-toolbar' },
            h(
              ui.Btn,
              { variant: 'primary', icon: OA.icons.check, disabled: Boolean(busy) || submitted, onClick: function () { submitDeal('approve') } },
              approveLabel
            ),
            h(
              ui.Btn,
              { variant: 'danger', icon: OA.icons.x, disabled: Boolean(busy) || submitted, onClick: function () { submitDeal('reject') } },
              rejectLabel
            )
          ),
          h(
            'div',
            { className: 'oa-muted' },
            submitted
              ? '已提交，不再重复提交。'
              : armed
                ? '已预演：确认无误后再点一次「确认' + (armed === 'approve' ? '同意' : '驳回') + '」才会真正提交。'
                : '第一次点击只做预演（dryRun），第二次点击才真正提交。'
          )
        ),
        result && safeList(result.results).length
          ? h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
              h('div', { className: 'oa-muted' }, result.dryRun ? '预演结果（未提交）' : '提交结果'),
              h(ResultList, { results: result.results, titleById: props.titleById || {} })
            )
          : null,
        result && !safeList(result.results).length
          ? h('div', { className: 'oa-muted' }, result.dryRun ? '预演已完成，接口没有返回逐条结果。' : '接口没有返回逐条结果。')
          : null,
        actions.length
          ? h(
              'div',
              { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } },
              h('span', { className: 'oa-muted' }, '可用动作：'),
              actions.map(function (action, index) {
                var row = action && typeof action === 'object' ? action : {}
                return h(ui.Chip, { key: 'act-' + index, kind: 'idle' }, text(row.label || row.key, '未命名动作'))
              })
            )
          : null
      )
    )

    var otherPanel = h(
      ui.Panel,
      { title: '其他动作', key: 'other' },
      h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        h(
          'div',
          { className: 'oa-toolbar' },
          h(ui.Btn, { size: 'sm', icon: OA.icons.clock, onClick: function () { setActionKind('urge') } }, '催办'),
          h(ui.Btn, { size: 'sm', icon: OA.icons.send, onClick: function () { setActionKind('transfer') } }, '移交'),
          h(ui.Btn, { size: 'sm', icon: OA.icons.back, onClick: function () { setActionKind('return') } }, '回退')
        ),
        h(
          'div',
          { className: 'oa-muted', style: { lineHeight: 1.7 } },
          '这三个能力是否可用取决于网关工具开放；未开放时只提示「能力暂不可用」，不会影响其他操作。'
        )
      )
    )

    var content
    if (load.loading && !load.data) {
      content = h(ui.Spinner, { block: true, text: '正在加载单据详情…' })
    } else if (load.error) {
      content = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        h(ui.Alert, { kind: 'error' }, '详情加载失败：' + text(load.error)),
        h(ui.Btn, { icon: OA.icons.refresh, onClick: load.reload }, '重新加载')
      )
    } else {
      content = h(
        'div',
        {
          style: {
            display: 'grid',
            gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,1fr)',
            gap: 14,
            alignItems: 'start',
          },
        },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 } }, infoPanel, bodyPanel, formPanel, attachPanel),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 } }, historyPanel, aiPanel, approvalPanel, otherPanel)
      )
    }

    return h(
      'div',
      {
        className: 'oa-modal-mask',
        style: { justifyContent: 'flex-end', alignItems: 'stretch', padding: 0 },
        onMouseDown: function (event) {
          if (event && event.target === event.currentTarget) props.onClose()
        },
      },
      h(
        'div',
        {
          className: 'oa-modal',
          style: { width: 'min(920px,96vw)', height: '100%', maxHeight: '100vh', borderRadius: 0 },
        },
        h(
          'div',
          { className: 'oa-modal-head' },
          h('div', { className: 'oa-modal-title' }, '待办详情 · 表单页助手'),
          h('span', { className: 'oa-muted' }, title),
          h(ui.IconBtn, { icon: OA.icons.x, title: '关闭', onClick: props.onClose })
        ),
        h('div', { className: 'oa-modal-body', style: { flex: 1, minHeight: 0, overflow: 'auto' } }, content)
      ),
      actionKind
        ? h(ActionModal, {
            key: 'action-' + actionKind,
            kind: actionKind,
            id: id,
            taskTitle: title,
            actions: actions,
            onClose: function () {
              setActionKind('')
            },
            onDone: function () {
              setActionKind('')
              if (props.onChanged) props.onChanged()
            },
          })
        : null,
      imgModal && OA.OaImageView
        ? h(OA.OaImageView, {
            key: 'oaimg',
            images: contentImages,
            url: task.url,
            onClose: function () {
              setImgModal(false)
            },
            onSaved: function () {
              setFailedBodyImages({})
              setImgTick(Date.now())
              setImgModal(false)
              OA.toast('正文图片已下载到本机，详情里已显示', 'success')
            },
          })
        : null
    )
  }

  // ---------------------------------------------------------------- 批量处理

  function BatchModal(props) {
    var ids = safeList(props.ids).map(String)
    var titleById = props.titleById || {}
    var commentState = useState('')
    var comment = commentState[0]
    var setComment = commentState[1]
    var attitudeState = useState('agree')
    var attitude = attitudeState[0]
    var setAttitude = attitudeState[1]
    var stepState = useState('edit')
    var step = stepState[0]
    var setStep = stepState[1]
    var previewState = useState(null)
    var preview = previewState[0]
    var setPreview = previewState[1]
    var resultsState = useState([])
    var results = resultsState[0]
    var setResults = resultsState[1]
    var progressState = useState('')
    var progress = progressState[0]
    var setProgress = progressState[1]
    var busyState = useState(false)
    var busy = busyState[0]
    var setBusy = busyState[1]
    var errorState = useState('')
    var error = errorState[0]
    var setError = errorState[1]

    function close() {
      if (busy) {
        OA.toast('正在提交，请稍候…', 'info')
        return
      }
      props.onClose()
    }

    function runPreview() {
      if (busy || !ids.length) return
      setBusy(true)
      setError('')
      OA.mcp
        .deal({
          affairIds: ids,
          action: DEAL_ACTION,
          comment: String(comment || '').trim(),
          attitude: attitude,
          dryRun: true,
        })
        .then(function (raw) {
          setBusy(false)
          var outcome = dealOutcome(raw)
          setPreview({ ok: outcome.ok, results: outcome.results })
          setStep('preview')
          OA.toast(outcome.ok ? '预演完成，确认后可提交' : '预演返回异常，请先看逐条结果', outcome.ok ? 'info' : 'error')
        })
        .catch(function (e) {
          setBusy(false)
          setError('预演失败：' + ((e && e.message) || '请求失败') + '（可返回修改后重试）')
          OA.toast('预演失败', 'error')
        })
    }

    function runSubmit() {
      if (busy || !ids.length) return
      setBusy(true)
      setError('')
      setStep('running')
      setResults([])
      var collected = []
      var chain = Promise.resolve()
      ids.forEach(function (affairId, index) {
        chain = chain.then(function () {
          setProgress(index + 1 + '/' + ids.length)
          return OA.mcp
            .deal({
              affairIds: [affairId],
              action: DEAL_ACTION,
              comment: String(comment || '').trim(),
              attitude: attitude,
              dryRun: false,
            })
            .then(function (raw) {
              var outcome = dealOutcome(raw)
              if (outcome.results.length) {
                outcome.results.forEach(function (row) {
                  collected.push({ affairId: row.affairId || affairId, ok: row.ok, message: row.message })
                })
              } else {
                collected.push({ affairId: affairId, ok: outcome.ok, message: outcome.ok ? '已提交' : '未成功' })
              }
            })
            .catch(function (e) {
              collected.push({ affairId: affairId, ok: false, message: (e && e.message) || '提交失败' })
            })
            .then(function () {
              setResults(collected.slice())
            })
        })
      })
      chain.then(function () {
        setBusy(false)
        setStep('done')
        setProgress(collected.length + '/' + ids.length)
        var success = collected.filter(function (row) {
          return row.ok === true
        }).length
        OA.toast('批量处理完成：成功 ' + success + ' 条，失败 ' + (collected.length - success) + ' 条', success === collected.length ? 'success' : 'error')
        collected.forEach(function (row) {
          OA.toast((row.ok ? '成功：' : '失败：') + text(row.message, row.ok ? '已提交' : '未成功'), row.ok ? 'success' : 'error')
        })
        if (typeof OA.session.refresh === 'function') OA.session.refresh()
        if (props.onDone) props.onDone()
      })
    }

    var body = []
    body.push(
      h(
        ui.Alert,
        { kind: 'warn', key: 'hint' },
        '将统一按下面的意见与态度处理勾选的 ' + ids.length + ' 条待办；先 dryRun 预演，确认后才逐条真实提交。'
      )
    )
    body.push(
      h(
        'div',
        { key: 'targets', className: 'oa-muted', style: { lineHeight: 1.7 } },
        '目标：' +
          ids
            .slice(0, 6)
            .map(function (id) {
              return '「' + text(titleById[id], '未命名待办') + '」'
            })
            .join('、') +
          (ids.length > 6 ? ' 等 ' + ids.length + ' 条' : '')
      )
    )

    if (step === 'edit') {
      body.push(h('div', { key: 'cmt' }, h(ui.Textarea, { value: comment, rows: 3, placeholder: '统一审批意见（可选）', onChange: setComment })))
      body.push(h('div', { key: 'att' }, h(AttitudeBar, { value: attitude, disabled: busy, onChange: setAttitude })))
    }

    if (step === 'preview' && preview) {
      body.push(
        h(
          'div',
          { key: 'prev', style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('div', { className: 'oa-muted' }, preview.ok ? '预演结果（全部通过，可以提交）' : '预演结果（存在未通过项）'),
          h(ResultList, { results: preview.results, titleById: titleById })
        )
      )
    }

    if (step === 'running' || step === 'done') {
      body.push(
        h(
          'div',
          { key: 'prog', className: 'oa-toolbar' },
          busy ? h(ui.Spinner, { text: '正在提交 ' + (progress || '0/' + ids.length) }) : h('span', { className: 'oa-muted' }, '已提交 ' + (progress || '0/' + ids.length)),
          h(ui.Chip, { kind: 'brand' }, progress || '0/' + ids.length)
        )
      )
      body.push(
        h(
          'div',
          { key: 'res', style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('div', { className: 'oa-muted' }, '逐条结果'),
          h(ResultList, { results: results, titleById: titleById, emptyText: '还没有完成任何一条' })
        )
      )
    }
    if (error) body.push(h(ui.Alert, { kind: 'error', key: 'err' }, error))

    var footer
    if (step === 'edit') {
      footer = [
        h(ui.Btn, { key: 'cancel', onClick: close, disabled: busy }, '取消'),
        h(ui.Btn, { key: 'preview', variant: 'primary', icon: OA.icons.ai, onClick: runPreview, disabled: busy }, busy ? '预演中…' : '预演（dryRun）'),
      ]
    } else if (step === 'preview') {
      footer = [
        h(ui.Btn, { key: 'back', onClick: function () { setStep('edit') }, disabled: busy }, '返回修改'),
        h(ui.Btn, { key: 'submit', variant: 'primary', icon: OA.icons.check, onClick: runSubmit, disabled: busy }, busy ? '提交中…' : '确认提交 ' + ids.length + ' 条'),
      ]
    } else if (step === 'running') {
      footer = [h(ui.Btn, { key: 'busy', disabled: true }, '提交中… ' + (progress || ''))]
    } else {
      footer = [h(ui.Btn, { key: 'close', variant: 'primary', onClick: close }, '关闭')]
    }

    return h(
      ui.Modal,
      { title: '批量处理 · ' + ids.length + ' 条待办', onClose: close, footer: footer, wide: true },
      body
    )
  }

  // ---------------------------------------------------------------- 页面主体

  function McpTodoPage(props) {
    var load = OA.useLoad(function () {
      return OA.mcp.todo('state=todo&limit=50')
    }, [])

    var tasks = useMemo(function () {
      return listOf(load.data)
    }, [load.data])

    var kindState = useState('all')
    var kind = kindState[0]
    var setKind = kindState[1]
    var tplState = useState('')
    var tpl = tplState[0]
    var setTpl = tplState[1]
    var pickedState = useState([])
    var picked = pickedState[0]
    var setPicked = pickedState[1]
    var activeState = useState('')
    var activeId = activeState[0]
    var setActiveId = activeState[1]
    // 批量处理的 ID 在打开弹窗时快照下来：提交后列表刷新不会把弹窗顶掉，结果能留在页面上
    var batchIdsState = useState([])
    var batchIds = batchIdsState[0]
    var setBatchIds = batchIdsState[1]

    /** 当前列表里去重的模板名，供「按模板」下拉使用。 */
    var templates = useMemo(function () {
      var seen = {}
      var list = []
      tasks.forEach(function (task) {
        if (!task) return
        var name = String(task.templateName || '').trim()
        if (name && !seen[name]) {
          seen[name] = true
          list.push(name)
        }
      })
      return list
    }, [tasks])

    /** 事项 ID → 标题，批量结果与一句话结果共用。 */
    var titleById = useMemo(function () {
      var map = {}
      tasks.forEach(function (task) {
        if (!task || task.id === undefined || task.id === null) return
        map[String(task.id)] = task.title || '未命名待办'
      })
      return map
    }, [tasks])

    var filtered = useMemo(function () {
      return tasks.filter(function (task) {
        if (!task) return false
        if (kind === 'overdue') return isOverdue(task)
        if (kind === 'today') return isTodayTask(task)
        if (kind === 'important') return isImportant(task)
        if (kind === 'template') return tpl ? String(task.templateName || '') === tpl : true
        return true
      })
    }, [tasks, kind, tpl])

    // 列表刷新后，已勾选但已不存在的 ID 要自动忽略
    var validPicked = picked.filter(function (key) {
      return tasks.some(function (task) {
        return String(task && task.id) === key
      })
    })

    var visibleKeys = filtered.map(function (task) {
      return String(task && task.id)
    })
    var allVisiblePicked =
      visibleKeys.length > 0 &&
      visibleKeys.every(function (key) {
        return validPicked.indexOf(key) >= 0
      })

    function togglePick(key) {
      setPicked(function (prev) {
        if (prev.indexOf(key) >= 0) {
          return prev.filter(function (item) {
            return item !== key
          })
        }
        return prev.concat([key])
      })
    }

    function toggleAll() {
      if (!visibleKeys.length) return
      if (allVisiblePicked) {
        setPicked(
          picked.filter(function (key) {
            return visibleKeys.indexOf(key) < 0
          })
        )
        return
      }
      var next = picked.slice()
      visibleKeys.forEach(function (key) {
        if (next.indexOf(key) < 0) next.push(key)
      })
      setPicked(next)
    }

    var oneTargets = validPicked.length ? validPicked : activeId ? [activeId] : []
    var oneTitles = oneTargets.map(function (key) {
      return titleById[key] || '事项 ' + key
    })

    var filterChips = [
      { key: 'all', label: '全部' },
      { key: 'overdue', label: '超期' },
      { key: 'today', label: '今天' },
      { key: 'important', label: '重要' },
      { key: 'template', label: '按模板' },
    ]

    var filterBar = h(
      'div',
      { className: 'oa-toolbar' },
      filterChips.map(function (item) {
        return h(
          ui.Btn,
          {
            key: item.key,
            size: 'sm',
            variant: kind === item.key ? 'primary' : 'ghost',
            onClick: function () {
              setKind(item.key)
              if (item.key === 'template' && !tpl && templates.length) setTpl(templates[0])
            },
          },
          item.label
        )
      }),
      kind === 'template'
        ? h(
            'div',
            { key: 'tpl', style: { width: 200 } },
            h(ui.Select, {
              value: tpl,
              options: templates.map(function (name) {
                return { label: name, value: name }
              }),
              placeholder: templates.length ? '选择模板' : '当前列表没有模板',
              onChange: function (value) {
                setTpl(value)
              },
            })
          )
        : null,
      h('span', { key: 'sum', className: 'oa-muted' }, '筛选出 ' + filtered.length + ' 项' + (validPicked.length ? ' · 已选 ' + validPicked.length + ' 项' : ''))
    )

    var body
    if (load.loading && !load.data) {
      body = h(ui.Spinner, { block: true, text: '正在从 MCP 网关加载待办…' })
    } else if (!tasks.length) {
      body = h(ui.Empty, {
        icon: OA.icons.todo,
        title: load.error ? '待办加载失败' : '暂无待办事项',
        hint: load.error ? '点右上角「刷新」重新加载；若网关未连通，等授权码配置好再试' : 'MCP 网关没有返回待办，去处理点别的吧',
      })
    } else if (!filtered.length) {
      body = h(ui.Empty, {
        icon: OA.icons.search,
        title: '没有符合筛选条件的待办',
        hint: '换个筛选条件，或点「全部」看看',
      })
    } else {
      body = h(
        'div',
        { className: 'oa-list' },
        filtered.map(function (task) {
          var key = String(task.id)
          var checked = validPicked.indexOf(key) >= 0
          var days = overdueDays(task)
          var overdue = isOverdue(task)
          var side = []
          if (overdue) {
            side.push(h(ui.Chip, { key: 'od', kind: 'danger' }, days !== null && days > 0 ? '超期 ' + days + ' 天' : '超期'))
          }
          if (isImportant(task)) side.push(h(ui.Chip, { key: 'imp', kind: 'warning' }, '重要'))
          if (!side.length) side.push(h('span', { key: 'ok', className: 'oa-muted' }, '正常'))
          return h(
            'div',
            {
              key: key,
              className: 'oa-row clickable',
              onClick: function () {
                setActiveId(key)
              },
            },
            h('input', {
              type: 'checkbox',
              checked: checked,
              style: { margin: '0 2px', flex: 'none' },
              onClick: function (event) {
                if (event && event.stopPropagation) event.stopPropagation()
              },
              onChange: function () {
                togglePick(key)
              },
            }),
            h(
              'span',
              { className: 'oa-row-main' },
              h('span', null, text(task.title, '未命名待办')),
              h(
                'span',
                { className: 'oa-row-meta' },
                text(task.templateName, isFreeCollabTask(task) ? '自由协同' : '未知模板') +
                  ' · 发起人 ' +
                  text(task.sender) +
                  ' · 到达 ' +
                  OA.fmt.dateTime(arrivalOf(task))
              )
            ),
            h('span', { className: 'oa-row-side' }, side)
          )
        })
      )
    }

    var listPanel = h(
      ui.Panel,
      {
        title: '待办列表',
        extra: h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8 } },
          load.loading && load.data ? h(ui.Spinner, { key: 'sp' }) : null,
          h('span', { key: 'cnt', className: 'oa-muted' }, filtered.length + ' / ' + tasks.length),
          h(
            ui.Btn,
            { key: 'all', size: 'sm', variant: 'ghost', disabled: !filtered.length, onClick: toggleAll },
            allVisiblePicked ? '取消全选' : '全选当前'
          )
        ),
      },
      body
    )

    var activeTask = tasks.filter(function (task) {
      return String(task && task.id) === activeId
    })[0]

    return h(
      ui.Page,
      {
        title: 'AI 待办',
        subtitle: '待办中心 2.0：筛选、一句话办理、批量处理与表单页助手（数据来自 MCP 网关）',
        actions: [
          h(ui.Chip, { key: 'count', kind: tasks.length ? 'brand' : 'idle' }, '待办 ' + tasks.length),
          h(ui.Btn, { key: 'refresh', icon: OA.icons.refresh, disabled: load.loading, onClick: load.reload }, '刷新'),
          h(
            ui.Btn,
            {
              key: 'batch',
              variant: 'primary',
              icon: OA.icons.check,
              disabled: !validPicked.length,
              onClick: function () {
                setBatchIds(validPicked.slice())
              },
            },
            validPicked.length ? '批量处理（' + validPicked.length + '）' : '批量处理'
          ),
        ],
      },
      load.error ? h(ui.Alert, null, '待办加载失败：' + text(load.error) + '（可点右上角「刷新」重试，已展示上次数据）') : null,
      filterBar,
      h(OneLinePanel, {
        targets: oneTargets,
        titles: oneTitles,
        titleById: titleById,
        onDone: load.reload,
      }),
      listPanel,
      activeId
        ? h(TaskDrawer, {
            key: 'drawer-' + activeId,
            id: activeId,
            task: activeTask,
            titleById: titleById,
            onClose: function () {
              setActiveId('')
            },
            onChanged: load.reload,
          })
        : null,
      batchIds.length
        ? h(BatchModal, {
            key: 'batch',
            ids: batchIds,
            titleById: titleById,
            onClose: function () {
              setBatchIds([])
              setPicked([])
            },
            onDone: function () {
              // 只刷新列表，不清空选中：弹窗要继续展示逐条结果
              load.reload()
            },
          })
        : null
    )
  }

  OA.pages['oa-mcp-todo'] = McpTodoPage
})();
