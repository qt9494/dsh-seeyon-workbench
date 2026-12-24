/* 致远A8 智能工作台（MCP Demo）— 自动组装，请勿手改（改 src/*.js 后运行 node build.mjs） */
;(function () {
  if (!window.__ModuleLoader__) return
  window.__ModuleLoader__.load({
    id: "dsh-seeyon-workbench",
    factory: function (require) {
      var React = require('react');
      var h = React.createElement;
      var OA = { pages: {}, version: '0.2.0', React: React, h: h };
      // ---------------- 以下由 src/*.js 依次注入 ----------------
/* ==== src/00-runtime.js (55.5 KB) ==== */
/**
 * src/00-runtime.js — 运行时公共层（所有页面共享）。
 *
 * 提供：
 *  - OA.api / OA.req     访问 Host 代理（token 在 Host 侧，浏览器不碰）
 *  - OA.session          登录态 store + React hook
 *  - OA.toast            轻提示
 *  - OA.ui / OA.icons    UI 组件与图标
 *  - OA.fmt             时间/金额/状态格式化
 *  - OA.theme            浅色/深色主题 store（只影响本插件页面，不动宿主主题）
 *  - OA.CSS              整站样式（浅色取 --dsw-alias-* 主题变量，深色走 --oa-* 覆盖）
 *
 * 页面文件的约定：用 IIFE 包起来，只往 OA.pages 上挂组件，不污染作用域。
 *   (function () {
 *     var h = OA.h;
 *     function Page(props) { ... }
 *     OA.pages['oa-todo'] = Page;
 *   })();
 */

;(function () {
  var use = OA.React.useState
  var useEffect = OA.React.useEffect
  var useMemo = OA.React.useMemo
  var useCallback = OA.React.useCallback

  OA.NS = 'dsh-ai-workbench'
  OA.HOST = '/dsh-ai'

  // ---------------------------------------------------------------- 请求

  function errorOf(payload, status) {
    if (payload && typeof payload === 'object') {
      if (payload.error && typeof payload.error === 'object' && payload.error.message) return payload.error.message
      if (typeof payload.message === 'string' && payload.message) return payload.message
    }
    return '请求失败（HTTP ' + status + '）'
  }

  async function rawFetch(url, options) {
    var res
    try {
      res = await fetch(url, options)
    } catch (e) {
      var err = new Error('网络请求失败：' + ((e && e.message) || '无法连接 Harness 主进程'))
      err.network = true
      throw err
    }
    var text = await res.text()
    var data = null
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = null
      }
    }
    return { status: res.status, data: data }
  }

  /** 调 Host 路由。失败抛 Error（message 为中文），401 时清会话并触发登录门。 */
  OA.req = async function (path, options) {
    options = options || {}
    var method = options.method || 'GET'
    var res = await rawFetch(OA.HOST + path, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(options.body || {}),
    })
    if (res.status === 401) {
      OA.session.setLoggedOut()
      var authErr = new Error(errorOf(res.data, 401))
      authErr.authRequired = true
      throw authErr
    }
    if (res.status !== 200) throw new Error(errorOf(res.data, res.status))
    return res.data
  }

  /** 调 OA 后端接口（经 Host 代理）。 */
  OA.api = {
    get: async function (path) {
      var out = await OA.req('/call', { method: 'POST', body: { path: path, method: 'GET' } })
      return out && out.data
    },
    post: async function (path, body) {
      var out = await OA.req('/call', { method: 'POST', body: { path: path, method: 'POST', body: body || {} } })
      return out && out.data
    },
    put: async function (path, body) {
      var out = await OA.req('/call', { method: 'POST', body: { path: path, method: 'PUT', body: body || {} } })
      return out && out.data
    },
    del: async function (path) {
      var out = await OA.req('/call', { method: 'POST', body: { path: path, method: 'DELETE' } })
      return out && out.data
    },
  }

  /** VPN 接口（dsh-vpn 的 Host 路由，挂在根路径 /vpn/api/*）。 */
  OA.vpn = {
    state: function () {
      return rawFetch('/vpn/api/state').then(function (res) {
        if (res.status !== 200) throw new Error((res.data && (res.data.error || res.data.message)) || 'VPN 状态读取失败')
        return res.data
      })
    },
    /** 保存 VPN 配置：{ server, user, password }（password 留空 = 不改已保存的密码）。 */
    saveConfig: function (body) {
      return rawFetch('/vpn/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      }).then(function (res) {
        if (res.status !== 200) throw new Error((res.data && (res.data.error || res.data.message)) || 'VPN 配置保存失败')
        return res.data
      })
    },
    connect: function () {
      return rawFetch('/vpn/api/connect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(function (res) {
        return res.data
      })
    },
    openBrowser: function () {
      return rawFetch('/vpn/api/open-browser', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(function (res) {
        return res.data
      })
    },
    diagnose: function () {
      return rawFetch('/vpn/api/diagnose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(function (res) {
        return res.data
      })
    },
    log: function () {
      return rawFetch('/vpn/api/log').then(function (res) {
        return res.data
      })
    },
  }
  /** MCP 网关相关（Host 代理，token 不下发浏览器）。见 CONTRACT-MCP.md */
  OA.mcp = {
    health: function () { return OA.req('/mcp/health') },
    config: function () { return OA.req('/mcp/config') },
    saveConfig: function (body) { return OA.req('/mcp/config', { method: 'POST', body: body }) },
    tools: function (grep) { return OA.req('/mcp/tools' + (grep ? '?grep=' + encodeURIComponent(grep) : '')) },
    call: function (name, args, confirm) { return OA.req('/mcp/call', { method: 'POST', body: { name: name, args: args || {}, confirm: Boolean(confirm) } }) },
    todo: function (query) { return OA.req('/mcp/todo' + (query ? '?' + query : '')) },
    detail: function (id) { return OA.req('/mcp/todo/' + encodeURIComponent(id)) },
    deal: function (body) { return OA.req('/mcp/deal', { method: 'POST', body: body || {} }) },
    templates: function (q) { return OA.req('/mcp/templates' + (q ? '?q=' + encodeURIComponent(q) : '')) },
    draft: function (templateId) { return OA.req('/mcp/draft', { method: 'POST', body: { templateId: templateId } }) },
    fill: function (masterId, fields, options) { return OA.req('/mcp/draft/' + encodeURIComponent(masterId) + '/fill', { method: 'POST', body: { fields: fields || {}, onlyEmpty: Boolean(options && options.onlyEmpty) } }) },
    subtables: function (masterId) { return OA.req('/mcp/draft/' + encodeURIComponent(masterId) + '/subtables') },
    validate: function (masterId) { return OA.req('/mcp/draft/' + encodeURIComponent(masterId) + '/validate', { method: 'POST' }) },
    meetings: function (listType) { return OA.req('/mcp/meetings?listType=' + (listType || 'pending')) },
    users: function (q) { return OA.req('/mcp/users?q=' + encodeURIComponent(q || '')) },
    review: function (affairId) { return OA.req('/mcp/review', { method: 'POST', body: { affairId: affairId } }) },
    openExternal: function (url) { return OA.req('/mcp/open', { method: 'POST', body: { url: url } }) },
    submit: function (masterId, body) { return OA.req('/mcp/draft/' + encodeURIComponent(masterId) + '/submit', { method: 'POST', body: body || {} }) },
  }
  // ---------------------------------------------------------------- 登录态 store

  function createStore(initial) {
    var listeners = []
    var state = initial
    return {
      get: function () {
        return state
      },
      set: function (next) {
        state = next
        listeners.slice().forEach(function (fn) {
          try {
            fn(state)
          } catch {}
        })
      },
      subscribe: function (fn) {
        listeners.push(fn)
        return function () {
          var i = listeners.indexOf(fn)
          if (i >= 0) listeners.splice(i, 1)
        }
      },
    }
  }

  OA.session = createStore({
    ready: false,
    loggedIn: false,
    user: null,
    config: null,
    backend: null,
    todoCount: 0,
  })

  OA.session.setLoggedOut = function () {
    var cur = OA.session.get()
    OA.session.set({ ready: true, loggedIn: false, user: null, config: cur.config, backend: cur.backend, todoCount: 0 })
  }

  /** 启动时/登录后刷新登录态与角标。 */
  OA.session.refresh = async function () {
    try {
      var health = await OA.req('/health')
      var cur = OA.session.get()
      OA.session.set({
        ready: true,
        loggedIn: Boolean(health.config && health.config.hasToken),
        user: (health.config && health.config.user) || cur.user,
        config: health.config,
        backend: health.backend,
        todoCount: cur.todoCount,
      })
      if (health.config && health.config.hasToken) {
        try {
          var sum = await OA.req('/summary')
          OA.session.set({
            ready: true,
            loggedIn: Boolean(sum.loggedIn),
            user: sum.user || (health.config && health.config.user) || null,
            config: sum.config || health.config,
            backend: health.backend,
            todoCount: Number(sum.todo) || 0,
          })
        } catch (e) {
          // /summary 失败不影响主流程
        }
      }
    } catch (e) {
      OA.session.set({ ready: true, loggedIn: false, user: null, config: null, backend: { ok: false, message: e.message }, todoCount: 0 })
    }
  }

  OA.session.login = async function (username, password, baseUrl) {
    var out = await OA.req('/login', { method: 'POST', body: { username: username, password: password, baseUrl: baseUrl } })
    OA.session.set({
      ready: true,
      loggedIn: true,
      user: out.user || (out.config && out.config.user) || null,
      config: out.config || null,
      backend: OA.session.get().backend,
      todoCount: OA.session.get().todoCount,
    })
    OA.session.refresh()
    return out
  }

  OA.session.logout = async function () {
    try {
      await OA.req('/logout', { method: 'POST' })
    } catch {}
    OA.session.setLoggedOut()
  }

  /** 登录态 hook。 */
  OA.useSession = function () {
    var pair = use(OA.session.get())
    var value = pair[0]
    var setValue = pair[1]
    useEffect(function () {
      return OA.session.subscribe(function (next) {
        setValue(next)
      })
    }, [])
    return value
  };

  /** 通用异步加载 hook：返回 {loading, error, data, reload}。 */
  OA.useLoad = function (loader, deps) {
    var pair = use(OA.React.useState({ loading: true, error: '', data: null }))
    var state = pair[0]
    var setState = pair[1]
    var tick = use(OA.React.useState(0))
    var ver = tick[0]
    var bump = tick[1]
    useEffect(function () {
      var alive = true
      setState(function (prev) {
        return { loading: true, error: '', data: prev.data }
      })
      Promise.resolve()
        .then(loader)
        .then(function (data) {
          if (alive) setState({ loading: false, error: '', data: data })
        })
        .catch(function (e) {
          if (alive) setState({ loading: false, error: (e && e.message) || String(e), data: null })
        })
      return function () {
        alive = false
      }
    }, (deps || []).concat([ver]))
    var snapshot = state || { loading: true, error: '', data: null }
    return {
      loading: snapshot.loading === undefined ? true : snapshot.loading,
      error: snapshot.error || '',
      data: snapshot.data,
      reload: function () {
        bump(function (n) {
          return n + 1
        })
      },
    }
  }

  // ---------------------------------------------------------------- 主题 store（浅色 / 深色）
  // 只影响本插件页面：给 .oa-root 挂 data-oa-theme="light|dark"，样式侧只覆盖 --oa-* 变量，
  // 宿主（DSH）自己的品牌位与主题一律不动。
  // 取值优先级：localStorage['wb2-theme'] 里用户手动的选择 > 系统 prefers-color-scheme。

  var THEME_KEY = 'wb2-theme'

  /** 读持久化的手动主题；没有 / 读不到 / 值非法都返回空串（= 跟随系统）。 */
  function readThemePreference() {
    try {
      var saved = window.localStorage.getItem(THEME_KEY)
      return saved === 'dark' || saved === 'light' ? saved : ''
    } catch (e) {
      return ''
    }
  }

  /** 写持久化的手动主题；mode 为空串表示清掉手动选择、回到跟随系统。 */
  function writeThemePreference(mode) {
    try {
      if (mode === 'dark' || mode === 'light') window.localStorage.setItem(THEME_KEY, mode)
      else window.localStorage.removeItem(THEME_KEY)
    } catch (e) {
      // 隐私模式 / 禁用 localStorage：只是不持久化，不影响本次会话
    }
  }

  /** 系统当前偏好；matchMedia 不可用时按浅色。 */
  function systemPrefers() {
    try {
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    } catch (e) {
      return 'light'
    }
  }

  /** 当前生效主题：手动选择优先，否则跟系统。 */
  function currentTheme() {
    return themeManual || systemPrefers()
  }

  // '' = 跟随系统；'light' / 'dark' = 用户手动选过
  var themeManual = readThemePreference()
  var themeStore = createStore(currentTheme())

  /** 主题 API。默认跟随系统，set() 之后以手动为准并写 localStorage。 */
  OA.theme = {
    /** 当前生效主题：'dark' | 'light'。 */
    get: function () {
      return themeStore.get()
    },
    /** 是否被用户手动切过（false = 跟随系统）。 */
    isManual: function () {
      return Boolean(themeManual)
    },
    /** 系统偏好（不写库）。 */
    system: systemPrefers,
    /**
     * 设置主题：'dark' / 'light' 为手动选择（持久化），'' / null 为恢复跟随系统。
     * @returns {'dark'|'light'} 设置后生效的主题
     */
    set: function (mode) {
      if (mode === 'dark' || mode === 'light') themeManual = mode
      else if (mode === '' || mode === null || mode === 'system') themeManual = ''
      writeThemePreference(themeManual)
      var next = currentTheme()
      if (next !== themeStore.get()) themeStore.set(next)
      return next
    },
    /** 在浅色/深色之间切换（= 手动选择），返回切换后的主题。 */
    toggle: function () {
      return OA.theme.set(currentTheme() === 'dark' ? 'light' : 'dark')
    },
    /** 恢复跟随系统（不写库）。 */
    followSystem: function () {
      return OA.theme.set('')
    },
    subscribe: function (fn) {
      return themeStore.subscribe(fn)
    },
  }

  /** 系统主题变化：没手动切过才跟着变，切过就以用户选择为准。 */
  try {
    var themeQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null
    if (themeQuery) {
      var onSchemeChange = function () {
        if (themeManual) return
        var next = systemPrefers()
        if (next !== themeStore.get()) themeStore.set(next)
      }
      if (typeof themeQuery.addEventListener === 'function') themeQuery.addEventListener('change', onSchemeChange)
      else if (typeof themeQuery.addListener === 'function') themeQuery.addListener(onSchemeChange)
    }
  } catch (e) {
    // 不支持系统主题监听就只按启动时的判断
  }

  /** 主题 hook：返回 'dark' | 'light'，切换（手动或系统）后组件自动重渲染。 */
  OA.useTheme = function () {
    var pair = use(OA.theme.get())
    var value = pair[0]
    var setValue = pair[1]
    useEffect(function () {
      return OA.theme.subscribe(setValue)
    }, [])
    return value
  }

  // ---------------------------------------------------------------- 轻提示

  var toastStore = createStore([])
  var toastSeq = 1

  OA.toast = function (message, type) {
    var id = toastSeq++
    var list = toastStore.get().concat([{ id: id, message: String(message || ''), type: type || 'info' }])
    toastStore.set(list)
    setTimeout(function () {
      toastStore.set(
        toastStore.get().filter(function (item) {
          return item.id !== id
        })
      )
    }, 3200)
  }

  // ---------------------------------------------------------------- 格式化

  function pad(n) {
    return n < 10 ? '0' + n : String(n)
  }

  OA.fmt = {
    dateTime: function (iso) {
      if (!iso) return '—'
      var d = new Date(iso)
      if (isNaN(d.getTime())) return String(iso)
      var now = new Date()
      var sameYear = d.getFullYear() === now.getFullYear()
      return (sameYear ? '' : d.getFullYear() + '-') + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
    },
    date: function (iso) {
      if (!iso) return '—'
      var d = new Date(iso)
      if (isNaN(d.getTime())) return String(iso)
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
    },
    money: function (value) {
      if (value === null || value === undefined || value === '') return '—'
      var num = Number(value)
      if (isNaN(num)) return String(value)
      return '¥' + num.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    },
    status: function (status) {
      return (
        {
          running: '审批中',
          approved: '已通过',
          rejected: '已驳回',
          cancelled: '已撤销',
          pending: '待审批',
          skipped: '已跳过',
        }[status] || status || '—'
      )
    },
    statusKind: function (status) {
      if (status === 'approved') return 'success'
      if (status === 'rejected') return 'danger'
      if (status === 'running' || status === 'pending') return 'warning'
      return 'idle'
    },
    initials: function (name) {
      var text = String(name || '').trim()
      if (!text) return '?'
      return text.length <= 2 ? text : text.slice(-2)
    },
    fieldValue: function (field, value) {
      if (value === undefined || value === null || value === '') return '—'
      if (field.type === 'amount') return OA.fmt.money(value)
      if (field.type === 'checkbox') return value ? '是' : '否'
      if (field.type === 'date') return OA.fmt.date(value)
      if (field.type === 'datetime') return OA.fmt.dateTime(value)
      if (field.type === 'select' || field.type === 'radio') {
        var hit = (field.options || []).filter(function (op) {
          return String(op.value) === String(value)
        })[0]
        return hit ? hit.label : String(value)
      }
      if (Array.isArray(value)) return value.join('、')
      return String(value)
    },
  }

  // ---------------------------------------------------------------- 图标

  function svg(children, size) {
    return OA.h(
      'svg',
      { width: size || 16, height: size || 16, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
      children
    )
  }
  function path(d, extra) {
    return OA.h('path', Object.assign({ d: d, stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }, extra || {}))
  }

  OA.icons = {
    home: function (size) {
      return svg([path('M4 10.5 12 4l8 6.5'), path('M6 10v9h12v-9')], size)
    },
    todo: function (size) {
      return svg([path('M5 4h14v16H5z'), path('M8.5 9.5h7M8.5 13.5h7M8.5 17h4')], size)
    },
    done: function (size) {
      return svg([OA.h('circle', { cx: 12, cy: 12, r: 8, stroke: 'currentColor', strokeWidth: 1.7 }), path('M8.5 12.2l2.4 2.4 4.6-4.8')], size)
    },
    mine: function (size) {
      return svg([path('M4 20c0-3.3 3.6-5.5 8-5.5s8 2.2 8 5.5'), OA.h('circle', { cx: 12, cy: 8, r: 3.6, stroke: 'currentColor', strokeWidth: 1.7 })], size)
    },
    send: function (size) {
      return svg([path('M4 12l16-7-6.2 16-2.6-6.6L4 12z')], size)
    },
    ai: function (size) {
      return svg([path('M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4L12 3z'), path('M18 16l.9 2.1L21 19l-2.1.9L18 22l-.9-2.1L15 19l2.1-.9L18 16z')], size)
    },
    layers: function (size) {
      return svg([path('M12 4l8 4-8 4-8-4 8-4z'), path('M4 12l8 4 8-4'), path('M4 16l8 4 8-4')], size)
    },
    refresh: function (size) {
      return svg([path('M20 12a8 8 0 1 1-2.6-5.9'), path('M20 4v4h-4')], size)
    },
    check: function (size) {
      return svg([path('M5 12.5l4.2 4.2L19 7')], size)
    },
    x: function (size) {
      return svg([path('M6 6l12 12M18 6L6 18')], size)
    },
    clock: function (size) {
      return svg([OA.h('circle', { cx: 12, cy: 12, r: 8, stroke: 'currentColor', strokeWidth: 1.7 }), path('M12 8v4.4l2.8 1.8')], size)
    },
    user: function (size) {
      return svg([OA.h('circle', { cx: 12, cy: 8.5, r: 3.5, stroke: 'currentColor', strokeWidth: 1.7 }), path('M5 20c0-3 3.1-5 7-5s7 2 7 5')], size)
    },
    doc: function (size) {
      return svg([path('M7 3.5h7l4 4v13H7z'), path('M14 3.5v4h4'), path('M9.5 12h6M9.5 15.5h6')], size)
    },
    plus: function (size) {
      return svg([path('M12 5v14M5 12h14')], size)
    },
    chevron: function (size) {
      return svg([path('M9 6l6 6-6 6')], size)
    },
    back: function (size) {
      return svg([path('M15 6l-6 6 6 6')], size)
    },
    logout: function (size) {
      return svg([path('M10 5H6v14h4'), path('M14 8l4 4-4 4'), path('M8 12h10')], size)
    },
    search: function (size) {
      return svg([OA.h('circle', { cx: 11, cy: 11, r: 6, stroke: 'currentColor', strokeWidth: 1.7 }), path('M16 16l4 4')], size)
    },
    warn: function (size) {
      return svg([path('M12 4l9 16H3L12 4z'), path('M12 10v4'), path('M12 17.4v.2')], size)
    },
  }

  // ---------------------------------------------------------------- UI 组件

  var ui = {}
  OA.ui = ui

  ui.Btn = function (props) {
    var className = ['oa-btn']
    if (props.variant) className.push('oa-btn-' + props.variant)
    if (props.size) className.push('oa-btn-' + props.size)
    if (props.block) className.push('oa-btn-block')
    return OA.h(
      'button',
      {
        type: 'button',
        className: className.join(' '),
        onClick: props.onClick,
        disabled: props.disabled,
        title: props.title,
      },
      props.icon ? OA.h('span', { className: 'oa-btn-icon' }, props.icon(14)) : null,
      props.children ? OA.h('span', null, props.children) : null
    )
  }

  ui.IconBtn = function (props) {
    return OA.h(
      'button',
      { type: 'button', className: 'oa-icon-btn', onClick: props.onClick, title: props.title, disabled: props.disabled },
      props.icon(16)
    )
  }

  ui.Page = function (props) {
    return OA.h(
      'div',
      { className: 'oa-page' },
      OA.h(
        'div',
        { className: 'oa-page-head' },
        OA.h(
          'div',
          { className: 'oa-page-titlebox' },
          OA.h('div', { className: 'oa-page-title' }, props.title),
          props.subtitle ? OA.h('div', { className: 'oa-page-subtitle' }, props.subtitle) : null
        ),
        OA.h('div', { className: 'oa-page-actions' }, props.actions || null)
      ),
      OA.h('div', { className: 'oa-page-body' }, props.children)
    )
  }

  ui.Panel = function (props) {
    return OA.h(
      'section',
      { className: 'oa-panel' + (props.className ? ' ' + props.className : '') },
      props.title
        ? OA.h(
            'div',
            { className: 'oa-panel-head' },
            OA.h('div', { className: 'oa-panel-title' }, props.title),
            OA.h('div', { className: 'oa-panel-extra' }, props.extra || null)
          )
        : null,
      OA.h('div', { className: 'oa-panel-body' }, props.children)
    )
  }

  ui.Stat = function (props) {
    return OA.h(
      'button',
      { type: 'button', className: 'oa-stat' + (props.onClick ? ' clickable' : ''), onClick: props.onClick || undefined },
      OA.h('span', { className: 'oa-stat-icon oa-tone-' + (props.tone || 'blue') }, props.icon ? props.icon(18) : null),
      OA.h(
        'span',
        { className: 'oa-stat-body' },
        OA.h('span', { className: 'oa-stat-label' }, props.label),
        OA.h('span', { className: 'oa-stat-value' }, props.value),
        props.hint ? OA.h('span', { className: 'oa-stat-hint' }, props.hint) : null
      )
    )
  }

  ui.Chip = function (props) {
    var kind = props.kind || 'idle'
    return OA.h('span', { className: 'oa-chip oa-chip-' + kind }, props.children)
  }

  ui.Empty = function (props) {
    return OA.h(
      'div',
      { className: 'oa-empty' },
      OA.h('div', { className: 'oa-empty-icon' }, props.icon ? props.icon(28) : OA.icons.doc(28)),
      OA.h('div', { className: 'oa-empty-title' }, props.title || '暂无数据'),
      props.hint ? OA.h('div', { className: 'oa-empty-hint' }, props.hint) : null
    )
  }

  ui.Spinner = function (props) {
    return OA.h('span', { className: 'oa-spinner' + (props.block ? ' block' : '') }, props.text || '加载中…')
  }

  ui.Alert = function (props) {
    return OA.h('div', { className: 'oa-alert oa-alert-' + (props.kind || 'error') }, OA.h('span', { className: 'oa-alert-icon' }, OA.icons.warn(15)), OA.h('span', null, props.children))
  }

  ui.Toasts = function () {
    var pair = use(toastStore.get())
    var list = pair[0]
    var setList = pair[1]
    useEffect(function () {
      return toastStore.subscribe(setList)
    }, [])
    return OA.h(
      'div',
      { className: 'oa-toasts' },
      list.map(function (item) {
        return OA.h('div', { key: item.id, className: 'oa-toast oa-toast-' + item.type }, item.message)
      })
    )
  }

  ui.Avatar = function (props) {
    return OA.h('span', { className: 'oa-avatar' + (props.size ? ' oa-avatar-' + props.size : '') }, OA.fmt.initials(props.name))
  }

  ui.Modal = function (props) {
    useEffect(
      function () {
        function onKey(e) {
          if (e.key === 'Escape') props.onClose && props.onClose()
        }
        document.addEventListener('keydown', onKey)
        return function () {
          document.removeEventListener('keydown', onKey)
        }
      },
      [props.onClose]
    )
    return OA.h(
      'div',
      { className: 'oa-modal-mask', onMouseDown: function (e) { if (e.target === e.currentTarget && props.onClose) props.onClose() } },
      OA.h(
        'div',
        { className: 'oa-modal' + (props.wide ? ' wide' : '') },
        OA.h(
          'div',
          { className: 'oa-modal-head' },
          OA.h('div', { className: 'oa-modal-title' }, props.title),
          OA.h(ui.IconBtn, { icon: OA.icons.x, onClick: props.onClose, title: '关闭' })
        ),
        OA.h('div', { className: 'oa-modal-body' }, props.children),
        props.footer ? OA.h('div', { className: 'oa-modal-foot' }, props.footer) : null
      )
    )
  }

  ui.Input = function (props) {
    return OA.h('input', {
      className: 'oa-input',
      type: props.type || 'text',
      value: props.value === undefined || props.value === null ? '' : props.value,
      placeholder: props.placeholder || '',
      disabled: props.disabled,
      readOnly: props.readOnly,
      onChange: props.onChange ? function (e) { props.onChange(e.target.value) } : undefined,
      onKeyDown: props.onKeyDown,
      autoFocus: props.autoFocus,
    })
  }

  ui.Textarea = function (props) {
    return OA.h('textarea', {
      className: 'oa-textarea',
      rows: props.rows || 3,
      value: props.value === undefined || props.value === null ? '' : props.value,
      placeholder: props.placeholder || '',
      disabled: props.disabled,
      onChange: props.onChange ? function (e) { props.onChange(e.target.value) } : undefined,
      onKeyDown: props.onKeyDown,
      autoFocus: props.autoFocus,
    })
  }

  ui.Select = function (props) {
    return OA.h(
      'select',
      {
        className: 'oa-select',
        value: props.value === undefined || props.value === null ? '' : props.value,
        disabled: props.disabled,
        onChange: props.onChange ? function (e) { props.onChange(e.target.value) } : undefined,
      },
      OA.h('option', { value: '' }, props.placeholder || '请选择'),
      (props.options || []).map(function (op) {
        return OA.h('option', { key: String(op.value), value: op.value }, op.label)
      })
    )
  }

  /** 单个表单字段（可编辑）。 */
  ui.Field = function (props) {
    var field = props.field
    var value = props.value
    var onChange = props.onChange
    var readonly = props.readonly
    var node = null
    var type = field.type || 'text'
    var autoFocus = Boolean(props.autoFocus)

    if (readonly) {
      return OA.h(
        'div',
        { className: 'oa-field' + (field.colspan === 2 ? ' span2' : '') },
        OA.h('div', { className: 'oa-field-label' }, field.label),
        OA.h('div', { className: 'oa-field-value' + (type === 'textarea' ? ' multiline' : '') }, OA.fmt.fieldValue(field, value))
      )
    }

    if (type === 'textarea') {
      node = OA.h(ui.Textarea, { value: value, onChange: onChange, placeholder: field.placeholder, autoFocus: autoFocus })
    } else if (type === 'select') {
      node = OA.h(ui.Select, {
        value: value,
        onChange: onChange,
        options: (field.options || []).map(function (op) { return { label: op.label, value: op.value } }),
        placeholder: field.placeholder || '请选择',
      })
    } else if (type === 'radio') {
      node = OA.h(
        'div',
        { className: 'oa-radio-group' },
        (field.options || []).map(function (op) {
          return OA.h(
            'label',
            { key: String(op.value), className: 'oa-radio' + (String(value) === String(op.value) ? ' checked' : '') },
            OA.h('input', {
              type: 'radio',
              checked: String(value) === String(op.value),
              onChange: function () { onChange(op.value) },
            }),
            OA.h('span', null, op.label)
          )
        })
      )
    } else if (type === 'checkbox') {
      node = OA.h(
        'label',
        { className: 'oa-switch' },
        OA.h('input', { type: 'checkbox', checked: Boolean(value), onChange: function (e) { onChange(e.target.checked) } }),
        OA.h('span', { className: 'oa-switch-track' }),
        OA.h('span', { className: 'oa-switch-text' }, value ? '是' : '否')
      )
    } else if (type === 'amount' || type === 'number') {
      node = OA.h(ui.Input, { type: 'number', value: value, onChange: onChange, autoFocus: autoFocus, placeholder: field.placeholder || (type === 'amount' ? '0.00' : '') })
    } else if (type === 'date') {
      node = OA.h(ui.Input, { type: 'date', value: value, onChange: onChange, autoFocus: autoFocus })
    } else if (type === 'datetime') {
      node = OA.h(ui.Input, { type: 'datetime-local', value: value, onChange: onChange, autoFocus: autoFocus })
    } else if (type === 'attachment') {
      node = OA.h(
        'div',
        { className: 'oa-attach' },
        OA.h(ui.Input, { value: value, onChange: onChange, placeholder: '文件名或链接（MVP 不存二进制）' })
      )
    } else if (type === 'user' || type === 'dept') {
      node = OA.h(ui.Input, { value: value, onChange: onChange, autoFocus: autoFocus, placeholder: field.placeholder || (type === 'user' ? '填写人员姓名' : '填写部门') })
    } else {
      node = OA.h(ui.Input, { value: value, onChange: onChange, autoFocus: autoFocus, placeholder: field.placeholder })
    }

    return OA.h(
      'div',
      { className: 'oa-field' + (field.colspan === 2 ? ' span2' : '') + (props.invalid ? ' invalid' : '') },
      OA.h('div', { className: 'oa-field-label' }, field.label, field.required ? OA.h('span', { className: 'oa-req' }, '*') : null),
      OA.h('div', { className: 'oa-field-control', id: 'oa-f-' + field.key }, node),
      props.invalid ? OA.h('div', { className: 'oa-field-err' }, '必填') : null
    )
  }

  /** 整表单（编辑或只读）。 */
  ui.FormView = function (props) {
    var fields = props.fields || []
    var data = props.data || {}
    OA.React.useEffect(
      function () {
        if (!props.focusKey) return
        try {
          var host = document.getElementById('oa-f-' + props.focusKey)
          var el = host && host.querySelector ? host.querySelector('input,textarea,select') : null
          if (el) {
            el.focus()
            if (el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
          }
        } catch (e) {
          /* 聚焦失败不影响填写 */
        }
      },
      [props.focusKey]
    )
    return OA.h(
      'div',
      { className: 'oa-form-grid' },
      fields.map(function (field) {
        return OA.h(ui.Field, {
          key: field.key,
          field: field,
          value: data[field.key],
          readonly: props.readonly,
          invalid: props.invalid && props.invalid[field.key],
          autoFocus: props.focusKey === field.key,
          onChange: props.onChange
            ? function (value) {
                var next = Object.assign({}, data)
                next[field.key] = value
                props.onChange(next)
              }
            : undefined,
        })
      })
    )
  }

  /** 时间线（审批轨迹）。 */
  ui.Timeline = function (props) {
    var items = props.items || []
    if (!items.length) return OA.h('div', { className: 'oa-muted' }, '暂无记录')
    return OA.h(
      'ol',
      { className: 'oa-timeline' },
      items.map(function (item, index) {
        var tone = item.action === 'reject' ? 'danger' : item.action === 'approve' ? 'success' : item.action === 'withdraw' ? 'idle' : 'brand'
        return OA.h(
          'li',
          { key: index, className: 'oa-timeline-item' },
          OA.h('span', { className: 'oa-timeline-dot oa-tone-' + tone }),
          OA.h(
            'div',
            { className: 'oa-timeline-body' },
            OA.h(
              'div',
              { className: 'oa-timeline-title' },
              (item.actionLabel || OA.actionLabel(item.action)) + ' · ' + (item.userName || '系统'),
              OA.h('span', { className: 'oa-timeline-time' }, OA.fmt.dateTime(item.at))
            ),
            item.nodeName ? OA.h('div', { className: 'oa-timeline-node' }, item.nodeName) : null,
            item.comment ? OA.h('div', { className: 'oa-timeline-comment' }, '“' + item.comment + '”') : null
          )
        )
      })
    )
  }

  OA.actionLabel = function (action) {
    return (
      { submit: '提交', approve: '同意', reject: '驳回', withdraw: '撤销', skip: '跳过' }[action] || action || '操作'
    )
  }

  /** 列表行（待办/已办/我发起通用）。 */
  ui.Row = function (props) {
    return OA.h(
      'div',
      { className: 'oa-row' + (props.onClick ? ' clickable' : ''), onClick: props.onClick, role: props.onClick ? 'button' : undefined },
      OA.h('span', { className: 'oa-row-main' }, props.title, props.meta ? OA.h('span', { className: 'oa-row-meta' }, props.meta) : null),
      OA.h('span', { className: 'oa-row-side' }, props.side)
    )
  }

  // ---------------------------------------------------------------- 样式

  OA.CSS = [
    '/* 浅色（默认）：颜色取宿主别名变量，宿主换主题时本插件跟着走；深色见文件末尾的 data-oa-theme 覆盖 */',
    '.oa-root{height:100%;min-height:0;display:flex;flex-direction:column;background:var(--oa-bg);',
    '  color:var(--oa-text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;',
    '  --oa-bg:var(--dsw-alias-bg-base,#f5f7fa);',
    '  --oa-brand:var(--dsw-alias-brand-primary,#1b6ef3);',
    '  --oa-surface:var(--dsw-alias-bg-layer-1,#fff);',
    '  --oa-surface-2:var(--dsw-alias-bg-layer-2,#f2f4f7);',
    '  --oa-line:var(--dsw-alias-border-l1,#e5e6eb);',
    '  --oa-line-2:var(--dsw-alias-border-l2,#d0d3d9);',
    '  --oa-text:var(--dsw-alias-label-primary,#1f2329);',
    '  --oa-text-2:var(--dsw-alias-label-secondary,#646a73);',
    '  --oa-text-3:var(--dsw-alias-state-idle-primary,#8f959e);',
    '  --oa-success:var(--dsw-alias-state-success-primary,#12b76a);',
    '  --oa-danger:var(--dsw-alias-state-error-primary,#e5484d);',
    '  --oa-warn:var(--dsw-alias-state-warn-primary,#f79009);',
    '  --oa-radius:10px;font-size:13px;-webkit-font-smoothing:antialiased}',
    '/* 登录门挂在 shell.overlay 上，不在 .oa-root 里，所以变量要再声明一份 */',
    '.oa-login{',
    '  --oa-brand:var(--dsw-alias-brand-primary,#1b6ef3);',
    '  --oa-surface:var(--dsw-alias-bg-layer-1,#fff);',
    '  --oa-surface-2:var(--dsw-alias-bg-layer-2,#f2f4f7);',
    '  --oa-line:var(--dsw-alias-border-l1,#e5e6eb);',
    '  --oa-line-2:var(--dsw-alias-border-l2,#d0d3d9);',
    '  --oa-text:var(--dsw-alias-label-primary,#1f2329);',
    '  --oa-text-2:var(--dsw-alias-label-secondary,#646a73);',
    '  --oa-text-3:var(--dsw-alias-state-idle-primary,#8f959e);',
    '  --oa-danger:var(--dsw-alias-state-error-primary,#e5484d);',
    '}',
    '/* 页签内容区：外层滚动，页面按自然高度铺开（插件形态下避免被宿主容器裁掉） */',
    '.oa-pane{flex:1 1 auto;min-height:0;overflow:auto;display:flex;flex-direction:column}',
    '.oa-pane .oa-page{height:auto;min-height:100%;box-sizing:border-box}',
    '.oa-pane .oa-page-body{overflow:visible;flex:0 0 auto}',    '.oa-page{height:100%;min-height:0;display:flex;flex-direction:column}',
    '.oa-page-head{flex:none;display:flex;align-items:flex-start;gap:12px;padding:18px 22px 12px}',
    '.oa-page-titlebox{min-width:0;flex:1}',
    '.oa-page-title{font-size:17px;font-weight:650;letter-spacing:-.01em}',
    '.oa-page-subtitle{margin-top:4px;font-size:12px;color:var(--oa-text-2)}',
    '.oa-page-actions{display:flex;align-items:center;gap:8px;flex:none}',
    '.oa-page-body{flex:1;min-height:0;overflow:auto;padding:0 22px 22px;display:flex;flex-direction:column;gap:14px}',
    '.oa-panel{background:var(--oa-surface);border:1px solid var(--oa-line);border-radius:var(--oa-radius);overflow:hidden}',
    '.oa-panel-head{display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--oa-line)}',
    '.oa-panel-title{font-size:13px;font-weight:640}',
    '.oa-panel-extra{margin-left:auto;display:flex;gap:6px;align-items:center}',
    '.oa-panel-body{padding:14px 16px}',
    '.oa-grid-4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}',
    '.oa-grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
    '@media (max-width:1100px){.oa-grid-4{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '@media (max-width:720px){.oa-grid-4,.oa-grid-2{grid-template-columns:1fr}}',
    '.oa-stat{display:flex;align-items:center;gap:12px;padding:14px 16px;background:var(--oa-surface);border:1px solid var(--oa-line);',
    '  border-radius:var(--oa-radius);text-align:left;cursor:default;font:inherit;color:inherit}',
    '.oa-stat.clickable{cursor:pointer;transition:border-color .14s,box-shadow .14s}',
    '.oa-stat.clickable:hover{border-color:var(--oa-line-2);box-shadow:0 2px 10px rgba(16,24,40,.06)}',
    '.oa-stat-icon{width:36px;height:36px;border-radius:10px;display:flex;align-items:center;justify-content:center;flex:none}',
    '.oa-stat-body{display:flex;flex-direction:column;min-width:0}',
    '.oa-stat-label{font-size:12px;color:var(--oa-text-2)}',
    '.oa-stat-value{font-size:22px;font-weight:660;line-height:1.25}',
    '.oa-stat-hint{font-size:11px;color:var(--oa-text-3)}',
    '.oa-tone-blue{background:rgba(27,110,243,.10);color:#1b6ef3}',
    '.oa-tone-green,.oa-tone-success{background:rgba(18,183,106,.12);color:#0f9d58}',
    '.oa-tone-violet,.oa-tone-brand{background:rgba(124,92,255,.12);color:#6f4ef2}',
    '.oa-tone-orange,.oa-tone-warning{background:rgba(247,144,9,.14);color:#c76a00}',
    '.oa-tone-red,.oa-tone-danger{background:rgba(229,72,77,.12);color:#c8383c}',
    '.oa-tone-idle{background:var(--oa-surface-2);color:var(--oa-text-2)}',
    '.oa-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 13px;border-radius:8px;',
    '  border:1px solid var(--oa-line);background:var(--oa-surface);color:var(--oa-text);font:inherit;font-size:12.5px;cursor:pointer;',
    '  transition:background .12s,border-color .12s,color .12s;white-space:nowrap}',
    '.oa-btn:hover:not(:disabled){border-color:var(--oa-line-2);background:var(--oa-surface-2)}',
    '.oa-btn:disabled{opacity:.55;cursor:not-allowed}',
    '.oa-btn-primary{background:var(--oa-brand);border-color:var(--oa-brand);color:#fff}',
    '.oa-btn-primary:hover:not(:disabled){background:var(--oa-brand);border-color:var(--oa-brand);filter:brightness(1.06)}',
    '.oa-btn-danger{background:transparent;border-color:rgba(229,72,77,.4);color:var(--oa-danger)}',
    '.oa-btn-danger:hover:not(:disabled){background:rgba(229,72,77,.08)}',
    '.oa-btn-ghost{background:transparent;border-color:transparent;color:var(--oa-text-2)}',
    '.oa-btn-ghost:hover:not(:disabled){background:var(--oa-surface-2);color:var(--oa-text)}',
    '.oa-btn-sm{height:26px;padding:0 10px;font-size:12px}',
    '.oa-btn-block{width:100%}',
    '.oa-btn-icon{display:inline-flex}',
    '.oa-icon-btn{width:26px;height:26px;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:6px;',
    '  background:transparent;color:var(--oa-text-3);cursor:pointer}',
    '.oa-icon-btn:hover{background:var(--oa-surface-2);color:var(--oa-text)}',
    '.oa-chip{display:inline-flex;align-items:center;height:22px;padding:0 8px;border-radius:999px;font-size:11.5px;font-weight:560}',
    '.oa-chip-success{background:rgba(18,183,106,.12);color:#0f9d58}',
    '.oa-chip-warning{background:rgba(247,144,9,.14);color:#b25f00}',
    '.oa-chip-danger{background:rgba(229,72,77,.12);color:#c8383c}',
    '.oa-chip-idle{background:var(--oa-surface-2);color:var(--oa-text-2)}',
    '.oa-chip-brand{background:rgba(27,110,243,.10);color:var(--oa-brand)}',
    '.oa-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:44px 16px;color:var(--oa-text-3)}',
    '.oa-empty-icon{width:48px;height:48px;border-radius:14px;background:var(--oa-surface-2);display:flex;align-items:center;justify-content:center}',
    '.oa-empty-title{font-size:13px;color:var(--oa-text-2);font-weight:560}',
    '.oa-empty-hint{font-size:12px}',
    '.oa-muted{color:var(--oa-text-3);font-size:12px}',
    '.oa-spinner{display:inline-flex;align-items:center;gap:8px;color:var(--oa-text-2);font-size:12px}',
    '.oa-spinner::before{content:"";width:13px;height:13px;border-radius:50%;border:2px solid var(--oa-line-2);border-top-color:var(--oa-brand);animation:oa-spin .7s linear infinite}',
    '.oa-spinner.block{display:flex;justify-content:center;padding:36px}',
    '@keyframes oa-spin{to{transform:rotate(360deg)}}',
    '.oa-alert{display:flex;gap:8px;align-items:flex-start;padding:9px 12px;border-radius:8px;font-size:12.5px;background:rgba(229,72,77,.08);color:#b42318}',
    '.oa-alert-success{background:rgba(18,183,106,.10);color:#0b7a4b}',
    '.oa-alert-warn{background:rgba(247,144,9,.12);color:#8a4b00}',
    '.oa-alert-icon{flex:none;display:inline-flex;margin-top:1px}',
    '.oa-toasts{position:fixed;right:18px;bottom:18px;display:flex;flex-direction:column;gap:8px;z-index:60;pointer-events:none}',
    '.oa-toast{pointer-events:auto;padding:9px 14px;border-radius:9px;background:var(--dsw-alias-bg-overlay,#1f2329);color:#fff;font-size:12.5px;',
    '  box-shadow:0 8px 24px rgba(16,24,40,.18);max-width:320px;animation:oa-toast-in .18s ease-out}',
    '.oa-toast-error{background:#c8383c}',
    '.oa-toast-success{background:#0f9d58}',
    '@keyframes oa-toast-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}',
    '.oa-avatar{width:34px;height:34px;border-radius:50%;background:rgba(27,110,243,.12);color:var(--oa-brand);display:inline-flex;',
    '  align-items:center;justify-content:center;font-size:12px;font-weight:600;flex:none}',
    '.oa-avatar-sm{width:26px;height:26px;font-size:11px}',
    '.oa-modal-mask{position:fixed;inset:0;background:rgba(16,24,40,.42);display:flex;align-items:center;justify-content:center;z-index:55;padding:24px}',
    '.oa-modal{width:min(560px,100%);max-height:86vh;display:flex;flex-direction:column;background:var(--oa-surface);border-radius:14px;',
    '  box-shadow:0 18px 48px rgba(16,24,40,.24);overflow:hidden}',
    '.oa-modal.wide{width:min(880px,100%)}',
    '.oa-modal-head{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--oa-line)}',
    '.oa-modal-title{flex:1;font-size:14px;font-weight:640}',
    '.oa-modal-body{padding:16px;overflow:auto;display:flex;flex-direction:column;gap:12px}',
    '.oa-modal-foot{display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid var(--oa-line)}',
    '.oa-input,.oa-select,.oa-textarea{width:100%;height:34px;padding:0 11px;border:1px solid var(--oa-line);border-radius:8px;',
    '  background:var(--oa-surface);color:var(--oa-text);font:inherit;font-size:12.5px;outline:none;transition:border-color .12s,box-shadow .12s}',
    '.oa-textarea{height:auto;padding:9px 11px;resize:vertical;line-height:1.6}',
    '.oa-input:focus,.oa-select:focus,.oa-textarea:focus{border-color:var(--oa-brand);box-shadow:0 0 0 3px rgba(27,110,243,.12)}',
    '.oa-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 18px}',
    '@media (max-width:760px){.oa-form-grid{grid-template-columns:1fr}}',
    '.oa-field{display:flex;flex-direction:column;gap:6px;min-width:0}',
    '.oa-field.span2{grid-column:1/-1}',
    '.oa-field-label{font-size:12px;color:var(--oa-text-2);display:flex;align-items:center;gap:3px}',
    '.oa-req{color:var(--oa-danger)}',
    '.oa-field-value{font-size:13px;color:var(--oa-text);word-break:break-word;line-height:1.6}',
    '.oa-field-value.multiline{white-space:pre-wrap}',
    '.oa-field.invalid .oa-input,.oa-field.invalid .oa-select,.oa-field.invalid .oa-textarea{border-color:var(--oa-danger)}',
    '.oa-field-err{font-size:11.5px;color:var(--oa-danger)}',
    '.oa-radio-group{display:flex;gap:14px;flex-wrap:wrap;padding-top:4px}',
    '.oa-radio{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer}',
    '.oa-radio input{accent-color:var(--oa-brand)}',
    '.oa-switch{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;padding-top:4px}',
    '.oa-switch input{display:none}',
    '.oa-switch-track{width:34px;height:20px;border-radius:999px;background:var(--oa-line-2);position:relative;transition:background .16s}',
    '.oa-switch-track::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .16s}',
    '.oa-switch input:checked+.oa-switch-track{background:var(--oa-brand)}',
    '.oa-switch input:checked+.oa-switch-track::after{transform:translateX(14px)}',
    '.oa-list{display:flex;flex-direction:column}',
    '.oa-row{display:flex;align-items:center;gap:12px;padding:11px 4px;border-bottom:1px solid var(--oa-line)}',
    '.oa-row:last-child{border-bottom:0}',
    '.oa-row.clickable{cursor:pointer;border-radius:8px;padding-left:8px;padding-right:8px;transition:background .12s}',
    '.oa-row.clickable:hover{background:var(--oa-surface-2)}',
    '.oa-row-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;font-size:13px}',
    '.oa-row-meta{font-size:11.5px;color:var(--oa-text-3);display:flex;gap:8px;flex-wrap:wrap}',
    '.oa-row-side{flex:none;display:flex;align-items:center;gap:8px}',
    '.oa-timeline{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}',
    '.oa-timeline-item{display:flex;gap:10px;position:relative;padding:0 0 14px 0}',
    '.oa-timeline-item:not(:last-child)::before{content:"";position:absolute;left:4px;top:14px;bottom:0;width:1px;background:var(--oa-line)}',
    '.oa-timeline-dot{width:9px;height:9px;border-radius:50%;margin-top:5px;flex:none;background:var(--oa-line-2)}',
    '.oa-timeline-body{min-width:0}',
    '.oa-timeline-title{font-size:12.5px;font-weight:560;display:flex;gap:8px;align-items:baseline}',
    '.oa-timeline-time{font-size:11px;color:var(--oa-text-3);font-weight:400}',
    '.oa-timeline-node{font-size:11.5px;color:var(--oa-text-2);margin-top:2px}',
    '.oa-timeline-comment{font-size:12px;color:var(--oa-text-2);margin-top:3px;background:var(--oa-surface-2);padding:6px 9px;border-radius:7px}',
    '.oa-login{position:fixed;inset:0;z-index:120;display:flex;align-items:center;justify-content:center;',
    '  background:radial-gradient(1200px 600px at 20% 0%,#1b3a7a 0%,#0b1f45 55%,#071630 100%)}',
    '.oa-login-card{width:min(380px,calc(100% - 40px));background:var(--dsw-alias-bg-layer-1,#fff);border-radius:16px;padding:26px 26px 22px;',
    '  box-shadow:0 24px 64px rgba(0,0,0,.34);display:flex;flex-direction:column;gap:12px}',
    '.oa-login-brand{display:flex;align-items:center;gap:10px}',
    '.oa-login-mark{width:34px;height:34px;border-radius:10px;background:linear-gradient(145deg,#2f7bff,#1b4fd8);color:#fff;',
    '  display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;letter-spacing:.02em}',
    '.oa-login-title{font-size:15px;font-weight:650}',
    '.oa-login-sub{font-size:11.5px;color:var(--oa-text-3);margin-top:2px}',
    '.oa-login-form{display:flex;flex-direction:column;gap:10px;margin-top:6px}',
    '.oa-login-label{font-size:12px;color:var(--oa-text-2)}',
    '.oa-login-hint{font-size:11px;color:var(--oa-text-3);line-height:1.7;margin-top:2px}',
    '.oa-login-err{font-size:12px;color:var(--oa-danger)}',
    '.oa-chat{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:14px;min-height:0;flex:1}',
    '@media (max-width:1000px){.oa-chat{grid-template-columns:1fr}}',
    '.oa-chat-panel{display:flex;flex-direction:column;min-height:0;background:var(--oa-surface);border:1px solid var(--oa-line);border-radius:var(--oa-radius);overflow:hidden}',
    '.oa-chat-log{flex:1;min-height:260px;max-height:52vh;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:12px}',
    '.oa-bubble{display:flex;gap:9px;align-items:flex-start}',
    '.oa-bubble.user{flex-direction:row-reverse}',
    '.oa-bubble-body{max-width:78%;padding:9px 12px;border-radius:10px;background:var(--oa-surface-2);font-size:12.5px;line-height:1.65;white-space:pre-wrap;word-break:break-word}',
    '.oa-bubble.user .oa-bubble-body{background:rgba(27,110,243,.10);color:var(--oa-text)}',
    '.oa-chat-input{border-top:1px solid var(--oa-line);padding:12px;display:flex;flex-direction:column;gap:8px}',
    '.oa-chat-actions{display:flex;justify-content:flex-end;gap:8px}',
    '.oa-suggest{display:flex;flex-wrap:wrap;gap:6px}',
    '.oa-suggest-chip{border:1px solid var(--oa-line);background:var(--oa-surface);border-radius:999px;padding:4px 10px;font-size:11.5px;',
    '  color:var(--oa-text-2);cursor:pointer}',
    '.oa-suggest-chip:hover{border-color:var(--oa-brand);color:var(--oa-brand)}',
    '.oa-draft{display:flex;flex-direction:column;gap:12px;min-height:0;overflow:auto}',
    '.oa-draft-fields{display:flex;flex-direction:column;gap:6px}',
    '.oa-draft-field{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;background:var(--oa-surface-2);font-size:12px}',
    '.oa-draft-field .type{margin-left:auto;font-size:10.5px;color:var(--oa-text-3)}',
    '.oa-chain{display:flex;flex-direction:column;gap:0;margin:2px 0 0}',
    '.oa-chain-node{display:flex;gap:9px;align-items:flex-start;position:relative;padding-bottom:12px}',
    '.oa-chain-node:not(:last-child)::before{content:"";position:absolute;left:5px;top:13px;bottom:0;width:1px;background:var(--oa-line)}',
    '.oa-chain-dot{width:11px;height:11px;border-radius:50%;border:2px solid var(--oa-brand);background:var(--oa-surface);margin-top:3px;flex:none}',
    '.oa-chain-dot.end{border-color:var(--oa-line-2)}',
    '.oa-chain-name{font-size:12.5px;font-weight:560}',
    '.oa-chain-meta{font-size:11px;color:var(--oa-text-3)}',
    '.oa-panelgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px}',
    '.oa-proccard{background:var(--oa-surface);border:1px solid var(--oa-line);border-radius:var(--oa-radius);padding:14px;cursor:pointer;',
    '  text-align:left;font:inherit;color:inherit;transition:border-color .14s,box-shadow .14s}',
    '.oa-proccard:hover{border-color:var(--oa-line-2);box-shadow:0 3px 14px rgba(16,24,40,.07)}',
    '.oa-proccard-name{font-size:13px;font-weight:600}',
    '.oa-proccard-meta{font-size:11.5px;color:var(--oa-text-3);margin-top:4px}',
    '.oa-two-col{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:14px;align-items:start}',
    '@media (max-width:900px){.oa-two-col{grid-template-columns:1fr}}',
    '.oa-sticky{position:sticky;top:0}',
    '.oa-kv{display:flex;flex-direction:column;gap:8px}',
    '.oa-kv-row{display:flex;justify-content:space-between;gap:12px;font-size:12px}',
    '.oa-kv-key{color:var(--oa-text-3)}',
    '.oa-kv-val{text-align:right;min-width:0;word-break:break-word}',
    '.oa-toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
    '.oa-search{position:relative;flex:1;min-width:160px}',
    '.oa-search .oa-input{padding-left:30px}',
    '.oa-search .icon{position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--oa-text-3);display:flex}',
    '.oa-badge{display:inline-flex;align-items:center;justify-content:center;min-width:15px;height:15px;padding:0 4px;border-radius:999px;',
    '  background:var(--oa-danger);color:#fff;font-size:9.5px;font-weight:600;line-height:1}',
    '.oa-side-dot{position:absolute;top:2px;right:1px}',
    '.oa-rel{position:relative;display:inline-flex}',
    '/* ---------------- 深色主题 ---------------- */',
    '/* 只覆盖本插件用到的 --oa-* 变量，作用域锁在 .oa-root[data-oa-theme="dark"]：',
    '   宿主品牌 / DSH 主题一律不动，页签切走或插件卸载都不会留下痕迹。',
    '   color-scheme:dark 让原生控件（下拉、滚动条、日期选择器）也走深色。 */',
    '.oa-root[data-oa-theme="dark"]{',
    '  color-scheme:dark;',
    '  --oa-bg:#17181c;',
    '  --oa-surface:#202127;',
    '  --oa-surface-2:#2a2c34;',
    '  --oa-line:#2c2e36;',
    '  --oa-line-2:#3b3e48;',
    '  --oa-text:#e8eaed;',
    '  --oa-text-2:#a0a4ad;',
    '  --oa-text-3:#7f838c;',
    '  --oa-brand:#4d8dfa;',
    '  --oa-success:#3ddc84;',
    '  --oa-warn:#f7a63f;',
    '  --oa-danger:#e5484d}',
    '/* 芯片 / 提示条 / 色调块里写死的前景色是给白底配的，深色下统一提亮一档，保证可读 */',
    '.oa-root[data-oa-theme="dark"] .oa-chip-success{background:rgba(61,220,132,.14);color:#5ce49a}',
    '.oa-root[data-oa-theme="dark"] .oa-chip-warning{background:rgba(247,166,63,.16);color:#f5b463}',
    '.oa-root[data-oa-theme="dark"] .oa-chip-danger{background:rgba(229,72,77,.20);color:#ff8689}',
    '.oa-root[data-oa-theme="dark"] .oa-chip-brand{background:rgba(77,141,250,.18);color:#8ab4ff}',
    '.oa-root[data-oa-theme="dark"] .oa-alert{background:rgba(229,72,77,.14);color:#ff9a9d}',
    '.oa-root[data-oa-theme="dark"] .oa-alert-success{background:rgba(61,220,132,.12);color:#6be5a6}',
    '.oa-root[data-oa-theme="dark"] .oa-alert-warn{background:rgba(247,166,63,.14);color:#f7bb6a}',
    '.oa-root[data-oa-theme="dark"] .oa-tone-blue{background:rgba(77,141,250,.18);color:#8ab4ff}',
    '.oa-root[data-oa-theme="dark"] .oa-tone-green,.oa-root[data-oa-theme="dark"] .oa-tone-success{background:rgba(61,220,132,.14);color:#5ce49a}',
    '.oa-root[data-oa-theme="dark"] .oa-tone-violet,.oa-root[data-oa-theme="dark"] .oa-tone-brand{background:rgba(150,124,255,.18);color:#b3a1ff}',
    '.oa-root[data-oa-theme="dark"] .oa-tone-orange,.oa-root[data-oa-theme="dark"] .oa-tone-warning{background:rgba(247,166,63,.16);color:#f5b463}',
    '.oa-root[data-oa-theme="dark"] .oa-tone-red,.oa-root[data-oa-theme="dark"] .oa-tone-danger{background:rgba(229,72,77,.20);color:#ff8689}',
    '/* 表单项：边框/文字走变量，这里只调聚焦光圈和占位符对比度 */',
    '.oa-root[data-oa-theme="dark"] .oa-input:focus,.oa-root[data-oa-theme="dark"] .oa-select:focus,.oa-root[data-oa-theme="dark"] .oa-textarea:focus{box-shadow:0 0 0 3px rgba(77,141,250,.26)}',
    '.oa-root[data-oa-theme="dark"] .oa-input::placeholder,.oa-root[data-oa-theme="dark"] .oa-textarea::placeholder{color:#6f737b}',
    '/* 列表行 / 气泡 / 卡片在深色下用一点点提亮做层次，避免全黑粘在一起 */',
    '.oa-root[data-oa-theme="dark"] .oa-row.clickable:hover{background:#262932}',
    '.oa-root[data-oa-theme="dark"] .oa-toast{box-shadow:0 8px 24px rgba(0,0,0,.55)}',
    '.oa-root[data-oa-theme="dark"] .oa-modal-mask{background:rgba(0,0,0,.58)}',
  ].join('\n')
})();

/* ==== src/10-shell.js (20.5 KB) ==== */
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

/* ==== src/15-brand.js (0.5 KB) ==== */
/**
 * src/15-brand.js — 品牌文案常量。
 *
 * 注意：作为 DSH 插件安装时**不改 DSH 自己的 logo / 品牌位 / 窗口标题**，
 * 只把名字用在插件自己的页面文案里（页签、连接门、提示语）。
 */

;(function () {
  OA.brand = {
    name: '致远工作台',
    version: '2.0',
    shortName: 'WB',
  }

  /** 兼容旧调用：插件形态下不做任何品牌替换。 */
  OA.registerBrand = function () {
    /* no-op：不改宿主品牌 */
  }
})();

/* ==== src/26-mcp-home.js (19.5 KB) ==== */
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

/* ==== src/30-meetings.js (11.5 KB) ==== */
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

/* ==== src/36-mcp-todo.js (80.0 KB) ==== */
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

/* ==== src/66-mcp-start.js (48.9 KB) ==== */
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

/* ==== src/70-skillhub.js (21.6 KB) ==== */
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

/* ==== src/92-vpnview.js (62.2 KB) ==== */
/**
 * src/92-vpnview.js — 内置浏览器登录 aTrust VPN 的 React 组件。
 *
 * 桌面版（DSH Desktop）：用 `window.dshDesktop.browser.acquire()` 拿一个 webview 租约，
 *   自己创建 <webview>（不受 React 管理：容器用 ref，webview 手动 append），
 *   加载 aTrust 登录页 → 注入脚本自动填账号密码 → 提交 → 每 3 秒轮询 `OA.vpn.state()`
 *   直到隧道 (`tunnel.up`) 起来。凭据只在连接函数的局部作用域里用一次，不进 state、不写日志。
 *
 * Web 版（没有 dshDesktop）：不建 webview，直接 `OA.vpn.openBrowser()` 用系统浏览器打开登录页，
 *   状态仍靠同一个轮询判定，隧道一通界面自己变绿。
 *
 * 对外暴露（96-connect.js 直接复用）：
 *   OA.VpnView   = 组件，props: { mode: 'inline' | 'modal', onClose?: fn }
 *                  - mode='inline'：可直接嵌在面板里（左侧入口注册后也能当页面用）
 *                  - mode='modal' ：自带遮罩 + 标题栏 + 关闭按钮，适合挂在「连接 VPN」按钮上
 *   OA.pages['oa-vpnview'] = 页面包装（标题 + inline 组件），shell 注册了入口就能直接用
 *   OA.vpnSupport.embedded()   → 当前环境有没有内置浏览器（桌面版 true）
 *   OA.vpnSupport.openSystemBrowser() → 退回系统浏览器开登录页
 *
 * 兜底策略（任何一个环节坏了都不白屏）：
 *   取凭据 404 / 申请租约失败 / webview 建不出来 / loadURL 多次失败 / 轮询接口异常
 *   → 记一条日志 + 给可操作提示，并在需要时自动退回系统浏览器。
 */

;(function () {
  var h = OA.h
  var useState = OA.React.useState
  var useEffect = OA.React.useEffect
  var useRef = OA.React.useRef
  var useCallback = OA.React.useCallback

  // ---------------------------------------------------------------- 常量

  var API = '/vpn/api'
  var POLL_MS = 3000 // 隧道状态轮询间隔（题目要求 3 秒）
  var FILL_RETRY_MS = 1200 // 登录页还没出来时，填表重试间隔
  var LOGIN_TIMEOUT_MS = 150000 // 整个登录流程上限
  var GUEST_OWNER = 'oa-vpnview' // 内置浏览器租约的 owner 标识
  var LOG_LIMIT = 60
  var DEFAULT_SERVER = 'https://vpn.seeyon.com'
  var STYLE_ID = 'oa-vpnview-style'
  var DISCONNECT_HINT = '断开请在 aTrust 托盘图标里点「断开 / 退出登录」；工作台不强制断连，避免误断正在用的内网连接。'

  var CSS = [
    '.oa-vv{display:flex;flex-direction:column;gap:12px;min-height:0;font-size:12.5px;color:var(--oa-text)}',
    '.oa-vv *{box-sizing:border-box}',
    '.oa-vv-head{display:flex;align-items:center;gap:10px;flex:none}',
    '.oa-vv-title{font-size:13.5px;font-weight:640}',
    '.oa-vv-spacer{flex:1;min-width:4px}',
    '.oa-vv-card{display:flex;flex-direction:column;gap:10px;padding:12px 14px;border:1px solid var(--oa-line);',
    '  border-radius:10px;background:var(--oa-surface);flex:none}',
    '.oa-vv-state{display:flex;align-items:center;gap:9px;min-width:0}',
    '.oa-vv-dot{width:9px;height:9px;border-radius:50%;flex:none;background:var(--oa-text-3)}',
    '.oa-vv-dot.on{background:var(--oa-success);box-shadow:0 0 0 4px rgba(18,183,106,.14)}',
    '.oa-vv-dot.busy{background:var(--oa-brand);box-shadow:0 0 0 4px rgba(27,110,243,.14);animation:oa-vv-pulse 1.2s ease-in-out infinite}',
    '.oa-vv-dot.warn{background:var(--oa-warn);box-shadow:0 0 0 4px rgba(247,144,9,.16)}',
    '.oa-vv-dot.err{background:var(--oa-danger);box-shadow:0 0 0 4px rgba(229,72,77,.14)}',
    '@keyframes oa-vv-pulse{0%,100%{opacity:1}50%{opacity:.35}}',
    '.oa-vv-label{font-size:13px;font-weight:600;line-height:1.3}',
    '.oa-vv-detail{font-size:11.5px;color:var(--oa-text-2);line-height:1.6;margin-top:2px;word-break:break-word}',
    '.oa-vv-steps{display:flex;gap:12px;flex-wrap:wrap;font-size:11.5px;color:var(--oa-text-3)}',
    '.oa-vv-step.done{color:#0b8a56}',
    '.oa-vv-step.active{color:var(--oa-brand);font-weight:600}',
    '.oa-vv-meta{display:flex;gap:18px;flex-wrap:wrap;padding-top:10px;border-top:1px dashed var(--oa-line)}',
    '.oa-vv-meta-item{min-width:0}',
    '.oa-vv-meta-k{font-size:10.5px;color:var(--oa-text-3);letter-spacing:.02em}',
    '.oa-vv-meta-v{font-size:12px;margin-top:2px;word-break:break-all;font-variant-numeric:tabular-nums}',
    '.oa-vv-browser{border:1px solid var(--oa-line);border-radius:10px;overflow:hidden;background:#fff;',
    '  display:flex;flex-direction:column;height:360px;min-height:240px;flex:none}',
    '.oa-vv-browser.hidden{display:none}',
    '.oa-vv-browser-bar{display:flex;align-items:center;gap:8px;padding:6px 10px;flex:none;',
    '  background:var(--oa-surface-2);border-bottom:1px solid var(--oa-line);font-size:11.5px;color:var(--oa-text-2)}',
    '.oa-vv-browser-body{flex:1;min-height:0;position:relative;background:#fff;display:flex}',
    '.oa-vv-browser-body webview{position:absolute;inset:0;width:100%;height:100%;border:0;display:flex}',
    '.oa-vv-browser-tip{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;',
    '  padding:24px;text-align:center;color:var(--oa-text-3);font-size:12px;line-height:1.8}',
    '.oa-vv-log{border:1px solid var(--oa-line);border-radius:10px;background:var(--oa-surface);',
    '  max-height:150px;overflow:auto;padding:4px 0;flex:none}',
    '.oa-vv-row{display:flex;gap:8px;padding:4px 12px;font-size:11.5px;line-height:1.55}',
    '.oa-vv-time{flex:none;width:54px;color:var(--oa-text-3);font-variant-numeric:tabular-nums}',
    '.oa-vv-msg{flex:1;min-width:0;word-break:break-word}',
    '.oa-vv-row.ok .oa-vv-msg{color:#0b8a56}',
    '.oa-vv-row.warn .oa-vv-msg{color:#b25f00}',
    '.oa-vv-row.error .oa-vv-msg{color:#c8383c}',
    '.oa-vv-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;flex:none}',
    '.oa-vv-code{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
    '.oa-vv-code .oa-input{max-width:200px}',
    '.oa-vv-cred{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px dashed var(--oa-line-2);',
    '  border-radius:10px;background:var(--oa-surface-2);flex:none}',
    '.oa-vv-cred-title{font-size:12px;font-weight:600;color:var(--oa-text-2);line-height:1.6}',
    '.oa-vv-cred-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
    '.oa-vv-cred-row .oa-input{max-width:220px}',
    '.oa-vv-cred-err{font-size:11.5px;color:var(--oa-danger)}',
    '.oa-vv-hint{padding:8px 12px;border:1px dashed var(--oa-line-2);border-radius:8px;background:var(--oa-surface-2);',
    '  font-size:12px;color:var(--oa-text-2);line-height:1.7;flex:none}',
    '.oa-vv-mask{position:fixed;inset:0;z-index:70;display:flex;align-items:center;justify-content:center;',
    '  padding:24px;background:rgba(16,24,40,.42)}',
    '.oa-vv-modal{width:min(900px,100%);max-height:88vh;display:flex;flex-direction:column;overflow:hidden;',
    '  background:var(--oa-surface);border-radius:14px;box-shadow:0 18px 48px rgba(16,24,40,.24)}',
    '.oa-vv-modal-head{display:flex;align-items:center;gap:10px;padding:12px 16px;flex:none;border-bottom:1px solid var(--oa-line)}',
    '.oa-vv-modal-body{display:flex;flex-direction:column;gap:12px;padding:14px 16px;overflow:auto;min-height:0}'
  ].join('\n')

  var PROBE_SCRIPT =
    '(function(){' +
    'var p=document.querySelector("input[type=password]");var still=false;' +
    'try{var pr=p?p.getBoundingClientRect():null;still=!!pr&&pr.width>2&&pr.height>2}catch(e){}' +
    'var cap=false;try{cap=Boolean(document.querySelector("input[placeholder*=验证码],input[placeholder*=短信],input[name*=captcha i]"))}catch(e){}' +
    'var b=null,ns=Array.prototype.slice.call(document.querySelectorAll("button,[role=button],a"));' +
    'for(var i=0;i<ns.length;i++){var t=((ns[i].innerText||"")+"").replace(/ /g,"");' +
    'if(t==="登录"||t==="登陆"||t==="立即登录"){b=ns[i];break}}' +
    'var br=b?b.getBoundingClientRect():null;' +
    'return JSON.stringify({still:still,captcha:cap,rect:br?{x:br.left,y:br.top,w:br.width,h:br.height}:null})' +
    '})()'

  var HINT_SCRIPT =
    '(function(){' +
    'var b=document.body?String(document.body.innerText):"";' +
    'var m=b.match(/.{0,30}(错误|失败|不能为空|请输入|验证码|已过期|拒绝|不正确|锁定|超时|未同意).{0,30}/);' +
    'return m?m[0].replace(/\\s+/g," "):""' +
    '})()'

  var CLICK_LOGIN_SCRIPT =
    '(function(){' +
    'var ns=Array.prototype.slice.call(document.querySelectorAll("button,[role=button],a"));' +
    'for(var i=0;i<ns.length;i++){var t=((ns[i].innerText||"")+"").replace(/ /g,"");' +
    'if(t==="登录"||t==="登陆"||t==="立即登录"){try{ns[i].click()}catch(e){}return "click"}}' +
    'return "none"' +
    '})()'

  var JS_MOUSE_LOGIN_SCRIPT =
    '(function(){' +
    'var ns=Array.prototype.slice.call(document.querySelectorAll("button,[role=button],a"));' +
    'for(var i=0;i<ns.length;i++){var t=((ns[i].innerText||"")+"").replace(/ /g,"");' +
    'if(t==="登录"||t==="登陆"||t==="立即登录"){var b=ns[i];var r=b.getBoundingClientRect();' +
    '["mousedown","mouseup","click"].forEach(function(k){b.dispatchEvent(new MouseEvent(k,{bubbles:true,cancelable:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2}))});' +
    'return "js-mouse"}}' +
    'return "none"' +
    '})()'

  // ---------------------------------------------------------------- 小工具

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms)
    })
  }

  function safeText(err) {
    if (!err) return '未知错误'
    if (typeof err === 'string') return err
    if (err.message) return String(err.message)
    return String(err)
  }

  function fmtDuration(ms) {
    if (!ms || ms < 0) return '—'
    var seconds = ms / 1000
    if (seconds < 60) return seconds.toFixed(1) + 's'
    return Math.floor(seconds / 60) + 'm ' + Math.round(seconds % 60) + 's'
  }

  function pad2(n) {
    return n < 10 ? '0' + n : String(n)
  }

  function clockText(at) {
    var d = new Date(at)
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds())
  }

  function parseInfo(raw) {
    var text = raw
    if (text && typeof text === 'object') text = JSON.stringify(text)
    try {
      var parsed = JSON.parse(String(text))
      if (parsed && typeof parsed === 'object') return parsed
    } catch (e) {
      /* 注入脚本被宿主拦下时会拿到 undefined，退回字符串 */
    }
    return { s: String(text === undefined || text === null ? '' : text) }
  }

  function ensureStyle() {
    try {
      if (document.getElementById(STYLE_ID)) return
      var style = document.createElement('style')
      style.id = STYLE_ID
      style.setAttribute('data-oa-vpnview', 'styles')
      style.textContent = CSS
      ;(document.head || document.documentElement).appendChild(style)
    } catch (e) {
      /* 样式注入失败不影响功能，最多难看点 */
    }
  }

  /** 内置浏览器桥（桌面版才有）。拿不到就返回 null，调用方一律走降级分支。 */
  function getBridge() {
    try {
      var desktop = window.dshDesktop
      if (!desktop || desktop.protocolVersion !== 1) return null
      var bridge = desktop.browser
      if (!bridge || typeof bridge.acquire !== 'function') return null
      return bridge
    } catch (e) {
      return null
    }
  }

  /** 打 /vpn/api/*：沿用 00-runtime rawFetch 的语义，但不抛 HTTP 错，方便区分 404。 */
  function vpnRequest(path, options) {
    options = options || {}
    var method = (options.method || 'GET').toUpperCase()
    var init = { method: method, credentials: 'same-origin' }
    if (method !== 'GET') {
      init.headers = { 'Content-Type': 'application/json' }
      init.body = JSON.stringify(options.body || {})
    }
    return fetch(API + path, init)
      .then(function (res) {
        return res.text().then(function (text) {
          var data = null
          if (text) {
            try {
              data = JSON.parse(text)
            } catch (e) {
              data = null
            }
          }
          return { status: res.status, ok: res.ok, data: data }
        })
      })
      .catch(function (err) {
        var error = new Error('接口不可用：' + safeText(err))
        error.network = true
        throw error
      })
  }

  function responseMessage(res, fallback) {
    var data = res && res.data
    if (data && typeof data === 'object') {
      if (typeof data.error === 'string' && data.error) return data.error
      if (typeof data.message === 'string' && data.message) return data.message
    }
    return fallback || '请求失败（HTTP ' + ((res && res.status) || '?') + '）'
  }

  function isMissingRoute(res) {
    return Boolean(res && (res.status === 404 || res.status === 405 || res.status === 501))
  }

  /** 等 DOM 里出现某个 ref 指向的节点（容器可见后 webview 才能挂）。 */
  function waitFor(getter, timeoutMs) {
    return new Promise(function (resolve) {
      var startedAt = Date.now()
      function step() {
        var value = null
        try {
          value = getter()
        } catch (e) {
          value = null
        }
        if (value) return resolve(value)
        if (Date.now() - startedAt >= timeoutMs) return resolve(null)
        setTimeout(step, 60)
      }
      step()
    })
  }

  /** 等 webview 的一个事件（dom-ready 等），超时返回 false。 */
  function waitEvent(target, name, timeoutMs) {
    return new Promise(function (resolve) {
      var done = false
      function finish(value) {
        if (done) return
        done = true
        try {
          target.removeEventListener(name, onHit)
        } catch (e) {
          /* ignore */
        }
        resolve(value)
      }
      function onHit() {
        finish(true)
      }
      try {
        target.addEventListener(name, onHit)
      } catch (e) {
        resolve(false)
        return
      }
      setTimeout(function () {
        finish(false)
      }, timeoutMs)
    })
  }

  // ---------------------------------------------------------------- 登录页注入脚本

  /**
   * 在内置浏览器里填表：先找密码框，再找同屏的文本输入框当账号，
   * 顺手勾上「我已阅读并同意」这类单选框。返回 JSON 诊断，方便日志里看出卡在哪。
   * 注意：这里的 username / password 只是脚本字符串里的字面量，用完即弃，不落任何存储。
   */
  function buildFillScript(username, password) {
    return (
      '(function(){' +
      'var U=' + JSON.stringify(String(username)) + ';' +
      'var P=' + JSON.stringify(String(password)) + ';' +
      'function info(o){o.title=(document.title||"").slice(0,40);return JSON.stringify(o)}' +
      'function shown(el){if(!el)return false;try{var s=getComputedStyle(el);' +
      'if(s.display==="none"||s.visibility==="hidden"||s.opacity==="0")return false;' +
      'var r=el.getBoundingClientRect();return r.width>2&&r.height>2}catch(e){return false}}' +
      'var inputs=Array.prototype.slice.call(document.querySelectorAll("input"));' +
      'var pwd=null,user=null,i,el,t,pwdList=[];' +
      'for(i=0;i<inputs.length;i++){el=inputs[i];if((el.type||"").toLowerCase()==="password"&&shown(el))pwdList.push(el)}' +
      'if(!pwdList.length){var tabs=Array.prototype.slice.call(document.querySelectorAll("div,span,a,button"));' +
      'for(i=0;i<tabs.length;i++){var tb=tabs[i];var tt=((tb.innerText||tb.textContent||"")+"");' +
      'if(tt.length>10||!/账号密码|密码登录|账号登录/.test(tt))continue;if(!shown(tb))continue;try{tb.click()}catch(e){}' +
      'return info({s:"tab",inputs:inputs.length})}}' +
      'if(!pwdList.length)return info({s:"no-form",inputs:inputs.length});' +
      'for(i=0;i<pwdList.length;i++){el=pwdList[i];if(/密码|password/i.test((el.id||"")+(el.name||"")+(el.placeholder||""))){pwd=el;break}}' +
      'if(!pwd)pwd=pwdList[pwdList.length-1];' +
      'var hint=/账号|帐号|用户名|用户|工号|手机|邮箱|account|user|login/i;' +
      'for(i=0;i<inputs.length;i++){el=inputs[i];if(el===pwd)continue;t=(el.type||"text").toLowerCase();' +
      'if(!(t==="text"||t==="tel"||t==="email"||t==="number"||t===""))continue;if(!shown(el))continue;' +
      'var tag=(el.placeholder||"")+(el.name||"")+(el.id||"")+(el.getAttribute("aria-label")||"");' +
      'if(hint.test(tag)){user=el;break}}' +
      'if(!user){for(i=0;i<inputs.length;i++){el=inputs[i];if(el===pwd)continue;t=(el.type||"text").toLowerCase();' +
      'if((t==="text"||t==="tel"||t==="email"||t==="number"||t==="")&&shown(el)){user=el;break}}}' +
      'for(i=0;i<inputs.length;i++){el=inputs[i];if(el===pwd||el===user)continue;' +
      'if(shown(el)&&/(验证码|captcha)/i.test((el.placeholder||"")+(el.name||"")+(el.id||"")))return info({s:"captcha"})}' +
      'var imgs=Array.prototype.slice.call(document.querySelectorAll("img"));' +
      'for(i=0;i<imgs.length;i++){if(shown(imgs[i])&&/(checkcode|captcha|verify)/i.test(imgs[i].src||""))return info({s:"captcha"})}' +
      'function setv(node,val){try{node.focus()}catch(e){}' +
      'try{var d=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value");d&&d.set?d.set.call(node,val):(node.value=val)}catch(e){node.value=val}' +
      'node.dispatchEvent(new Event("input",{bubbles:true}));node.dispatchEvent(new Event("change",{bubbles:true}))}' +
      'function nearText(node,levels){var s="",cur=node,k=0;while(cur&&k<(levels||3)){s+=((cur.innerText||"")+" ");cur=cur.parentElement;k++}return s}' +
      'var agree=null,boxList=Array.prototype.slice.call(document.querySelectorAll("input[type=checkbox]"));' +
      'for(i=0;i<boxList.length;i++){el=boxList[i];if(el.checked)continue;if(/同意|协议|agreement/i.test(nearText(el,3))){agree=el;break}}' +
      'if(!agree&&boxList.length===1&&!boxList[0].checked)agree=boxList[0];' +
      'if(agree){try{var lab=agree.closest("label");(lab||agree.parentElement||agree).click()}catch(e){}' +
      'if(!agree.checked){try{agree.click()}catch(e){}}' +
      'if(!agree.checked){var txList=Array.prototype.slice.call(document.querySelectorAll("span,div,label,p"));' +
      'for(i=0;i<txList.length;i++){var nd=txList[i];var s2=(nd.innerText||"");' +
      'if(s2.length<=40&&/我已阅读|同意.*协议|阅读.*协议/.test(s2)&&shown(nd)){try{nd.click()}catch(e){}break}}}' +
      'if(!agree.checked){var up=agree.parentElement;for(i=0;i<3&&up;i++){if(/check/i.test(""+(up.className||""))){try{up.click()}catch(e){}break}up=up.parentElement}}' +
      'if(!agree.checked){try{agree.click()}catch(e){}}}' +
      'if(user)setv(user,U);' +
      'setv(pwd,P);' +
      'var nodes=Array.prototype.slice.call(document.querySelectorAll("button,[role=button],a,div,span"));' +
      'var btn=null;' +
      'for(i=0;i<nodes.length;i++){var b=nodes[i];var txt=((b.innerText||b.textContent||"")+"").replace(/\\s+/g,"");' +
      'if(!txt||txt.length>6)continue;if(!/^(登录|登陆|立即登录|登录账号|LOGIN)$/i.test(txt))continue;if(!shown(b))continue;' +
      'if(b.tagName==="DIV"||b.tagName==="SPAN"){var p2=b.parentElement;if(p2&&/btn|button/i.test((p2.className||"")+"")){b=p2}}' +
      'btn=b;break}' +
      'if(!btn){try{pwd.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,key:"Enter",keyCode:13,which:13}));' +
      'pwd.dispatchEvent(new KeyboardEvent("keyup",{bubbles:true,key:"Enter",keyCode:13,which:13}))}catch(e){}' +
      'return info({s:"enter",user:!!user,pwdOk:(pwd.value||"").length>0,agreed:agree?!!agree.checked:null})}' +
      'var br=btn.getBoundingClientRect();' +
      'return info({s:"ready",user:!!user,pwdOk:(pwd.value||"").length>0,agreed:agree?!!agree.checked:null,' +
      'disabled:!!btn.disabled||btn.getAttribute("aria-disabled")==="true",rect:{x:br.left,y:br.top,w:br.width,h:br.height}})' +
      '})()'
    )
  }

  /**
   * 走 webview 的输入通道产生 isTrusted 真实鼠标事件（合成 click 会被某些前端校验丢掉）。
   */
  function clickAt(view, rect) {
    if (!rect || !(rect.w > 0) || !(rect.h > 0)) return false
    var x = Math.round(rect.x + rect.w / 2)
    var y = Math.round(rect.y + rect.h / 2)
    try {
      try {
        view.focus()
      } catch (e) {
        /* 焦点拿不到就继续，鼠标事件有时也能到 */
      }
      view.sendInputEvent({ type: 'mouseMove', x: x, y: y })
      view.sendInputEvent({ type: 'mouseDown', x: x, y: y, button: 'left', clickCount: 1 })
      view.sendInputEvent({ type: 'mouseUp', x: x, y: y, button: 'left', clickCount: 1 })
      return true
    } catch (e) {
      return false
    }
  }

  async function runScript(view, script) {
    try {
      return await view.executeJavaScript(script, true)
    } catch (e) {
      return ''
    }
  }

  async function fillOnce(view, username, password) {
    var raw = await runScript(view, buildFillScript(username, password))
    if (raw === '' || raw === undefined || raw === null) return { s: 'exec-error' }
    return parseInfo(raw)
  }

  async function probePage(view) {
    var raw = await runScript(view, PROBE_SCRIPT)
    if (!raw) return null
    try {
      return JSON.parse(String(raw))
    } catch (e) {
      return null
    }
  }

  async function readPageHint(view) {
    var raw = await runScript(view, HINT_SCRIPT)
    return raw ? String(raw).slice(0, 120) : ''
  }

  // ---------------------------------------------------------------- 组件

  function VpnView(props) {
    var mode = props.mode === 'modal' ? 'modal' : 'inline'
    var onClose = typeof props.onClose === 'function' ? props.onClose : null

    ensureStyle()

    var statePair = useState(null)
    var snapshot = statePair[0]
    var setSnapshot = statePair[1]

    var phasePair = useState('idle')
    var phase = phasePair[0]
    var setPhase = phasePair[1]

    var eventPair = useState([])
    var events = eventPair[0]
    var setEvents = eventPair[1]

    var errorPair = useState('')
    var error = errorPair[0]
    var setError = errorPair[1]

    var stateErrPair = useState('')
    var stateError = stateErrPair[0]
    var setStateError = stateErrPair[1]

    var hintPair = useState('')
    var hint = hintPair[0]
    var setHint = hintPair[1]

    var browserPair = useState(false)
    var browserOpen = browserPair[0]
    var setBrowserOpen = browserPair[1]

    var guestPair = useState(false)
    var hasGuest = guestPair[0]
    var setHasGuest = guestPair[1]

    var bridgePair = useState(function () {
      return Boolean(getBridge())
    })
    var bridgeReady = bridgePair[0]
    var setBridgeReady = bridgePair[1]

    var codeOpenPair = useState(false)
    var codeOpen = codeOpenPair[0]
    var setCodeOpen = codeOpenPair[1]

    var codePair = useState('')
    var codeText = codePair[0]
    var setCodeText = codePair[1]

    var codeBusyPair = useState(false)
    var codeBusy = codeBusyPair[0]
    var setCodeBusy = codeBusyPair[1]

    var startedPair = useState(0)
    var startedAt = startedPair[0]
    var setStartedAt = startedPair[1]

    var nowPair = useState(Date.now())
    var now = nowPair[0]
    var setNow = nowPair[1]

    var credUserPair = useState('')
    var credUser = credUserPair[0]
    var setCredUser = credUserPair[1]

    var credBusyPair = useState(false)
    var credBusy = credBusyPair[0]
    var setCredBusy = credBusyPair[1]

    var credErrPair = useState('')
    var credError = credErrPair[0]
    var setCredError = credErrPair[1]

    // ref：webview 不在 React 管里，容器 / 租约 / 计时器都放这里
    var hostRef = useRef(null)
    var guestRef = useRef(null)
    var credPassRef = useRef(null)
    var phaseRef = useRef('idle')
    var busyRef = useRef(false)
    var settleRef = useRef(null)
    var timeoutRef = useRef(null)
    var stoppedRef = useRef(false)
    var failRef = useRef(0)
    var runRef = useRef(0)

    // 隧道判定只看 snapshot（每 3 秒刷一次）；提前算出来，好让下面几个 effect 的 deps 拿到真值
    var tunnelUp = Boolean(snapshot && snapshot.tunnel && snapshot.tunnel.up)
    var tunnelIp =
      snapshot && snapshot.tunnel && snapshot.tunnel.addresses && snapshot.tunnel.addresses.length
        ? snapshot.tunnel.addresses
            .map(function (item) {
              return item && item.ip ? item.ip : String(item)
            })
            .join(' / ')
        : '—'

    var setPhaseSafe = useCallback(function (next) {
      phaseRef.current = next
      setPhase(next)
    }, [])

    var logEvent = useCallback(function (message, level) {
      var text = message === undefined || message === null ? '' : String(message)
      setEvents(function (prev) {
        var next = prev.concat([{ at: Date.now(), text: text, level: level || '' }])
        return next.length > LOG_LIMIT ? next.slice(next.length - LOG_LIMIT) : next
      })
    }, [])

    /** 释放 webview 租约：先从 DOM 摘掉，再通知宿主。任何一步失败都不抛。 */
    var releaseGuest = useCallback(function () {
      var guest = guestRef.current
      guestRef.current = null
      if (!guest) return Promise.resolve(false)
      try {
        if (guest.view && guest.view.parentNode) guest.view.parentNode.removeChild(guest.view)
      } catch (e) {
        /* ignore */
      }
      try {
        return Promise.resolve(guest.bridge.release(guest.lease)).then(
          function () {
            return true
          },
          function () {
            return false
          }
        )
      } catch (e) {
        return Promise.resolve(false)
      }
    }, [])

    /** 读一次 /vpn/api/state；连续失败 3 次才提示，避免抖一下就红一片。 */
    var loadState = useCallback(
      function () {
        return OA.vpn
          .state()
          .then(function (data) {
            failRef.current = 0
            setStateError('')
            setSnapshot(data || null)
            return data || null
          })
          .catch(function (err) {
            failRef.current += 1
            if (failRef.current === 3) {
              setStateError('读不到 VPN 状态（' + safeText(err) + '），组件会继续重试')
              logEvent('状态接口连续失败 3 次：' + safeText(err), 'error')
            }
            return null
          })
      },
      [logEvent]
    )

    /** 退回系统浏览器：Web 版、内置浏览器失败、没凭据时都走这里。 */
    var openSystemBrowser = useCallback(
      async function () {
        try {
          var res = await OA.vpn.openBrowser()
          if (res && res.ok === false) throw new Error(res.error || '打开登录页失败')
          var url = (res && res.url) || ''
          logEvent('已在系统浏览器打开登录页' + (url ? '：' + url : ''), 'ok')
          setHint('已在系统浏览器打开 aTrust 登录页，登录后会自动变绿：本组件每 3 秒检查一次隧道，连上就显示「已连接」。')
          return true
        } catch (err) {
          logEvent('打开系统浏览器失败：' + safeText(err), 'error')
          setError('打开系统浏览器失败：' + safeText(err))
          return false
        }
      },
      [logEvent]
    )

    function stopTimers() {
      if (settleRef.current) {
        clearInterval(settleRef.current)
        settleRef.current = null
      }
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
        timeoutRef.current = null
      }
    }

    // 启动：先读一次状态，之后每 3 秒轮询（连接流程自己带轮询时不重复打）
    useEffect(function () {
      stoppedRef.current = false
      ensureStyle()
      loadState()
      var poll = setInterval(function () {
        if (settleRef.current) return
        loadState()
      }, POLL_MS)
      return function () {
        stoppedRef.current = true
        clearInterval(poll)
        stopTimers()
        busyRef.current = false
        releaseGuest()
      }
    }, [loadState, releaseGuest])

    // 耗时展示：只有连接中才每秒跳一次（连上了就停，别空转）
    useEffect(
      function () {
        if (!startedAt || tunnelUp) return undefined
        var timer = setInterval(function () {
          setNow(Date.now())
        }, 1000)
        return function () {
          clearInterval(timer)
        }
      },
      [startedAt, tunnelUp]
    )

    // 配置到了就顺手把账号填进补录表单（不动密码）
    useEffect(function () {
      var cfg = snapshot && snapshot.config
      if (cfg && cfg.user && !credUser) setCredUser(cfg.user)
    }, [snapshot])

    // modal 模式支持 ESC 关闭
    useEffect(
      function () {
        if (mode !== 'modal' || !onClose) return undefined
        function onKey(event) {
          if (event.key === 'Escape') onClose()
        }
        document.addEventListener('keydown', onKey)
        return function () {
          document.removeEventListener('keydown', onKey)
        }
      },
      [mode, onClose]
    )

    // 隧道一起来就算成功，不依赖登录页自己的提示
    useEffect(
      function () {
        if (!tunnelUp) return
        var from = phaseRef.current
        stopTimers()
        busyRef.current = false
        setBrowserOpen(false)
        setCodeOpen(false)
        setHint('')
        setError('')
        if (from === 'idle' || from === 'connected') {
          setPhaseSafe('connected')
          return
        }
        setPhaseSafe('connected')
        logEvent('④ 隧道已建立，VPN 已连接', 'ok')
      },
      [tunnelUp, logEvent, setPhaseSafe]
    )

    // 隧道掉了（用户在 aTrust 托盘里断开）→ 回到未连接，别骗人
    useEffect(
      function () {
        if (tunnelUp) return
        if (phaseRef.current === 'connected') setPhaseSafe('idle')
      },
      [tunnelUp, setPhaseSafe]
    )

    /** 主流程：拿 portal → 取凭据 → 内置浏览器（或降级）→ 填表 → 提交 → 轮询。 */
    var runConnect = useCallback(
      async function () {
        if (busyRef.current) return
        busyRef.current = true
        runRef.current += 1
        var myRun = runRef.current
        var runStartedAt = Date.now()
        stoppedRef.current = false

        stopTimers()
        setError('')
        setStateError('')
        setHint('')
        setEvents([])
        setCodeOpen(false)
        setCodeText('')
        setStartedAt(Date.now())
        setNow(Date.now())
        setPhaseSafe('opening')
        logEvent('① 打开 aTrust 登录页')

        var bridge = getBridge()
        setBridgeReady(Boolean(bridge))
        var cfg = (snapshot && snapshot.config) || {}

        // 1) 让 Host 确认能连，并拿到 portal 地址
        var portal = ''
        try {
          var conn = await OA.vpn.connect()
          if (conn && conn.ok === false) throw new Error(conn.error || conn.message || 'VPN 连接被拒绝')
          portal = (conn && conn.portal) || ''
          logEvent('Host 已响应，登录模式：' + ((conn && conn.mode) || 'browser'))
        } catch (err) {
          if (runRef.current !== myRun) return
          logEvent('连接请求失败：' + safeText(err), 'error')
          setError(safeText(err))
          setPhaseSafe('error')
          busyRef.current = false
          // Web 版本来就要走系统浏览器：Host 说「没凭据」也不该挡着你手动登录
          if (!bridge) {
            logEvent('Web 版不受影响，改用系统浏览器打开登录页', 'warn')
            var sysOk = await openSystemBrowser()
            if (runRef.current !== myRun) return
            setPhaseSafe(sysOk ? 'waiting' : 'error')
          }
          return
        }
        if (runRef.current !== myRun) return

        // 2) 取凭据。⚠️ credentials 只活在这个函数的局部变量 + 下面两个闭包里：
        //    不进 state、不写日志、不发网络；隧道连上后立刻置 null。
        var credentials = null
        try {
          credentials = await fetchCredentials()
          logEvent('账号凭据已取到（' + credentials.username + '）')
        } catch (err) {
          if (err && err.unsupported) logEvent('Host 没提供 /vpn/api/credentials 接口', 'warn')
          else logEvent('取凭据失败：' + safeText(err), 'warn')
        }
        if (runRef.current !== myRun) return

        var server = (credentials && credentials.server) || cfg.server || DEFAULT_SERVER
        if (!portal) portal = String(server).replace(/\/+$/, '') + '/portal/#/login'

        // 3) 没有内置浏览器 / 没凭据 → 系统浏览器兜底
        if (!bridge || !credentials) {
          logEvent(
            (!bridge ? '当前环境没有内置浏览器（Web 版）' : '没能从 Host 取到账号密码') +
              '，改用系统浏览器打开登录页；登录成功后这里会自动变「已连接」',
            'warn'
          )
          await openSystemBrowser()
          if (runRef.current !== myRun) return
          setPhaseSafe('waiting')
          busyRef.current = false
          return
        }

        // 4) 申请内置浏览器租约
        await releaseGuest()
        var reservation = null
        try {
          reservation = await bridge.acquire(GUEST_OWNER)
        } catch (err) {
          if (runRef.current !== myRun) return
          logEvent('申请内置浏览器失败：' + safeText(err), 'error')
          setError('申请内置浏览器失败：' + safeText(err))
          setPhaseSafe('error')
          busyRef.current = false
          return
        }
        if (runRef.current !== myRun) return
        if (!reservation || !reservation.lease) {
          logEvent('内置浏览器没有返回租约，改用系统浏览器', 'warn')
          setError('内置浏览器没有返回租约')
          await openSystemBrowser()
          if (runRef.current !== myRun) return
          setPhaseSafe('waiting')
          busyRef.current = false
          return
        }

        // 5) 容器必须先可见并渲染出来，webview 才能挂到 DOM 上
        setBrowserOpen(true)
        var host = await waitFor(function () {
          return hostRef.current
        }, 1500)
        if (runRef.current !== myRun) {
          try {
            await bridge.release(reservation.lease)
          } catch (e) {
            /* ignore */
          }
          return
        }
        if (!host) {
          logEvent('内置浏览器容器还没准备好，改用系统浏览器', 'warn')
          try {
            await bridge.release(reservation.lease)
          } catch (e) {
            /* ignore */
          }
          await openSystemBrowser()
          setPhaseSafe('waiting')
          busyRef.current = false
          return
        }

        // 6) 手动创建 webview（不受 React 管理，收起只是 display:none，不销毁）
        var view = null
        try {
          view = document.createElement('webview')
          view.setAttribute('name', reservation.lease)
          if (reservation.partition) view.setAttribute('partition', reservation.partition)
          view.setAttribute('allowpopups', '')
          view.setAttribute('src', 'about:blank#' + reservation.lease)
          // 和 dsh-vpn 的实现保持一致：宿主按这个标记认「这是内置浏览器里的 guest」
          view.setAttribute('data-sidebar-browser-frame', 'webview')
          view.setAttribute('data-oa-vpnview-frame', 'webview')
          view.style.width = '100%'
          view.style.height = '100%'
          view.style.border = '0'
          host.appendChild(view)
          if (typeof view.loadURL !== 'function' || typeof view.executeJavaScript !== 'function') {
            throw new Error('宿主没有 webview 能力')
          }
          guestRef.current = { view: view, lease: reservation.lease, bridge: bridge }
          setHasGuest(true)
          logEvent('内置浏览器已就绪')
        } catch (err) {
          try {
            if (view && view.parentNode) view.parentNode.removeChild(view)
          } catch (e) {
            /* ignore */
          }
          try {
            await bridge.release(reservation.lease)
          } catch (e) {
            /* ignore */
          }
          guestRef.current = null
          setHasGuest(false)
          setBrowserOpen(false)
          logEvent('内置浏览器创建失败（' + safeText(err) + '），改用系统浏览器', 'warn')
          await openSystemBrowser()
          if (runRef.current !== myRun) return
          setPhaseSafe('waiting')
          busyRef.current = false
          return
        }

        // 7) webview 必须先触发过 about:blank 的 dom-ready，loadURL 才合法
        await waitEvent(view, 'dom-ready', 4000)
        if (runRef.current !== myRun) return
        view.addEventListener('dom-ready', function () {
          logEvent('登录页加载完成')
        })
        view.addEventListener('did-fail-load', function (event) {
          var desc = event && (event.errorDescription || event.errorCode) ? event.errorDescription || event.errorCode : 'unknown'
          logEvent('页面加载失败：' + desc, 'error')
        })

        // 断线/重连瞬间 VNIC 会改 DNS 后缀，域名可能短暂解析失败 → 退避重试
        var backoff = [800, 1500, 2500, 4000, 6000, 8000]
        var loaded = false
        for (var attempt = 0; attempt < backoff.length && !loaded; attempt += 1) {
          if (runRef.current !== myRun || stoppedRef.current) return
          try {
            await view.loadURL(portal)
            loaded = true
          } catch (err) {
            if (runRef.current !== myRun) return
            var message = safeText(err)
            var networkish = /ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION|ERR_TIMED_OUT/i.test(message)
            var code = (message.match(/ERR_[A-Z_]+/) || ['解析/连接失败'])[0]
            logEvent(
              (networkish ? '网络还没就绪（' + code + '），' : '') + '打开登录页失败（第 ' + (attempt + 1) + ' 次）',
              'warn'
            )
            if (attempt === backoff.length - 1) {
              logEvent('内置浏览器多次打不开登录页，改用系统浏览器；你在那边登录，这里会自动变「已连接」', 'warn')
              await openSystemBrowser()
              if (runRef.current !== myRun) return
              setPhaseSafe('waiting')
              busyRef.current = false
              return
            }
            await sleep(backoff[attempt])
          }
        }

        // 8) 自动填表 + 提交
        setPhaseSafe('loading')
        logEvent('② 填写账号密码')
        var deadline = Date.now() + LOGIN_TIMEOUT_MS
        var attempts = 0
        var execErrors = 0
        var submitted = false
        while (!stoppedRef.current && runRef.current === myRun && Date.now() < deadline) {
          attempts += 1
          var info = await fillOnce(view, credentials.username, credentials.password)
          if (runRef.current !== myRun) return

          if (info.s === 'ready' || info.s === 'enter') {
            var note =
              (info.user ? '' : '，账号框没找到') +
              (info.pwdOk === false ? '，密码没写进去' : '') +
              (info.agreed === false ? '，协议没勾上' : '')
            if (info.s === 'enter') {
              logEvent('③ 提交登录（没找到按钮，回车提交' + note + '）', 'ok')
            } else {
              var rectText = info.rect
                ? '按钮 @' + Math.round(info.rect.x) + ',' + Math.round(info.rect.y) + ' ' + Math.round(info.rect.w) + 'x' + Math.round(info.rect.h)
                : '按钮无坐标'
              logEvent('表单已填' + note + (info.disabled ? '（按钮禁用中）' : '') + '，点「登录」' + rectText, 'ok')
              var clicked = clickAt(view, info.rect)
              if (!clicked) {
                logEvent('真实鼠标点击不可用，退回页面内 click()', 'warn')
                await runScript(view, CLICK_LOGIN_SCRIPT)
              }
            }
            setPhaseSafe('submitted')
            submitted = true
            logEvent('③ 已提交，④ 等 aTrust 建立隧道（每 3 秒查一次）')
            break
          }

          if (info.s === 'captcha') {
            setPhaseSafe('manual')
            setCodeOpen(true)
            logEvent('登录页要图形验证码 / 短信码：可以在内置浏览器里直接填，也可以填到上面的输入框交给我', 'warn')
            break
          }

          // 注入脚本老是失败 → 内置浏览器多半崩了，别再空转
          if (info.s === 'exec-error') execErrors += 1
          else execErrors = 0
          if (execErrors >= 5) {
            setPhaseSafe('manual')
            setError('注入脚本连续失败：内置浏览器可能没起来，你可以直接在下面的浏览器窗口里手动登录。')
            logEvent('executeJavaScript 连续失败 5 次，转手动接管', 'error')
            break
          }
          // 页面上一直找不到登录表单（扫码登录 / 版式变了）→ 别等满 150 秒，先交给你
          if (attempts >= 25) {
            setPhaseSafe('manual')
            setError('没在登录页上找到可填的账号密码框（可能是扫码登录或登录页改版），直接在内置浏览器里登录吧。')
            logEvent('30 秒没找到可填表单，转手动接管（登录页还在，直接点着登录即可）', 'warn')
            break
          }
          if (attempts === 1) {
            logEvent('登录页还没出来（' + (info.title || '无标题') + '，input ' + (info.inputs || 0) + ' 个），继续等')
          }
          await sleep(FILL_RETRY_MS)
        }

        if (!submitted && !stoppedRef.current && runRef.current === myRun && phaseRef.current !== 'manual') {
          setPhaseSafe('manual')
          setError('没等到可填的登录表单，可能被验证码 / 二次认证挡住了。浏览器还开着，你可以手动登录。')
          logEvent('没找到登录表单，把内置浏览器交给你手动处理', 'warn')
        }

        // 9) 每 3 秒：看隧道 + 登录页状态（要验证码就交给你 / 还停着就补点一次）
        var retryClicks = 0
        var goneCount = 0
        var pageGoneNoted = false
        var captchaNoted = false
        var settling = false
        stopTimers()
        settleRef.current = setInterval(async function () {
          if (stoppedRef.current || runRef.current !== myRun || settling) return
          settling = true
          try {
            var state = await loadState()
            if (runRef.current !== myRun) return
            if (state && state.tunnel && state.tunnel.up) {
              stopTimers()
              busyRef.current = false
              credentials = null // 会话已建立，凭据不再需要
              return
            }
            var currentPhase = phaseRef.current
            if (currentPhase !== 'submitted' && currentPhase !== 'manual') return
            var guest = guestRef.current
            if (!guest || !guest.view) return

            var probe = await probePage(guest.view)
            if (runRef.current !== myRun || !probe) return

            // 密码框消失 = 登录页跳走了，说明登录被接受 → 收起浏览器继续等隧道
            if (!probe.still) {
              goneCount += 1
              if (goneCount >= 2 && !pageGoneNoted) {
                pageGoneNoted = true
                setBrowserOpen(false)
                logEvent('登录页已跳转，收起内置浏览器，继续等 aTrust 连上', 'ok')
              }
              return
            }
            goneCount = 0

            if (probe.captcha && !captchaNoted) {
              captchaNoted = true
              setCodeOpen(true)
              setPhaseSafe('manual')
              logEvent('登录页出现验证码 / 短信码，等你接手', 'warn')
              return
            }

            if (phaseRef.current === 'submitted' && retryClicks < 2) {
              retryClicks += 1
              // 按钮可能「表单合法才可用」→ 重新填一次再点；两次分别换一种点击方式
              var again = await fillOnce(guest.view, credentials.username, credentials.password)
              if (runRef.current !== myRun) return
              var rect = again && again.s === 'ready' && again.rect && again.rect.w > 0 ? again.rect : probe.rect
              var how = ''
              if (retryClicks === 1) {
                how = clickAt(guest.view, rect) ? '真实鼠标' : '鼠标不可用'
              } else {
                how = (await runScript(guest.view, JS_MOUSE_LOGIN_SCRIPT)) || 'js 失败'
              }
              logEvent('还停在登录页，重新填表并再点一次（第 ' + retryClicks + ' 次，方式：' + how + '）', 'warn')
              var pageHint = await readPageHint(guest.view)
              if (pageHint) logEvent('页面提示：' + pageHint, 'warn')
            }
          } catch (err) {
            /* 轮询里任何异常都不让它中断：下一拍继续 */
          } finally {
            settling = false
          }
        }, POLL_MS)

        // 超时兜底：整体预算按 runConnect 的起点算，不报错崩掉，只把浏览器交给你
        var remaining = Math.max(20000, LOGIN_TIMEOUT_MS - (Date.now() - runStartedAt))
        if (timeoutRef.current) clearTimeout(timeoutRef.current)
        timeoutRef.current = setTimeout(function () {
          if (stoppedRef.current || runRef.current !== myRun) return
          busyRef.current = false
          var p = phaseRef.current
          if (p === 'opening' || p === 'loading' || p === 'submitted' || p === 'waiting') {
            setPhaseSafe('manual')
            setError('等了 ' + Math.round(LOGIN_TIMEOUT_MS / 1000) + ' 秒还没等到隧道，可能卡在验证码 / 二次认证：看一眼内置浏览器，或点「重试」。')
            logEvent('等待超时（' + Math.round(LOGIN_TIMEOUT_MS / 1000) + ' 秒没等到隧道）', 'warn')
          }
        }, remaining)
      },
      [loadState, logEvent, openSystemBrowser, releaseGuest, setPhaseSafe, snapshot]
    )

    /** 只读一次凭据；Host 没这个接口时标 unsupported，让调用方走降级。 */
    async function fetchCredentials() {
      var res = await vpnRequest('/credentials', { method: 'POST', body: {} })
      if (isMissingRoute(res)) {
        var missing = new Error('缺少 /vpn/api/credentials 接口')
        missing.unsupported = true
        throw missing
      }
      if (!res.ok) throw new Error(responseMessage(res, '取凭据失败'))
      var data = res.data || {}
      if (!data.username || !data.password) throw new Error('凭据不完整，请重新保存账号密码')
      return { username: String(data.username), password: String(data.password), server: String(data.server || '') }
    }

    async function retry() {
      if (phaseRef.current === 'opening' || phaseRef.current === 'loading' || phaseRef.current === 'submitted') return
      stopTimers()
      busyRef.current = false
      setError('')
      setHint('')
      await releaseGuest()
      setHasGuest(false)
      setBrowserOpen(false)
      runConnect()
    }

    async function submitCode() {
      var code = String(codeText || '').trim()
      if (!code) {
        setError('先填验证码')
        return
      }
      setCodeBusy(true)
      setError('')
      try {
        var res = await vpnRequest('/code', { method: 'POST', body: { code: code } })
        if (isMissingRoute(res)) {
          logEvent('Host 没有 /vpn/api/code 接口，请直接在内置浏览器里填验证码', 'warn')
          setHint('这个版本没有验证码接口：请在内置浏览器的登录页里直接填验证码 / 完成短信认证，组件会自动继续。')
        } else if (!res.ok) {
          throw new Error(responseMessage(res, '验证码提交失败'))
        } else {
          logEvent('验证码已提交，继续等登录结果', 'ok')
          setHint('验证码已提交；aTrust 连上后这里会自动变「已连接」。')
          setCodeOpen(false)
          setCodeText('')
          if (phaseRef.current !== 'connected') setPhaseSafe('manual')
        }
      } catch (err) {
        setError(safeText(err))
        logEvent('提交验证码失败：' + safeText(err), 'error')
      } finally {
        setCodeBusy(false)
      }
    }

    async function openLog() {
      try {
        var res = await vpnRequest('/open-log', { method: 'POST', body: {} })
        if (isMissingRoute(res)) throw new Error('no-route')
        if (!res.ok) throw new Error(responseMessage(res, '打开日志失败'))
        var path = (res.data && res.data.path) || ''
        logEvent('已定位到 Host 日志文件' + (path ? '：' + path : ''), 'ok')
        OA.toast('已打开 Host 日志文件', 'success')
      } catch (err) {
        // 兜底：接口没有就把日志尾部读回来，直接显示在时间线里
        try {
          var log = await OA.vpn.log()
          var lines = (log && log.lines) || []
          logEvent('日志文件：' + ((log && log.path) || '路径未知'), 'warn')
          lines.slice(-5).forEach(function (line) {
            logEvent(String(line).slice(0, 180))
          })
          OA.toast('已读取日志尾部，见下方时间线', 'info')
        } catch (err2) {
          logEvent('打开日志失败：' + safeText(err), 'error')
          setError('打开日志失败：' + safeText(err))
        }
      }
    }

    async function showDisconnect() {
      var text = DISCONNECT_HINT
      try {
        var res = await vpnRequest('/disconnect', { method: 'POST', body: {} })
        if (res.ok && res.data && res.data.hint) text = String(res.data.hint)
      } catch (e) {
        /* 接口没有就用默认文案 */
      }
      setHint(text)
      logEvent(text, 'warn')
      OA.toast(text, 'info')
    }

    /** 补录账号密码（Host 侧 DPAPI 加密）。密码框用非受控 input，保存后立刻清空。 */
    async function saveCredentials() {
      var user = String(credUser || '').trim()
      var passEl = credPassRef.current
      var pass = passEl ? String(passEl.value || '') : ''
      if (!user) {
        setCredError('先填 VPN 账号')
        return
      }
      if (!pass) {
        setCredError('填一次 VPN 密码（加密存在本机）')
        return
      }
      setCredBusy(true)
      setCredError('')
      try {
        var res = await vpnRequest('/config', { method: 'POST', body: { user: user, password: pass } })
        if (!res.ok) throw new Error(responseMessage(res, '保存失败'))
        if (passEl) passEl.value = ''
        logEvent('VPN 账号密码已保存（密码在 Host 侧用 DPAPI 加密，不会下发浏览器）', 'ok')
        OA.toast('VPN 账号密码已保存', 'success')
        await loadState()
      } catch (err) {
        setCredError(safeText(err))
      } finally {
        setCredBusy(false)
      }
    }

    // ---------------------------------------------------------------- 渲染

    var hardBusy = phase === 'opening' || phase === 'loading' || phase === 'submitted'
    var busy = hardBusy || phase === 'waiting'
    var needManual = phase === 'manual'
    var cfg = (snapshot && snapshot.config) || {}
    var server = credentialsServerLabel(cfg, snapshot)
    var account = cfg.user || credUser || '—'
    var needCreds = Boolean(snapshot && snapshot.config && snapshot.config.hasPassword === false)

    var dotClass = tunnelUp ? 'on' : busy ? 'busy' : needManual ? 'warn' : phase === 'error' ? 'err' : ''
    var statusLabel = tunnelUp
      ? '已连接'
      : primeStatus(busy, needManual, phase)
    var detail = tunnelUp
      ? '隧道 ' + tunnelIp
      : needManual
        ? '请在下面的内置浏览器里完成验证（验证码 / 扫码 / 二次认证），或把验证码填进上面的输入框'
        : phase === 'error'
          ? error || '连接失败，可以点「重试」或改用系统浏览器'
          : phase === 'waiting'
            ? '登录页已在系统浏览器打开：登录完成后隧道建立，这里会自动变「已连接」（每 3 秒查一次）'
            : hardBusy
              ? bridgeReady
                ? '正在按 ①②③④ 的顺序走，登录页就在下面的内置浏览器里'
                : '正在打开登录页…'
              : bridgeReady
                ? '桌面版：在内置浏览器里自动登录 aTrust，账号密码只在连接瞬间用一次，不进界面状态'
                : 'Web 版：会用系统浏览器打开登录页，登录成功后本组件每 3 秒检查一次隧道，自动变「已连接」'

    function stepClass(key) {
      if (key === 'open') return phase === 'idle' ? '' : 'done'
      if (key === 'fill') {
        if (phase === 'loading') return 'active'
        if (phase === 'submitted' || phase === 'manual' || tunnelUp) return 'done'
        return ''
      }
      if (key === 'submit') {
        if (phase === 'submitted' || tunnelUp) return 'done'
        if (phase === 'manual') return 'active'
        return ''
      }
      return tunnelUp ? 'done' : busy ? 'active' : ''
    }

    var browserBlock = null
    if (bridgeReady) {
      browserBlock = h('div', { key: 'browser', className: 'oa-vv-browser' + (browserOpen ? '' : ' hidden') }, [
        h('div', { className: 'oa-vv-browser-bar', key: 'bar' }, [
          h('span', { key: 'label' }, '登录页（内置浏览器）'),
          h('div', { className: 'oa-vv-spacer', key: 'sp' }),
          h(
            'button',
            {
              key: 'hide',
              type: 'button',
              className: 'oa-btn oa-btn-sm',
              onClick: function () {
                setBrowserOpen(false)
              },
            },
            '收起'
          ),
        ]),
        h(
          'div',
          { className: 'oa-vv-browser-body', key: 'body', ref: hostRef },
          hasGuest
            ? null
            : h(
                'div',
                { className: 'oa-vv-browser-tip', key: 'tip' },
                '点「开始连接」后，aTrust 登录页会显示在这里；账号密码自动填，需要验证码时交给你手填。'
              )
        ),
      ])
    } else {
      browserBlock = h(
        'div',
        { key: 'browser-web', className: 'oa-vv-browser' },
        h(
          'div',
          { className: 'oa-vv-browser-tip', key: 'tip' },
          'Web 版没有内置浏览器：点「开始连接」会用系统浏览器打开 aTrust 登录页，登录成功后这里会自动变「已连接」。'
        )
      )
    }

    var body = [
      hint
        ? h('div', { key: 'hint', className: 'oa-vv-hint' }, hint)
        : null,
      error
        ? h(OA.ui.Alert, { key: 'error', kind: 'error' }, error)
        : null,
      stateError
        ? h(OA.ui.Alert, { key: 'state-error', kind: 'warn' }, stateError)
        : null,
      h('div', { key: 'card', className: 'oa-vv-card' }, [
        h('div', { className: 'oa-vv-state', key: 'state' }, [
          h('span', { className: 'oa-vv-dot ' + dotClass, key: 'dot' }),
          h('div', { style: { minWidth: 0 }, key: 'text' }, [
            h('div', { className: 'oa-vv-label', key: 'l' }, statusLabel),
            h('div', { className: 'oa-vv-detail', key: 'd' }, detail),
          ]),
        ]),
        h('div', { className: 'oa-vv-steps', key: 'steps' }, [
          h('span', { className: 'oa-vv-step ' + stepClass('open'), key: 's1' }, '① 打开登录页'),
          h('span', { className: 'oa-vv-step ' + stepClass('fill'), key: 's2' }, '② 填写账号密码'),
          h('span', { className: 'oa-vv-step ' + stepClass('submit'), key: 's3' }, '③ 提交'),
          h('span', { className: 'oa-vv-step ' + stepClass('wait'), key: 's4' }, '④ 等 aTrust 连上'),
        ]),
        h('div', { className: 'oa-vv-meta', key: 'meta' }, [
          h('div', { className: 'oa-vv-meta-item', key: 'server' }, [
            h('div', { className: 'oa-vv-meta-k' }, '服务器'),
            h('div', { className: 'oa-vv-meta-v' }, server),
          ]),
          h('div', { className: 'oa-vv-meta-item', key: 'account' }, [
            h('div', { className: 'oa-vv-meta-k' }, '账号'),
            h('div', { className: 'oa-vv-meta-v' }, account),
          ]),
          h('div', { className: 'oa-vv-meta-item', key: 'ip' }, [
            h('div', { className: 'oa-vv-meta-k' }, '隧道 IP'),
            h('div', { className: 'oa-vv-meta-v' }, tunnelIp),
          ]),
          h('div', { className: 'oa-vv-meta-item', key: 'elapsed' }, [
            h('div', { className: 'oa-vv-meta-k' }, '耗时'),
            h('div', { className: 'oa-vv-meta-v' }, startedAt ? fmtDuration(now - startedAt) : '—'),
          ]),
        ]),
      ]),
      needCreds
        ? h('div', { key: 'cred', className: 'oa-vv-cred' }, [
            h(
              'div',
              { className: 'oa-vv-cred-title', key: 't' },
              'Host 侧还没保存 VPN 账号密码（自动填表要用它；密码 DPAPI 加密存本机，不会下发浏览器）'
            ),
            h('div', { className: 'oa-vv-cred-row', key: 'row' }, [
              h(OA.ui.Input, {
                key: 'user',
                value: credUser,
                onChange: setCredUser,
                placeholder: 'VPN 账号 / 工号',
              }),
              h('input', {
                key: 'pass',
                ref: credPassRef,
                className: 'oa-input',
                type: 'password',
                placeholder: 'VPN 密码（保存后立即清空）',
              }),
              h(
                OA.ui.Btn,
                { key: 'save', variant: 'primary', disabled: credBusy, onClick: saveCredentials },
                credBusy ? '保存中…' : '保存'
              ),
            ]),
            credError ? h('div', { className: 'oa-vv-cred-err', key: 'e' }, credError) : null,
          ])
        : null,
      codeOpen
        ? h('div', { key: 'code', className: 'oa-vv-code' }, [
            h(OA.ui.Input, {
              key: 'i',
              value: codeText,
              onChange: setCodeText,
              placeholder: '图形验证码 / 短信验证码',
            }),
            h(
              OA.ui.Btn,
              { key: 'b', variant: 'primary', disabled: codeBusy, onClick: submitCode },
              codeBusy ? '提交中…' : '提交验证码'
            ),
            h('span', { key: 'tip', className: 'oa-muted' }, '也可以直接在内置浏览器里填'),
          ])
        : null,
      browserBlock,
      h('div', { key: 'actions', className: 'oa-vv-actions' }, [
        h(
          OA.ui.Btn,
          {
            key: 'go',
            variant: 'primary',
            disabled: hardBusy || tunnelUp,
            onClick: runConnect,
          },
          hardBusy ? '连接中…' : tunnelUp ? '已连接' : '开始连接'
        ),
        h(OA.ui.Btn, { key: 'retry', disabled: hardBusy, onClick: retry }, '重试'),
        h(
          OA.ui.Btn,
          {
            key: 'hide',
            disabled: !hasGuest || !browserOpen,
            onClick: function () {
              setBrowserOpen(false)
            },
          },
          '收起浏览器'
        ),
        hasGuest
          ? h(
              OA.ui.Btn,
              {
                key: 'show',
                disabled: browserOpen,
                onClick: function () {
                  setBrowserOpen(true)
                },
              },
              '展开浏览器'
            )
          : null,
        h(OA.ui.Btn, { key: 'disc', onClick: showDisconnect }, '断开说明'),
        h(OA.ui.Btn, { key: 'log', onClick: openLog }, '打开日志'),
        bridgeReady
          ? h(
              OA.ui.Btn,
              {
                key: 'sys',
                disabled: hardBusy,
                onClick: async function () {
                  var ok = await openSystemBrowser()
                  if (ok) setPhaseSafe('waiting')
                  busyRef.current = false
                },
              },
              '改用系统浏览器'
            )
          : null,
      ]),
      h(
        'div',
        { key: 'log', className: 'oa-vv-log' },
        events.length
          ? events.map(function (item, index) {
              return h('div', { className: 'oa-vv-row ' + (item.level || ''), key: index }, [
                h('span', { className: 'oa-vv-time' }, clockText(item.at)),
                h('span', { className: 'oa-vv-msg' }, item.text),
              ])
            })
          : h('div', { className: 'oa-vv-row', key: 'empty' }, [
              h('span', { className: 'oa-vv-msg' }, '还没有记录，点「开始连接」试试。'),
            ])
      ),
    ]

    if (mode === 'modal') {
      return h('div', {
        className: 'oa-vv-mask',
        onMouseDown: function (event) {
          if (event.target === event.currentTarget && onClose) onClose()
        },
      }, [
        h('div', { className: 'oa-vv-modal', key: 'modal' }, [
          h('div', { className: 'oa-vv-modal-head', key: 'head' }, [
            h('div', { className: 'oa-vv-title', key: 't' }, 'VPN 连接（内置浏览器登录 aTrust）'),
            h('div', { className: 'oa-vv-spacer', key: 'sp' }),
            onClose
              ? h(OA.ui.IconBtn, { key: 'x', icon: OA.icons.x, title: '关闭', onClick: onClose })
              : null,
          ]),
          h('div', { className: 'oa-vv-modal-body', key: 'body' }, body),
        ]),
      ])
    }

    return h('div', { className: 'oa-vv' }, body)
  }

  // ---------------------------------------------------------------- 纯渲染小函数（放组件外面更清爽）

  function primeStatus(busy, needManual, phase) {
    if (busy) return '连接中'
    if (needManual) return '需要你接手'
    if (phase === 'error') return '连接失败'
    return '未连接'
  }

  function credentialsServerLabel(cfg, snapshot) {
    if (cfg && cfg.server) return String(cfg.server)
    if (snapshot && snapshot.config && snapshot.config.server) return String(snapshot.config.server)
    return DEFAULT_SERVER
  }

  // ---------------------------------------------------------------- 页面包装 + 对外导出

  function VpnPage() {
    return h(
      OA.ui.Page,
      { title: 'VPN 连接（aTrust）', subtitle: '在内置浏览器里登录，隧道真的通了才算连上' },
      h(VpnView, { mode: 'inline' })
    )
  }

  OA.VpnView = VpnView
  OA.pages['oa-vpnview'] = VpnPage

  OA.vpnSupport = {
    /** 当前环境有没有内置浏览器（桌面版 true，Web 版 false）。 */
    embedded: function () {
      return Boolean(getBridge())
    },
    pageKey: 'oa-vpnview',
    /** 退回系统浏览器打开登录页（等价 POST /vpn/api/open-browser）。 */
    openSystemBrowser: function () {
      try {
        return OA.vpn.openBrowser()
      } catch (e) {
        return Promise.reject(e)
      }
    },
  }
})();

