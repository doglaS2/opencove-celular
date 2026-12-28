// Auxiliar e OpenCove de mentira, na mesma origem, com dados que o teste pode mudar.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const WEB = path.resolve(AQUI, '../../web')
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' }

const E = '\x1b['
export function telaClaude(marca = 'pronto', cols = 80) {
  const risco = '─'.repeat(cols - 2)
  return [
    `${E}38;2;122;162;247m╭${risco}╮${E}0m`,
    `${E}38;2;122;162;247m│${E}0m ${E}1m✻ Bem-vindo ao Claude Code${E}0m${' '.repeat(cols - 29)}${E}38;2;122;162;247m│${E}0m`,
    `${E}38;2;122;162;247m╰${risco}╯${E}0m`,
    '',
    `${E}32m⏺${E}0m ${E}1mBash${E}0m(npm test -- --watch=false)`,
    `  ⎿  ${E}32m✔ 128 testes passaram${E}0m ${E}2m(4,2 s)${E}0m`,
    `  ⎿  ${E}31m✘ 1 falhou${E}0m em ${E}33msrc/canvas/gestos.ts:42${E}0m`,
    '',
    `${E}35m✽${E}0m Ajustando o toque com dois dedos… ${E}2m(esc para interromper)${E}0m`,
    '',
    `${E}48;5;236m ${marca} ${E}0m ${E}36m❯${E}0m ⏵⏵ ☐ ☒ ⚠ ★ ↯ ⌘ ⇧ ↵ ※ ✳ ✶ ✢ ⏸`,
  ].join('\r\n')
}
export const telaShell = (marca = '') => [
  `${E}32mana@pc${E}0m:${E}34m~/projetos/loja${E}0m$ git status`,
  'No ramo main', `Mudanças não preparadas:`, `\t${E}31mmodificado:   web/canvas.js${E}0m`,
  `\t${E}31mmodificado:   web/barra.css${E}0m`, '', `${E}32mana@pc${E}0m:${E}34m~/projetos/loja${E}0m$ ${marca}`,
].join('\r\n')

const janela = (id, tipo, titulo, x, y, largura, altura, extra = {}) =>
  ({ id, tipo, titulo, x, y, largura, altura, recolhida: false, sessao: null, cor: null, texto: null, ...extra })
const item = (sessao, titulo, tipo, estado = null, extra = {}) =>
  ({ sessao, titulo, subtitulo: null, tipo, estado, motivo: null, desde: estado ? new Date(Date.now() - 5 * 60000).toISOString() : null, seq: 1, ...extra })

export function dadosDeTeste() {
  const telas = {
    s1: telaClaude('um'), s2: telaClaude('dois'), s3: telaShell('npm run dev'), s4: telaShell(), s5: telaClaude('cinco'),
  }
  const loja = {
    id: 'projeto-loja', nome: 'Loja', icone: 'package',
    grupos: [
      { id: null, nome: null, cor: null, itens: [
        item('s1', 'Revisar o checkout', 'agente', 'working'),
        item('s3', 'terminal-1', 'terminal', null, { subtitulo: 'npm run dev' }),
      ] },
      { id: 'e1', nome: 'Pagamentos', cor: 'green', itens: [
        item('s2', 'Pix sem confirmação', 'agente', 'waiting', { motivo: 'permission' }),
        item('s4', 'terminal-2', 'terminal'),
        item('s5', 'Estorno duplicado', 'agente', 'idle'),
      ] },
    ],
    janelas: [
      janela('n1', 'agente', 'Revisar o checkout', 0, 0, 760, 420, { sessao: 's1' }),
      janela('n2', 'agente', 'Pix sem confirmação', 840, 60, 760, 420, { sessao: 's2', cor: 'red' }),
      janela('n3', 'terminal', 'terminal-1', 0, 500, 640, 360, { sessao: 's3', cor: 'blue' }),
      janela('n4', 'note', 'Anotações da entrega', 700, 540, 360, 320, { texto: 'Falta conferir:\n- frete grátis acima de R$ 200\n- cupom PRIMEIRA10\n<b>não é HTML</b>' }),
      janela('n5', 'website', 'Documentação do Pix', 1120, 540, 480, 320),
      janela('n6', 'terminal', 'terminal encerrado', 1680, 60, 500, 300),
      janela('n7', 'agente', 'Estorno duplicado', 1680, 420, 500, 300, { sessao: 's5', recolhida: true }),
      janela('n8', 'terminal', 'terminal-2', 40, 1000, 560, 320, { sessao: 's4' }),
      janela('n9', 'note', 'escondida no espaço recolhido', 1000, 1040, 300, 200, { texto: 'x' }),
    ],
    espacos: [
      { id: 'e1', nome: 'Pagamentos', cor: 'green', recolhido: false, x: 820, y: 30, largura: 800, altura: 470 },
      { id: 'e2', nome: 'Ideias guardadas', cor: 'purple', recolhido: true, x: 960, y: 1000, largura: 440, altura: 280 },
    ],
  }
  const vinte = {
    id: 'projeto-vinte', nome: 'Painel com nome comprido', icone: 'globe',
    grupos: [{ id: null, nome: null, cor: null, itens: [] }],
    janelas: [], espacos: [],
  }
  for (let i = 0; i < 20; i++) {
    const s = 'v' + i
    telas[s] = i % 2 ? telaShell('tarefa ' + i) : telaClaude('janela ' + i)
    vinte.grupos[0].itens.push(item(s, 'Janela ' + (i + 1), i % 2 ? 'terminal' : 'agente', i % 2 ? null : 'idle'))
    vinte.janelas.push(janela('j' + i, i % 2 ? 'terminal' : 'agente', 'Janela ' + (i + 1), (i % 5) * 620, Math.floor(i / 5) * 420, 580, 380, { sessao: s }))
  }
  const vazio = { id: 'projeto-vazio', nome: 'Vazio', icone: null, grupos: [], janelas: [], espacos: [] }
  return { estado: { projetos: [loja, vinte, vazio] }, telas }
}

