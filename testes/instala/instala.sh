#!/bin/bash
# instala.sh whole, with fake tailscale, systemctl and curl and a temporary HOME.
P=$1; . "$P/testes/instala/comum.sh"
B=$T/instala; rm -rf "$B"; mkdir -p "$B"

novo() { # fresh HOME, project copy and tailnet with only / published
  C=$B/$1; H=$C/home; export FAKE=$C/fake; mkdir -p "$H" "$FAKE" "$C/proj/web"
  cp "$P/instala.sh" "$P/celular.service" "$C/proj/"; echo 'print(1)' >"$C/proj/servidor.py"; echo pagina >"$C/proj/web/index.html"
  serve '"/": {"Proxy": "http://127.0.0.1:4788"}'
  D=$H/.local/share/celular; U=$H/.config/systemd/user/celular.service; A=$H/.config/autostart/OpenCove.desktop
}
serve() { echo "{\"TCP\":{\"443\":{\"HTTPS\":true}},\"Web\":{\"pc.exemplo.ts.net:443\":{\"Handlers\":{$1}}}${2-}}" >"$FAKE/serve.json"; }
roda() { env -i HOME="$H" FAKE="$FAKE" FALHA="${FALHA-}" PATH="$P/testes/instala/falsos:/usr/bin:/bin" bash "$C/proj/instala.sh" "$@" >"$C/saida" 2>&1; }
foto() { (cd "$H" && find . -type f -exec md5sum {} + | sort); cat "$FAKE/serve.json"; }
tem() { grep -qF -- "$1" "$FAKE/serve.json"; }
chamou() { grep -qF -- "$1" "$FAKE/chamadas"; }
limpo() { [ -z "$(find "$H" -type f)" ]; }

novo basico
checa "instala" roda
checa "diz o endereço" grep -q 'Instalado: https://pc.exemplo.ts.net/celular/' "$C/saida"
checa "lembra da porta" grep -q 'sudo ./fecha-porta.sh' "$C/saida"
checa "copiou" cmp "$D/servidor.py" "$C/proj/servidor.py"
checa "copiou web" cmp "$D/web/index.html" "$C/proj/web/index.html"
checa "unidade" cmp "$U" "$C/proj/celular.service"
checa "autostart criado" cmp "$A" /usr/share/applications/OpenCove.desktop
checa "publicou" tem '"/celular": {"Proxy": "http://127.0.0.1:4789/celular"}'
checa "/ igual" tem '"/": {"Proxy": "http://127.0.0.1:4788"}'
checa "ligou" chamou 'systemctl --user enable -q celular.service'
checa "reiniciou" chamou 'systemctl --user restart celular.service'
checa "conferiu o https" chamou 'curl https://pc.exemplo.ts.net/celular/'
foto >"$C/um"; echo velho >"$D/web/sobra.js"
checa "instala de novo" roda
foto >"$C/dois"
checa "duas vezes, mesmo resultado" cmp "$C/um" "$C/dois"
mkdir -p "$H/.local/state/celular"; echo '{}' >"$H/.local/state/celular/tamanhos.json"
checa "volta" roda volta
checa "volta tira tudo" limpo
checa "volta tira /celular" nao tem /celular
checa "volta mantém /" tem '"/": {"Proxy": "http://127.0.0.1:4788"}'
checa "volta de novo não falha" roda volta
checa "nunca usou sudo" nao chamou 'sudo '

novo autostart-meu
mkdir -p "${A%/*}"; echo "meu" >"$A"
checa "instala com autostart meu" roda
checa "não sobrescreve" grep -qx meu "$A"
checa "instala de novo" roda
checa "volta" roda volta
checa "autostart meu fica" grep -qx meu "$A"

novo autostart-editado
checa "instala" roda
echo "X-mudei=1" >>"$A"
checa "volta" roda volta
checa "autostart alterado fica" grep -q X-mudei "$A"

novo ocupado
serve '"/": {"Proxy": "http://127.0.0.1:4788"}, "/celular": {"Proxy": "http://127.0.0.1:9999"}'
checa "/celular ocupado: recusa" nao roda
checa "/celular ocupado: avisa" grep -q 'já aponta' "$C/saida"
checa "/celular ocupado: nada criado" limpo
checa "/celular ocupado: não publica" nao chamou 'serve --bg'
checa "volta" roda volta
checa "volta não tira o que é de outro" tem 9999

novo barra
serve '"/": {"Proxy": "http://127.0.0.1:4788"}, "/celular/": {"Path": "/x/"}'
checa "/celular/ ocupado: recusa" nao roda

for caso in vazio outra-raiz funil; do
  novo $caso
  case $caso in
    vazio) echo '{}' >"$FAKE/serve.json" ;;
    outra-raiz) serve '"/": {"Proxy": "http://127.0.0.1:3000"}' ;;
    funil) serve '"/": {"Proxy": "http://127.0.0.1:4788"}' ',"AllowFunnel":{"pc.exemplo.ts.net:443":true}' ;;
  esac
  checa "$caso: recusa" nao roda
  checa "$caso: nada criado" limpo
  checa "$caso: não publica" nao chamou 'serve --bg'
done

for falha in "systemctl restart" "curl 127.0.0.1" "tailscale --bg"; do
  novo "falha-${falha##* }"
  export FALHA=$falha; checa "$falha: acusa erro" nao roda; unset FALHA
  checa "$falha: diz que parou" grep -q 'Parou no meio' "$C/saida"
  checa "$falha: nada publicado" nao tem /celular
  checa "$falha: rodar de novo conserta" roda
  checa "$falha: volta limpa" roda volta
  checa "$falha: sem resto" limpo
done

novo falha-https
export FALHA="curl https"; checa "https sem resposta: acusa erro" nao roda; unset FALHA
checa "https sem resposta: volta limpa" roda volta
checa "https sem resposta: sem /celular" nao tem /celular

novo sem-servidor
rm "$C/proj/servidor.py"
checa "sem servidor.py: recusa" nao roda
checa "sem servidor.py: nada criado" limpo

novo argumento
checa "argumento errado: recusa" nao roda voltar
checa "argumento errado: nada criado" limpo

novo sem-root
env -i HOME="$H" FAKE="$FAKE" PATH="$P/testes/instala/falsos:/usr/bin:/bin" bash "$P/fecha-porta.sh" >"$C/saida" 2>&1
checa "fecha-porta sem root recusa" [ $? = 1 ]
checa "fecha-porta sem root explica" grep -q 'sudo ./fecha-porta.sh' "$C/saida"
checa "fecha-porta sem root não chama nada" [ ! -e "$FAKE/chamadas" ]
fim
