# OpenCove no celular: especificação

Status: implementada (revisão 5).
Base: OpenCove 0.7.0.

## 1. Pedido
Ver o OpenCove no iPhone como no PC: barra lateral com os projetos, **canvas infinito que se arrasta e amplia com os dedos**, tocar num terminal e ele se ajustar à tela, entrar nos terminais, navegar entre eles e digitar, tudo ajustado à tela, legível e sem travar. Um link fixo, só pede a senha, funciona enquanto o PC estiver ligado com o OpenCove aberto.

## 2. Decisão
Página própria em `https://<nome no tailnet>/celular/`, na mesma origem da Web UI oficial, com o login, o `/invoke` e o protocolo `/pty` do OpenCove. A Web UI oficial continua em `/`, intocada. Não se altera `/opt/OpenCove` nem se mantém fork.

Um auxiliar no PC (`servidor.py`) serve a página, resume o estado e fica no meio da conexão do terminal, porque só o PC consegue devolver o tamanho do terminal quando o celular some (uma queda silenciosa deixa o terminal estreito e preso ao celular).

O canvas é desenhado pela página, com as janelas nas mesmas posições e tamanhos do PC. Não se usa o canvas oficial porque ele, só de abrir, pode mandar tamanho para os terminais que ninguém controla, grava estado compartilhado, pesa 7,6 MB por carga e mantém vários terminais vivos. No nosso, cada janela é uma imagem em texto da tela do terminal; só o terminal tocado fica vivo. Olhar o canvas nunca muda tamanho nem controle.

## 3. Fora da versão 1
Mover ou redimensionar janelas pelo celular (mudaria o arranjo do PC), minimapa, editar notas, conteúdo de sites, arquivos e tarefas, criar/fechar/renomear terminais, push, leitor de respostas, histórico de conversa, tema claro, teclas personalizadas, abrir a página oficial mais rápido (vai como sugestão ao projeto oficial, depois).

## 4. Contrato entre auxiliar e página
Este contrato manda nos dois lados.

### 4.1 `GET /celular/estado`
Exige `Sec-Fetch-Site: same-origin` (senão 403). Consulta o OpenCove conforme 4.5.

200:
```json
{"projetos":[{"id":"…","nome":"…","icone":"code|terminal|database|globe|package|bot|briefcase|book-open|null",
 "grupos":[{"id":"…|null","nome":"…|null","cor":"…|null",
  "itens":[{"sessao":"…","titulo":"…","subtitulo":"…|null","tipo":"agente|terminal",
            "estado":"working|waiting|idle|null","motivo":"permission|question|plan|null","desde":"ISO|null","seq":0}]}],
 "janelas":[{"id":"…","tipo":"agente|terminal|note|website|document|…","recolhida":false,"titulo":"…","sessao":"…|null","cor":"…|null","texto":"…|null",
             "x":0,"y":0,"largura":0,"altura":0}],
 "espacos":[{"id":"…","nome":"…","cor":"…|null","recolhido":false,"x":0,"y":0,"largura":0,"altura":0}]}]}
```
- Fontes: `sync.state` (projetos, ordem, ícone, espaços, nós), `session.list` (só entra sessão `running`), `agent.list` por projeto (estado).
- Ordem igual à da barra lateral: grupo da raiz primeiro, depois espaços; agentes por `sidebarSortOrder`, depois `startedAt` decrescente; terminais comuns depois dos agentes. Subespaço entra no grupo do espaço raiz; espaços fixados primeiro, na ordem de `orderRootSpaces` (`sidebarTree.ts:29-83`).
- `tipo` é `agente` quando o nó é `agent` ou a sessão consta em `agent.list`; senão `terminal`.
- `estado` nulo quando o OpenCove não informa. Nunca virar "parado".
- `subtitulo`: título da janela do terminal (`presentationSnapshot.title`) só para nomes genéricos `terminal-N`, guardado por 30 s.
- `janelas`: todos os nós do projeto, na posição de `nodes[].position` com `width` e `height`. `sessao` só quando a sessão está `running`; `texto` só em nota (`task.text`). `tipo` é `agente`, `terminal` ou o `kind` original do nó. `recolhida`/`recolhido` vêm de `collapsedNodeIds` e `collapsedSpaceIds`. `espacos`: os que têm `rect`. `seq` vem de `session.list` e muda quando há saída nova.
- Projeto sem terminal aparece com `grupos: []`.
- Nenhum outro campo sai: `sync.state` e `session.list` contêm variáveis de ambiente e prompts.

