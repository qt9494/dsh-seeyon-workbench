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
