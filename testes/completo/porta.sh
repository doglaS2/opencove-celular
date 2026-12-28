#!/bin/sh
# Aceite 12: regra conferida e testada em namespace próprio (unshare), sem tocar na rede do PC.
exec unshare -rn sh -eu -c '
nft -c -f "$1" && echo "nft -c ok"
ip link set lo up
ip link add v0 type veth peer name v1
unshare -n sleep 30 & p=$!
sleep 0.3
ip link set v1 netns $p
ip addr add 10.200.77.1/24 dev v0; ip link set v0 up; ip -6 addr add fd00:77::1/64 dev v0 nodad
nsenter -t $p -n ip addr add 10.200.77.2/24 dev v1; nsenter -t $p -n ip link set v1 up; nsenter -t $p -n ip -6 addr add fd00:77::2/64 dev v1 nodad
for porta in 4788 4790; do /usr/bin/python3 -I -m http.server $porta --bind :: -d /var/empty >/dev/null 2>&1 & done
sleep 1
t() { if "$@" curl -s -o /dev/null -m 2 "$url"; then echo "$url: passa"; else echo "$url: recusa"; fi; }
for fase in antes depois; do
  [ $fase = depois ] && nft -f "$1"
  echo "== $fase"
  for url in http://127.0.0.1:4788/ "http://[::1]:4788/"; do t env; done
  for url in http://10.200.77.1:4788/ "http://[fd00:77::1]:4788/" http://10.200.77.1:4790/; do t nsenter -t $p -n; done
done
kill $(jobs -p) 2>/dev/null || true
' sh "$(dirname "$(readlink -f "$0")")/../../opencove-porta.nft"