Erros: 401 `{"erro":"login"}`; 503 `{"erro":"opencove"}` quando o OpenCove não responde ou devolve algo inesperado.

### 4.2 `WS /celular/pty`
Subprotocolo `opencove-pty.v1`. A página fala o protocolo do OpenCove; o auxiliar repassa as mensagens nos dois sentidos, com estas exceções:
- Recusa com 403, antes de conectar, se o host de `Origin` não for igual a `Host`. Depois fala com o OpenCove conforme 4.5.
- Uma sessão por conexão, definida pelo primeiro `attach`; mensagem para outra sessão fecha a conexão com 4400. A página abre outra conexão ao trocar de terminal.
- Envia `{"type":"pulso"}` a cada 10 s e usa ping do WebSocket (10 s, tolerância 10 s).
- Fecha com 4401 (sem login), 4503 (OpenCove fora do ar).
- Envio de texto é uma operação só. A página manda `{"type":"enviar","id":"…","texto":"…"}`; o auxiliar escreve o texto, espera 300 ms, escreve Enter e responde `{"type":"enviado","id":"…"}`. Recebido o pedido, ele termina mesmo que o celular caia, e só depois devolve o tamanho. Guarda os últimos 50 `id` por sessão, em memória: `id` repetido não escreve nada e só responde `enviado`. Falhou antes de escrever tudo no OpenCove: `{"type":"nao_enviado","id":"…"}`. Teclas continuam em `write`.
- Não repassa `detach` da página: trata como fim da conexão, com a devolução de 4.3.
- Cuida do tamanho (4.3). A página nunca pensa em devolver tamanho.

### 4.3 Tamanho do terminal
Estado por sessão, compartilhado entre conexões: `{original, celular}`, gravado em `~/.local/state/celular/tamanhos.json` (escrita atômica). Nunca grava cookie.
`celular` é a `geometry` do último `resize_result` `accepted` de uma conexão de celular, nunca o tamanho só pedido. Uma trava assíncrona por sessão cobre gravar, devolver e apagar.
1. Antes de repassar o primeiro `resize` de uma conexão de celular, com a trava: se há devolução pendente ou em curso, cancela a que ainda não começou ou espera a que começou terminar. Obtém o tamanho atual por `session.presentationSnapshot`. Se não há registro, ou se há e o tamanho atual difere do `celular` gravado, grava o atual como `original`.
2. `geometry` não traz autor e chega antes do `resize_result` (`ptyStreamHub.resize.ts:431-449`). É eco do celular quando `(colunas, linhas)` é igual ao `celular` atual ou a algum `resize` enviado por qualquer conexão de celular da sessão e ainda sem `resize_result`. Também é eco qualquer tamanho de celular já confirmado nesta sessão que venha junto de um `resize_result` diferente de `accepted` (o servidor repete a geometria anterior). Qualquer outro tamanho é escolha do PC e passa a ser o `original`.
3. Quando a última conexão de celular da sessão termina, por qualquer motivo, com a trava: se o tamanho atual ainda é o do celular, devolve o `original` e apaga o registro depois de `resize_result` `accepted`. Se a conexão interna ainda vive: `request_control`, `resize`, esperar, `detach`. Se caiu, abre outra: `hello`, `attach` com `role: viewer`, `request_control`, `resize`, esperar, `detach`.
4. Se o PC já mudou o tamanho, não mexe e apaga o registro.
5. `resize_result` diferente de `accepted`, ou sem resposta em 3 s: relê o tamanho. Se ainda é o do celular, repete até 3 vezes e, falhando, mantém o registro. Se não é, apaga.
6. Registro que sobrou é resolvido pelas regras 3 a 5 na próxima conexão autenticada de qualquer sessão, ignorando sessões com celular ativo. Sessão inexistente apaga o registro.
7. SIGTERM devolve todos os tamanhos em até 5 s, enquanto as conexões internas ainda vivem.

