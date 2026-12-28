#!/bin/bash
# Runs inside `unshare -rnm`: the real fecha-porta.sh, real nft and curl, a throwaway /etc,
# and a second network namespace playing another device. Only systemctl is fake.
P=$1; . "$P/testes/instala/comum.sh"
B=$T/porta; rm -rf "$B"; mkdir -p "$B/fake"; export FAKE=$B/fake
# the real /etc stays untouched: inside this mount namespace it is an empty folder in memory
cp /etc/ld.so.cache "$B/"; mount -t tmpfs tmpfs /etc || { echo "  não montei o /etc descartável"; exit 1; }
cp "$B/ld.so.cache" /etc/; mkdir -p /etc/systemd/system
export PATH="$B/bin:$PATH"; mkdir -p "$B/bin"; cp "$P/testes/instala/falsos/systemctl" "$B/bin/"

ip link set lo up
unshare -n sleep 60 & FORA=$!; trap 'kill $FORA ${SRV-} 2>/dev/null' EXIT; sleep .3
ip link add v0 type veth peer name v1 netns $FORA
ip addr add 10.200.77.1/24 dev v0; ip addr add fd00:77::1/64 dev v0 nodad; ip link set v0 up
dentro() { nsenter -t $FORA -n "$@"; }
dentro ip addr add 10.200.77.2/24 dev v1; dentro ip addr add fd00:77::2/64 dev v1 nodad; dentro ip link set v1 up
servidor() { /usr/bin/python3 -I -c '
import socket, threading
def ouve(fam, end):
    s = socket.socket(fam); s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    if fam == socket.AF_INET6: s.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
    s.bind((end, 4788)); s.listen()
    while True:
        c, _ = s.accept(); c.recv(999); c.sendall(b"HTTP/1.1 401 x\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"); c.close()
threading.Thread(target=ouve, args=(socket.AF_INET6, "::"), daemon=True).start()
ouve(socket.AF_INET, "0.0.0.0")' & SRV=$!; sleep .5; }
pede() { curl -s -g -o /dev/null --max-time 1 "$1"; }
aqui4() { pede http://127.0.0.1:4788/; }; aqui6() { pede 'http://[::1]:4788/'; }
fora4() { dentro curl -s -o /dev/null --max-time 1 http://10.200.77.1:4788/; }
fora6() { dentro curl -s -g -o /dev/null --max-time 1 'http://[fd00:77::1]:4788/'; }
regras() { nft list ruleset | grep -c 'dport 4788'; }
fecha() { bash "$P/fecha-porta.sh" "$@" >"$B/saida" 2>&1 || { sed "s/^/    /" "$B/saida" >&2; return 1; }; }

servidor
for i in aqui4 aqui6 fora4 fora6; do checa "antes: $i responde" $i; done
checa "fecha" fecha
checa "diz que carregou" grep -q 'Regra carregada' "$B/saida"
checa "ensina a conferir de fora" grep -q 'outro aparelho' "$B/saida"
checa "arquivos instalados" cmp /etc/opencove-porta.nft "$P/opencove-porta.nft"
checa "PC IPv4 continua" aqui4
checa "PC IPv6 continua" aqui6
checa "fora IPv4 bloqueado" nao fora4
checa "fora IPv6 bloqueado" nao fora6
checa "fecha de novo" fecha
checa "uma regra só" [ "$(regras)" = 1 ]
checa "carregar o arquivo duas vezes" bash -c 'nft -f /etc/opencove-porta.nft && nft -f /etc/opencove-porta.nft'
checa "ainda uma regra só" [ "$(regras)" = 1 ]
checa "volta" fecha volta
checa "fora IPv4 aberto" fora4
checa "fora IPv6 aberto" fora6
checa "arquivos removidos" [ ! -e /etc/opencove-porta.nft -a ! -e /etc/systemd/system/opencove-porta.service ]
checa "volta de novo não falha" fecha volta

export FALHA="systemctl reload-or-restart"
checa "falha no meio: acusa" nao fecha
checa "falha no meio: explica" grep -q 'fecha-porta.sh volta' "$B/saida"
unset FALHA
checa "falha no meio: volta limpa" fecha volta
kill $SRV; wait $SRV 2>/dev/null
checa "OpenCove fechado: não diz que responde" nao fecha
checa "OpenCove fechado: avisa" grep -q 'não respondeu' "$B/saida"
fim