/* ==== src/94-oaimg.js (15.6 KB) ==== */
/**
 * src/94-oaimg.js — 自由协同「正文图片」下载与缓存。
 *
 * OA 的正文图片（fileUpload.do / rest/attachment/file）要 OA 登录会话，MCP 授权码拿不到（401）。
 * 桌面版可以用 DSH 的内置浏览器 webview 登录一次 OA，然后在页面上下文里 fetch 图片 → dataURL
 * → POST /dsh-ai/mcp/image-cache 存到本机 → 详情里用同源 <img src="/dsh-ai/mcp/image/<fileId>"> 显示。
 * Web 版没有内置浏览器：只显示提示，退回「在 OA 中查看原文」。
 */
;(function () {
  var h = OA.h
  var ui = OA.ui
  var useState = OA.React.useState
  var useRef = OA.React.useRef
  var useEffect = OA.React.useEffect

  var GUEST_OWNER = 'dsh-seeyon-workbench-oa'
  var CACHE_API = '/dsh-ai/mcp/image-cache'
  var MAX_IMAGES = 8

  function safeText(err) {
    if (err === undefined || err === null) return ''
    if (typeof err === 'string') return err
    return String(err.message || err)
  }

  function getBridge() {
    try {
      var desktop = window.dshDesktop
      if (!desktop || desktop.protocolVersion !== 1) return null
      var bridge = desktop.browser
      if (!bridge || typeof bridge.acquire !== 'function') return null
      return bridge
    } catch (e) {
      return null
    }
  }

  function waitFor(getter, timeoutMs) {
    var deadline = Date.now() + timeoutMs
    return new Promise(function (resolve) {
      function tick() {
        var value = null
        try {
          value = getter()
        } catch (e) {
          value = null
        }
        if (value) return resolve(value)
        if (Date.now() >= deadline) return resolve(null)
        setTimeout(tick, 80)
      }
      tick()
    })
  }

  function waitEvent(target, name, timeoutMs) {
    return new Promise(function (resolve) {
      var done = false
      function finish(value) {
        if (done) return
        done = true
        try {
          target.removeEventListener(name, onHit)
        } catch (e) {}
        clearTimeout(timer)
        resolve(value)
      }
      function onHit() {
        finish(true)
      }
      var timer = setTimeout(function () {
        finish(false)
      }, timeoutMs)
      try {
        target.addEventListener(name, onHit)
      } catch (e) {
        finish(false)
      }
    })
  }

  /** 在 webview 里（OA 同源 + cookie）fetch 图片并转成 dataURL，结果是一个 JSON 字符串。 */
  function buildFetchScript(src) {
    return (
      '(async function(){' +
      'try{' +
      'var r=await fetch(' +
      JSON.stringify(String(src)) +
      ',{credentials:"include",cache:"no-store"});' +
      'if(!r.ok)return JSON.stringify({ok:false,status:r.status});' +
      'var b=await r.blob();' +
      'if(!/^image\\//.test(b.type||""))return JSON.stringify({ok:false,status:r.status,type:(b.type||"")});' +
      'if(b.size>20971520)return JSON.stringify({ok:false,status:r.status,error:"image too large"});' +
      'var d=await new Promise(function(res,rej){var f=new FileReader();f.onload=function(){res(String(f.result))};f.onerror=function(){rej(new Error("read failed"))};f.readAsDataURL(b)});' +
      'return JSON.stringify({ok:true,type:b.type,size:b.size,data:d});' +
      '}catch(e){return JSON.stringify({ok:false,error:String((e&&e.message)||e)})}' +
      '})()'
    )
  }

  function saveImage(fileId, dataUrl) {
    return fetch(CACHE_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileId: fileId, dataUrl: dataUrl }),
    })
      .then(function (res) {
        return res
          .json()
          .catch(function () {
            return null
          })
          .then(function (data) {
            return Boolean(res.ok && data && data.ok)
          })
      })
      .catch(function () {
        return false
      })
  }

  var PHASE_LABEL = {
    starting: '准备中',
    login: '请登录 OA',
    saving: '保存中',
    done: '完成',
    error: '出错',
    unavailable: '不可用',
  }

  /**
   * props:
   *   images: [{ fileId, src, downloadUrl }]  要下载的正文图片
   *   url:    待办原文地址（OA 页面；登录后回到这个页面）
   *   onClose / onSaved
   */
  function OaImageView(props) {
    var images = (Array.isArray(props.images) ? props.images : [])
      .filter(function (item) {
        return item && (item.src || item.downloadUrl)
      })
      .slice(0, MAX_IMAGES)
    var pageUrl = String(props.url || '')
    var onClose = typeof props.onClose === 'function' ? props.onClose : function () {}
    var onSaved = typeof props.onSaved === 'function' ? props.onSaved : function () {}

    var hostRef = useRef(null)
    var guestRef = useRef(null)
    var stoppedRef = useRef(false)
    var busyRef = useRef(false)
    var timerRef = useRef(null)
    var retryRef = useRef(null)
    var failRef = useRef(0)
    var phasePair = useState('starting')
    var phase = phasePair[0]
    var setPhase = phasePair[1]
    var notePair = useState('')
    var note = notePair[0]
    var setNote = notePair[1]
    var logPair = useState([])
    var log = logPair[0]
    var setLog = logPair[1]
    var guestPair = useState(false)
    var hasGuest = guestPair[0]
    var setHasGuest = guestPair[1]

    var bridge = getBridge()

    useEffect(function () {
      stoppedRef.current = false
      var bridgeNow = getBridge()
      if (!bridgeNow) {
        setPhase('unavailable')
        setNote('当前环境没有内置浏览器（Web 版）；请用「在 OA 中查看原文」打开已登录的浏览器。')
        return function () {
          stoppedRef.current = true
        }
      }
      if (!images.length) {
        setPhase('error')
        setNote('这条待办没有可下载的正文图片')
        return function () {
          stoppedRef.current = true
        }
      }

      var lease = ''
      var view = null

      function addLog(text) {
        if (stoppedRef.current) return
        setLog(function (prev) {
          var next = prev.concat([String(text)])
          return next.length > 6 ? next.slice(next.length - 6) : next
        })
      }

      function teardown() {
        if (timerRef.current) {
          clearInterval(timerRef.current)
          timerRef.current = null
        }
        var g = guestRef.current
        guestRef.current = null
        if (g) {
          try {
            if (g.view && g.view.parentNode) g.view.parentNode.removeChild(g.view)
          } catch (e) {}
          try {
            g.bridge.release(g.lease)
          } catch (e) {}
        } else if (lease && bridgeNow) {
          try {
            bridgeNow.release(lease)
          } catch (e) {}
        }
      }

      async function grab() {
        if (stoppedRef.current || busyRef.current) return
        var g = guestRef.current
        if (!g || !g.view) return
        busyRef.current = true
        try {
          var results = []
          var lastStatus = ''
          for (var i = 0; i < images.length; i += 1) {
            var item = images[i] || {}
            var fileId = String(item.fileId || '')
            var candidates = []
            if (item.src) candidates.push(String(item.src))
            if (item.downloadUrl && String(item.downloadUrl) !== String(item.src || '')) candidates.push(String(item.downloadUrl))
            var got = null
            for (var c = 0; c < candidates.length && !got; c += 1) {
              var raw = null
              try {
                raw = await g.view.executeJavaScript(buildFetchScript(candidates[c]), true)
              } catch (err) {
                raw = null
              }
              if (!raw) continue
              var info = null
              try {
                info = JSON.parse(String(raw))
              } catch (e) {
                info = null
              }
              if (info && info.ok && info.data) got = info
              else if (info && info.status) lastStatus = String(info.status)
            }
            if (!got) {
              // 还没登录 / 还没加载完；2.5 秒后重试
              failRef.current += 1
              if (failRef.current >= 4) {
                setNote(
                  '还没抓到图片' +
                    (lastStatus ? '（HTTP ' + lastStatus + '）' : '') +
                    '：请确认已登录 OA、VPN 已连接，然后点「登录好了，重试抓取」。'
                )
              }
              return
            }
            results.push({ fileId: fileId, dataUrl: got.data })
          }
          if (stoppedRef.current) return
          failRef.current = 0
          setPhase('saving')
          setNote('已抓到 ' + results.length + ' 张图片，正在保存到本机…')
          for (var j = 0; j < results.length; j += 1) {
            var saved = await saveImage(results[j].fileId, results[j].dataUrl)
            if (!saved) throw new Error('Host 保存图片失败（第 ' + (j + 1) + ' 张）')
          }
          if (stoppedRef.current) return
          if (timerRef.current) {
            clearInterval(timerRef.current)
            timerRef.current = null
          }
          setPhase('done')
          setNote('图片已保存到本机（' + results.length + ' 张），回到详情即可直接显示。')
          addLog('✓ 已下载并保存 ' + results.length + ' 张图片')
          onSaved(results)
        } catch (err) {
          if (!stoppedRef.current) {
            setPhase('error')
            setNote('抓取失败：' + safeText(err))
          }
        } finally {
          busyRef.current = false
        }
      }
      retryRef.current = grab

      async function start() {
        var reservation = null
        try {
          reservation = await bridgeNow.acquire(GUEST_OWNER)
        } catch (err) {
          setPhase('error')
          setNote('申请内置浏览器失败：' + safeText(err))
          return
        }
        if (stoppedRef.current) {
          try {
            await bridgeNow.release(reservation && reservation.lease)
          } catch (e) {}
          return
        }
        lease = (reservation && reservation.lease) || ''
        addLog('已申请内置浏览器')

        var host = await waitFor(function () {
          return hostRef.current
        }, 3000)
        if (stoppedRef.current) return
        if (!host) {
          setPhase('error')
          setNote('内置浏览器的容器还没准备好')
          try {
            await bridgeNow.release(lease)
          } catch (e) {}
          return
        }

        try {
          view = document.createElement('webview')
          view.setAttribute('name', lease)
          if (reservation && reservation.partition) view.setAttribute('partition', reservation.partition)
          view.setAttribute('allowpopups', '')
          view.setAttribute('src', 'about:blank#' + lease)
          view.setAttribute('data-sidebar-browser-frame', 'webview')
          view.style.width = '100%'
          view.style.height = '100%'
          view.style.border = '0'
          host.appendChild(view)
          guestRef.current = { view: view, lease: lease, bridge: bridgeNow }
          setHasGuest(true)
        } catch (err) {
          try {
            if (view && view.parentNode) view.parentNode.removeChild(view)
          } catch (e) {}
          try {
            await bridgeNow.release(lease)
          } catch (e) {}
          setPhase('error')
          setNote('内置浏览器创建失败：' + safeText(err))
          return
        }

        await waitEvent(view, 'dom-ready', 5000)
        if (stoppedRef.current) return
        view.addEventListener('did-fail-load', function () {
          addLog('OA 页面加载失败：先确认 VPN 已连接，再点「重试抓取」')
        })
        var target = pageUrl || 'https://xt.seeyon.com'
        try {
          await view.loadURL(target)
        } catch (err) {
          setPhase('error')
          setNote('打开 OA 页面失败：' + safeText(err) + '（先确认 VPN 已连接）')
          return
        }
        setPhase('login')
        setNote('请在内置浏览器里登录 OA；登录后会自动抓取正文图片（也可以点「登录好了，重试抓取」）。')
        addLog('已打开 OA 页面（若显示登录页，请在窗口里登录）')
        timerRef.current = setInterval(function () {
          grab()
        }, 2500)
        setTimeout(function () {
          grab()
        }, 1200)
      }

      start()
      return function () {
        stoppedRef.current = true
        retryRef.current = null
        teardown()
      }
    }, [])

    var isDesktop = Boolean(bridge)
    var phaseLabel = PHASE_LABEL[phase] || phase
    var chipKind = phase === 'done' ? 'success' : phase === 'error' ? 'danger' : phase === 'unavailable' ? 'warn' : 'brand'

    return h(
      'div',
      {
        className: 'oa-modal-mask',
        style: { zIndex: 70, alignItems: 'center' },
        onMouseDown: function (event) {
          if (event && event.target === event.currentTarget) onClose()
        },
      },
      h(
        'div',
        { className: 'oa-modal', style: { width: 'min(940px,96vw)', maxHeight: '94vh' } },
        h(
          'div',
          { className: 'oa-modal-head' },
          h('div', { className: 'oa-modal-title' }, '下载正文图片 · 用 DSH 内置浏览器登录 OA'),
          h(ui.Chip, { kind: chipKind }, phaseLabel),
          h(ui.IconBtn, { icon: OA.icons.x, title: '关闭', onClick: onClose })
        ),
        h(
          'div',
          { className: 'oa-modal-body', style: { gap: 10 } },
          note
            ? h(ui.Alert, { kind: phase === 'error' ? 'error' : phase === 'unavailable' ? 'warn' : 'info' }, note)
            : null,
          isDesktop
            ? h('div', { className: 'oa-muted', style: { lineHeight: 1.7 } }, 'OA 的正文图片需要 OA 登录会话才能下载（MCP 授权码拿不到）。在下面窗口里登录 OA 一次，插件会自动抓取图片并保存到本机；之后详情里直接显示，不必再登录。')
            : null,
          isDesktop
            ? h(
                'div',
                {
                  ref: hostRef,
                  style: {
                    height: hasGuest ? '52vh' : 72,
                    minHeight: hasGuest ? 320 : undefined,
                    border: '1px solid var(--oa-line)',
                    borderRadius: 10,
                    overflow: 'hidden',
                    background: '#fff',
                    flex: 'none',
                  },
                },
                hasGuest ? null : h('div', { className: 'oa-muted', style: { padding: 18 } }, '正在准备内置浏览器…')
              )
            : null,
          log.length
            ? h('div', { className: 'oa-muted', style: { whiteSpace: 'pre-wrap', lineHeight: 1.6 } }, log.join('\n'))
            : null,
          h(
            'div',
            { className: 'oa-toolbar', style: { marginTop: 4 } },
            isDesktop
              ? h(
                  ui.Btn,
                  {
                    variant: 'primary',
                    size: 'sm',
                    onClick: function () {
                      if (retryRef.current) retryRef.current()
                    },
                  },
                  '登录好了，重试抓取'
                )
              : null,
            pageUrl
              ? h(
                  ui.Btn,
                  {
                    size: 'sm',
                    onClick: function () {
                      OA.mcp.openExternal(pageUrl)
                    },
                  },
                  '在 OA 中查看原文'
                )
              : null,
            h(ui.Btn, { size: 'sm', onClick: onClose }, '关闭')
          )
        )
      )
    )
  }

  OA.OaImageView = OaImageView
})();

