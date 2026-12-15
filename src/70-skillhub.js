/**
 * src/70-skillhub.js — 「SkillHub 技能市场」页签。
 *
 * 能力复用 dsh-skillhub 插件（Host 已经复制进本插件：skillhub.js + install.js），
 * 页面只跟同源路由打交道：
 *   GET  /dsh-skillhub/api/catalog?label=&refresh=1   技能目录（Host 缓存 5 分钟，refresh=1 强刷）
 *   POST /dsh-skillhub/api/install   { namespace, slug }  从 SkillHub 下载 ZIP 并装到 ~/.agents/skills
 *   GET  /dsh-skillhub/api/health    目录缓存健康状态（本页未用到，留给排查用）
 *
 * 注意：这里一律用**绝对路径 fetch**，不能走 OA.req（它前缀是 /dsh-ai，属于 MCP 网关）。
 *
 * 目录返回结构（Host normalizeSkill 之后）：
 *   { ok, source, fetchedAt, label, total, stale?, warning?,
 *     labels: [{ slug, displayName, type, count }],
 *     items:  [{ id, slug, namespace, displayName, nameZh, nameEn, summary,
 *                labels: [{ slug, displayName, type }], version,
 *                downloadCount, starCount, ratingAvg, ratingCount, updatedAt, url }] }
 * 安装返回结构：
 *   { ok, version, source, alreadyInstalled, name, path, files }
 *   失败：{ ok:false, code, error }（非 2xx）
 */

