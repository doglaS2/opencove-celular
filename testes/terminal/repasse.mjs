// Faz o papel do auxiliar e do tailscale serve nos testes: mesma origem para a página, o OpenCove e o /pty.
// Anota o que a página manda e sabe simular queda silenciosa, 4401 e 4503. Não devolve tamanho.
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'

const AQUI = import.meta.dirname
const PASTAS = [path.join(AQUI, '../../web'), path.join(AQUI, 'substituto'), AQUI]
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }

const quadro = (opcode, corpo) => {
  const n = corpo.length
  const cabeca = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536
    ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255])
    : Buffer.concat([Buffer.from([0x80 | opcode, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b })()])
  return Buffer.concat([cabeca, corpo])
}

// Separa quadros inteiros de um fluxo, para anotar e para pôr o pulso entre eles.
function leitor(aoQuadro) {
  let sobra = Buffer.alloc(0)
  return dados => {
    sobra = Buffer.concat([sobra, dados])
    for (;;) {
      if (sobra.length < 2) return
      const mascara = sobra[1] & 0x80
      let n = sobra[1] & 0x7f
      let i = 2
      if (n === 126) { if (sobra.length < 4) return; n = sobra.readUInt16BE(2); i = 4 }
      else if (n === 127) { if (sobra.length < 10) return; n = Number(sobra.readBigUInt64BE(2)); i = 10 }
      const total = i + (mascara ? 4 : 0) + n
      if (sobra.length < total) return
      const inteiro = sobra.subarray(0, total)
      let corpo = sobra.subarray(total - n, total)
      if (mascara) corpo = Buffer.from(corpo.map((b, k) => b ^ sobra[i + (k % 4)]))
      sobra = sobra.subarray(total)
      aoQuadro(inteiro, inteiro[0] & 0x0f, corpo)
    }
  }
}

