#!/bin/bash
# Cria (ou completa) um OpenCove de teste isolado: HOME, dados, porta e senha próprios.
#   testes/mundo/cria.sh NOME PORTA     fica em ~/.cache/opencove-celular/mundo-NOME
set -euo pipefail; cd "$(dirname "$0")"
W=${XDG_CACHE_HOME:-$HOME/.cache}/opencove-celular/mundo-$1
mkdir -p "$W"/{home,project,user-data,xdg}
cp lib.mjs start.sh "$W/"; echo "$2" > "$W/porta"
[ -s "$W/password" ] || (umask 077; head -c 18 /dev/urandom | base64 | tr -d '/+\n' > "$W/password")
echo "$W"
