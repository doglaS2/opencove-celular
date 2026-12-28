#!/bin/bash
# Sobe este OpenCove de teste. Nunca usa os dados do OpenCove de verdade.
W=$(cd "$(dirname "$0")" && pwd); cd "$W/project" || exit 1
exec env -i HOME="$W/home" XDG_CONFIG_HOME="$W/xdg" XDG_DATA_HOME="$W/xdg" XDG_CACHE_HOME="$W/xdg" \
  PATH=/usr/local/bin:/usr/bin:/bin SHELL=/bin/bash LANG=C.UTF-8 OPENCOVE_USER_DATA_DIR="$W/user-data" \
  ELECTRON_RUN_AS_NODE=1 /opt/OpenCove/OpenCove /opt/OpenCove/resources/app.asar/out/main/worker.js \
  --user-data "$W/user-data" --hostname 127.0.0.1 --port "$(cat "$W/porta")" \
  --web-ui-password "$(cat "$W/password")" --approve-root "$W/project" --app-version 0.7.0
