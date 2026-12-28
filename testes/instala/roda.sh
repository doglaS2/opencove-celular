#!/bin/bash
# All the installation tests; nothing outside a temporary folder is touched.
#   ./testes/instala/roda.sh [temporary folder]
set -u; cd "$(dirname "$0")/../.."; P=$PWD
export T=${1:-$(mktemp -d /tmp/teste-instala.XXXXXX)}; mkdir -p "$T"; F=0
passo() { local n=$1; shift; if "$@"; then echo "ok    $n"; else echo "FALHA $n"; F=1; fi; }

passo "bash -n" bash -c 'for f in instala.sh fecha-porta.sh testes/instala/*.sh testes/instala/falsos/*; do bash -n "$f" || exit 1; done'
if command -v shellcheck >/dev/null; then passo shellcheck shellcheck instala.sh fecha-porta.sh testes/instala/*.sh testes/instala/falsos/*
else echo "pula  shellcheck (não instalado)"; fi
passo "nft -c" unshare -rn nft -c -f opencove-porta.nft
passo "systemd-analyze verify (usuário)" bash -c 'o=$(systemd-analyze --user verify ./celular.service 2>&1); s=$?; grep celular <<<"$o"; [ $s = 0 ]'
passo "systemd-analyze verify (sistema)" bash -c 'o=$(systemd-analyze verify ./opencove-porta.service 2>&1); s=$?; grep opencove <<<"$o"; [ $s = 0 ]'
passo "instala.sh com comandos falsos" "$P/testes/instala/instala.sh" "$P"
passo "fecha-porta.sh e a regra em rede isolada" unshare -rnm "$P/testes/instala/porta.sh" "$P"
[ $F = 0 ] && echo "TUDO CERTO" || echo "HOUVE FALHA (arquivos em $T)"
exit $F