export async function iniciarRepasse({ porta, destino }) {
  const repasse = { enviadas: [], recebidas: [], conexoes: new Set(), estado: { projetos: [] }, fora: false, semLogin: false, atrasoDoEnvio: 300, envioMudo: false }
  const ids = new Map() // sessão -> últimos 50 id de 'enviar' (spec §4.2)

  const servidor = http.createServer((pedido, resposta) => {
    const url = new URL(pedido.url, 'http://x')
    if (url.pathname === '/celular/estado') return resposta.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(repasse.estado))
    if (url.pathname.startsWith('/celular/')) {
      const nome = url.pathname.slice('/celular/'.length) || 'pagina.html'
      const arquivo = nome.includes('..') ? null : PASTAS.map(p => path.join(p, nome)).find(f => fs.existsSync(f))
      if (!arquivo) return resposta.writeHead(404).end()
      resposta.writeHead(200, { 'content-type': TIPOS[path.extname(arquivo)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
      return resposta.end(fs.readFileSync(arquivo))
    }
    if (repasse.fora && url.pathname === '/invoke') return resposta.writeHead(503).end('{"ok":false,"error":{"code":"opencove"}}')
    const cabecas = { ...pedido.headers, host: '127.0.0.1:' + destino }
    if (cabecas.origin) cabecas.origin = 'http://127.0.0.1:' + destino
    const acima = http.request({ port: destino, host: '127.0.0.1', path: pedido.url, method: pedido.method, headers: cabecas }, r => {
      resposta.writeHead(r.statusCode, r.headers)
      r.pipe(resposta)
    })
    acima.on('error', () => resposta.writeHead(503).end())
    pedido.pipe(acima)
  })

  servidor.on('upgrade', (pedido, tela) => {
    tela.on('error', () => {})
    const aceitarEFechar = codigo => {
      const chave = crypto.createHash('sha1').update(pedido.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
      tela.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${chave}\r\nSec-WebSocket-Protocol: opencove-pty.v1\r\n\r\n`)
      tela.write(quadro(8, Buffer.from([codigo >> 8, codigo & 255])))
      setTimeout(() => tela.end(), 200)
    }
    if (repasse.fora) return aceitarEFechar(4503)
    if (repasse.semLogin) return aceitarEFechar(4401)
    const opencove = net.connect(destino, '127.0.0.1')
    const c = { tela, opencove, muda: false, envios: [] }
    let cabeca = Buffer.alloc(0)
    let aberta = false
    const paraTela = leitor((inteiro, opcode, corpo) => {
      if (c.muda) return
      if (opcode === 1) repasse.recebidas.push(JSON.parse(corpo))
      tela.write(inteiro)
    })
    opencove.on('data', dados => {
      if (aberta) return paraTela(dados)
      cabeca = Buffer.concat([cabeca, dados])
      const fim = cabeca.indexOf('\r\n\r\n')
      if (fim < 0) return
      if (!cabeca.subarray(0, 15).toString().includes(' 101')) { opencove.destroy(); return aceitarEFechar(4401) }
      aberta = true
      repasse.conexoes.add(c)
      tela.write(cabeca.subarray(0, fim + 4))
      paraTela(cabeca.subarray(fim + 4))
      c.pulso = setInterval(() => c.muda || tela.write(quadro(1, Buffer.from('{"type":"pulso"}'))), 10000)
    })
    const paraOpencove = leitor((inteiro, opcode, corpo) => {
      if (c.muda) return
      if (opcode === 1) {
        const m = JSON.parse(corpo)
        repasse.enviadas.push({ ...m, quando: Date.now(), conexao: c })
        if (m.type === 'enviar') return c.envios.push(enviar(c, m))
      }
      opencove.write(inteiro)
    })
    tela.on('data', paraOpencove)
    const acabar = () => {
      clearInterval(c.pulso)
      repasse.conexoes.delete(c)
      if (c.muda) return
      tela.destroy()
      // Um envio começado termina mesmo que o celular caia.
      Promise.allSettled(c.envios).then(() => opencove.destroy())
    }
    tela.on('close', acabar)
    tela.on('end', acabar)
    opencove.on('close', acabar)
    opencove.on('error', () => {})
    opencove.write(`GET /pty HTTP/1.1\r\nHost: 127.0.0.1:${destino}\r\nOrigin: http://127.0.0.1:${destino}\r\nCookie: ${pedido.headers.cookie ?? ''}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${pedido.headers['sec-websocket-key']}\r\nSec-WebSocket-Protocol: opencove-pty.v1\r\n\r\n`)
  })

  // O quadro do cliente vai mascarado (com máscara zero).
  const doCliente = objeto => {
    const q = quadro(1, Buffer.from(JSON.stringify(objeto)))
    const n = q[1] < 126 ? 2 : q[1] === 126 ? 4 : 10
    q[1] |= 0x80
    return Buffer.concat([q.subarray(0, n), Buffer.alloc(4), q.subarray(n)])
  }
  const responder = (c, objeto) => c.tela.destroyed || c.muda || c.tela.write(quadro(1, Buffer.from(JSON.stringify(objeto))))

  // Faz o 'enviar' do auxiliar: texto, pausa, Enter, resposta. id repetido não escreve de novo.
  async function enviar(c, { sessionId, id, texto }) {
    if (repasse.envioMudo) return
    const feitos = ids.get(sessionId) ?? []
    ids.set(sessionId, feitos)
    if (feitos.includes(id)) return responder(c, { type: 'enviado', id })
    if (c.opencove.destroyed) return responder(c, { type: 'nao_enviado', id })
    feitos.push(id)
    if (feitos.length > 50) feitos.shift()
    c.opencove.write(doCliente({ type: 'write', sessionId, data: texto }))
    await new Promise(r => setTimeout(r, repasse.atrasoDoEnvio))
    c.opencove.write(doCliente({ type: 'write', sessionId, data: '\r' }))
    responder(c, { type: 'enviado', id })
  }

  repasse.cortar = () => repasse.conexoes.forEach(c => c.tela.destroy())
  await new Promise(pronto => servidor.listen(porta, '127.0.0.1', pronto))
  repasse.parar = () => { repasse.cortar(); servidor.closeAllConnections(); servidor.close() }
  return repasse
}