/* ==== src/96-connect.js (19.2 KB) ==== */
/**
 * src/96-connect.js — 连接设置：网关地址、授权码、工具目录、连通性自检。
 */

;(function () {
  var h = OA.h
  var ui = OA.ui

  /** 简单「标签 + 控件」行（ui.Field 是表单字段 API，不能直接当 label 用）。 */
  function labeled(label, control) {
    return h(
      'div',
      { className: 'oa-field' },
      h('div', { className: 'oa-field-label' }, label),
      h('div', { style: { marginTop: 6 } }, control)
    )
  }
  /** VPN 隧道地址格式化（addresses 是 [{adapter, ip}] 对象数组）。 */
  function vpnAddrs(vpn) {
    var list = (vpn && vpn.tunnel && vpn.tunnel.addresses) || []
    if (!Array.isArray(list)) return ''
    return list
      .map(function (item) {
        if (!item) return ''
        if (typeof item === 'string') return item
        return item.ip || item.address || item.addr || ''
      })
      .filter(Boolean)
      .join(' / ')
  }
  function ConnectPage() {
    var configPair = OA.React.useState(null)
    var config = configPair[0]
    var setConfig = configPair[1]
    var healthPair = OA.React.useState(null)
    var health = healthPair[0]
    var setHealth = healthPair[1]
    var gwPair = OA.React.useState('')
    var gateway = gwPair[0]
    var setGateway = gwPair[1]
    var tkPair = OA.React.useState('')
    var token = tkPair[0]
    var setToken = tkPair[1]
    var oaPair = OA.React.useState('')
    var oaOrigin = oaPair[0]
    var setOaOrigin = oaPair[1]
    var busyPair = OA.React.useState(false)
    var busy = busyPair[0]
    var setBusy = busyPair[1]
    var errPair = OA.React.useState('')
    var error = errPair[0]
    var setError = errPair[1]
    var toolsPair = OA.React.useState(null)
    var tools = toolsPair[0]
    var setTools = toolsPair[1]
    var vpnPair = OA.React.useState(null)
    var vpn = vpnPair[0]
    var setVpn = vpnPair[1]
    var vpnBusyPair = OA.React.useState(false)
    var vpnBusy = vpnBusyPair[0]
    var setVpnBusy = vpnBusyPair[1]
    var vpnMsgPair = OA.React.useState('')
    var vpnMsg = vpnMsgPair[0]
    var setVpnMsg = vpnMsgPair[1]
    // 内置浏览器登录控制台（src/92-vpnview.js 的 OA.VpnView）
    var vpnViewPair = OA.React.useState(false)
    var vpnViewOpen = vpnViewPair[0]
    var setVpnViewOpen = vpnViewPair[1]
    // VPN 配置表单（网址 / 账号 / 密码）——和 OA 网关地址放在同一个「修改配置」面板里
    var vpnServerPair = OA.React.useState('')
    var vpnServer = vpnServerPair[0]
    var setVpnServer = vpnServerPair[1]
    var vpnUserPair = OA.React.useState('')
    var vpnUser = vpnUserPair[0]
    var setVpnUser = vpnUserPair[1]
    var vpnPassPair = OA.React.useState('')
    var vpnPass = vpnPassPair[0]
    var setVpnPass = vpnPassPair[1]
    // 只有读到过 VPN 配置（state 里有 config）才允许提交，避免空值把已保存的账号覆盖掉
    var vpnLoadedPair = OA.React.useState(false)
    var vpnLoaded = vpnLoadedPair[0]
    var setVpnLoaded = vpnLoadedPair[1]

    function load() {
      OA.mcp.config()
        .then(function (data) {
          var cfg = (data && data.config) || data || {}
          setConfig(cfg)
          setGateway(cfg.gatewayUrl || '')
          setOaOrigin(cfg.oaOrigin || '')
        })
        .catch(function (e) {
          setError((e && e.message) || '读取配置失败')
        })
      OA.mcp.health()
        .then(function (data) {
          setHealth(data || { ok: false })
        })
        .catch(function (e) {
          setHealth({ ok: false, message: (e && e.message) || '无法连接 Host' })
        })
      loadVpn(true)
    }

    /** syncForm=true 时把已保存的 VPN 配置回填到表单（只在首次加载 / 手动刷新 / 保存后调用，轮询不覆盖正在输入的内容）。 */
    function loadVpn(syncForm) {
      if (!OA.vpn) return
      OA.vpn
        .state()
        .then(function (data) {
          setVpn(data || null)
          if (data && data.config) {
            setVpnLoaded(true)
            if (syncForm) {
              setVpnServer(data.config.server || '')
              setVpnUser(data.config.user || '')
              setVpnPass('')
            }
          }
        })
        .catch(function (e) {
          setVpn({ ok: false, error: (e && e.message) || 'VPN 状态读取失败' })
        })
    }

    OA.React.useEffect(function () {
      load()
      var timer = setInterval(function () {
        loadVpn()
      }, 5000)
      return function () {
        clearInterval(timer)
      }
    }, [])

    function save() {
      if (busy) return
      var vpnServerText = String(vpnServer || '').trim()
      if (vpnServerText && !/^https?:\/\//i.test(vpnServerText)) {
        setError('VPN 网址需要以 http:// 或 https:// 开头')
        return
      }
      var vpnPasswordText = String(vpnPass || '')
      setBusy(true)
      setError('')
      OA.mcp
        .saveConfig({ gatewayUrl: String(gateway || '').trim(), token: String(token || '').trim(), oaOrigin: String(oaOrigin || '').trim() })
        .then(function () {
          // 同一个「保存」按钮：OA 网关配置 + VPN 配置（网址 / 账号 / 密码）一起存
          if (vpnLoaded && OA.vpn && OA.vpn.saveConfig) {
            return OA.vpn.saveConfig({
              server: vpnServerText,
              user: String(vpnUser || '').trim(),
              password: vpnPasswordText,
            })
          }
          return null
        })
        .then(function (vpnRes) {
          setToken('')
          setVpnPass('')
          load()
          OA.toast(vpnRes ? '配置已保存（含 VPN）' : '配置已保存', 'success')
        })
        .catch(function (e) {
          setError((e && e.message) || '保存失败')
        })
        .then(function () {
          setBusy(false)
        })
    }

    function testGateway() {
      setBusy(true)
      OA.mcp
        .health()
        .then(function (data) {
          setHealth(data || { ok: false })
          OA.toast(data && data.ok ? '网关连通' : '网关未连通', data && data.ok ? 'success' : 'error')
        })
        .catch(function (e) {
          OA.toast((e && e.message) || '连通性测试失败', 'error')
        })
        .then(function () {
          setBusy(false)
        })
    }

    /** 桌面版才有内置浏览器；Web 版 / 组件没加载到时返回 false。 */
    function embeddedReady() {
      try {
        return Boolean(OA.VpnView) && Boolean(OA.vpnSupport && typeof OA.vpnSupport.embedded === 'function' && OA.vpnSupport.embedded())
      } catch (e) {
        return false
      }
    }

    /**
     * 「连接 VPN」= 先试内置浏览器登录（桌面版），
     * 组件内部遇到取凭据失败 / webview 起不来 / 非桌面环境会自动退回 POST /vpn/api/open-browser。
     * 连组件都没有（老构建）或本来就是 Web 版，就直接走系统浏览器那条老路。
     */
    function vpnConnect() {
      if (vpnBusy) return
      if (embeddedReady()) {
        setVpnMsg('')
        setVpnViewOpen(true)
        return
      }
      vpnConnectSystemBrowser()
    }

    /** 退回路径：系统浏览器打开 aTrust 登录页，状态仍由本页轮询判定。 */
    function vpnConnectSystemBrowser() {
      if (vpnBusy) return
      setVpnBusy(true)
      setVpnMsg('')
      OA.vpn
        .connect()
        .then(function (res) {
          if (res && res.ok === false) throw new Error(res.error || 'VPN 连接被拒绝')
          return OA.vpn.openBrowser()
        })
        .then(function (res) {
          if (res && res.ok === false) throw new Error(res.error || '打开登录页失败')
          setVpnMsg('已在系统浏览器打开 aTrust 登录页：登录成功后隧道会自动建立，本页每 5 秒刷新一次状态。')
          OA.toast('已打开登录页，登录完成后状态会自动变绿', 'info')
        })
        .catch(function (e) {
          var msg = (e && e.message) || '连接失败'
          setVpnMsg(msg)
          OA.toast('VPN：' + msg, 'error')
        })
        .then(function () {
          setVpnBusy(false)
          loadVpn()
        })
    }

    function closeVpnView() {
      setVpnViewOpen(false)
      loadVpn()
    }

    function vpnDiagnose() {
      if (vpnBusy) return
      setVpnBusy(true)
      setVpnMsg('')
      OA.vpn
        .diagnose()
        .then(function (res) {
          if (res && res.ok === false) throw new Error(res.error || '诊断失败')
          OA.toast('诊断已启动，结果会显示在下方状态里', 'info')
          setVpnMsg('诊断运行中…（看「最近事件」）')
        })
        .catch(function (e) {
          setVpnMsg((e && e.message) || '诊断失败')
        })
        .then(function () {
          setVpnBusy(false)
          loadVpn()
        })
    }

    function vpnShowLog() {
      OA.vpn
        .log()
        .then(function (res) {
          var lines = (res && res.lines) || []
          setVpnMsg('日志：' + ((res && res.path) || '') + (lines.length ? '（最近：' + lines.slice(-3).join(' / ') + '）' : ''))
          OA.toast('日志路径已显示在下方', 'info')
        })
        .catch(function (e) {
          OA.toast((e && e.message) || '读取日志失败', 'error')
        })
    }
    function loadTools() {
      setBusy(true)
      OA.mcp
        .tools('')
        .then(function (data) {
          var list = Array.isArray(data) ? data : (data && (data.items || data.tools)) || []
          setTools(list)
          OA.toast('已加载 ' + list.length + ' 个工具', 'success')
        })
        .catch(function (e) {
          OA.toast((e && e.message) || '工具目录加载失败', 'error')
        })
        .then(function () {
          setBusy(false)
        })
    }

    return h(
      ui.Page,
      {
        title: '连接设置',
        subtitle: '致远 MCP 网关 + VPN（授权码 / VPN 密码只保存在本机 Host 侧）· v2.1.1',
        actions: [h(ui.Btn, { key: 'r', icon: OA.icons.refresh, onClick: load }, '刷新状态')],
      },
      h(
        ui.Panel,
        { title: '连接状态' },
        health
          ? h(
              'div',
              { className: 'oa-kv' },
              h(
                'div',
                { className: 'oa-kv-row' },
                h('span', { className: 'oa-kv-key' }, '网关'),
                h('span', { className: 'oa-kv-val' }, (health.gateway || health.gatewayUrl || '—'))
              ),
              h(
                'div',
                { className: 'oa-kv-row' },
                h('span', { className: 'oa-kv-key' }, '状态'),
                h(
                  'span',
                  { className: 'oa-kv-val' },
                  health.ok ? h(ui.Chip, { kind: 'success' }, '已连通') : h(ui.Chip, { kind: 'danger' }, '未连通')
                )
              ),
              h(
                'div',
                { className: 'oa-kv-row' },
                h('span', { className: 'oa-kv-key' }, '授权码'),
                h('span', { className: 'oa-kv-val' }, health.hasToken ? h(ui.Chip, { kind: 'brand' }, '已配置') : h(ui.Chip, { kind: 'warn' }, '未配置'))
              ),
              health.message
                ? h(
                    'div',
                    { className: 'oa-kv-row' },
                    h('span', { className: 'oa-kv-key' }, '说明'),
                    h('span', { className: 'oa-kv-val' }, health.message)
                  )
                : null
            )
          : h(ui.Spinner, null)
      ),
      h(
        ui.Panel,
        { title: '修改配置（OA 网关 + VPN）' },
        h(
          'div',
          { style: { fontSize: 12, fontWeight: 600, color: 'var(--oa-text-2)', marginBottom: 2 } },
          'OA / MCP 网关'
        ),
        labeled('网关地址', h(ui.Input, { value: gateway, onChange: setGateway, placeholder: 'https://<oa>/mcp-gateway/<appType>/apps/seeyon/message' })),
        labeled('MCP 授权码', h(ui.Input, { type: 'password', value: token, onChange: setToken, placeholder: '已配置时留空表示不修改' })),
        labeled('OA 站点（可选）', h(ui.Input, { value: oaOrigin, onChange: setOaOrigin, placeholder: 'https://<oa>' })),
        h(
          'div',
          { style: { marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--oa-line)', fontSize: 12, fontWeight: 600, color: 'var(--oa-text-2)' } },
          'VPN（aTrust）—— 网址、账号、密码'
        ),
        labeled(
          'VPN 网址（服务器）',
          h(ui.Input, { value: vpnServer, onChange: setVpnServer, placeholder: 'https://vpn.seeyon.com' })
        ),
        labeled('VPN 账号', h(ui.Input, { value: vpnUser, onChange: setVpnUser, placeholder: 'aTrust 登录账号 / 工号' })),
        labeled(
          'VPN 密码',
          h(ui.Input, {
            type: 'password',
            value: vpnPass,
            onChange: setVpnPass,
            placeholder:
              vpn && vpn.config && vpn.config.hasPassword ? '已保存 · 留空表示不修改' : '未保存 · 填一次（DPAPI 加密存本机）',
          })
        ),
        h(
          'div',
          { className: 'oa-muted', style: { lineHeight: 1.7 } },
          'VPN 密码只在保存时发给本机 Host，用 Windows DPAPI 加密存在 ~/.dsh/vpn/config.json；不会回显、不会下发到浏览器页面。',
          h('br', null),
          '改完点下面的「保存」：OA 网关配置和 VPN 配置会一起存；密码留空表示不改已保存的密码。'
        ),
        error ? h(ui.Alert, { kind: 'error' }, error) : null,
        h(
          'div',
          { style: { display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' } },
          h(ui.Btn, { variant: 'primary', disabled: busy, onClick: save }, '保存'),
          h(ui.Btn, { disabled: busy, onClick: testGateway }, '测试连通'),
          h(ui.Btn, { disabled: busy, onClick: loadTools }, '加载工具目录')
        )
      ),
      h(
        ui.Panel,
        {
          title: 'VPN（aTrust）状态',
          extra: [
            vpn && vpn.tunnel && vpn.tunnel.up
              ? h(ui.Chip, { key: 'vpnup', kind: 'success' }, '已连接')
              : h(ui.Chip, { key: 'vpndown', kind: vpn && vpn.ok === false ? 'danger' : 'idle' }, vpn && vpn.ok === false ? '服务不可用' : '未连接'),
            vpn && vpn.tunnel && vpn.tunnel.up ? h(ui.Chip, { key: 'vpnip', kind: 'brand' }, vpnAddrs(vpn)) : null,
            embeddedReady() ? h(ui.Chip, { key: 'vpnemb', kind: 'brand' }, '内置浏览器') : null,
          ],
        },
        h(
          'div',
          { className: 'oa-kv' },
          h(
            'div',
            { className: 'oa-kv-row' },
            h('span', { className: 'oa-kv-key' }, '服务器'),
            h('span', { className: 'oa-kv-val' }, (vpn && vpn.config && vpn.config.server) || '—')
          ),
          h(
            'div',
            { className: 'oa-kv-row' },
            h('span', { className: 'oa-kv-key' }, '账号'),
            h(
              'span',
              { className: 'oa-kv-val' },
              ((vpn && vpn.config && vpn.config.user) || '—') + ((vpn && vpn.config && vpn.config.hasPassword) ? '（密码已保存）' : '（未保存密码）')
            )
          ),
          h(
            'div',
            { className: 'oa-kv-row' },
            h('span', { className: 'oa-kv-key' }, '隧道'),
            h(
              'span',
              { className: 'oa-kv-val' },
              vpn && vpn.tunnel && vpn.tunnel.up
                ? '已通，内网地址 ' + (vpnAddrs(vpn) || '—')
                : '未连接（未连 VPN 时，MCP 网关和 OA 都访问不到）'
            )
          )
        ),
        vpnMsg ? h(ui.Alert, { kind: /失败|不可用/.test(vpnMsg) ? 'error' : 'info' }, vpnMsg) : null,
        h(
          'div',
          { className: 'oa-toolbar', style: { marginTop: 10, flexWrap: 'wrap' } },
          h(
            ui.Btn,
            { variant: 'primary', icon: OA.icons.refresh, disabled: vpnBusy, onClick: vpnConnect },
            vpnBusy ? '处理中…' : embeddedReady() ? '连接 VPN（内置登录）' : '连接 VPN'
          ),
          embeddedReady()
            ? h(ui.Btn, { disabled: vpnBusy || vpnViewOpen || !!(vpn && vpn.tunnel && vpn.tunnel.up), onClick: function () { setVpnViewOpen(true) } }, '打开登录控制台')
            : null,
          h(ui.Btn, { icon: OA.icons.check, disabled: vpnBusy, onClick: vpnDiagnose }, '诊断'),
          h(ui.Btn, { onClick: function () { loadVpn(true) } }, '刷新状态'),
          h(ui.Btn, { onClick: vpnShowLog }, '打开日志')
        ),
        h(
          'div',
          { className: 'oa-muted', style: { marginTop: 10, lineHeight: 1.8 } },
          'VPN 的网址、账号、密码在上面的「修改配置（OA 网关 + VPN）」里改，和 OA 地址放在一起，保存后立即生效。',
          h('br', null),
          embeddedReady()
            ? '说明：桌面版点「连接 VPN」会在内置浏览器里打开 aTrust 登录页并自动填账号密码，隧道真的通了才算连上；遇到验证码会转「需要你接手」，你直接在内置浏览器里填即可。'
            : '说明：Web 版没有内置浏览器，点「连接 VPN」会用系统浏览器打开 aTrust 登录页；登录成功后隧道建立、状态自动变绿。',
          h('br', null),
          '内置浏览器起不来 / 取不到凭据时，会自动退回系统浏览器打开登录页（POST /vpn/api/open-browser）。',
          h('br', null),
          '已连 VPN 但仍显示未连接时，点「诊断」看 aTrust 进程与网卡。'
        )
      ),
      // 内置浏览器登录控制台（src/92-vpnview.js）。dshDesktop 不存在时组件内部自己退回系统浏览器。
      vpnViewOpen && OA.VpnView ? h(OA.VpnView, { key: 'vpnview', mode: 'modal', onClose: closeVpnView }) : null,
      h(
        ui.Panel,
        { title: '工具目录' + (tools ? '（' + tools.length + '）' : '') },
        tools && tools.length
          ? h(
              'div',
              { style: { maxHeight: 320, overflow: 'auto' } },
              tools.slice(0, 200).map(function (tool, i) {
                var name = tool.name || tool.id || ('tool-' + i)
                var desc = tool.title || tool.description || ''
                return h(
                  'div',
                  { key: name, className: 'oa-kv-row', style: { alignItems: 'flex-start' } },
                  h('span', { className: 'oa-kv-key', style: { fontFamily: 'monospace', fontSize: 12 } }, String(name).slice(0, 34)),
                  h('span', { className: 'oa-kv-val', style: { fontSize: 13 } }, desc || '—')
                )
              })
            )
          : h(ui.Empty, { title: '还没加载工具目录', hint: '点上面「加载工具目录」' })
      ),
      h(
        ui.Panel,
        { title: '怎么取授权码' },
        h(
          'div',
          { className: 'oa-muted', style: { lineHeight: 1.9 } },
          '1. 登录致远 OA；',
          h('br', null),
          '2. 个人应用设置 → 任务令牌 → 获取 MCP 授权码 → 绑定任务令牌；',
          h('br', null),
          '3. 把授权码整串填到上面的「MCP 授权码」（不用自己加 Bearer）；',
          h('br', null),
          '4. 保存后点「测试连通」，状态变绿即可。'
        )
      )
    )
  }

  OA.pages['oa-connect'] = ConnectPage
})();

      // ---------------- 组装结束 ----------------
      return { name: "dsh-seeyon-workbench", inject: ['slots', 'locale', 'layout'], apply: OA.apply };
    },
  });
})();
