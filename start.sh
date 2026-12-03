#!/bin/bash
# dsh-crawler launcher: sets PATH + DeepSeek env, then runs one of the entrypoints.
# usage:
#   ./start.sh                 # start TUI (default)
#   ./start.sh tui
#   ./start.sh agent "question" [--mock]
#   ./start.sh search "keywords"
#   ./start.sh fetch https://example.com
#   ./start.sh test
set -e
cd "$(dirname "$0")"
export PATH="$HOME/node/bin:$PATH"
if [ -f .env ]; then
  set -a
  . ./.env
  set +a
fi

cmd="${1:-tui}"
shift || true

case "$cmd" in
  tui)
    exec node src/tui/tui.ts
    ;;
  agent)
    exec node src/index.ts "$@"
    ;;
  search)
    exec node src/cli/search.ts "$@"
    ;;
  fetch)
    exec node src/cli/fetch.ts "$@"
    ;;
  test)
    exec node --test 'test/*.test.ts'
    ;;
  *)
    echo 'usage: ./start.sh [tui|agent "question"|search "keywords"|fetch URL|test]'
    exit 2
    ;;
esac
