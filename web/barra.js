// Barra lateral como no OpenCove: trilho de projetos e painel do projeto com espaços e terminais.

import { corProjeto, iconeProjeto, glifo, reconciliar, texto, criar, guardar, ler } from './comum.js'

export function textoEstado({ estado, motivo, tipo }) {
  if (estado === 'working') return 'Trabalhando'
  if (estado === 'idle') return 'Parado'
  if (estado === 'waiting') {
    const porMotivo = { permission: 'Precisa de aprovação', question: 'Fez uma pergunta', plan: 'Plano para revisar' }
    return porMotivo[motivo] || 'Precisa de resposta'
  }
  return tipo === 'agente' ? 'Sem informação' : ''
}

export function tempo(desde) {
  const min = Math.floor((Date.now() - Date.parse(desde)) / 60000)
  if (!(min >= 0)) return ''
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  if (min < 1440) return `há ${Math.floor(min / 60)} h`
  return `há ${Math.floor(min / 1440)} d`
}

export const itensDoProjeto = projeto => projeto?.grupos.flatMap(g => g.itens) ?? []
export const esperando = projeto => itensDoProjeto(projeto).filter(i => i.estado === 'waiting').length

export function seloProjeto(projeto, pequeno) {
  const selo = criar('span', 'selo-projeto' + (pequeno ? ' pequeno' : ''))
  selo.dataset.cor = corProjeto(projeto.id)
  selo.append(iconeProjeto(projeto.icone))
  return selo
}

export function seloTipo(tipo) {
  const ia = tipo === 'agente'
  const selo = criar('span', 'selo ' + (ia ? 'ia' : 'shell'))
  selo.append(glifo(ia ? 'ai' : 'terminal'))
  return selo
}

