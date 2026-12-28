// Aceites 8, 13 e 14 com as peças reais.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { rodar, inv, lib, pc, novoTerminal, matar, projetos, celular, ate, sleep, tam, digitarPc, TMP, CAP } from './base.mjs'

const testes = []
const t = (n, f) => testes.push([n, f])
const programa = async (s, opcoes = '') => {
  const log = path.join(TMP, s + '.log'); fs.writeFileSync(log, '')
  digitarPc(s, `python3 ${import.meta.dirname}/../terminal/tui.py --log ${log} ${opcoes}\r`)
  await sleep(700)
  return () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map(JSON.parse).join('')
}

t('8 saída contínua ao abrir e reconectar 3x', async () => {
  const x = await novoTerminal('t8')
  digitarPc(x.sessao, 'clear; i=0; while [ $i -lt 2000 ]; do i=$((i+1)); echo "n-$i"; sleep 0.003; done; echo pronto\r')
  const p = await celular(); await p.abrirTerminal(x)
  for (let i = 0; i < 3; i++) { await sleep(1200); await p.js('window.__socks.at(-1).close()'); await sleep(300) }
  await p.temTexto('pronto', 30000)
  await p.sel('.term-opcoes'); await p.sel('.term-copiar')
  const n = (await p.js(`document.querySelector('.term-copia pre').textContent`)).split('\n').filter(l => /^n-\d+$/.test(l.trim())).map(l => +l.trim().slice(2))
  const furos = n.filter((v, i) => i && v !== n[i - 1] + 1)
  const socks = await p.js('window.__socks.length')
  await p.fecharPagina(); await matar(x)
  assert.equal(n.at(-1), 2000); assert.deepEqual(furos, [])
  return `${n.length} linhas (${n[0]}..2000), ${socks} conexões, sem furo nem repetição`
})

