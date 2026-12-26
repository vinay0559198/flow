import { dir } from './private-dir.js'
// Run once on this Mac. Never log or echo the submitted credential.
import http from 'node:http'
import { writeFileSync, existsSync } from 'node:fs'
import { randomBytes, createHash } from 'node:crypto'
if (existsSync(dir + '/pairing/milog')) throw Error('A MiLog credential already exists.')
const host = '127.0.0.1:4337'
const page = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Flow · Link MiLog</title>
<style>body{font:16px system-ui;background:#f3f6fa;color:#14243c}main{margin:12vh auto;background:white;max-width:440px;border:1px solid #ddd;border-radius:16px;padding:32px}h3{color:#e15721}input,button{width:100%;padding:13px;box-sizing:border-box;border-radius:7px;border:1px solid #ddd;margin:12px 0;font:inherit}button{background:#14243c;color:white}</style>
<main><h3>Flow</h3><h1>Connect MiLog</h1><p>Use only the Requests &amp; shipments read permission. The key stays on this Mac.</p><form method="post" action="/pair" autocomplete="off"><label>Read-only key<input name="key" type="password" required autocomplete="new-password"></label><button>Verify and connect</button></form></main></html>`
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
  if (req.method === 'GET') return res.end(page)
  if (req.method !== 'POST' || req.url != '/pair' || req.headers.origin !== 'http://' + host) {
    res.writeHead(403)
    return res.end()
  }
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 2048) return res.end('Too long')
  }
  const key = new URLSearchParams(body).get('key')?.trim()
  if (!/^mk_[A-Za-z0-9_-]{10,}$/.test(key)) return res.end('Invalid key format.')
  try {
    const r = await fetch('https://portal.milog.org/api/quotes', {
      headers: { Authorization: 'Bearer ' + key },
      redirect: 'error',
      signal: AbortSignal.timeout(18000),
    })
    if (!r.ok) return res.end('Read failed. HTTP ' + r.status)
    const data = await r.json()
    const rows = Array.isArray(data) ? data : Object.values(data).find(Array.isArray)
    console.log(
      'MiLog dataset',
      Array.isArray(data) ? 'array' : Object.keys(data),
      rows?.length,
      'keys',
      Object.keys(rows?.[0] || {}),
    )
    const token = randomBytes(32).toString('hex')
    writeFileSync(dir + '/pairing/bootstrap', createHash('sha256').update(token).digest('hex'), {
      flag: 'wx',
      mode: 0o600,
    })
    writeFileSync(dir + '/pairing/milog', key, { flag: 'wx', mode: 0o600 })
    res.setHeader('Set-Cookie', 'ff_pair=' + token + '; HttpOnly; SameSite=Strict; Max-Age=7200; Path=/')
    res.end(
      'Connected to MiLog. Read-only request succeeded. Records returned: ' +
        (rows?.length ?? 'unknown'),
    )
    server.close()
  } catch (e) {
    console.error(e.name, e.cause?.code)
    res.end('Could not connect. Check the local terminal.')
  }
})
server.listen(4337, '127.0.0.1', () => console.log('Pairing on http://127.0.0.1:4337'))
