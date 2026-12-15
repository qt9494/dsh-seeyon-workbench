// 组装客户端：把 src/*.js 按文件名顺序拼进一个 ModuleLoader 工厂里，产出 client.js。
// 这样做的好处：每个页面一个文件（互不干扰），运行时共享同一个作用域（OA 命名空间）。
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

const PKG = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const SRC = path.join(HERE, 'src')
const OUT = path.join(HERE, 'client.js')

const files = readdirSync(SRC)
  .filter((f) => f.endsWith('.js'))
  .sort()

const header = `/* 致远A8 智能工作台（MCP Demo）— 自动组装，请勿手改（改 src/*.js 后运行 node build.mjs） */
;(function () {
  if (!window.__ModuleLoader__) return
  window.__ModuleLoader__.load({
    id: ${JSON.stringify(PKG.name)},
    factory: function (require) {
      var React = require('react');
      var h = React.createElement;
      var OA = { pages: {}, version: '0.2.0', React: React, h: h };
      // ---------------- 以下由 src/*.js 依次注入 ----------------
`

const footer = `
      // ---------------- 组装结束 ----------------
      return { name: ${JSON.stringify(PKG.name.split('/').pop())}, inject: ['slots', 'locale', 'layout'], apply: OA.apply };
    },
  });
})();
`

const body = []
for (const file of files) {
  const filePath = path.join(SRC, file)
  const code = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')
  body.push(`/* ==== src/${file} (${(statSync(filePath).size / 1024).toFixed(1)} KB) ==== */`)
  body.push(code.trimEnd())
  body.push('')
}

writeFileSync(OUT, header + body.join('\n') + footer, 'utf8')
console.log('client.js built:', OUT, (statSync(OUT).size / 1024).toFixed(1) + ' KB from', files.length, 'src files')
