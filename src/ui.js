
;(function () {
  var WB = window.__DSH_WORKBENCH__
  if (!WB) return
  var OUR_ID = '@local/dsh-seeyon-workbench'

  WB.load({
    id: OUR_ID,
    factory: function (require) {
      var React = require('react')
      var h = React.createElement
      WB.require = require

      var NS = 'seeyon-workbench'
      var CSS = [
        '/* ---- 设计 token：亮/暗各一套，全部组件只用 token ---- */',
        '.wb-root{',
        '  --wb-bg:#f6f7f9; --wb-surface:#ffffff; --wb-surface-2:#f2f4f7; --wb-line:#e7e9ee;',
        '  --wb-text:#101828; --wb-text-2:#475467; --wb-text-3:#98a2b3;',
        '  --wb-accent:#335cff; --wb-accent-soft:rgba(51,92,255,.10);',
        '  --wb-shadow:0 1px 2px rgba(16,24,40,.04),0 8px 24px rgba(16,24,40,.06);',
        '  --wb-radius:12px;',
        '  height:100%;min-height:0;display:flex;flex-direction:column;',
        '  background:var(--wb-bg);color:var(--wb-text);',
        '  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;',
        '  -webkit-font-smoothing:antialiased;',
        '}',
        '@media (prefers-color-scheme:dark){',
        '  .wb-root{',
        '    --wb-bg:#0e1116; --wb-surface:#161a21; --wb-surface-2:#1d222b; --wb-line:#262b35;',
        '    --wb-text:#e8eaed; --wb-text-2:#a3aab8; --wb-text-3:#6b7385;',
        '    --wb-accent:#7b93ff; --wb-accent-soft:rgba(123,147,255,.14);',
        '    --wb-shadow:0 1px 2px rgba(0,0,0,.4),0 12px 32px rgba(0,0,0,.36);',
        '  }',
        '}',
        '/* 头部：唯一一条分隔线，tab 内联在其中 */',
        '.wb-head{display:flex;align-items:center;gap:12px;height:48px;padding:0 16px;flex:none;',
        '  background:var(--wb-surface);border-bottom:1px solid var(--wb-line)}',
        '.wb-logo{width:22px;height:22px;border-radius:6px;display:flex;align-items:center;justify-content:center;',
        '  color:#fff;background:linear-gradient(145deg,#4b6bff,#7b5cff);flex:none}',
        '.wb-title{font-size:13px;font-weight:600;letter-spacing:-.01em;white-space:nowrap}',
        '.wb-spacer{flex:1}',
        '.wb-tabs{display:flex;align-items:center;gap:4px;margin-left:14px}',
        '.wb-tab{height:28px;padding:0 10px;border:0;border-radius:8px;background:transparent;',
        '  font-size:12.5px;color:var(--wb-text-2);cursor:pointer;transition:background .12s,color .12s}',
        '.wb-tab:hover{background:var(--wb-surface-2);color:var(--wb-text)}',
        '.wb-tab.active{background:var(--wb-accent-soft);color:var(--wb-accent);font-weight:600}',
        '.wb-subact{height:24px;padding:0 8px;border:0;border-radius:6px;background:transparent;',
        '  font-size:12px;color:var(--wb-text-3);cursor:pointer}',
        '.wb-subact:hover{background:var(--wb-surface-2);color:var(--wb-text)}',
        '/* 顶栏 VPN：克制的胶囊 */',
        '.wb-chuan{display:inline-flex;align-items:center;gap:7px;height:28px;padding:0 12px;border-radius:999px;',
        '  border:1px solid var(--wb-line);background:var(--wb-surface);color:var(--wb-text-2);',
        '  font-size:12px;cursor:pointer;transition:border-color .12s,color .12s}',
        '.wb-chuan:hover{border-color:var(--wb-text-3);color:var(--wb-text)}',
        '.wb-chuan.active{border-color:var(--wb-accent);color:var(--wb-accent);background:var(--wb-accent-soft)}',
        '.wb-dot{width:6px;height:6px;border-radius:50%;background:var(--wb-text-3);flex:none}',
        '.wb-dot.on{background:#12b76a}',
        '/* 主区 */',
        '.wb-main{flex:1;min-width:0;min-height:0;overflow:auto;position:relative;display:flex;flex-direction:column}',
        '.wb-main.wb-fixed{overflow:hidden}',
        '.wb-mount{flex:1;min-height:0;display:flex}',
        // 被接管面板在自身样式生效前会以自然宽度渲染（表现为闪一下只占左侧）
        '.wb-mount>*{flex:1;min-width:0;width:100%}',
        '.wb-mount .st-root,.wb-mount .dsh-skillhub-root{width:100%;min-width:0}',
        '/* 处理台 */',
        '.wb-board{display:flex;flex-direction:column;height:100%;min-height:0}',
        '.wb-board-bar{display:flex;align-items:center;gap:8px;padding:10px 16px;flex:none;font-size:12px;color:var(--wb-text-3)}',
        '.wb-board-list{flex:1;min-height:0;overflow:auto;padding:0 12px 16px}',
        '.wb-row{display:flex;align-items:center;gap:10px;padding:11px 12px;border-radius:var(--wb-radius);',
        '  background:var(--wb-surface);border:1px solid transparent;box-shadow:var(--wb-shadow);',
        '  margin-bottom:6px;transition:border-color .12s,transform .12s}',
        '.wb-row:hover{border-color:var(--wb-line)}',
        '.wb-row-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;cursor:default}',
        '.wb-row-title{font-size:13px;font-weight:550;color:var(--wb-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.wb-row-gist{font-size:12px;color:var(--wb-text-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.wb-row-tag{display:inline-flex;align-self:flex-start;margin-top:2px;padding:1px 7px;border-radius:999px;',
        '  background:var(--wb-surface-2);color:var(--wb-text-3);font-size:11px}',
        '/* 按钮 */',
        '.wb-btn{height:28px;padding:0 11px;border:1px solid var(--wb-line);border-radius:8px;',
        '  background:var(--wb-surface);color:var(--wb-text-2);font-size:12.5px;cursor:pointer;',
        '  transition:background .12s,border-color .12s,color .12s;white-space:nowrap}',
        '.wb-btn:hover{background:var(--wb-surface-2);color:var(--wb-text)}',
        '.wb-btn.primary{background:var(--wb-accent);border-color:var(--wb-accent);color:#fff;font-weight:600}',
        '.wb-btn.primary:hover{filter:brightness(1.06);color:#fff}',
        '.wb-btn:disabled{opacity:.45;cursor:default}',
        '.wb-msg{font-size:12px;color:var(--wb-text-3)}',
        '.wb-errs{font-size:12px;color:#d92d20}',
        '/* 弹窗 */',
        '.wb-modal-mask{position:fixed;inset:0;background:rgba(16,24,40,.36);display:flex;align-items:center;',
        '  justify-content:center;z-index:30;backdrop-filter:blur(2px)}',
        '.wb-modal{width:480px;max-width:92vw;max-height:82vh;overflow:auto;background:var(--wb-surface);',
        '  border:1px solid var(--wb-line);border-radius:16px;box-shadow:0 24px 64px rgba(16,24,40,.28);padding:18px 20px;color:var(--wb-text)}',
        '.wb-modal-title{font-size:14px;font-weight:650;margin-bottom:10px}',
        '.wb-modal p{font-size:12.5px;color:var(--wb-text-2);margin:0 0 8px}',
        '.wb-modal select,.wb-modal textarea{width:100%;border:1px solid var(--wb-line);border-radius:8px;',
        '  padding:7px 9px;font:inherit;font-size:12.5px;background:var(--wb-surface-2);color:var(--wb-text);outline:none}',
        '.wb-modal select:focus,.wb-modal textarea:focus{border-color:var(--wb-accent)}',
        '.wb-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}',
        '.wb-modal-list{font-size:12px;color:var(--wb-text-2);max-height:120px;overflow:auto;',
        '  background:var(--wb-surface-2);border-radius:8px;padding:8px 10px;margin-bottom:12px}',
        '/* 面板视图（原插件） */',
        '.wb-panelview{display:flex;flex-direction:column;height:100%;min-height:0;flex:1}',
        '.wb-panelbar{display:flex;align-items:center;gap:8px;padding:4px 12px;flex:none;',
        '  border-bottom:1px solid var(--wb-line);background:var(--wb-surface)}',
        '.wb-panelbar .wb-btn{height:24px;border-color:transparent;background:transparent;color:var(--wb-text-2)}',
        '.wb-panelbar .wb-btn:hover{background:var(--wb-surface-2);color:var(--wb-text)}',
        '.wb-panelhost{flex:1;min-height:0;display:flex;overflow:hidden}',
        '.wb-panelhost>.wb-mount{flex:1;min-height:0;height:auto}',
        '.wb-panelhost .st-form-bar{padding:8px 14px!important}',
        '.wb-panelhost .st-form-bar>.st-btn:first-child{display:none!important}',
        '.wb-panelhost .st-head{display:none!important}',
        '/* ---- 被接管面板的去重与对齐 ---- */',
        '.wb-mount .st-head,.wb-mount .st-tabs-inline{display:none!important}',
        '.wb-mount .st-root{background:transparent!important}',
        '.wb-mount .st-shell,.wb-mount .st-root{padding-top:0!important}',
        '.wb-mount .sh-brand{display:none!important}',
        '.wb-mount .sh-header{margin-bottom:0!important;min-height:0!important;align-items:center}',
        '.wb-mount .dsh-skillhub-root,.wb-mount .sh-shell{background:transparent!important;padding-top:8px!important}',
        // 原面板把内容限宽 1120/1240 并居中，工作台里会两侧留出大片空白
        '.wb-mount .st-shell,.wb-mount .sh-shell{max-width:none!important;margin:0!important;padding:8px 16px 16px!important}',
        '/* 人员/关联选择浮层 */',
        '.wb-picker{position:absolute;right:16px;top:56px;width:340px;max-height:62%;overflow:auto;',
        '  background:var(--wb-surface);border:1px solid var(--wb-line);border-radius:12px;',
        '  box-shadow:var(--wb-shadow);padding:10px;z-index:6}',
        '.wb-picker-item{padding:6px 8px;border-radius:8px;font-size:12.5px;cursor:pointer}',
        '.wb-picker-item:hover{background:var(--wb-surface-2)}',
        '.wb-picker-dept{color:var(--wb-text-3);font-size:11.5px;margin-left:6px}',
        '.wb-missing{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;',
        '  flex:1;color:var(--wb-text-3);font-size:12.5px}',
      ].join('\n')

      var DICTS = {
        zh: { panel: '致远工作台', title: '致远工作台', subtitle: '',
          oa: 'OA', todo: '待办', meetings: '会议', skills: 'skillhub',
          newCollab: '新建协同', oaHome: '主页', refresh: '刷新', settings: '设置',
          chuan: 'VPN', vpn: 'VPN', vpnOn: '已连接', vpnOff: '未连接', vpnTitle: 'VPN',
          missing: '这块面板没加载出来，检查对应插件是否已被工作台接管', close: '关闭' },
        en: { panel: 'Workbench', title: 'Seeyon Workbench', subtitle: '',
          oa: 'OA', todo: 'To-dos', meetings: 'Meetings', skills: 'skillhub',
          newCollab: 'New collab', oaHome: 'Home', refresh: 'Refresh', settings: 'Settings',
          chuan: 'VPN', vpn: 'VPN', vpnOn: 'Connected', vpnOff: 'Off', vpnTitle: 'VPN',
          missing: 'Panel not mounted — check the source plugin bundle', close: 'Close' }
      }

      function findVendor(keyword) {
        var ids = Object.keys(WB.vendors || {})
        for (var i = 0; i < ids.length; i++) {
          if (ids[i].toLowerCase().indexOf(keyword) >= 0) return WB.vendors[ids[i]]
        }
        return null
      }

      // 把某个插件的 Client 半挂起来：截获它注册到 main 槽的那棵 React 树
      function instantiate(def, ctx) {
        if (!def || typeof def.factory !== 'function') return null
        var captured = null
        var mod = null
        try { mod = def.factory(WB.require) } catch (error) { return null }
        var fake = {
          effect: function (fn) { try { var d = fn(); return typeof d === 'function' ? d : function () {} } catch (e) { return function () {} } },
          get: function (key) { try { return ctx.get(key) } catch (e) { return undefined } },
          locale: ctx.locale,
          slots: {
            inject: function (name, cb) { try { cb() } catch (e) {} },
            register: function (config, render) {
              if (config && config.name === 'main' && !captured) {
                try { captured = render({}) } catch (e) { captured = null }
              }
              return function () {}
            }
          }
        }
        try { mod.apply(fake) } catch (error) { console.warn('[workbench] mount failed', error) }
        return captured
      }

      // 切到内置面板的某个 tab（待办台里「会议」是 tab，不是独立面板）
      function Mounted(props) {
        var ref = React.useRef(null)
        React.useEffect(function () {
          if (!props.tabText) return undefined
          var tries = 0
          var timer = setInterval(function () {
            tries++
            var node = ref.current
            if (node) {
              var items = node.querySelectorAll('button, .st-tab, [role=tab]')
              for (var i = 0; i < items.length; i++) {
                if ((items[i].innerText || '').trim() === props.tabText) {
                  items[i].click()
                  clearInterval(timer)
                  return
                }
              }
            }
            if (tries > 24) clearInterval(timer)
          }, 300)
          return function () { clearInterval(timer) }
        }, [props.tabText])
        return h('div', { className: 'wb-mount', ref: ref }, props.element)
      }

      var DEAL_ACTIONS = [
        { value: 'continue-submit', label: '提交（同意）' },
        { value: 'temp-save', label: '暂存待办' },
        { value: 'return', label: '回退' },
        { value: 'cancel', label: '撤销' },
        { value: 'terminate', label: '终止' }
      ]
      var ATTITUDES = [
        { value: 'agree', label: '同意' },
        { value: 'disagree', label: '不同意' },
        { value: 'haveRead', label: '已阅' }
      ]

      function TodoBoard(props) {
        var React = props.React
        var h = props.h
        var state = React.useState({ loading: true, items: [], error: '', total: 0 })
        var data = state[0]
        var setData = state[1]
        var selState = React.useState({})
        var selected = selState[0]
        var setSelected = selState[1]
        var dialogState = React.useState(null)
        var dialog = dialogState[0]
        var setDialog = dialogState[1]
        var cfgState = React.useState(null)
        var cfg = cfgState[0]
        var setCfg = cfgState[1]

        var load = function () {
          setData(function (prev) { return Object.assign({}, prev, { loading: true }) })
          fetch('/seeyon-todo/api/todo/list', { credentials: 'same-origin' })
            .then(function (r) { return r.json() })
            .then(function (json) {
              setData({ loading: false, items: (json && json.items) || [], error: (json && !json.ok && json.error && json.error.message) || '', total: (json && json.total) || 0 })
            })
            .catch(function (e) { setData({ loading: false, items: [], error: String((e && e.message) || e), total: 0 }) })
        }

        React.useEffect(function () { load() }, [props.refreshKey])

        var ids = Object.keys(selected).filter(function (key) { return selected[key] })
        var allChecked = data.items.length > 0 && ids.length === data.items.length
        var toggle = function (id) {
          setSelected(function (prev) {
            var next = Object.assign({}, prev)
            if (next[id]) delete next[id]
            else next[id] = true
            return next
          })
        }
        var toggleAll = function () {
          if (allChecked) { setSelected({}); return }
          var next = {}
          data.items.forEach(function (item) { next[item.id] = true })
          setSelected(next)
        }

        var openSettings = function () {
          setCfg({ loading: true, gatewayUrl: '', token: '', pageSize: '', hasToken: false, hint: '', msg: '', busy: false, ok: '' })
          fetch('/seeyon-todo/api/bootstrap', { credentials: 'same-origin' })
            .then(function (r) { return r.json() })
            .then(function (json) {
              var c = (json && json.config) || {}
              setCfg({
                loading: false, msg: '', ok: '', busy: false, token: '', oaPassword: '',
                gatewayUrl: c.gatewayUrl || '',
                pageSize: String(c.pageSize || ''),
                maxPages: String(c.maxPages || ''),
                hasToken: Boolean(c.hasToken), hint: c.tokenHint || '',
                oaOrigin: c.oaOrigin || '',
                oaUsername: c.oaUsername || '',
                hasPassword: Boolean(c.hasPassword),
                autoLogin: Boolean(c.autoLogin),
                autoInject: Boolean(c.autoInject),
                attitude: c.attitude || '同意',
                templates: (Array.isArray(c.templates) ? c.templates : []).map(function (t) { return { label: t.label || '', text: t.text || '' } }),
                fields: (Array.isArray(c.fields) ? c.fields : []).map(function (f) { return { label: f.label || '', value: f.value || '' } })
              })
            })
            .catch(function (e) { setCfg({ loading: false, gatewayUrl: '', token: '', pageSize: '', hasToken: false, hint: '', msg: String((e && e.message) || e), busy: false, ok: '' }) })
        }

        var saveSettings = function () {
          if (!cfg) return
          var patch = {
            gatewayUrl: cfg.gatewayUrl,
            pageSize: Number(cfg.pageSize) || undefined,
            maxPages: Number(cfg.maxPages) || undefined,
            oaOrigin: cfg.oaOrigin,
            oaUsername: cfg.oaUsername,
            autoLogin: Boolean(cfg.autoLogin),
            autoInject: Boolean(cfg.autoInject),
            attitude: cfg.attitude,
            templates: cfg.templates,
            fields: cfg.fields
          }
          if (cfg.token) patch.token = cfg.token
          if (cfg.oaPassword) patch.oaPassword = cfg.oaPassword
          setCfg(Object.assign({}, cfg, { busy: true, msg: '', ok: '' }))
          fetch('/seeyon-todo/api/config', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
            body: JSON.stringify({ config: patch })
          })
            .then(function (r) { return r.json() })
            .then(function (json) {
              if (json && json.ok) setCfg(Object.assign({}, cfg, { busy: false, ok: '已保存', hasToken: Boolean(json.config && json.config.hasToken), hint: (json.config && json.config.tokenHint) || cfg.hint, token: '' }))
              else setCfg(Object.assign({}, cfg, { busy: false, msg: (json && (json.error && json.error.message || json.error)) || '保存失败' }))
            })
            .catch(function (e) { setCfg(Object.assign({}, cfg, { busy: false, msg: String((e && e.message) || e) })) })
        }

        var testSettings = function () {
          if (!cfg) return
          setCfg(Object.assign({}, cfg, { busy: true, msg: '', ok: '' }))
          fetch('/seeyon-todo/api/test', { method: 'POST', credentials: 'same-origin', body: '{}' })
            .then(function (r) { return r.json() })
            .then(function (json) {
              if (json && json.ok) {
                var counts = (json && json.counts) || {}
                var text = Object.keys(counts).map(function (k) { return k + ' ' + counts[k] }).join(' / ')
                setCfg(Object.assign({}, cfg, { busy: false, ok: '连接正常' + (text ? '：' + text : '') + (json.elapsedMs ? '（' + json.elapsedMs + 'ms）' : '') }))
              }
              else setCfg(Object.assign({}, cfg, { busy: false, msg: (json && (json.error && json.error.message || json.error)) || '连接失败' }))
            })
            .catch(function (e) { setCfg(Object.assign({}, cfg, { busy: false, msg: String((e && e.message) || e) })) })
        }

        var openDialog = function (targetIds, titles) {
          setDialog({ ids: targetIds, titles: titles || [], action: 'continue-submit', attitude: 'agree', content: '', busy: false, msg: '', errors: [] })
        }

        var submit = function () {
          if (!dialog) return
          setDialog(Object.assign({}, dialog, { busy: true, msg: '提交中…', errors: [] }))
          fetch('/seeyon-todo/api/todo/deal', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
            body: JSON.stringify({ affairIds: dialog.ids, action: dialog.action, attitude: dialog.attitude, content: dialog.content })
          })
            .then(function (r) { return r.json() })
            .then(function (json) {
              if (json && json.ok) {
                setDialog(null)
                setSelected({})
                load()
              } else {
                setDialog(Object.assign({}, dialog, { busy: false, msg: '', errors: [ (json && json.error && json.error.message) || (json && json.error) || '处理失败' ] }))
              }
            })
            .catch(function (e) {
              setDialog(Object.assign({}, dialog, { busy: false, msg: '', errors: [String((e && e.message) || e)] }))
            })
        }

        var rowNode = function (item) {
          return h('div', { className: 'wb-row', key: item.id }, [
            h('input', { key: 'c', type: 'checkbox', checked: Boolean(selected[item.id]), onChange: function () { toggle(item.id) } }),
            h('div', { className: 'wb-row-main', key: 'm' }, [
              h('div', { className: 'wb-row-title', key: 't', title: item.subject }, item.subject || item.id),
              h('div', { className: 'wb-row-gist', key: 'g', title: item.gist }, item.gist || (item.formName ? item.formName : '（暂无摘要）')),
              item.formName ? h('div', { className: 'wb-row-tag', key: 'f' }, item.formName) : null
            ]),
            h('button', { className: 'wb-btn', key: 'b', onClick: function () { openDialog([item.id], [item.subject]) } }, '处理')
          ])
        }

        var bar = h('div', { className: 'wb-board-bar', key: 'bar' }, [
          h('input', { key: 'all', type: 'checkbox', checked: allChecked, onChange: toggleAll }),
          h('span', { key: 'c' }, ids.length ? '已选 ' + ids.length + ' 条' : '共 ' + data.items.length + ' 条'),
          h('div', { className: 'wb-spacer', key: 'sp' }),
          h('button', { className: 'wb-btn', key: 'cfg', onClick: openSettings }, '设置'),
          props.onNew ? h('button', { className: 'wb-btn', key: 'n', onClick: props.onNew }, '新建') : null,
          h('button', { className: 'wb-btn', key: 'r', onClick: load, disabled: data.loading }, data.loading ? '加载中…' : '刷新'),
          h('button', { className: 'wb-btn primary', key: 'd', disabled: !ids.length, onClick: function () {
            var titles = data.items.filter(function (item) { return selected[item.id] }).map(function (item) { return item.subject })
            openDialog(ids, titles)
          } }, '批量处理')
        ])

        var modal = dialog ? h('div', { className: 'wb-modal-mask', key: 'modal' }, h('div', { className: 'wb-modal' }, [
          h('div', { className: 'wb-modal-title', key: 't' }, '处理 ' + dialog.ids.length + ' 条待办'),
          h('div', { className: 'wb-modal-list', key: 'l' }, dialog.titles.slice(0, 8).map(function (title, i) { return h('div', { key: i }, title) })),
          h('div', { key: 'a', style: { marginBottom: 10 } }, [
            h('div', { style: { fontSize: 12, color: '#667085', marginBottom: 4 } }, '动作'),
            h('select', { value: dialog.action, onChange: function (e) { setDialog(Object.assign({}, dialog, { action: e.target.value })) } },
              DEAL_ACTIONS.map(function (a) { return h('option', { key: a.value, value: a.value }, a.label) }))
          ]),
          h('div', { key: 'att', style: { marginBottom: 10 } }, [
            h('div', { style: { fontSize: 12, color: '#667085', marginBottom: 4 } }, '态度'),
            h('select', { value: dialog.attitude, onChange: function (e) { setDialog(Object.assign({}, dialog, { attitude: e.target.value })) } },
              ATTITUDES.map(function (a) { return h('option', { key: a.value, value: a.value }, a.label) }))
          ]),
          h('div', { key: 'c' }, [
            h('div', { style: { fontSize: 12, color: '#667085', marginBottom: 4 } }, '处理意见'),
            h('textarea', { rows: 3, value: dialog.content, onChange: function (e) { setDialog(Object.assign({}, dialog, { content: e.target.value })) } })
          ]),
          dialog.msg ? h('p', { key: 'm' }, dialog.msg) : null,
          dialog.errors.length ? h('div', { key: 'e', style: { color: '#d92d20', fontSize: 12 } }, dialog.errors.join('；')) : null,
          h('div', { className: 'wb-modal-actions', key: 'x' }, [
            h('button', { className: 'wb-btn', key: 'c', onClick: function () { setDialog(null) } }, '取消'),
            h('button', { className: 'wb-btn primary', key: 'ok', disabled: dialog.busy, onClick: submit }, '确认执行')
          ])
        ])) : null

        var fieldInput = { width: '100%', height: 30, border: '1px solid var(--wb-line)', borderRadius: 8, padding: '0 9px', background: 'var(--wb-surface-2)', color: 'var(--wb-text)', outline: 'none', fontSize: 12.5 }
        var fieldLabel = { fontSize: 11.5, color: 'var(--wb-text-3)', marginBottom: 4 }
        var section = { marginBottom: 14 }
        var rowInput = function (label, value, onChange, type) {
          return h('div', { style: section }, [
            h('div', { style: fieldLabel, key: 'l' }, label),
            h('input', { key: 'i', type: type || 'text', style: fieldInput, value: value, onChange: function (e) { onChange(e.target.value) } })
          ])
        }
        var checkbox = function (label, checked, onChange) {
          return h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, marginBottom: 8, color: 'var(--wb-text-2)' } }, [
            h('input', { key: 'c', type: 'checkbox', checked: checked, onChange: function (e) { onChange(e.target.checked) } }),
            h('span', { key: 't' }, label)
          ])
        }
        var templatesEditor = function () {
          var list = cfg.templates || []
          var nodes = list.map(function (tpl, i) {
            return h('div', { key: 't' + i, style: { display: 'flex', gap: 6, marginBottom: 6 } }, [
              h('input', { key: 'l', style: Object.assign({}, fieldInput, { width: 110, flex: 'none' }), placeholder: '名称', value: tpl.label, onChange: function (e) {
                var next = list.slice(); next[i] = Object.assign({}, tpl, { label: e.target.value }); setCfg(Object.assign({}, cfg, { templates: next }))
              } }),
              h('input', { key: 'v', style: fieldInput, placeholder: '意见内容', value: tpl.text, onChange: function (e) {
                var next = list.slice(); next[i] = Object.assign({}, tpl, { text: e.target.value }); setCfg(Object.assign({}, cfg, { templates: next }))
              } }),
              h('button', { key: 'd', className: 'wb-btn', style: { flex: 'none' }, onClick: function () {
                var next = list.slice(); next.splice(i, 1); setCfg(Object.assign({}, cfg, { templates: next }))
              } }, '删')
            ])
          })
          nodes.push(h('button', { key: 'add', className: 'wb-btn', onClick: function () { setCfg(Object.assign({}, cfg, { templates: list.concat([{ label: '', text: '' }]) })) } }, '＋ 添加意见模板'))
          return h('div', { key: 'tpl' }, [h('div', { key: 'l', style: fieldLabel }, '意见模板（勾选助手后一键填入意见框）')].concat(nodes))
        }
        var fieldsEditor = function () {
          var list = cfg.fields || []
          var nodes = list.map(function (fld, i) {
            return h('div', { key: 'f' + i, style: { display: 'flex', gap: 6, marginBottom: 6 } }, [
              h('input', { key: 'l', style: Object.assign({}, fieldInput, { width: 110, flex: 'none' }), placeholder: '字段名', value: fld.label, onChange: function (e) {
                var next = list.slice(); next[i] = Object.assign({}, fld, { label: e.target.value }); setCfg(Object.assign({}, cfg, { fields: next }))
              } }),
              h('input', { key: 'v', style: fieldInput, placeholder: '填入值', value: fld.value, onChange: function (e) {
                var next = list.slice(); next[i] = Object.assign({}, fld, { value: e.target.value }); setCfg(Object.assign({}, cfg, { fields: next }))
              } }),
              h('button', { key: 'd', className: 'wb-btn', style: { flex: 'none' }, onClick: function () {
                var next = list.slice(); next.splice(i, 1); setCfg(Object.assign({}, cfg, { fields: next }))
              } }, '删')
            ])
          })
          nodes.push(h('button', { key: 'add', className: 'wb-btn', onClick: function () { setCfg(Object.assign({}, cfg, { fields: list.concat([{ label: '', value: '' }]) })) } }, '＋ 添加字段模板'))
          return h('div', { key: 'fld' }, [h('div', { key: 'l', style: fieldLabel }, '字段模板（填表助手按字段名匹配填入）')].concat(nodes))
        }

        var settingsModal = cfg ? h('div', { className: 'wb-modal-mask', key: 'cfg' }, h('div', { className: 'wb-modal', style: { width: 560 } }, [
          h('div', { className: 'wb-modal-title', key: 't' }, '设置'),
          cfg.loading ? h('p', { key: 'l' }, '读取配置…') : h('div', { key: 'body' }, [
            h('div', { key: 'sec1', style: { fontSize: 12, fontWeight: 600, margin: '4px 0 8px', color: 'var(--wb-text-2)' } }, '连接'),
            rowInput('MCP 网关地址', cfg.gatewayUrl, function (v) { setCfg(Object.assign({}, cfg, { gatewayUrl: v })) }),
            rowInput('MCP 授权码' + (cfg.hasToken ? '（已配置，末四位 ' + cfg.hint + '；留空不修改）' : ''), cfg.token, function (v) { setCfg(Object.assign({}, cfg, { token: v })) }, 'password'),
            h('div', { key: 'pgs', style: { display: 'flex', gap: 10 } }, [
              h('div', { key: 'p1', style: { flex: 1 } }, rowInput('每页条数（10-100）', cfg.pageSize, function (v) { setCfg(Object.assign({}, cfg, { pageSize: v })) }, 'number')),
              h('div', { key: 'p2', style: { flex: 1 } }, rowInput('最大页数（1-10）', cfg.maxPages, function (v) { setCfg(Object.assign({}, cfg, { maxPages: v })) }, 'number'))
            ]),
            h('div', { key: 'sec2', style: { fontSize: 12, fontWeight: 600, margin: '4px 0 8px', color: 'var(--wb-text-2)' } }, 'OA 登录'),
            rowInput('OA 地址', cfg.oaOrigin, function (v) { setCfg(Object.assign({}, cfg, { oaOrigin: v })) }),
            rowInput('OA 用户名', cfg.oaUsername, function (v) { setCfg(Object.assign({}, cfg, { oaUsername: v })) }),
            rowInput('OA 密码' + (cfg.hasPassword ? '（已保存；留空不修改）' : ''), cfg.oaPassword, function (v) { setCfg(Object.assign({}, cfg, { oaPassword: v })) }, 'password'),
            checkbox('自动登录 OA', cfg.autoLogin, function (v) { setCfg(Object.assign({}, cfg, { autoLogin: v })) }),
            h('div', { key: 'sec3', style: { fontSize: 12, fontWeight: 600, margin: '4px 0 8px', color: 'var(--wb-text-2)' } }, '填表助手'),
            checkbox('打开表单时自动注入助手', cfg.autoInject, function (v) { setCfg(Object.assign({}, cfg, { autoInject: v })) }),
            h('div', { key: 'att', style: section }, [
              h('div', { key: 'l', style: fieldLabel }, '默认审批态度'),
              h('select', {
                key: 's',
                style: Object.assign({}, fieldInput, { height: 30 }),
                value: cfg.attitude,
                onChange: function (e) { setCfg(Object.assign({}, cfg, { attitude: e.target.value })) }
              }, ['同意', '不同意', '已阅'].map(function (v) { return h('option', { key: v, value: v }, v) }))
            ]),
            templatesEditor(),
            fieldsEditor()
          ]),
          cfg.ok ? h('p', { key: 'o', style: { color: '#12b76a' } }, cfg.ok) : null,
          cfg.msg ? h('div', { key: 'e', className: 'wb-errs' }, cfg.msg) : null,
          h('div', { className: 'wb-modal-actions', key: 'x' }, [
            h('button', { className: 'wb-btn', key: 't', disabled: cfg.busy, onClick: testSettings }, '测试连接'),
            h('button', { className: 'wb-btn', key: 'c', onClick: function () { setCfg(null) } }, '取消'),
            h('button', { className: 'wb-btn primary', key: 's', disabled: cfg.busy, onClick: saveSettings }, '保存')
          ])
        ])) : null

        return h('div', { className: 'wb-board' }, [
          bar,
          h('div', { className: 'wb-board-list', key: 'list' }, data.error
            ? h('div', { className: 'wb-msg', key: 'e' }, data.error)
            : data.items.map(rowNode)),
          modal,
          settingsModal
        ])
      }

      function App(props) {
        var ctx = props.ctx
        var t = props.t
        var panelState = React.useState(false)
        var panelView = panelState[0]
        var setPanelView = panelState[1]
        var pendingState = React.useState('')
        var pendingAction = pendingState[0]
        var setPendingAction = pendingState[1]
        var tabState = React.useState('todo')
        var tab = tabState[0]
        var setTab = tabState[1]
        var refreshState = React.useState(0)
        var refreshKey = refreshState[0]
        var setRefreshKey = refreshState[1]
        var oaOriginRef = React.useRef('https://xt.seeyon.com')
        var statusState = React.useState(null)
        var status = statusState[0]
        var setStatus = statusState[1]
        var cache = React.useRef({})

        React.useEffect(function () {
          var alive = true
          var load = function () {
            fetch('/vpn/api/state', { credentials: 'same-origin' })
              .then(function (r) { return r.json() })
              .then(function (json) { if (alive) setStatus(json) })
              .catch(function () {})
          }
          load()
          var timer = setInterval(load, 2500)
          return function () { alive = false; clearInterval(timer) }
        }, [])

        var getPanel = function (key) {
          if (cache.current[key]) return cache.current[key]
          var def = key === 'skills' ? findVendor('skillhub') : findVendor('seeyon-todo')
          var entry = { ok: false, element: null }
          if (def) {
            var el = instantiate(def, ctx)
            if (el) { entry.ok = true; entry.element = el }
          }
          cache.current[key] = entry
          return entry
        }

        var vpnPanel = function () {
          if (cache.current.vpn) return cache.current.vpn
          var def = findVendor('dsh-vpn')
          var entry = { ok: false, element: null }
          if (def) {
            var el = instantiate(def, ctx)
            if (el) { entry.ok = true; entry.element = el }
          }
          cache.current.vpn = entry
          return entry
        }

        React.useEffect(function () {
          fetch('/seeyon-todo/api/config', { credentials: 'same-origin' })
            .then(function (r) { return r.json() })
            .then(function (json) {
              var cfg = json && (json.config || json)
              var origin = cfg && (cfg.oaOrigin || cfg.origin || cfg.oaUrl)
              if (origin) oaOriginRef.current = String(origin)
            })
            .catch(function () {})
        }, [])

        var openOa = function (path) {
          var url = oaOriginRef.current.replace(/\/+$/, '') + path
          try {
            var sidebar = ctx && typeof ctx.get === 'function' ? ctx.get('sidebarRight') : null
            if (sidebar && typeof sidebar.openTab === 'function') {
              sidebar.openTab('browser', { params: { url: url }, revealIfOpened: true })
              return
            }
          } catch (e) { /* 没有右侧浏览器就退回新标签页 */ }
          try { window.open(url, '_blank', 'noopener') } catch (e) {}
        }

        var refreshPanel = function () {
          var key = tab === 'skills' ? 'skills' : 'oa_' + tab
          delete cache.current[key]
          setRefreshKey(refreshKey + 1)
        }

        // 面板自己的头部被收掉了，但按钮还在 DOM 里 —— 按 .st-actions 的固定顺序触发
        // 顺序：0 新建 · 1 主页 · 2 刷新 · 3 注入 · 4 设置
        var clickAction = function (index) {
          try {
            var nodes = document.querySelectorAll('.wb-mount .st-actions .st-btn')
            if (nodes && nodes[index]) { nodes[index].click(); return true }
          } catch (e) { /* ignore */ }
          return false
        }

        // 面板显示出来后，替用户点一下它自己的「新建」
        React.useEffect(function () {
          if (!panelView || !pendingAction) return undefined
          var index = pendingAction === 'settings' ? 4 : 0
          var timer = setTimeout(function () {
            clickAction(index)
            setPendingAction('')
          }, 340)
          return function () { clearTimeout(timer) }
        }, [panelView, pendingAction])

        var tunnel = status && status.tunnel ? status.tunnel : null
        var online = Boolean(tunnel && tunnel.up)
        var isVpnView = tab === 'vpn'
        var isOaView = tab === 'todo' || tab === 'meetings'
        var panel = isVpnView ? { ok: true, element: null } : getPanel(tab === 'skills' ? 'skills' : 'oa_' + tab)

        var railButton = function (key, label) {
          return h('button', { key: key, className: 'wb-tab' + (tab === key ? ' active' : ''), onClick: function () { setTab(key) } }, label)
        }

        var headNode = h('div', { className: 'wb-head', key: 'head' }, [
            h('div', { className: 'wb-logo', key: 'logo' }, [h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none' }, [
              h('path', { key: 'a', d: 'M4 7h16M4 12h10M4 17h7', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' })
            ])]),
            h('div', { className: 'wb-title', key: 'title' }, t('title')),
            panelView ? null : h('div', { className: 'wb-tabs', key: 'tabs' }, [
              railButton('todo', t('todo')),
              railButton('meetings', t('meetings')),
              railButton('skills', t('skills'))
            ]),
            h('div', { className: 'wb-spacer', key: 'sp' }),
            tab === 'meetings' && !panelView ? h('button', { className: 'wb-subact', key: 'refresh', onClick: function () { if (!clickAction(2)) refreshPanel() } }, t('refresh')) : null,
            tab === 'meetings' && !panelView ? h('button', { className: 'wb-subact', key: 'more', onClick: function () { clickAction(4) } }, t('settings')) : null,
            h('button', {
              className: 'wb-chuan' + (tab === 'vpn' ? ' active' : ''),
              key: 'vpn',
              title: t('vpnTitle') + ' · ' + (online ? t('vpnOn') : t('vpnOff')),
              onClick: function () { setTab('vpn') }
            }, [
              h('span', { className: 'wb-dot ' + (online ? 'on' : ''), key: 'dot' }),
              h('span', { key: 'txt' }, t('vpn'))
            ])
        ])
        var mainContent
        if (tab === 'todo' && panelView) {
          mainContent = h('div', { className: 'wb-panelview', key: 'pv' }, [
            h('div', { className: 'wb-panelbar', key: 'bar' }, [
              h('button', { className: 'wb-btn', key: 'back', onClick: function () { setPanelView(false) } }, '← 返回待办')
            ]),
            h('div', { className: 'wb-panelhost', key: 'host' }, panel.ok
              ? h(Mounted, { key: 'pv:' + refreshKey, element: panel.element, tabText: '' })
              : null)
          ])
        } else if (tab === 'todo') {
          mainContent = h(TodoBoard, {
            key: 'board',
            React: React,
            h: h,
            refreshKey: refreshKey,
            onNew: function () { setPendingAction('new'); setPanelView(true) }
          })
        } else if (isVpnView) {
          var vp = vpnPanel()
          mainContent = vp.ok
            ? h(Mounted, { key: 'vpn:' + refreshKey, element: vp.element, tabText: '' })
            : h('div', { className: 'wb-missing' }, t('missing'))
        } else if (panel.ok) {
          mainContent = h(Mounted, { key: tab + ':' + refreshKey, element: panel.element, tabText: tab === 'meetings' ? '会议' : '' })
        } else {
          mainContent = h('div', { className: 'wb-missing' }, [
            h('svg', { key: 'i', width: 28, height: 28, viewBox: '0 0 24 24', fill: 'none' }, [
              h('rect', { key: 'r', x: 3.5, y: 5, width: 17, height: 14, rx: 3, stroke: 'currentColor', strokeWidth: 1.5 }),
              h('path', { key: 'p', d: 'M3.5 10h17', stroke: 'currentColor', strokeWidth: 1.5 })
            ]),
            h('div', { key: 't' }, t('missing'))
          ])
        }
        return h('div', { className: 'wb-root' }, [
          headNode,
          h('div', { className: 'wb-main' + (isVpnView ? ' wb-fixed' : ''), key: 'main' }, mainContent)
        ])
      }

      function apply(ctx) {
        ctx.effect(function () { return ctx.locale.register(NS, DICTS) }, NS + ': dictionaries')
        var t = ctx.locale.bind(NS)

        ctx.effect(function () {
          var style = document.createElement('style')
          style.setAttribute('data-dsh-seeyon-workbench', 'styles')
          style.textContent = CSS
          document.head.appendChild(style)
          return function () { style.remove() }
        }, NS + ': styles')

        ctx.slots.inject('main', function () {
          return ctx.slots.register({ name: 'main', key: 'seeyon-workbench', locale: NS }, function () {
            return h(App, { ctx: ctx, t: t })
          })
        })

        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register({
            name: 'sidebar.panellist',
            id: 'seeyon-workbench',
            order: 1,
            label: function () { return t('panel') },
            locale: NS
          }, function () {
            return h('span', { style: { display: 'inline-flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }, 'aria-hidden': 'true' }, [
              h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none' }, [
                h('path', { key: 'a', d: 'M4 7h16M4 12h10M4 17h7', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' })
              ])
            ])
          })
        })
      }

      return { name: NS, inject: ['slots', 'locale', 'layout', 'sidebarRight'], apply: apply }
    }
  })
})()