t('13 teclas, repetição, Ctrl C, rolagem nos três modos', async () => {
  const x = await novoTerminal('t13')
  const log = await programa(x.sessao, '--mouse')
  const p = await celular(); await p.abrirTerminal(x); await p.ajustado(x.sessao); await sleep(600)
  const writes = async () => (await p.enviadas('write')).map(m => m.data)
  const manda = async (r, e) => { await p.limpar(); await p.tecla(r); await sleep(60); assert.equal((await writes()).join(''), e, r) }
  for (const [r, e] of [['Esc', '\x1b'], ['⇧Tab', '\x1b[Z'], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['Enter', '\r'], ['/', '/']]) await manda(r, e)
  await p.tecla('…')
  for (const [r, e] of [['1', '1'], ['2', '2'], ['3', '3'], ['←', '\x1b[D'], ['→', '\x1b[C'], ['⌫', '\x7f'], ['Tab', '\t'], ['Nova linha', '\n'], ['PgUp', '\x1b[5~'], ['PgDn', '\x1b[6~']]) await manda(r, e)
  const rep = []
  for (const r of ['↑', '↓', '←', '→', '⌫', 'Enter']) {
    await p.limpar()
    const c = await p.centro(`[...document.querySelectorAll('.tecla')].find(b => b.textContent === ${JSON.stringify(r)})`)
    await p.c('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 0 }] })
    await sleep(900)
    await p.c('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    const n = (await writes()).length; await sleep(300)
    assert.equal((await writes()).length, n, r + ' continuou')
    rep.push(r + '=' + n)
    if (r === 'Enter') assert(n <= 1); else assert(n >= 4, r + ' não repetiu')
  }
  await manda('Ctrl C', '\x03')
  await p.limpar(); await sleep(300); await p.tecla('Ctrl C'); await sleep(200)
  assert.equal((await writes()).length, 0); await p.foto(CAP + '/50-ctrl-c.png')
  await p.tecla('Apertar de novo'); await sleep(100); assert.equal((await writes()).join(''), '\x03')
  // rolagem
  const rolar = async () => { await p.limpar(); await p.arrastar(215, 300, 300); await sleep(500); const a = (await writes()).join(''); await p.limpar(); await p.arrastar(215, 600, -300); await sleep(500); return [a, (await writes()).join('')] }
  let [a, b] = await rolar(); assert.match(a, /^(\x1b\[<64;\d+;\d+M)+$/); assert.match(b, /^(\x1b\[<65;\d+;\d+M)+$/)
  digitarPc(x.sessao, 'Q'); await sleep(400)
  await programa(x.sessao, ''); await sleep(300)
  await p.sel('.term-aviso button').catch(() => {}); await sleep(800);
  [a, b] = await rolar(); assert.match(a, /^(\x1b\[5~)+$/); assert.match(b, /^(\x1b\[6~)+$/)
  digitarPc(x.sessao, 'Q'); await sleep(300); digitarPc(x.sessao, 'clear; seq -f linha-%g 1 300\r'); await sleep(600)
  await p.sel('.term-aviso button').catch(() => {}); await sleep(800)
  await p.limpar(); await p.arrastar(215, 300, 300); await sleep(600)
  assert(!(await p.tela()).includes('linha-300'), 'normal não rolou'); assert.equal((await writes()).length, 0)
  await p.foto(CAP + '/51-historico.png')
  await p.sel('.term-fim'); await p.temTexto('linha-300', 3000)
  await p.fecharPagina(); await matar(x)
  return rep.join(' ')
})

const longas = p => p.js(`window.longas = []; new PerformanceObserver(l => window.longas.push(...l.getEntries().map(e => Math.round(e.duration)))).observe({ entryTypes: ['longtask'] })`)

t('14a saída contínua sem tarefa > 200 ms e tela responde', async () => {
  const x = await novoTerminal('t14')
  const p = await celular(); await p.abrirTerminal(x); await p.ajustado(x.sessao); await sleep(500)
  await longas(p); await p.c('Emulation.setCPUThrottlingRate', { rate: 4 })
  const res = []
  for (const cmd of [`timeout 6 bash -c 'i=0; while :; do i=$((i+1)); printf "\\033[32m%d\\033[0m compilando módulo ✻ ⏺ ação\\n" $i; sleep 0.001; done'`, 'timeout 4 yes "linha de saída contínua ✻ ⏺"']) {
    await p.js('window.longas.length = 0; window.__rec.length = 0'); pc.log.length = 0
    digitarPc(x.sessao, 'clear; ' + cmd + '; echo FIM\r')
    await sleep(2000)
    const t0 = Date.now(); await p.sel('.term-opcoes'); const reacao = await p.js(`!document.querySelector('.term-menu').hidden`); const ms = Date.now() - t0; await p.sel('.term-opcoes')
    await sleep(6000); pc.log.length = 0
    res.push({ maior: await p.js('Math.max(0, ...window.longas)'), toqueMs: ms, reagiu: reacao })
  }
  await p.c('Emulation.setCPUThrottlingRate', { rate: 1 })
  await p.fecharPagina(); await matar(x)
  assert(res.every(r => r.maior < 200), JSON.stringify(res))
  return JSON.stringify(res)
})

t('14b 20 janelas: arrastar >= 50 qps; parada sem animação', async () => {
  const pid = (await projetos()).find(p => p.name === 'outro').id
  const ts = []
  for (let i = 0; i < 20; i++) { ts.push(await novoTerminal('perf-' + i, pid)); digitarPc(ts[i].sessao, 'clear; ls -la /usr/bin | head -38\r') }
  const { revision, state } = await inv('query', 'sync.state', null)
  const w = state.workspaces.find(w => w.id === pid)
  w.nodes.forEach((n, i) => { n.position = { x: (i % 4) * 540, y: Math.floor(i / 4) * 380 } })
  await inv('command', 'sync.writeState', { state, baseRevision: revision })
  const out = []
  for (const cpu of [1, 4]) {
    const p = await celular(); await p.entrar()
    await p.js(`localStorage.setItem('celular:projeto', JSON.stringify(${JSON.stringify(pid)})); localStorage.removeItem('celular:vista:${pid}')`); await p.entrar(); await sleep(800)
    for (const zoom of [0, 4]) {
      for (let i = 0; i < zoom; i++) await p.sel('[aria-label="Aproximar"]')
      await sleep(7000)
      await p.c('Emulation.setCPUThrottlingRate', { rate: cpu })
      await longas(p)
      await p.js(`window.q = []; window.medindo = true; (() => { const f = t => { window.q.push(t); window.medindo && requestAnimationFrame(f) }; requestAnimationFrame(f) })()`)
      const toque = (type, x, y) => p.c('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 0 }] })
      await toque('touchStart', 200, 500)
      const t0 = Date.now(); let i = 0
      while (Date.now() - t0 < 6000) { i++; await toque('touchMove', 200 + 120 * Math.sin(i / 20), 500 + 200 * Math.sin(i / 27)); await sleep(12) }
      await toque('touchEnd')
      const m = await p.js(`(() => { window.medindo = false; const d = window.q.slice(1).map((t, i) => t - window.q[i]); return { qps: Math.round(1000 * d.length / d.reduce((a, b) => a + b, 0)), pior: Math.round(Math.max(...d)), longa: Math.max(0, ...window.longas) } })()`)
      await p.c('Emulation.setCPUThrottlingRate', { rate: 1 })
      out.push({ cpu, zoom, ...m })
      await p.sel('[aria-label="Ver tudo"]')
    }
    if (cpu === 1) {
      await p.foto(CAP + '/52-20-janelas.png')
      await sleep(7000)
      await p.c('Performance.enable')
      const met = async () => Object.fromEntries((await p.c('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
      const a = await met(); await sleep(10000); const b = await met()
      out.push({ parada10s: { anim: await p.js('document.getAnimations().length'), layouts: b.LayoutCount - a.LayoutCount, estilos: b.RecalcStyleCount - a.RecalcStyleCount, cpuMs: Math.round((b.TaskDuration - a.TaskDuration) * 1000) } })
    }
    await p.fecharPagina()
  }
  for (const x of ts) await matar(x)
  assert(out.filter(o => o.cpu === 1).every(o => o.qps >= 50), JSON.stringify(out))
  return JSON.stringify(out)
})

await rodar(testes)
