/**
 * src/10-shell.js — 外壳：单入口「致远工作台」+ 面板内顶部页签。
 *
 * 左侧栏只有一个入口（oa-wb），进去后面板内部用页签切换五个页面：
 *   AI 待办(oa-mcp-todo) / AI 发起(oa-mcp-start) / 待开会议(oa-meetings) / SkillHub(oa-skillhub) / 连接设置(oa-connect)
 * 页签条最右侧还有一颗「浅色/深色」切换按钮（主题 store 见 00-runtime.js 的 OA.theme）。
 *
 * 切换链路：
 *   TabBar 点击  或  页面里的 OA.nav(ctx, pageId)
 *     → tab store（模块级变量 + 订阅）
 *     → 页签组件用 useTab() 订阅后重渲染（只换内容区，不换面板）
 *
 * 页面文件（26-mcp-home / 30-meetings / 36-mcp-todo / 66-mcp-start / 96-connect）保持原样：
 * 它们里的 OA.nav(ctx, 'oa-mcp-todo') / OA.nav(ctx, 'oa-start') 等调用直接切页签；
 * 历史 id 走 LEGACY_TAB_ALIAS 映射（含已下线的「AI 工作台」页签 oa-mcp-home），
 * 映射不到的 id（oa-done / oa-mine / …）直接忽略。
 */

