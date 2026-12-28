#!/bin/bash
# Phone page for OpenCove at https://<this PC on the tailnet>/celular/. No password, no sudo.
#   ./instala.sh          installs or updates, starts the service and publishes
#   ./instala.sh volta    removes what this script created (the port rule is fecha-porta.sh)
set -euo pipefail; cd "$(dirname "$0")"
D=~/.local/share/celular; U=~/.config/systemd/user/celular.service; E=~/.local/state/celular
A=~/.config/autostart/OpenCove.desktop; NOSSO=$D/autostart-criado; APP=/usr/share/applications/OpenCove.desktop
RAIZ='{"Proxy": "http://127.0.0.1:4788"}'; DESTINO=http://127.0.0.1:4789/celular; CEL="{\"Proxy\": \"$DESTINO\"}"
erro() { echo "$*" >&2; exit 1; }

# Sets NOME (tailnet name), TEM_RAIZ and TEM_CEL (the handlers of / and /celular on port 443) and FUNIL.
publicacao() {
  local s
  s=$(tailscale serve status --json | /usr/bin/python3 -I -c '
import json, sys
c = json.loads(sys.stdin.read() or "{}") or {}
nome = raiz = cel = funil = ""
for hp, w in (c.get("Web") or {}).items():
    if hp.endswith(":443"):
        nome = hp[:-4]
        h = w.get("Handlers") or {}
        raiz = json.dumps(h["/"], sort_keys=True) if "/" in h else ""
        cel = " ".join(json.dumps(h[k], sort_keys=True) for k in ("/celular", "/celular/") if k in h)
        funil = "sim" if (c.get("AllowFunnel") or {}).get(hp) else ""
print(nome, raiz, cel, funil, sep="\n")
') || erro "Não consegui ler a publicação do Tailscale. Nada mais foi feito."
  { read -r NOME; read -r TEM_RAIZ; read -r TEM_CEL; read -r FUNIL; } <<<"$s" || true
}

case "${1-}" in ''|volta) ;; *) echo "Uso: ./instala.sh [volta]" >&2; exit 2;; esac
[ "$(id -u)" != 0 ] || erro "Rode sem sudo: ./instala.sh ${1-}"

if [ "${1-}" = volta ]; then
  publicacao
  if [ "$TEM_CEL" = "$CEL" ]; then tailscale serve --https=443 --set-path=/celular off >/dev/null
  elif [ -n "$TEM_CEL" ]; then echo "/celular aponta para outro lugar; não mexi nele."; fi
  if [ -e "$U" ]; then systemctl --user disable --now celular.service; rm -f "$U"; systemctl --user daemon-reload; fi
  if [ -f "$NOSSO" ] && [ -f "$A" ]; then
    if cmp -s "$NOSSO" "$A"; then rm -f "$A"; else echo "O início automático do OpenCove foi alterado; deixei como está."; fi
  fi
  rm -rf "$D" "$E"
  echo "Removido. Se a porta foi fechada, ela continua assim (sudo ./fecha-porta.sh volta)."
  exit 0
fi

# everything that can be refused is refused before the first change
for f in servidor.py web/index.html celular.service; do [ -f "$f" ] || erro "Falta o arquivo $f."; done
/usr/bin/python3 -I -c 'import websockets' 2>/dev/null || erro "Falta o pacote python3-websockets."
[ -e "$A" ] || [ -f "$APP" ] || erro "Não achei $APP. O OpenCove está instalado?"
publicacao
[ "$TEM_RAIZ" = "$RAIZ" ] || erro "A publicação de / não é a esperada (http://127.0.0.1:4788). Nada foi feito."
[ -z "$TEM_CEL" ] || [ "$TEM_CEL" = "$CEL" ] || erro "/celular já aponta para outro lugar: $TEM_CEL. Nada foi feito."
[ -z "$FUNIL" ] || erro "A porta 443 está aberta para a internet (funnel). Nada foi feito."

trap 's=$?; [ $s = 0 ] || echo "Parou no meio. Rode de novo ou desfaça com ./instala.sh volta." >&2' EXIT
mkdir -p "$D" "${U%/*}" "${A%/*}"
rm -rf "$D/web.novo"; cp -r web "$D/web.novo"; rm -rf "$D/web"; mv "$D/web.novo" "$D/web"
install -m755 servidor.py "$D/servidor.py.novo"; mv "$D/servidor.py.novo" "$D/servidor.py"
install -m644 celular.service "$U"
# the copy in $NOSSO is how volta knows the autostart is ours and untouched
if [ ! -e "$A" ] && [ ! -L "$A" ]; then install -m644 "$APP" "$NOSSO"; install -m644 "$NOSSO" "$A"; fi
systemctl --user daemon-reload
systemctl --user enable -q celular.service
systemctl --user restart celular.service
curl -fsS -o /dev/null --max-time 5 --retry 10 --retry-delay 1 --retry-connrefused "$DESTINO/" && systemctl --user is-active -q celular.service ||
  erro "O serviço não respondeu. Veja: journalctl --user -u celular"

tailscale serve --bg --set-path=/celular "$DESTINO" >/dev/null
publicacao
[ "$TEM_RAIZ" = "$RAIZ" ] && [ "$TEM_CEL" = "$CEL" ] || erro "A publicação não ficou como esperado. Veja: tailscale serve status"
curl -fsS -o /dev/null --max-time 30 --retry 3 "https://$NOME/celular/" || erro "Publiquei, mas https://$NOME/celular/ não respondeu."
echo "Instalado: https://$NOME/celular/"
systemctl is-enabled -q opencove-porta.service 2>/dev/null || echo "Falta fechar a porta para a rede: sudo ./fecha-porta.sh"