;(function () {
  var h = OA.h
  var ui = OA.ui
  var useState = OA.React.useState
  var useEffect = OA.React.useEffect
  var useRef = OA.React.useRef

  var CATALOG_URL = '/dsh-skillhub/api/catalog'
  var INSTALL_URL = '/dsh-skillhub/api/install'
  var PAGE_SIZE = 15
  var LABEL_ALL = ''
  /** Host 侧 isValidLabel 的白名单：标签 slug 必须是 a-z0-9 + 短横线，否则 400。 */
  var LABEL_RE = /^[a-z0-9][a-z0-9-]{0,63}$/

  // ---------------------------------------------------------------- 小工具

  /** 转成可见字符串：空值一律兜底，保证不把 undefined 渲染到界面。 */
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

  /** 单行截断：描述太长时保留前 n 个字（中文按 1 个字算，够用）。 */
  function clip(value, max) {
    var raw = text(value, '')
    if (!raw) return ''
    return raw.length > max ? raw.slice(0, max) + '…' : raw
  }

  /** 超时保护：Host 侧拉到 SkillHub 失败会 502，但网络卡住时别让页面一直转圈。 */
  function withTimeout(promise, ms, message) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        reject(new Error(message))
      }, ms)
      Promise.resolve(promise).then(
        function (value) {
          clearTimeout(timer)
          resolve(value)
        },
        function (error) {
          clearTimeout(timer)
          reject(error)
        }
      )
    })
  }

  /** 读一段 JSON 响应：非 2xx 或 ok!==true 一律抛中文错误。 */
  function readJson(response) {
    return response.text().then(function (raw) {
      var body = null
      if (raw) {
        try {
          body = JSON.parse(raw)
        } catch (e) {
          body = null
        }
      }
      if (!response.ok || !body || body.ok !== true) {
        var reason = ''
        if (body) reason = text(body.error || body.message, '')
        if (!reason) reason = 'HTTP ' + response.status
        throw new Error(reason)
      }
      return body
    })
  }

  /** 拉技能目录。label 为空表示「全部」；force 为真时让 Host 强刷 SkillHub。 */
  function fetchCatalog(label, force) {
    var params = []
    if (label) params.push('label=' + encodeURIComponent(label))
    if (force) params.push('refresh=1')
    var url = CATALOG_URL + (params.length ? '?' + params.join('&') : '')
    return withTimeout(
      fetch(url, { cache: 'no-store', headers: { accept: 'application/json' } }).then(readJson, function () {
        throw new Error('无法连接 Host（/dsh-skillhub/api/catalog）')
      }),
      45000,
      '读取 SkillHub 目录超时'
    )
  }

  /** 安装一个技能：body 与 dsh-skillhub 客户端一致。 */
  function installSkill(skill) {
    return withTimeout(
      fetch(INSTALL_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ namespace: skill.namespace, slug: skill.slug }),
      }).then(readJson, function () {
        throw new Error('无法连接 Host（/dsh-skillhub/api/install）')
      }),
      120000,
      '安装超时（技能包较大或网络较慢）'
    )
  }

  // ---------------------------------------------------------------- 数据归一化

  function normalizeLabel(raw) {
    var item = raw && typeof raw === 'object' ? raw : {}
    var slug = text(item.slug, '')
    if (!slug) return null
    return {
      slug: slug,
      displayName: text(item.displayName, slug),
      type: text(item.type, ''),
      count: num(item.count),
    }
  }

  /** 把 Host 的 item 归一化成页面只依赖的字段（缺字段给兜底，不炸渲染）。 */
  function normalizeSkill(raw) {
    var item = raw && typeof raw === 'object' ? raw : {}
    var namespace = text(item.namespace, 'global')
    var slug = text(item.slug, '')
    var names = Array.isArray(item.labels) ? item.labels.map(normalizeLabel).filter(Boolean) : []
    var nameZh = text(item.nameZh, text(item.displayName, slug))
    var nameEn = text(item.nameEn, '')
    return {
      key: namespace + '/' + (slug || text(item.id, 'unknown')),
      id: item.id,
      namespace: namespace,
      slug: slug,
      nameZh: text(nameZh, '未命名技能'),
      nameEn: nameEn && nameEn !== nameZh ? nameEn : '',
      summary: text(item.summary, ''),
      labels: names,
      version: text(item.version, ''),
      updatedAt: text(item.updatedAt, ''),
      downloadCount: num(item.downloadCount),
    }
  }

  /** 搜索匹配：名称（中/英）、slug、命名空间、描述、标签。 */
  function matches(skill, needle) {
    if (!needle) return true
    var haystack = [
      skill.nameZh,
      skill.nameEn,
      skill.namespace,
      skill.slug,
      skill.summary,
      skill.labels
        .map(function (label) {
          return label.displayName + ' ' + label.slug
        })
        .join(' '),
    ]
      .join(' ')
      .toLowerCase()
    return haystack.indexOf(needle) >= 0
  }

  // ---------------------------------------------------------------- 页面

  function SkillHubPage() {
    var forceRef = useRef(false)

    var labelPair = useState(LABEL_ALL)
    var activeLabel = labelPair[0]
    var setActiveLabel = labelPair[1]

    var queryPair = useState('')
    var query = queryPair[0]
    var setQuery = queryPair[1]

    var pagePair = useState(0)
    var page = pagePair[0]
    var setPage = pagePair[1]

    var installingPair = useState({})
    var installing = installingPair[0] || {}
    var setInstalling = installingPair[1]

    var resultPair = useState({})
    var results = resultPair[0] || {}
    var setResults = resultPair[1]

    // 目录：按标签服务端过滤（SkillHub 列表接口不返回每条 skill 的标签，本地筛不了）。
    var load = OA.useLoad(function () {
      var force = forceRef.current === true
      forceRef.current = false
      return fetchCatalog(activeLabel, force)
    }, [activeLabel])

    // 搜索词 / 标签变化 → 回到第一页（页码不放进依赖，避免翻页又触发）。
    useEffect(
      function () {
        setPage(0)
      },
      [query, activeLabel]
    )

    var data = load.data || null
    var loading = load.loading !== false
    var error = text(load.error, '')

    var labels = data && Array.isArray(data.labels) ? data.labels.map(normalizeLabel).filter(Boolean) : []
    var allItems = data && Array.isArray(data.items) ? data.items.map(normalizeSkill) : []

    /**
     * 当前标签徽标。SkillHub 的列表接口一般不下发每条技能的 labels，
     * 所以按标签筛选时用「当前标签」补齐行内 chip，保证标签信息不会整行缺失。
     */
    var activeLabelChip = null
    if (activeLabel) {
      activeLabelChip =
        labels.filter(function (label) {
          return label.slug === activeLabel
        })[0] || { slug: activeLabel, displayName: activeLabel, type: '', count: 0 }
    }
    // Host 返回的 label 与当前选中的标签一致，才说明这份数据是当前筛选的结果。
    var labelApplied = Boolean(data) && text(data.label, '') === activeLabel

    var needle = text(query, '').toLowerCase()
    var filtered = needle
      ? allItems.filter(function (skill) {
          return matches(skill, needle)
        })
      : allItems

    var totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
    var safePage = Math.min(Math.max(0, page), totalPages - 1)
    var pageItems = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE)

    /** 刷新：第一次点会让 Host 强刷 SkillHub 缓存，之后走 5 分钟缓存。 */
    function refresh() {
      forceRef.current = true
      load.reload()
    }

    function clearSearch() {
      setQuery('')
    }

    function goPage(next) {
      setPage(Math.max(0, Math.min(next, totalPages - 1)))
    }

    /** 安装：按钮转「安装中…」，结果走 toast + 行内「已安装」标记。 */
    function runInstall(skill) {
      var key = skill.key
      if (installing[key]) return
      setInstalling(function (prev) {
        var next = Object.assign({}, prev || {})
        next[key] = true
        return next
      })
      OA.toast('开始安装「' + skill.nameZh + '」，下载并解压技能包…', 'info')

      Promise.resolve()
        .then(function () {
          return installSkill(skill)
        })
        .then(function (payload) {
          var version = text(payload && payload.version, '')
          var already = Boolean(payload && payload.alreadyInstalled)
          var name = text(payload && payload.name, skill.slug)
          setResults(function (prev) {
            var next = Object.assign({}, prev || {})
            next[key] = { ok: true, text: already ? '已存在' : '已安装', version: version, path: text(payload && payload.path, '') }
            return next
          })
          OA.toast(
            already
              ? '「' + skill.nameZh + '」已经安装过（技能目录里已有「' + name + '」），未覆盖。'
              : '「' + skill.nameZh + '」安装完成' + (version ? '（v' + version + '）' : '') + '，新会话即可使用。',
            'success'
          )
        })
        .then(null, function (e) {
          OA.toast('「' + skill.nameZh + '」安装失败：' + text(e && e.message, '未知错误'), 'error')
        })
        .then(function () {
          setInstalling(function (prev) {
            var next = Object.assign({}, prev || {})
            delete next[key]
            return next
          })
        })
    }

    // ------------------------------------------------------------ 顶部：标题 + 刷新

    var subtitleParts = ['数据来源 skillhub.seeyon.com']
    if (data) {
      subtitleParts.push('共 ' + allItems.length + ' 个技能')
      if (activeLabel) {
        var hitLabel = labels.filter(function (label) {
          return label.slug === activeLabel
        })[0]
        subtitleParts.push('标签：' + text(hitLabel && hitLabel.displayName, activeLabel))
      }
      if (data.fetchedAt) subtitleParts.push('目录更新于 ' + OA.fmt.dateTime(data.fetchedAt))
      if (data.stale) subtitleParts.push('当前为缓存数据')
    } else {
      subtitleParts.push('正在读取技能目录…')
    }

    var actions = [
      h(
        ui.Btn,
        { key: 'refresh', variant: 'primary', icon: OA.icons.refresh, disabled: loading, onClick: refresh },
        loading ? '刷新中…' : '刷新'
      ),
    ]

    // ------------------------------------------------------------ 搜索 + 标签筛选

    var chipNodes = [
      h(
        'button',
        {
          key: 'label-all',
          type: 'button',
          className: 'oa-suggest-chip',
          title: '全部技能',
          style:
            activeLabel === LABEL_ALL
              ? { borderColor: 'var(--oa-brand)', color: 'var(--oa-brand)', background: 'rgba(27,110,243,.08)', fontWeight: 600 }
              : undefined,
          onClick: function () {
            setActiveLabel(LABEL_ALL)
          },
        },
        '全部' + (data && allItems.length && activeLabel === LABEL_ALL ? ' · ' + allItems.length : '')
      ),
    ]

    labels.forEach(function (label) {
      // Host 只接受小写短横线标签；不合格的标签不渲染，避免点了必 400。
      if (!LABEL_RE.test(label.slug)) return
      var active = label.slug === activeLabel
      var suffix = label.count > 0 ? ' · ' + label.count : ''
      chipNodes.push(
        h(
          'button',
          {
            key: 'label-' + label.slug,
            type: 'button',
            className: 'oa-suggest-chip',
            title: label.displayName + (label.count > 0 ? '（' + label.count + ' 个技能）' : ''),
            style: active
              ? { borderColor: 'var(--oa-brand)', color: 'var(--oa-brand)', background: 'rgba(27,110,243,.08)', fontWeight: 600 }
              : undefined,
            onClick: function () {
              setActiveLabel(active ? LABEL_ALL : label.slug)
            },
          },
          label.displayName + suffix
        )
      )
    })

    var toolbar = h(
      'div',
      { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
      h(
        'div',
        { className: 'oa-toolbar' },
        h(
          'div',
          { className: 'oa-search' },
          h('span', { className: 'icon' }, OA.icons.search(15)),
          h(ui.Input, {
            value: query,
            placeholder: '搜索技能名称 / 描述 / 标签…',
            onChange: setQuery,
          })
        ),
        query
          ? h(ui.Btn, { key: 'clear', size: 'sm', onClick: clearSearch }, '清除搜索')
          : null,
        h('span', { className: 'oa-muted' }, data ? '匹配 ' + filtered.length + ' / ' + allItems.length : '')
      ),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } }, chipNodes)
    )

    // ------------------------------------------------------------ 列表三种状态

    var listBody

    if (error && !data) {
      // 三态 · 错误
      listBody = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h(ui.Alert, { kind: 'error' }, '技能目录加载失败：' + error),
        h(
          'div',
          { className: 'oa-muted', style: { lineHeight: 1.9 } },
          '· 目录由 Host 侧代理 skillhub.seeyon.com，需要能访问外网；',
          h('br', null),
          '· 路由为 /dsh-skillhub/api/catalog（本插件内置 Host）；',
          h('br', null),
          '· 稍等片刻后点「重试」，或点右上角「刷新」强制重拉。'
        ),
        h(
          'div',
          { className: 'oa-toolbar' },
          h(ui.Btn, { variant: 'primary', icon: OA.icons.refresh, onClick: refresh }, '重试')
        )
      )
    } else if (loading && !data) {
      // 三态 · 加载中
      listBody = h(ui.Spinner, { block: true, text: '正在读取 SkillHub 技能目录…' })
    } else if (!filtered.length) {
      // 三态 · 空
      var hasSourceItems = allItems.length > 0
      listBody = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' } },
        h(ui.Empty, {
          icon: OA.icons.layers,
          title: hasSourceItems ? '没有匹配的技能' : 'SkillHub 暂无可展示的技能',
          hint: hasSourceItems
            ? '换个关键词，或者把标签切回「全部」再试。'
            : '目录返回为空，可能 SkillHub 暂时没有发布技能；点「刷新」再试。',
        }),
        hasSourceItems
          ? h(
              'div',
              { className: 'oa-toolbar' },
              query ? h(ui.Btn, { size: 'sm', onClick: clearSearch }, '清除搜索') : null,
              activeLabel ? h(ui.Btn, { size: 'sm', onClick: function () { setActiveLabel(LABEL_ALL) } }, '回到全部') : null
            )
          : h(ui.Btn, { variant: 'primary', icon: OA.icons.refresh, onClick: refresh }, '刷新')
      )
    } else {
      // 正常：一行一个技能
      listBody = h(
        'div',
        { className: 'oa-list' },
        pageItems.map(function (skill) {
          var isInstalling = Boolean(installing[skill.key])
          var result = results[skill.key]
          var done = Boolean(result && result.ok)

          var titleNode = h(
            'span',
            { style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 } },
            h('span', { style: { fontWeight: 600, wordBreak: 'break-word' } }, skill.nameZh),
            skill.nameEn
              ? h('span', { className: 'oa-muted', style: { fontSize: 11, wordBreak: 'break-word' } }, skill.nameEn)
              : null
          )

          var meta = [
            h(
              'span',
              {
                key: 'summary',
                title: skill.summary || '暂无简介',
                style: {
                  flex: '1 1 100%',
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
              },
              clip(skill.summary, 120) || '暂无简介'
            ),
          ]

          var rowLabels = skill.labels.slice(0, 3)
          if (!rowLabels.length && activeLabelChip && labelApplied) {
            // 列表接口没给每条技能的标签：在当前标签视图里用当前标签补齐。
            rowLabels = [activeLabelChip]
          }
          rowLabels.forEach(function (label) {
            meta.push(h(ui.Chip, { key: 'label-' + label.slug, kind: 'idle' }, text(label.displayName, label.slug)))
          })

          if (skill.updatedAt) meta.push(h('span', { key: 'updated' }, '更新 ' + OA.fmt.date(skill.updatedAt)))
          if (skill.downloadCount > 0) meta.push(h('span', { key: 'downloads' }, '下载 ' + skill.downloadCount))

          var side = []
          side.push(
            h(ui.Chip, { key: 'version', kind: 'brand' }, skill.version ? 'v' + skill.version : '无版本')
          )
          if (done) side.push(h(ui.Chip, { key: 'installed', kind: 'success' }, text(result.text, '已安装')))
          side.push(
            h(
              ui.Btn,
              {
                key: 'install',
                variant: done ? undefined : 'primary',
                size: 'sm',
                icon: done ? OA.icons.check : undefined,
                disabled: isInstalling || done,
                title: done
                  ? '已安装到 ' + text(result.path, '~/.agents/skills')
                  : '从 SkillHub 下载并安装到 ~/.agents/skills',
                onClick: function () {
                  runInstall(skill)
                },
              },
              isInstalling ? '安装中…' : done ? '已安装' : '安装'
            )
          )

          return h(ui.Row, {
            key: skill.key,
            title: titleNode,
            meta: meta,
            side: side,
          })
        })
      )
    }

    // ------------------------------------------------------------ 分页

    var pager =
      !error && filtered.length
        ? h(
            'div',
            { className: 'oa-toolbar', style: { justifyContent: 'space-between', paddingTop: 12 } },
            h(
              'span',
              { className: 'oa-muted' },
              '第 ' + (safePage + 1) + ' / ' + totalPages + ' 页 · 共 ' + filtered.length + ' 条' + (needle ? '（搜索匹配）' : '') + ' · 每页 ' + PAGE_SIZE + ' 条'
            ),
            h(
              'div',
              { style: { display: 'flex', gap: 8, alignItems: 'center' } },
              h(
                ui.Btn,
                { key: 'prev', size: 'sm', disabled: safePage <= 0 || loading, onClick: function () { goPage(safePage - 1) } },
                '上一页'
              ),
              h(
                ui.Btn,
                { key: 'next', size: 'sm', disabled: safePage >= totalPages - 1 || loading, onClick: function () { goPage(safePage + 1) } },
                '下一页'
              )
            )
          )
        : null

    // ------------------------------------------------------------ 组装

    var staleBanner =
      data && data.stale
        ? h(ui.Alert, { kind: 'warn' }, '刷新失败，当前展示的是 Host 缓存目录：' + text(data.warning, 'SkillHub 暂时不可达'))
        : null

    var installHint = h(
      'div',
      { className: 'oa-muted', style: { lineHeight: 1.8 } },
      '安装会把技能包解压到当前用户的技能目录（~/.agents/skills），装完在新会话里可用；技能属于第三方指令，请自行确认来源。'
    )

    return h(
      ui.Page,
      { title: 'SkillHub 技能市场', subtitle: subtitleParts.join(' · '), actions: actions },
      h(ui.Panel, { title: '找技能' }, toolbar),
      staleBanner,
      h(
        ui.Panel,
        {
          title: '技能列表',
          extra: [
            data ? h(ui.Chip, { key: 'total', kind: 'idle' }, '共 ' + allItems.length + ' 个') : null,
            data && needle ? h(ui.Chip, { key: 'match', kind: 'brand' }, '匹配 ' + filtered.length + ' 个') : null,
          ],
        },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } }, listBody, pager, installHint)
      )
    )
  }

  OA.pages['oa-skillhub'] = SkillHubPage
})();