### 4.4 Arquivos
`/celular` redireciona para `/celular/`. Só `GET` (limite do servidor HTTP da biblioteca), só arquivos de `web/`, sem listagem nem saída da pasta. Cabeçalhos: `Cache-Control: no-cache` com `ETag`, gzip para texto, tipos certos (`woff2`, `webmanifest`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, CSP `default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`.

### 4.5 Como o auxiliar fala com o OpenCove
Vale para toda chamada: `/invoke`, repasse do `/pty` e devolução. Conecta no endereço interno, com o `Host` natural dessa conexão (um só), `Origin` igual a `http://<endereço interno>` e o `Cookie` do celular. Sem `Origin` o OpenCove responde 401 (`requestAuth.ts:101-118`). A proteção contra origem estranha fica por conta de 4.1 e 4.2, que por isso são obrigatórias. O cliente WebSocket aceita mensagens de até 100 MiB. O cookie fica só em memória, enquanto houver conexão ou devolução.

## 5. Auxiliar (`servidor.py`)
Python do sistema (`/usr/bin/python3`, com `python3-websockets` 15, já instalado), um arquivo, escuta só em `127.0.0.1:4789`. Endereço do OpenCove e porta configuráveis por argumento, para teste. Nunca registra cabeçalho, cookie, texto digitado ou saída de terminal.

## 6. Página (`web/`)
HTML, CSS e JS sem etapa de build e sem terceiros além do xterm.js 6.0.0 já copiado. Abrir um terminal assume o controle e ajusta o tamanho, porque o pedido é tela ajustada.

### 6.1 Estrutura
- **Tela inicial:** o canvas do projeto escolhido (6.1.1), com `☰` no topo, que abre a barra lateral como gaveta: trilho de 72 px com os projetos (ícone, cor, nome, pontos de atividade, contador de "esperando") e o painel do projeto (espaços e linhas). O `☰` mostra o total esperando. Escolher outro projeto troca o canvas; tocar numa linha abre aquele terminal.
- **No terminal:** ocupa a tela toda. Cabeçalho com voltar ao canvas, `☰`, ícone do projeto, título, `‹ ›` para o anterior/seguinte do projeto e posição ("2 de 5"). Voltar devolve o canvas na posição e no zoom em que estava.
- **Largo (largura ≥ 900 e altura ≥ 600):** barra fixa ao lado. Celular deitado continua com gaveta.

#### 6.1.1 Canvas
- Um dedo arrasta, com inércia; dois dedos ampliam em torno do ponto entre eles, de 0,1 a 2; botões `+`, `−` e "Ver tudo". Sem limite de borda. Movimento abaixo de 8 px é toque.
- Primeira vez num projeto: "Ver tudo". Depois, a última posição e zoom daquele projeto, guardados só no celular.
- Janela com barra de título (ícone, título, estado), cor do rótulo e borda como no PC. Espaços como áreas com nome. Notas mostram o texto. Outras janelas mostram só tipo e título. Janela recolhida aparece só como barra de título; espaço recolhido aparece como cartão com o nome, sem as janelas de dentro.
- Terminal mostra a última tela, com cores, feita a partir de `session.presentationSnapshot` por um único xterm fora da vista, uma sessão por vez. Atualiza a cada 5 s só janelas visíveis cuja `seq` mudou. Abaixo do zoom em que a letra teria menos de 3 px, mostra em vez do texto o título grande e o estado, e não busca telas. A escolha usa as colunas reais do terminal, que `estado` não traz: antes da primeira foto, estima pela janela; quando a foto chega, decide uma vez com folga, para não alternar.
- Tocar num terminal: a janela cresce até ocupar a tela (até 200 ms; sem animação com movimento reduzido) e vira o terminal vivo ajustado (6.2). Tocar em nota abre o texto em folha de leitura. Sessão encerrada não abre.
- Arrastar e ampliar mudam só um `transform`; nenhuma busca nem montagem de janela durante o gesto.
- Identidade do OpenCove: cor do projeto pela mesma conta de `projectAccent.ts`, ícones em pixel de `pixelGlyphs.ts` (MIT; manter o aviso), cores do tema `vidro:noite`, lidas de `~/.config/opencove/plugins/installed.json` só na hora de escrever o CSS. Sem fundo animado, sem desfoque.
- Atualiza a lista a cada 5 s só com a página visível, no lugar, sem trocar elementos sob o dedo.
- Guarda projeto, terminal aberto e tamanho da letra; ao voltar, reabre o mesmo terminal.

### 6.2 Terminal
- Fonte Caskaydia servida pela página, 13 px por padrão, A− e A+ de 11 a 16. Esperar a fonte antes de `open()`. Símbolos do Claude que faltam na fonte não podem virar emoji colorido nem desalinhar.
- Renderizador DOM. Medir célula por `.xterm-screen`, sem `term._core`.
- Ao abrir, assume o controle e ajusta colunas e linhas à tela. Abrir o teclado nunca muda o tamanho: a vista desliza para manter o cursor visível. Só girar e A−/A+ mudam.
- Reconexão automática e volta do segundo plano: se o celular tinha o controle quando a conexão terminou, reassume e ajusta (o controle passa sozinho ao PC nesse intervalo e isso não conta como tomada). Se já o havia perdido antes, não reassume e mantém o aviso abaixo.
- Se quem assumiu foi outro celular (`controller.kind` `web`), o aviso diz "Em uso em outro aparelho.". Quando o controle volta sozinho a esta página, ela se ajusta de novo.
- Se o PC assume o controle, o celular não briga: mostra "Em uso no PC. Se você digitar, o celular assume." e um botão "Ajustar ao celular". Ao digitar, assume e ajusta uma vez.
- Sequência: foto da tela, `attach` com `afterSeq`, dados; `geometry` e reinício passam pela fila de escrita do xterm; `overflow` pede nova foto.
- 25 s sem mensagem com a página visível: conexão morta, reconecta. Ao esconder, fecha; ao voltar (`visibilitychange`, `pageshow`, `online`), reconecta.
- Rolagem com o dedo: histórico na tela normal; roda do mouse (SGR) quando o programa captura o mouse; PgUp/PgDn na tela alternada sem mouse. Tocar no terminal não abre nem fecha o teclado.
- "Copiar texto": folha com o texto visível e o histórico, selecionável.

### 6.3 Digitar
- `textarea` própria, 16 px, `spellcheck=false autocorrect=off autocapitalize=off autocomplete=off`. Enter do teclado quebra linha; botão "Enviar" envia.
- Enviar: troca aspas e traços curvos por retos, remove caracteres de controle, usa colagem entre marcas quando ativa (várias linhas sem ela: avisa e não envia), e manda por `enviar` (4.2). Um envio por vez e por sessão. O texto só some do campo quando chega `enviado`. Sem resposta em 5 s, com a conexão caída ou com `nao_enviado`, fica no rascunho **daquela** sessão, com "Não foi enviado. Toque em Enviar de novo." só nela. Tocar de novo sem mudar o texto usa o mesmo `id`, então nunca executa em dobro. Nunca reenvia sozinho. O que foi digitado durante a espera não se perde.
- Teclas, linha 1: `Esc` `⇧Tab` `↑` `↓` `Enter` `/` `…`. Linha 2 (abre com `…` ou quando o agente espera resposta): `1` `2` `3` `←` `→` `Tab` `⌫` `Nova linha` `PgUp` `PgDn` `Ctrl C`. Repetição só em setas e `⌫`. Segundo `Ctrl C` em 1,5 s pede confirmação, porque fecha o Claude. Alvos de 44 px; tocar numa tecla não fecha o teclado.

### 6.4 Estados
401 ou 4401 leva a `/auth/login?redirectPath=/celular/` e volta ao mesmo terminal. `session.not_found` volta à lista. Terminal encerrado fica só leitura.

### 6.5 Segurança
Quem tem o cookie controla o PC: tudo que vem do servidor entra por `textContent`; sem `innerHTML`, `eval` ou script embutido.

### 6.6 Ícone na tela inicial
Manifesto com `start_url` `/celular/`, `scope` `/`, `standalone`, mais `apple-touch-icon`. `viewport` sem `interactive-widget`.

### 6.7 Módulos
Módulos ES em `web/`: `comum.js` (chamadas, estado, login, armazenamento), `barra.js`, `canvas.js`, `terminal.js`, `digitar.js`, `app.js` (liga tudo), cada um com seu CSS quando precisar. Interface entre os módulos:
- `comum.js`: `invocar(tipo, id, dados)` devolve o `value` ou lança erro com `code` (`login`, `opencove`, `rede` ou o código do OpenCove, como `session.not_found`); `aoMudarEstado(fn)` com o JSON de 4.1, devolve função que cancela; `irParaLogin()`; `guardar(chave, valor)` e `ler(chave)`; `medirVista()` com `{topo, altura, teclado}` e `aoMudarVista(fn)`; `corProjeto(id)` (`blue|purple|green|orange`); `iconeProjeto(icone)` devolve um SVG; `fontePronta` (promessa); `TEMA_XTERM` com as cores do terminal.
- `terminal.js`: `criarTerminal(elemento, {aoSair, aoTrocar, aoAbrirBarra})` devolve `{abrir({sessao, titulo, projeto: {id, nome, icone}, posicao, total}), fechar()}`. `fechar()` encerra a conexão; `aoTrocar(-1|1)` pede o vizinho. O estado da sessão (esperando ou não) vem de `aoMudarEstado`.
- `terminal.js` importa `digitar.js` e `comum.js`; `digitar.js` importa só `comum.js`.
- `index.html` carrega `xterm.js` e `addon-unicode11.js` como scripts comuns (globais), `app.js` como módulo, e as folhas `xterm.css`, `comum.css`, `barra.css`, `canvas.css`, `terminal.css`, `digitar.css`.
- `comum.css` define: `--fundo --painel --painel-alto --linha --texto --texto-fraco --acento --esperando --trabalhando --erro --azul --roxo --verde --laranja --raio --fonte-terminal --topo-seguro --base-segura`.
- `app.js` decide o que está na tela.

## 7. Instalação
- `instala.sh`: sem senha. Copia para `~/.local/share/celular`, instala e liga `celular.service` (usuário), abre o OpenCove no login (`~/.config/autostart`, só se não existir), publica com `tailscale serve --bg --set-path=/celular http://127.0.0.1:4789/celular` e confere. Não muda a publicação de `/`. `instala.sh volta` desfaz só o que ele criou, inclusive o autostart só se foi ele que criou.
- `fecha-porta.sh`: rodado com `sudo`. Instala a tabela nftables própria `inet opencove`, que recusa a porta 4788 fora de `lo` em IPv4 e IPv6, e o serviço que a repõe no boot; confere. `fecha-porta.sh volta` desfaz. Não usa ufw nem `nftables.service`.
- Sem login automático no Linux: depois de uma queda de energia, alguém precisa entrar no PC.

## 8. Aceite
Itens 1 a 14 contra o OpenCove de teste isolado (`testes/mundo/`) e navegador sem tela em 430x932, através de `testes/frente.py`, que imita o `tailscale serve` (`/` para o OpenCove, `/celular` para o auxiliar, mesma origem, WebSocket incluído). Um segundo cliente faz o papel do PC.
1. Sem login, abrir `/celular/` leva à senha e volta para a página.
2. O canvas mostra as janelas nas posições relativas do PC; arrastar com um dedo, ampliar com dois, `+`, `−` e "Ver tudo" funcionam; toque abre o terminal certo ajustado e voltar devolve a mesma posição e zoom. A janela mostra o texto do terminal com cores e muda depois de saída nova; a nota mostra o texto dela. Olhar, arrastar e ampliar não geram nenhum `attach`, `request_control`, `resize` ou escrita. A barra mostra projetos, cores, ícones, espaços e terminais na ordem certa; sessão encerrada não aparece.
3. Abrir terminal: colunas × largura da célula cabem na tela, sem corte à direita, letra ≥ 13 px.
4. Digitar `echo "a--b"` e enviar executa exatamente isso. Cortar a conexão a 0, 100 e 250 ms do toque e tocar em Enviar de novo executa **uma** vez. Várias linhas com colagem entre marcas chegam como um bloco.
5. `‹ ›` e gaveta trocam de terminal; texto enviado nunca vai para o terminal errado.
6. Simular teclado (altura visível menor) não gera `resize`.
7. Dois `resize` seguidos (A+ duas vezes) e sair e voltar em menos de 1 s não estragam o `original`. Tamanho do PC volta em: sair, trocar de terminal, fechar a página, queda silenciosa (até 30 s), SIGTERM do auxiliar, dois celulares. Tamanho escolhido no PC durante o uso é respeitado. Esconder e mostrar a página com o PC anexado deixa o terminal de novo no tamanho do celular.
8. Saída contínua durante abrir e reconectar: sem linha perdida ou repetida.
9. Sessão expirada, OpenCove fora do ar e terminal inexistente mostram o estado certo, sem repetição infinita.
10. `/celular/estado` não contém nenhum campo além do contrato. Origem estranha é recusada em `/celular/estado` e `/celular/pty`. `..` não sai da pasta.
11. Primeira carga abaixo de 600 KB transferidos.
12. `bash -n` nos scripts, `nft -c` na regra e a regra testada em namespace isolado.

13. Cada tecla da barra chega com a sequência certa; setas repetem; segundo `Ctrl C` em 1,5 s pede confirmação; arrastar rola na tela normal, com mouse capturado e na tela alternada.
14. Com saída contínua no terminal aberto, nenhuma tarefa acima de 200 ms. Com 20 janelas no canvas, arrastar mantém 50 quadros por segundo ou mais no navegador de teste. Parada, a página não anima nada.
15. Depois de instalar, pelo endereço `https` real: `/celular/` 200, `/celular/estado` 401 sem login, `/celular/pty` faz upgrade e fecha com 4401 sem login, `/` continua respondendo como antes.

Só no iPhone real: o link publicado de ponta a ponta, teclado, Face ID, login depois de fechar o app, fluidez, retorno após bloquear a tela.
