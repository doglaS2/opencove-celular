import fs from 'node:fs'
import net from 'node:net'
export const W = import.meta.dirname
const PORTA = Number(fs.readFileSync(W + '/porta', 'utf8'))
export const BASE = 'http://127.0.0.1:' + PORTA
export const sleep = ms => new Promise(r => setTimeout(r, ms))
export async function login(base = BASE, redirectPath = '/celular/') {
  const password = fs.readFileSync(W + '/password', 'utf8')
  const res = await fetch(base + '/auth/login', { method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ password, redirectPath }) })
  const set = res.headers.get('set-cookie') ?? ''
  return { status: res.status, location: res.headers.get('location'), cookie: set.split(';')[0], attrs: set.replace(/=[^;]*/, '=***') }
}
export async function invoke(cookie, kind, id, payload, extra) {
  const res = await fetch(BASE + '/invoke', { method: 'POST',
    headers: { 'content-type': 'application/json', cookie, origin: BASE, ...extra },
    body: JSON.stringify({ kind, id, payload }) })
  const body = await res.json().catch(() => null)
  return { status: res.status, ...body }
}
// client of /pty; records every message
export function pty(cookie, kind = 'web', port = PORTA) {
  const host = '127.0.0.1:' + port
  const ws = new WebSocket('ws://' + host + '/pty', { protocols: ['opencove-pty.v1'], headers: { cookie, origin: 'http://' + host } })
  const c = { ws, log: [], closed: null }
  ws.onmessage = e => c.log.push(JSON.parse(e.data))
  ws.onclose = e => { c.closed = { code: e.code, reason: e.reason } }
  c.send = m => ws.send(JSON.stringify(m))
  c.ready = new Promise((res, rej) => {
    ws.onopen = () => c.send({ type: 'hello', protocolVersion: 1, client: { kind, version: 'teste' } })
    const t = setInterval(() => { if (c.log.some(m => m.type === 'hello_ack')) { clearInterval(t); res(c) } else if (c.closed) { clearInterval(t); rej(c.closed) } }, 20)
  })
  return c
}
export const summary = log => log.filter(m => m.type !== 'data').map(m => m.type + (m.role ? ':' + m.role : '') + (m.cols ? ` ${m.cols}x${m.rows}` : '') + (m.status ? ' ' + m.status : '') + (m.code ? ' ' + m.code : ''))
// TCP relay that can go silent (phone locked / network gone: no FIN, no RST)
export function relay(port) {
  const pairs = []
  const server = net.createServer(a => {
    const b = net.connect(PORTA, '127.0.0.1')
    const p = { a, b, hole: false }
    pairs.push(p)
    a.on('data', d => p.hole || b.write(d)); b.on('data', d => p.hole || a.write(d))
    a.on('error', () => {}); b.on('error', () => {})
  })
  return new Promise(r => server.listen(port, '127.0.0.1', () => r({ server, pairs })))
}
export async function state(cookie, sessionId) {
  const l = await invoke(cookie, 'query', 'session.list', null)
  const s = l.value.sessions.find(x => x.sessionId === sessionId)
  const p = await invoke(cookie, 'query', 'session.presentationSnapshot', { sessionId })
  return `${p.value.cols}x${p.value.rows} controller=${s.controller?.kind ?? null}:${s.controller?.clientId.slice(0, 4) ?? ''}`
}
export async function spawn(cookie) {
  const r = await invoke(cookie, 'command', 'pty.spawn', { cwd: W + '/project', cols: 80, rows: 24, shell: '/bin/bash', args: ['--noprofile', '--norc', '-i'] })
  if (!r.ok) throw new Error(JSON.stringify(r))
  return r.value.sessionId
}
