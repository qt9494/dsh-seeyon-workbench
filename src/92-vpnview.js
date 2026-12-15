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
