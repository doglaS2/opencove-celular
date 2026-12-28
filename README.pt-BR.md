# OpenCove no celular

[English](README.md)

Abre o [OpenCove](https://github.com/DeadWaveWave/opencove) do PC no celular, com o mesmo canvas infinito e a mesma barra de projetos. Um dedo arrasta, dois dedos ampliam. Tocar num terminal o ajusta à tela, com letra legível, teclas de terminal e um campo próprio para escrever. Ao sair, o terminal volta ao tamanho que tinha no PC.

<p>
<img src="imagens/canvas.png" width="240" alt="Canvas com dois terminais">
<img src="imagens/projetos.png" width="240" alt="Barra de projetos">
<img src="imagens/terminal.png" width="240" alt="Terminal ajustado ao celular, com teclas e campo de texto">
</p>

*As imagens usam dados inventados.*

Fiz porque a Web UI oficial, no meu iPhone, ficava ilegível, cortada e lenta. Não é um projeto oficial do OpenCove. Uso com o OpenCove 0.7.0, um PC com Linux e um iPhone 14 Pro Max; nada além disso foi testado.

## Como funciona

```
celular ── Tailscale (HTTPS) ── tailscale serve no PC ─┬─ /          Web UI do OpenCove   127.0.0.1:4788
                                                       └─ /celular   servidor.py          127.0.0.1:4789
```

- `web/`: a página, em HTML, CSS e JS puros, com xterm.js. O login é o do próprio OpenCove.
- `servidor.py`: programa que roda no PC. Serve a página, resume os projetos e fica no meio da conexão do terminal, para devolver o tamanho ao PC mesmo se o celular cair.
- O [Tailscale](https://tailscale.com) dá ao PC um endereço HTTPS fixo, que só os aparelhos da sua rede Tailscale alcançam. Nada fica aberto para a internet e não é preciso mexer no roteador.

## Instalar

Precisa de Linux com systemd e nftables, OpenCove, Tailscale e `python3-websockets`.

### 1. Tailscale

1. Instale o Tailscale no PC e rode `sudo tailscale up`.
2. No painel do Tailscale, em DNS, ligue **MagicDNS** e **HTTPS Certificates**.
3. Deixe o seu usuário publicar sem `sudo`: `sudo tailscale set --operator=$USER`
4. Instale o aplicativo do Tailscale no celular e entre com a mesma conta.

### 2. OpenCove

Em Settings, Connections, Browser Access: ligue a Web UI na porta **4788**, ligue **LAN Access** (o OpenCove só aceita senha com ele ligado) e crie uma senha longa e aleatória, que você não use em outro lugar.

### 3. Este projeto, no PC

```sh
tailscale serve --bg http://127.0.0.1:4788   # OpenCove em /
./instala.sh                                 # esta página em /celular
sudo ./fecha-porta.sh                        # a porta 4788 para de atender a rede local
```

O `instala.sh` mostra o seu link: `https://<seu-pc>.<sua-rede>.ts.net/celular/`. Ele também faz o OpenCove abrir quando você entra no PC.

### 4. No celular

Ligue o Tailscale, abra o link e digite a senha do OpenCove. No Safari, Compartilhar, **Adicionar à Tela de Início** faz abrir como aplicativo. O link é sempre o mesmo.

### Atualizar e desfazer

`./instala.sh` de novo atualiza. `./instala.sh volta` e `sudo ./fecha-porta.sh volta` desfazem. `tailscale serve reset` remove todos os endereços publicados com `tailscale serve`, inclusive os que você criou para outra coisa.

## Segurança

Quem entra nessa página controla os terminais do PC. Deixe só na sua rede Tailscale: não publique com `tailscale funnel` (o `instala.sh` se recusa a instalar se ele estiver ligado) e não pule o `fecha-porta.sh`.

## Limites conhecidos

- A senha vale 8 horas, limite do OpenCove. O PC precisa estar ligado, com a sua conta aberta e o OpenCove aberto.
- Enquanto um terminal está aberto no celular, ele fica estreito no PC.
- Se a conexão cair no instante do envio, pode aparecer "Não foi enviado" mesmo tendo ido. Enviar de novo sem mudar o texto é seguro.
- Abrir um terminal pela barra antes de o teclado terminar de fechar pode deixá-lo mais baixo, até girar a tela ou mudar a letra.
- Deitado e com o teclado aberto, parte das teclas só aparece arrastando a linha.
- Com dois celulares no mesmo terminal, fechar um pode exigir tocar em "Ajustar ao celular" no outro.
- Usa o protocolo interno do OpenCove, que pode mudar. Depois de atualizar o OpenCove, rode os testes.

## Testes

Os comandos estão no [README em inglês](README.md#tests). A especificação está em `SPEC.md`.

## Licença

[MIT](LICENSE). As partes de terceiros (fontes, xterm.js, ícones do OpenCove) mantêm as licenças delas, listadas em `LICENCAS.txt`.
