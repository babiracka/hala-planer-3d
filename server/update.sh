#!/bin/bash
# Brings the server on the VPS up to date with main. Run every minute by hala-update.timer.
# Restarts only if the built server differs from the running one, so that other pushes do not interrupt a game.
set -euo pipefail

# In a function: bash has read all of it before git replaces this file
main() {
  cd "$(dirname "$(readlink -f "$0")")"
  exec 9> /run/lock/hala-update.lock
  flock 9

  # .commit is written at the end, so an update that failed is tried again
  local newest
  newest=$(git ls-remote origin refs/heads/main | cut -f1)
  [[ -n "$newest" ]] || { echo "GitHub nie odpowiada"; exit 1; }
  [[ "$newest" != "$(cat .commit 2> /dev/null)" ]] || return 0

  git fetch -q --depth 1 origin main
  git reset -q --hard origin/main
  echo "main: $(git log -1 --format='%h %s')"

  docker compose build -q rooms
  local built
  built=$({
    docker run --rm --entrypoint cat hala-pokoje-rooms dist/index.js dist/passwd.js
    cat Dockerfile docker-compose.yml Caddyfile package-lock.json .env
  } | sha256sum)

  if [[ "$built" == "$(cat .deployed 2> /dev/null)" ]] && healthy; then
    echo "Serwer bez zmian, nie restartuję"
  else
    docker compose up -d --force-recreate 2>&1
    for _ in {1..30}; do healthy && break; sleep 1; done
    healthy || { echo "Serwer nie wstał"; docker compose logs --tail 30 rooms; exit 1; }
    echo "$built" > .deployed
    echo "Serwer zaktualizowany"
  fi
  git rev-parse HEAD > .commit
  docker image prune -f > /dev/null
  docker builder prune -f --filter until=168h > /dev/null
}

healthy() {
  docker compose exec -T rooms wget -qO- http://127.0.0.1:8787/health 2> /dev/null | grep -q '"ok":true'
}

main
exit
