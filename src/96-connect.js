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
      loadVpn()
    }

    function loadVpn() {
      if (!OA.vpn) return
      OA.vpn
        .state()
        .then(function (data) {
          setVpn(data || null)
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
      setBusy(true)
      setError('')
      OA.mcp
        .saveConfig({ gatewayUrl: String(gateway || '').trim(), token: String(token || '').trim(), oaOrigin: String(oaOrigin || '').trim() })
        .then(function () {
          setToken('')
          load()
          OA.toast('配置已保存', 'success')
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
        subtitle: '致远 MCP 网关 + VPN（授权码只保存在本机 Host 侧）· 布局修复版 v2.0.1',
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
        { title: '修改配置' },
        labeled('网关地址', h(ui.Input, { value: gateway, onChange: setGateway, placeholder: 'https://<oa>/mcp-gateway/<appType>/apps/seeyon/message' })),
        labeled('MCP 授权码', h(ui.Input, { type: 'password', value: token, onChange: setToken, placeholder: '已配置时留空表示不修改' })),
        labeled('OA 站点（可选）', h(ui.Input, { value: oaOrigin, onChange: setOaOrigin, placeholder: 'https://<oa>' })),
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
          title: 'VPN（aTrust）',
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
          h(ui.Btn, { onClick: loadVpn }, '刷新状态'),
          h(ui.Btn, { onClick: vpnShowLog }, '打开日志')
        ),
        h(
          'div',
          { className: 'oa-muted', style: { marginTop: 10, lineHeight: 1.8 } },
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
