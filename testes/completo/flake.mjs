// Item 2: o cenário do teste 14 (saída contínua) muitas vezes, instrumentado, com as peças reais.
// Espera a LINHA "acabou" (o teste do executor aceita o eco do comando). MINUTOS limita o tempo.
import { rodar, pc, novoTerminal, matar, celular, ate, sleep, tam, foto, digitarPc, CAP } from './base.mjs'

const LIMITE = Number(process.env.MINUTOS ?? 5) * 60000
const CPU = Number(process.env.CPU ?? 4)
await rodar([['flake', async () => {
  const fim = Date.now() + LIMITE
  const contas = { voltas: 0, ok: 0, falhas: [], lentas: 0, recriou: 0, fechou: {}, overflow: 0, maiorMs: 0, maiorTarefa: 0 }
  let t = await novoTerminal('flake'), p
  const novaPagina = async () => {
    p = await celular(); await p.abrirTerminal(t); await p.ajustado(t.sessao)
    await p.js(`window.longas = []; new PerformanceObserver(l => window.longas.push(...l.getEntries().map(e => e.duration))).observe({ entryTypes: ['longtask'] })`)
    await p.js(`window.xterms = 0; new MutationObserver(m => m.forEach(x => x.addedNodes.forEach(n => n.classList?.contains('term-xterm') && window.xterms++))).observe(document.querySelector('.term-tela'), { childList: true })`)
    await p.c('Emulation.setCPUThrottlingRate', { rate: CPU })
  }
  await novaPagina()
  const temLinha = async n => (await p.tela()).split('\n').some(l => l.trim().endsWith('fim-' + n) && !l.includes('echo'))
  while (Date.now() < fim && contas.falhas.length < 3) {
    const n = ++contas.voltas
    pc.log.length = 0
    await p.js('window.__rec.length = 0; window.xterms = 0; window.longas.length = 0')
    const t0 = Date.now()
    digitarPc(t.sessao, `clear; timeout 2 yes "uma linha de saída contínua com alguma largura para encher a tela ✻ ⏺"; echo fim-${n}\r`)
    let passou = true
    await ate(() => temLinha(n), 'fim', 30000).catch(() => (passou = false))
    const ms = Date.now() - t0
    const d = await p.js(`(() => { const r = window.__rec; const tipos = {}; let bytes = 0, maxSeq = 0, fechos = []; for (const x of r) { const ty = (x.m.match(/"type":"(\\w+)"/) || [])[1]; tipos[ty] = (tipos[ty] || 0) + 1; bytes += x.n || 0; const s = x.m.match(/"seq":(\\d+)/); if (s) maxSeq = Math.max(maxSeq, +s[1]); if (ty === 'fechou') fechos.push(x.m) } return { tipos, MB: +(bytes / 1e6).toFixed(1), maxSeq, fechos, xterms: window.xterms, tarefa: Math.round(Math.max(0, ...window.longas)), socks: window.__socks.length } })()`)
    contas.maiorMs = Math.max(contas.maiorMs, ms); contas.maiorTarefa = Math.max(contas.maiorTarefa, d.tarefa)
    contas.recriou += d.xterms; contas.overflow += d.tipos.overflow ?? 0
    for (const f of d.fechos) contas.fechou[f] = (contas.fechou[f] ?? 0) + 1
    if (ms > 8000) contas.lentas++
    if (passou) contas.ok++
    else {
      const servidor = (await foto(t.sessao))
      await sleep(5000)
      const depois = await temLinha(n)
      const diag = { volta: n, ...d, noServidor: servidor.serializedScreen.includes('fim-' + n), seqServidor: servidor.appliedSeq, apareceu5sDepois: depois, veu: await p.veu(), faixa: await p.faixa(), tamServidor: await tam(t.sessao), tela: (await p.tela()).trimEnd().split('\n').slice(-4) }
      await p.foto(CAP + `/30-flake-${n}.png`)
      await p.sel('.term-opcoes'); await p.sel('.term-copiar')
      diag.noBuffer = await p.js(`document.querySelector('.term-copia pre').textContent.includes('fim-${n}\\n') || document.querySelector('.term-copia pre').textContent.trimEnd().endsWith('$')`)
      diag.fimDoBuffer = await p.js(`document.querySelector('.term-copia pre').textContent.slice(-200)`)
      contas.falhas.push(diag)
      console.log(JSON.stringify(diag))
      await p.fecharPagina(); await matar(t); t = await novoTerminal('flake'); await novaPagina()
    }
  }
  await p.fecharPagina(); await matar(t)
  return JSON.stringify({ ...contas, falhas: contas.falhas.length })
}]])
