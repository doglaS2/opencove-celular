#!/bin/bash
# OpenCove's Web UI port (4788) answers only on loopback, which is what tailscale serve uses. IPv4 and IPv6.
#   sudo ./fecha-porta.sh          closes it now and at every boot
#   sudo ./fecha-porta.sh volta    opens it again
set -euo pipefail; cd "$(dirname "$0")"
R=/etc/opencove-porta.nft; S=/etc/systemd/system/opencove-porta.service
erro() { echo "$*" >&2; exit 1; }

case "${1-}" in ''|volta) ;; *) echo "Uso: sudo ./fecha-porta.sh [volta]" >&2; exit 2;; esac
[ "$(id -u)" = 0 ] || erro "Precisa de administrador. Rode: sudo ./fecha-porta.sh ${1-}"

if [ "${1-}" = volta ]; then
  if [ -e "$S" ]; then systemctl disable --now opencove-porta.service; fi
  if nft list table inet opencove >/dev/null 2>&1; then nft delete table inet opencove; fi
  rm -f "$R" "$S"; systemctl daemon-reload
  echo "A porta 4788 voltou a ficar aberta para a rede."
  exit 0
fi

nft -c -f opencove-porta.nft || erro "A regra tem erro. Nada foi feito."
trap 's=$?; [ $s = 0 ] || echo "Não terminou. Confira acima; para desfazer: sudo ./fecha-porta.sh volta" >&2' EXIT
install -m644 opencove-porta.nft "$R"
install -m644 opencove-porta.service "$S"
systemctl daemon-reload
systemctl enable -q opencove-porta.service
# reload swaps the table in one step, so running this again never leaves the port open
systemctl reload-or-restart opencove-porta.service

T=$(nft list table inet opencove) || erro "A regra não foi carregada."
grep -q 'tcp dport 4788 iifname != "lo" .*drop' <<<"$T" || erro "A regra carregada não é a esperada."
systemctl is-enabled -q opencove-porta.service && systemctl is-active -q opencove-porta.service || erro "O serviço opencove-porta não está ligado."
echo "Regra carregada e serviço ligado."
curl -s -o /dev/null --max-time 5 http://127.0.0.1:4788/ || erro "http://127.0.0.1:4788/ não respondeu. O OpenCove está aberto?"
echo "Neste PC, http://127.0.0.1:4788/ responde."
IP=$(ip -4 -o route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p') || true
echo "O bloqueio só dá para conferir de outro aparelho (daqui o teste passa por dentro do PC):"
echo "na mesma rede, abra http://${IP:-<IP deste PC>}:4788/ e a página não deve carregar."