export function criarBarra(elemento, { aoEscolherProjeto, aoAbrirTerminal }) {
  const trilho = criar('nav', 'trilho')
  trilho.setAttribute('aria-label', 'Projetos')
  const painel = criar('div', 'painel-projeto')
  const cabecalho = criar('header', 'painel-cabecalho')
  const nome = criar('h2')
  const resumo = criar('p')
  cabecalho.append(nome, resumo)
  const grupos = criar('div', 'grupos')
  const vazio = criar('p', 'painel-vazio')
  painel.append(cabecalho, grupos, vazio)
  elemento.classList.add('barra')
  elemento.append(trilho, painel)

  let dados = null
  let projetoMostrado = null
  let dedo = false

  // Com o dedo em cima, a lista espera: trocar linhas agora perderia o toque.
  elemento.addEventListener('pointerdown', () => (dedo = true))
  for (const fim of ['pointerup', 'pointercancel']) {
    window.addEventListener(fim, () => {
      if (!dedo) return
      dedo = false
      setTimeout(desenhar, 50)
    })
  }

  function desenhar() {
    if (!dados || dedo) return
    const { estado, projetoId, sessao } = dados
    const projetos = estado.projetos
    const projeto = projetos.find(p => p.id === projetoId)

    reconciliar(trilho, projetos, p => p.id, criarProjeto, (botao, p) => {
      botao.classList.toggle('atual', p.id === projetoId)
      botao.setAttribute('aria-current', p.id === projetoId ? 'page' : 'false')
      texto(botao.querySelector('.trilho-nome'), p.nome)
      const n = esperando(p)
      const contador = botao.querySelector('.contador')
      contador.hidden = !n
      texto(contador, n > 99 ? '99+' : String(n))
      botao.querySelector('.pontos-atividade').hidden = !itensDoProjeto(p).some(i => i.estado === 'working')
      botao.setAttribute('aria-label', [p.nome, n ? `${n} esperando` : ''].filter(Boolean).join(', '))
    })

    if (projetoMostrado !== projetoId) {
      projetoMostrado = projetoId
      grupos.replaceChildren()
      painel.scrollTop = 0
    }
    const itens = itensDoProjeto(projeto)
    texto(nome, projeto?.nome)
    const n = esperando(projeto)
    texto(resumo, [`${itens.length} ${itens.length === 1 ? 'terminal' : 'terminais'}`, n ? `${n} esperando` : ''].filter(Boolean).join(' · '))
    resumo.classList.toggle('espera', n > 0)
    vazio.hidden = itens.length > 0
    texto(vazio, projetos.length ? 'Nenhum terminal neste projeto.' : 'Nenhum projeto aberto no OpenCove.')
    cabecalho.hidden = !projeto

    reconciliar(grupos, projeto?.grupos ?? [], g => g.id ?? '', criarGrupo, (secao, g) => {
      const titulo = secao.firstElementChild
      secao.classList.toggle('espaco-grupo', g.id != null)
      if (g.cor) secao.dataset.cor = g.cor
      else delete secao.dataset.cor
      titulo.hidden = g.id == null
      texto(titulo.querySelector('.grupo-nome'), g.nome)
      texto(titulo.querySelector('.grupo-total'), String(g.itens.length))
      titulo.setAttribute('aria-expanded', String(!recolhidos().has(g.id)))
      secao.lastElementChild.hidden = g.id != null && recolhidos().has(g.id)
      reconciliar(secao.lastElementChild, g.itens, i => i.sessao, criarLinha, (linha, item) => {
        linha.classList.toggle('atual', item.sessao === sessao)
        linha.dataset.estado = item.estado ?? ''
        const selo = linha.firstElementChild
        if (selo.dataset.tipo !== item.tipo) {
          const novo = seloTipo(item.tipo)
          novo.dataset.tipo = item.tipo
          selo.replaceWith(novo)
        }
        texto(linha.querySelector('.linha-titulo'), item.titulo)
        const sub = linha.querySelector('.linha-sub')
        texto(sub, [item.subtitulo, item.estado ? tempo(item.desde) : ''].filter(Boolean).join(' · '))
        sub.hidden = !sub.textContent
        texto(linha.querySelector('.linha-estado'), textoEstado(item))
        linha.querySelector('.linha-detalhe').hidden = !textoEstado(item) && !sub.textContent
      })
    })
  }

  const recolhidos = () => new Set(ler('grupos-recolhidos') ?? [])

  function criarProjeto(projeto) {
    const botao = criar('button', 'trilho-projeto')
    botao.type = 'button'
    const selo = seloProjeto(projeto)
    const pontos = criar('span', 'pontos-atividade')
    pontos.append(criar('i'), criar('i'), criar('i'))
    selo.append(pontos, criar('span', 'contador'))
    botao.append(selo, criar('span', 'trilho-nome'))
    botao.addEventListener('click', () => aoEscolherProjeto(botao.dataset.chave))
    return botao
  }

  function criarGrupo() {
    const secao = criar('section', 'grupo')
    const titulo = criar('button', 'grupo-titulo')
    titulo.type = 'button'
    titulo.append(criar('span', 'grupo-nome'), criar('span', 'grupo-total'))
    titulo.addEventListener('click', () => {
      const conjunto = recolhidos()
      const id = secao.dataset.chave
      if (!conjunto.delete(id)) conjunto.add(id)
      guardar('grupos-recolhidos', [...conjunto])
      dedo = false
      desenhar()
    })
    secao.append(titulo, criar('div', 'linhas'))
    return secao
  }

  function criarLinha() {
    const linha = criar('button', 'linha')
    linha.type = 'button'
    const copia = criar('span', 'linha-copia')
    const detalhe = criar('span', 'linha-detalhe')
    detalhe.append(criar('span', 'linha-estado'), criar('span', 'linha-sub'))
    copia.append(criar('span', 'linha-titulo'), detalhe)
    linha.append(criar('span'), copia)
    linha.addEventListener('click', () => aoAbrirTerminal(dados.projetoId, linha.dataset.chave))
    return linha
  }

  return {
    atualizar(novo) {
      dados = novo
      desenhar()
    },
  }
}
