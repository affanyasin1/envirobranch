#!/bin/zsh
set -e
cd "${0:A:h}"
if ! command -v node >/dev/null 2>&1; then
  print 'Install Node.js 20 or later, then open a new terminal and retry.'
  exit 1
fi
if [[ ! -f node_modules/vite/bin/vite.js ]]; then command npm ci; fi
exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort
