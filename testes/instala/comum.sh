# Shared by the two test files.
N=0; F=0
checa() { local n=$1; shift; N=$((N+1)); if ! "$@" >/dev/null 2>&1; then echo "  não passou: $n"; F=1; fi; }
nao() { ! "$@"; }
fim() { echo "  $N verificações"; exit $F; }