export async function servidorFalso(porta) {
  const s = { ...dadosDeTeste(), senha: 'senha-de-teste', falha: null, chamadas: [], upgrades: 0, pedidos: [],
    tamanhos: {}, demora: 0, emVoo: 0, maxEmVoo: 0, estados: [] }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const logado = /(^|; )sessao=ok/.test(req.headers.cookie ?? '')
    s.pedidos.push(req.method + ' ' + url.pathname)
    const responder = (status, corpo, cabecalhos = {}) => {
      res.writeHead(status, { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', ...cabecalhos })
      res.end(corpo)
    }
    const json = (status, valor) => responder(status, JSON.stringify(valor), { 'content-type': 'application/json' })
    let corpo = ''
    for await (const parte of req) corpo += parte

    if (url.pathname === '/auth/login') {
      if (req.method === 'POST') {
        const dados = new URLSearchParams(corpo)
        if (dados.get('password') !== s.senha) return responder(401, 'senha errada')
        return responder(302, '', { location: dados.get('redirectPath') || '/', 'set-cookie': 'sessao=ok; Path=/; HttpOnly; SameSite=Strict' })
      }
      const destino = (url.searchParams.get('redirectPath') || '/').replace(/[^\w/?=-]/g, '')
      return responder(200, `<!doctype html><meta charset="utf-8"><title>Entrar</title><form method="post"><input type="password" name="password"><input type="hidden" name="redirectPath" value="${destino}"><button>Entrar</button></form>`, { 'content-type': TIPOS['.html'] })
    }
    if (url.pathname === '/celular/estado') {
      if (s.falha === 'rede') return req.socket.destroy()
      if (!logado || s.falha === 'login') return json(401, { erro: 'login' })
      if (s.falha === 'opencove') return json(503, { erro: 'opencove' })
      s.estados.push(Date.now())
      return json(200, s.estado)
    }
    if (url.pathname === '/invoke') {
      if (!logado) return json(401, {})
      const { id, payload } = JSON.parse(corpo)
      s.chamadas.push({ id, sessao: payload?.sessionId, t: Date.now() })
      const tela = s.telas[payload?.sessionId]
      if (id !== 'session.presentationSnapshot' || tela == null) return json(200, { ok: false, error: { code: 'session.not_found' } })
      s.maxEmVoo = Math.max(s.maxEmVoo, ++s.emVoo)
      if (s.demora) await new Promise(r => setTimeout(r, s.demora))
      s.emVoo--
      const [cols, rows] = s.tamanhos[payload.sessionId] ?? [80, 24]
      return json(200, { ok: true, value: { sessionId: payload.sessionId, appliedSeq: 1, cols, rows, serializedScreen: tela } })
    }
    if (url.pathname === '/celular') return responder(302, '', { location: '/celular/' })
    if (!url.pathname.startsWith('/celular/')) return responder(404, 'não achado')
    const nome = url.pathname.slice('/celular/'.length) || 'index.html'
    let arquivo = path.join(WEB, path.basename(nome))
    if (nome === 'terminal.js') arquivo = path.join(AQUI, 'falso-terminal.js')
    const falta = !fs.existsSync(arquivo)
    if (falta && !/^(terminal|digitar)\.css$/.test(nome)) return responder(404, 'não achado')
    const tipo = TIPOS[path.extname(nome)] ?? 'application/octet-stream'
    const bruto = falta ? Buffer.from('') : fs.readFileSync(arquivo)
    const comprimir = /text|javascript|json|manifest/.test(tipo)
    responder(200, comprimir ? zlib.gzipSync(bruto) : bruto, { 'content-type': tipo, ...(comprimir ? { 'content-encoding': 'gzip' } : {}) })
  })
  server.on('upgrade', (req, socket) => {
    s.upgrades += 1
    socket.destroy()
  })
  await new Promise(r => server.listen(porta, '127.0.0.1', r))
  s.url = 'http://127.0.0.1:' + server.address().port
  s.fechar = () => new Promise(r => (server.closeAllConnections(), server.close(r)))
  return s
}
