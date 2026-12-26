// A temporary localhost-only form, independent of the running app. The key never reaches React.
import http from 'node:http'
import { writeFileSync, existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { dir } from './private-dir.js'
const target = dir + '/pairing/milog-writer'
if (existsSync(target)) throw Error('A MiLog write key is already installed.')
if (!existsSync(dir + '/pairing/milog')) throw Error('Pair the MiLog read key first.')
const host = '127.0.0.1:4339'
const nonce = randomBytes(24).toString('hex')
const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  )
  if (req.headers.host !== host) {
    res.writeHead(403)
    return res.end()
  }
  if (req.method === 'GET' && req.url === '/') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Flow · Connect requests</title>
   <style>body{font:15px system-ui;background:#f4f7fb;color:#14243c}main{margin:12vh auto;background:white;max-width:440px;border:1px solid #ddd;border-radius:16px;padding:32px}h3{color:#2866eb}input,button{width:100%;padding:13px;box-sizing:border-box;border-radius:7px;border:1px solid #ddd;margin:12px 0;font:inherit}button{background:#14243c;color:white}</style>
   <main><h3>Flow</h3><h1>MiLog request creation</h1><p>Use the Requests &amp; shipments write scope only. The key is stored on this computer.</p><form method="post" action="/pair" autocomplete="off"><input type="hidden" name="nonce" value="${nonce}"><label>MiLog write key<input name="key" type="password" required autocomplete="new-password"></label><button>Save key locally</button></form></main></html>`)
  }
  if (req.method !== 'POST' || req.url != '/pair' || req.headers.origin !== 'http://' + host) {
    res.writeHead(403)
    return res.end()
  }
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 2048) return res.end('Too long')
  }
  const form = new URLSearchParams(body)
  const key = form.get('key')?.trim()
  if (form.get('nonce') !== nonce || !/^mk_[A-Za-z0-9_-]{10,}$/.test(key))
    return res.end('Invalid submission.')
  try {
    writeFileSync(target, key, { flag: 'wx', mode: 0o600 })
  } catch {
    res.writeHead(409)
    return res.end('Cannot create a new key file.')
  }
  res.end('MiLog request key saved privately. No records have been sent by this form.')
  server.close()
})
server.listen(4339, '127.0.0.1', () => console.log('Open http://127.0.0.1:4339/'))
setTimeout(() => server.close(), 600000).unref()