;(function () {
  var h = OA.h
  var ui = OA.ui
  var useEffect = OA.React.useEffect
  var useState = OA.React.useState

  // ---------------------------------------------------------------- 单入口

  /** 左侧栏只保留一个入口：点进去就是「致远工作台」，内部再用页签切页面。 */
  OA.PANELS = [{ id: 'oa-wb', label: '致远工作台', icon: 'home', order: 10 }]

  // ---------------------------------------------------------------- 页签定义

  /** 默认页签：打开即落在「AI 待办」（原 AI 工作台页签已下线，页面文件保留不删）。 */
  var DEFAULT_TAB = 'oa-mcp-todo'

  /** 面板内的页签，顺序即顶部展示顺序；badge:true 表示允许显示待办角标。 */
  var TABS = [
    { id: 'oa-mcp-todo', label: 'AI 待办', icon: 'todo', badge: true, hint: '办理 · 批量 · 催办' },
    { id: 'oa-mcp-start', label: 'AI 发起', icon: 'send', hint: '模板 · 草稿 · 提交' },
    { id: 'oa-meetings', label: '待开会议', icon: 'clock', hint: '待开 · 时间 · 地点' },
    { id: 'oa-skillhub', label: 'SkillHub', icon: 'layers', hint: '技能市场 · 一键安装' },
    { id: 'oa-connect', label: '连接设置', icon: 'user', hint: '网关 · 授权码 · VPN' },
  ]
  OA.TABS = TABS

  var TAB_INDEX = {}
  TABS.forEach(function (tab) {
    TAB_INDEX[tab.id] = tab
  })

  /**
   * 兼容旧入口 id：页面里历史遗留的 OA.nav(ctx, 'oa-home' / 'oa-todo' / 'oa-start')
   * 仍然能落到对应页签。「AI 工作台」页签已下线，但 oa-home / oa-mcp-home 两个旧 id
   * 仍然可用 —— 统一落到 oa-mcp-todo，不会出现「点了没反应」。
   * 不在此表里的 id 视为未知，直接忽略（不报错、不换页）。
   */
  var LEGACY_TAB_ALIAS = {
    'oa-home': 'oa-mcp-todo',
    'oa-mcp-home': 'oa-mcp-todo',
    'oa-todo': 'oa-mcp-todo',
    'oa-start': 'oa-mcp-start',
  }

  /** 任意 id → 页签 id；未知 id 返回空串，表示忽略。 */
  function resolveTabId(pageId) {
    var raw = String(pageId === undefined || pageId === null ? '' : pageId).trim()
    if (!raw) return ''
    if (TAB_INDEX[raw]) return raw
    var alias = LEGACY_TAB_ALIAS[raw]
    if (alias && TAB_INDEX[alias]) return alias
    return ''
  }

  // ---------------------------------------------------------------- 页签 store
  // 模块级单实例：面板重渲染、页签组件卸载重挂都不会丢当前页签。

  var activeTabId = DEFAULT_TAB
  var tabListeners = []
  var userPickedTab = false

  function getTab() {
    return activeTabId
  }

  function emitTab() {
    var id = activeTabId
    tabListeners.slice().forEach(function (fn) {
      try {
        fn(id)
      } catch (e) {
        // 单个订阅者出错不影响其他组件
      }
    })
  }

  function subscribeTab(fn) {
    if (typeof fn !== 'function') return function () {}
    tabListeners.push(fn)
    return function () {
      var i = tabListeners.indexOf(fn)
      if (i >= 0) tabListeners.splice(i, 1)
    }
  }

  /**
   * 切页签：只改 store（+ 通知订阅者），不碰面板选择。
   * @returns {boolean} 是否命中有效页签（未知 id 返回 false，不做任何事）
   */
  function setTab(pageId, opts) {
    var next = resolveTabId(pageId)
    if (!next) return false
    if (opts && opts.fromUser) userPickedTab = true
    if (next === activeTabId) return true
    activeTabId = next
    emitTab()
    return true
  }

  /** 对外暴露的页签 API（页面想显式切页签可以用；语义与 OA.nav 一致）。 */
  OA.tab = {
    get: getTab,
    set: function (pageId) {
      return setTab(pageId, { fromUser: true })
    },
    subscribe: subscribeTab,
    tabs: TABS,
    defaultId: DEFAULT_TAB,
  }

  /**
   * OA.nav 语义：原来是「点左侧入口换面板」，现在是「切本面板内的页签」。
   * ctx 仅用于保持旧调用签名（页面里都是 OA.nav(ctx, 'oa-...')），这里不再用 layout。
   */
  OA.nav = function (ctx, pageId) {
    return setTab(pageId, { fromUser: true })
  }

  /** 页签状态 hook：订阅 store，OA.nav 改 store 后自动重渲染。 */
  function useTab() {
    var pair = useState(getTab)
    var active = pair[0]
    var setId = pair[1]
    useEffect(function () {
      // 订阅前先同步一次，避免「挂载到订阅建立之间 store 已经变了」丢更新
      setId(getTab())
      return subscribeTab(setId)
    }, [])
    return active
  }

  // ---------------------------------------------------------------- 页签角标

  /** 接口返回可能是数组，也可能包一层 {items} / {data:{items}}，统一数出条数。 */
  function countOf(payload) {
    if (Array.isArray(payload)) return payload.length
    if (!payload || typeof payload !== 'object') return 0
    var keys = ['items', 'tasks', 'list', 'rows', 'data', 'result', 'results']
    for (var i = 0; i < keys.length; i += 1) {
      var value = payload[keys[i]]
      if (Array.isArray(value)) return value.length
      if (value && typeof value === 'object') {
        var inner = value.items || value.tasks || value.list || value.rows
        if (Array.isArray(inner)) return inner.length
      }
    }
    if (typeof payload.total === 'number' && payload.total >= 0) return payload.total
    return 0
  }

  /**
   * 待办角标（可选能力）：网关连通时读一次待办条数，之后每分钟刷新；
   * 读不到（网关未连通 / 无授权码 / 接口失败）就返回 0 —— 页签上不显示角标。
   */
  function useTodoBadge() {
    var session = OA.useSession() || {}
    var pair = useState(0)
    var count = pair[0]
    var setCount = pair[1]

    useEffect(function () {
      var alive = true
      function probe() {
        OA.mcp
          .health()
          .then(function (health) {
            if (!alive) return null
            if (!health || health.ok !== true) {
              setCount(0)
              return null
            }
            return OA.mcp.todo('state=todo&limit=100').then(function (raw) {
              if (alive) setCount(countOf(raw))
            })
          })
          .catch(function () {
            if (alive) setCount(0)
          })
      }
      probe()
      var timer = setInterval(probe, 60000)
      return function () {
        alive = false
        clearInterval(timer)
      }
    }, [])

    var fromSession = Number(session.todoCount) || 0
    return count || fromSession
  }

  // ---------------------------------------------------------------- 顶部页签条

  /** 内联 SVG（不写 <style>、不碰 DOM）：太阳 = 浅色，月亮 = 深色。 */
  function themeSvg(children) {
    return h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, children)
  }

  function sunIcon() {
    return themeSvg([
      h('circle', { key: 'c', cx: 12, cy: 12, r: 4.1, stroke: 'currentColor', strokeWidth: 1.7 }),
      h('path', {
        key: 'r',
        d: 'M12 2.6v2.3M12 19.1v2.3M2.6 12h2.3M19.1 12h2.3M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4L17 7M7 17l-1.6 1.6',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
      }),
    ])
  }

  function moonIcon() {
    return themeSvg([
      h('path', {
        key: 'm',
        d: 'M20 14.6A8.3 8.3 0 0 1 9.4 4a8.4 8.4 0 1 0 10.6 10.6z',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }),
    ])
  }

  /**
   * 页签条最右侧的深浅色切换：图标显示当前主题（太阳=浅色，月亮=深色），
   * 点击在浅色/深色之间切换（= 记为手动选择，写 localStorage['wb2-theme']）。
   */
  function ThemeToggle() {
    var theme = OA.useTheme()
    var dark = theme === 'dark'
    var source = OA.theme.isManual() ? '' : '（跟随系统）'
    return h(ui.IconBtn, {
      icon: dark ? moonIcon : sunIcon,
      title: (dark ? '当前深色' : '当前浅色') + source + '，点击切换到' + (dark ? '浅色' : '深色'),
      onClick: function () {
        var next = OA.theme.toggle()
        OA.toast(next === 'dark' ? '已切换到深色模式' : '已切换到浅色模式', 'success')
      },
    })
  }

  /** 顶部页签条：当前页签用 primary 高亮，「AI 待办」可带待办角标，最右侧是深浅色切换。 */
  function TabBar(props) {
    var active = useTab()
    var todoCount = useTodoBadge()
    var current = TAB_INDEX[active] || {}
    return h(
      'div',
      {
        className: 'oa-toolbar',
        style: {
          flex: 'none',
          gap: 6,
          padding: '10px 22px 9px',
          borderBottom: '1px solid var(--oa-line)',
          background: 'var(--oa-surface)',
        },
      },
      TABS.map(function (tab) {
        var isActive = tab.id === active
        var children = [h('span', { key: 'label' }, tab.label)]
        if (tab.badge && todoCount > 0) {
          children.push(
            h('span', { key: 'badge', className: 'oa-badge', style: { marginLeft: 2 } }, todoCount > 99 ? '99+' : String(todoCount))
          )
        }
        return h(
          ui.Btn,
          {
            key: tab.id,
            size: 'sm',
            variant: isActive ? 'primary' : 'ghost',
            icon: OA.icons[tab.icon],
            title: tab.label + (tab.hint ? '：' + tab.hint : ''),
            onClick: function () {
              setTab(tab.id, { fromUser: true })
            },
          },
          children
        )
      }),
      h('span', { key: 'hint', className: 'oa-muted', style: { marginLeft: 'auto', paddingLeft: 6 } }, current.hint || ''),
      h(ThemeToggle, { key: 'theme' })
    )
  }

  // ---------------------------------------------------------------- 页面级错误边界

  /** 页面级错误边界：某个页签的页面崩了，不能把整个工作台搞白。 */
  var ErrorBoundary = (function () {
    function Boundary(props) {
      OA.React.Component.call(this, props)
      this.state = { error: null }
    }
    Boundary.prototype = Object.create(OA.React.Component.prototype)
    Boundary.prototype.constructor = Boundary
    Boundary.prototype.componentDidCatch = function (error) {
      this.setState({ error: error })
    }
    Boundary.prototype.render = function () {
      if (this.state.error) {
        return h(
          'div',
          { className: 'oa-root', 'data-oa-theme': OA.theme.get(), style: { padding: 24 } },
          h(OA.ui.Alert, { kind: 'error' }, '这个页面渲染失败了：' + ((this.state.error && this.state.error.message) || '未知错误')),
          h(
            'div',
            { style: { marginTop: 12 } },
            h(
              OA.ui.Btn,
              {
                onClick: function () {
                  this.setState({ error: null })
                }.bind(this),
              },
              '重试'
            )
          )
        )
      }
      return this.props.children
    }
    return Boundary
  })()

  /** 页签指向的页面还没注册时的兜底（正常不会出现）。 */
  function MissingPage(props) {
    return h(
      'div',
      { style: { padding: 24, display: 'flex', flexDirection: 'column', gap: 12 } },
      h(ui.Alert, { kind: 'warn' }, '页签「' + props.pageId + '」对应的页面还没加载'),
      h(
        ui.Btn,
        {
          onClick: function () {
            setTab(DEFAULT_TAB, { fromUser: true })
          },
        },
        '回到 AI 待办'
      )
    )
  }

  /**
   * 工作台面板：顶部页签条 + 内容区。
   * 结构：oa-root → 页签条 → .oa-page-body（内容区）
   * 页面组件自带 ui.Page 标题，这里不再套重复标题。
   */
  function WorkspacePage(props) {
    var ctx = props && props.ctx ? props.ctx : null
    var active = useTab()
    var theme = OA.useTheme()
    var page = OA.pages[active]
    return h(
      'div',
      // data-oa-theme 是深色样式的唯一开关：只在 .oa-root 上生效，不碰宿主 DOM / 主题
      { className: 'oa-root', 'data-oa-theme': theme },
      h(TabBar, { key: 'tabs', ctx: ctx }),
      h(
        'div',
        // 内容区自己负责滚动：页面按自然高度铺开，外层滚，避免被宿主容器裁掉
        { className: 'oa-pane' },
        page ? h(ErrorBoundary, { key: active }, h(page, { ctx: ctx })) : h(MissingPage, { pageId: active })
      ),
      h(OA.ui.Toasts, { key: 'toasts' })
    )
  }

  // ---------------------------------------------------------------- 左侧入口图标

  function PanelIcon(props) {
    var session = OA.useSession()
    var icon = OA.icons[props.icon] || OA.icons.doc
    var count = props.badge && session.loggedIn ? Number(session.todoCount) || 0 : 0
    return h(
      'span',
      { className: 'oa-rel', style: { width: '100%', height: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' } },
      icon(16),
      count > 0 ? h('span', { className: 'oa-badge oa-side-dot' }, count > 99 ? '99+' : String(count)) : null
    )
  }

  // ---------------------------------------------------------------- 连接门
  // MCP 模式没有 OA 账号登录：连接状态取决于网关 + 授权码，所以门是「连接设置」。
  function ConnGate() {
    var parentPair = OA.React.useState(null)
    var health = parentPair[0]
    var setHealth = parentPair[1]
    var busyPair = OA.React.useState(false)
    var busy = busyPair[0]
    var setBusy = busyPair[1]
    var errPair = OA.React.useState('')
    var error = errPair[0]
    var setError = errPair[1]
    var gwPair = OA.React.useState('')
    var gateway = gwPair[0]
    var setGateway = gwPair[1]
    var tkPair = OA.React.useState('')
    var token = tkPair[0]
    var setToken = tkPair[1]
    var showPair = OA.React.useState(false)
    var show = showPair[0]
    var setShow = showPair[1]

    useEffect(function () {
      var alive = true
      OA.mcp.health().then(function (data) {
        if (!alive) return
        setHealth(data || { ok: false })
        if (data && data.gatewayUrl) setGateway(data.gatewayUrl)
      }).catch(function (e) {
        if (!alive) return
        setHealth({ ok: false, message: (e && e.message) || '无法连接客户端 Host' })
      })
      return function () { alive = false }
    }, [])

    if (!health) return null
    if (health.ok && health.hasToken) return null
    if (!show && health.ok && health.hasToken === false && !error) {
      // 没授权码时直接展示表单，不额外藏一层
    }

    function submit() {
      if (busy) return
      setBusy(true)
      setError('')
      OA.mcp.saveConfig({ gatewayUrl: String(gateway || '').trim(), token: String(token || '').trim() })
        .then(function () { return OA.mcp.health() })
        .then(function (data) {
          setBusy(false)
          if (data && data.ok && data.hasToken) {
            OA.toast('已连接致远 MCP 网关', 'success')
            setHealth(data)
            window.location.reload()
          } else {
            setError((data && data.message) || '授权码无效或网关未连通')
            setHealth(data || health)
          }
        })
        .catch(function (e) {
          setBusy(false)
          setError((e && e.message) || '保存失败')
        })
    }

    return h(
      'div',
      { className: 'oa-login' },
      h(
        'div',
        { className: 'oa-login-card' },
        h(
          'div',
          { className: 'oa-login-brand' },
          h('div', { className: 'oa-login-mark' }, OA.brand ? OA.brand.shortName : 'WB'),
          h(
            'div',
            null,
            h('div', { className: 'oa-login-title' }, OA.brand ? OA.brand.name : '致远工作台 2.0'),
            h('div', { className: 'oa-login-sub' }, '接入致远 MCP 网关 · 只读演示')
          )
        ),
        health.ok === false
          ? h(OA.ui.Alert, { kind: 'error', style: { marginBottom: 10 } }, '客户端 Host 未就绪：' + (health.message || '未知错误'))
          : null,
        h(OA.ui.Field, { label: '网关地址' }, h(OA.ui.Input, { value: gateway, onChange: setGateway, placeholder: 'https://<oa>/mcp-gateway/<appType>/apps/seeyon/message' })),
        h(
          OA.ui.Field,
          { label: 'MCP 授权码' },
          h(OA.ui.Input, { type: 'password', value: token, onChange: setToken, placeholder: '在 OA：个人应用设置 → 任务令牌 → 获取 MCP 授权码' })
        ),
        error ? h(OA.ui.Alert, { kind: 'error', style: { marginTop: 4 } }, error) : null,
        h(
          'div',
          { style: { marginTop: 14 } },
          h(OA.ui.Btn, { variant: 'primary', disabled: busy, onClick: submit }, busy ? '连接中…' : '保存并连接')
        ),
        h(
          'div',
          { className: 'oa-muted', style: { marginTop: 12, lineHeight: 1.7 } },
          '授权码只保存在本机客户端（Host 侧），不会下发到浏览器、不会发给模型。',
          h('br', null),
          '演示环境可先连 VPN，再填 OA 里取的授权码。'
        )
      )
    )
  }

  // ---------------------------------------------------------------- 装配

  OA.apply = function (ctx) {
    // 品牌（「致远工作台 2.0」）
    // 插件形态：不改宿主品牌位 / 窗口标题

    // 样式
    ctx.effect(
      function () {
        var style = document.createElement('style')
        style.setAttribute('data-dsh-oa-suite', 'styles')
        style.textContent = OA.CSS
        document.head.appendChild(style)
        return function () {
          style.remove()
        }
      },
      'dsh-oa-suite: styles'
    )

    // 启动即探一次网关；之后每分钟重探
    OA.mcp.health().catch(function () {})
    ctx.effect(function () {
      var timer = setInterval(function () {
        OA.mcp.health().catch(function () {})
      }, 60000)
      return function () {
        clearInterval(timer)
      }
    }, 'dsh-ai-workbench: gateway poll')

    // 打开即落在「致远工作台」面板 + 默认页签（原来「自动落地 AI 工作台」改成切页签）
    ctx.effect(function () {
      var timers = [0, 800].map(function (delay) {
        return setTimeout(function () {
          // 单入口面板兜底：老版本可能把选中的面板 key 记成了已不存在的 id
          try {
            if (ctx.layout && typeof ctx.layout.selectPanel === 'function') ctx.layout.selectPanel('oa-wb')
          } catch (e) {
            // layout 不可用就忽略，主面板照样由 slots 注册
          }
          // 用户已经自己点过页签就不动它，避免抢回默认页签
          if (!userPickedTab) setTab(DEFAULT_TAB)
        }, delay)
      })
      return function () {
        for (var i = 0; i < timers.length; i += 1) clearTimeout(timers[i])
      }
    }, 'dsh-ai-workbench: default-tab')

    // 连接门（覆盖整个框架）
    ctx.slots.inject('shell.overlay', function () {
      return ctx.slots.register({ name: 'shell.overlay', id: 'dsh-ai-workbench-connect', order: 5 }, ConnGate)
    })

    // 单入口：一个左侧入口 + 一个 main 面板，页面切换在面板内部用页签完成
    OA.PANELS.forEach(function (panel) {
      ctx.slots.inject('main', function () {
        return ctx.slots.register({ name: 'main', key: panel.id }, function () {
          return h(WorkspacePage, { ctx: ctx })
        })
      })

      ctx.slots.inject('sidebar.panellist', function () {
        return ctx.slots.register(
          {
            name: 'sidebar.panellist',
            id: panel.id,
            order: panel.order,
            label: function () {
              return panel.label
            },
          },
          function () {
            return h(PanelIcon, { icon: panel.icon, badge: panel.badge })
          }
        )
      })
    })
  }
})();
