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
