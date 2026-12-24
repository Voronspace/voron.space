#!/bin/bash
#
# ./deploy.sh build   собрать новый образ; сайт продолжает работать на старом
# ./deploy.sh run     переключить сайт на собранный образ; если он не отвечает, вернуть прежний
#
# Код обновляется отдельно: git pull --ff-only
# Токен форм лежит в ../site-forms.env, строка SITE_FORMS_TOKEN=...

set -e
cd "$(dirname "$0")"

IMAGE_NAME="voron-black-app"
CONTAINER_NAME="voron-black-container"
PORT="5001"
ENV_FILE="../site-forms.env"
START_TIMEOUT_SECONDS=60

build_image() {
  local running_image_id
  if running_image_id=$(docker inspect -f '{{.Image}}' "$CONTAINER_NAME" 2>/dev/null); then
    docker tag "$running_image_id" "$IMAGE_NAME:prev"
    echo ">>> Текущий образ сохранён как $IMAGE_NAME:prev"
  fi
  docker build -t "$IMAGE_NAME" .
  echo ">>> Образ $IMAGE_NAME собран. Переключить сайт: ./deploy.sh run"
}

start_container() {
  docker run -d -p "127.0.0.1:$PORT:$PORT" --name "$CONTAINER_NAME" --restart always "$@"
}

remove_container() {
  docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
}

wait_until_ready() {
  local deadline=$((SECONDS + START_TIMEOUT_SECONDS))
  while (( SECONDS < deadline )); do
    if [[ "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "http://127.0.0.1:$PORT/")" == "200" ]]; then
      return 0
    fi
    sleep 1
  done
  return 1
}

run_container() {
  if ! grep -Eq '^SITE_FORMS_TOKEN=[^[:space:]]+' "$ENV_FILE" 2>/dev/null; then
    echo "!!! Нет $ENV_FILE или в нём пустой SITE_FORMS_TOKEN. Сайт не тронут." >&2
    exit 1
  fi
  if ! docker image inspect "$IMAGE_NAME" >/dev/null 2>&1; then
    echo "!!! Нет образа $IMAGE_NAME, сначала ./deploy.sh build. Сайт не тронут." >&2
    exit 1
  fi

  remove_container
  if start_container --env-file "$ENV_FILE" "$IMAGE_NAME" && wait_until_ready; then
    echo ">>> $CONTAINER_NAME запущен и отвечает 200"
    return
  fi

  echo "!!! Новый контейнер не отвечает 200. Его последние логи:" >&2
  docker logs --tail 30 "$CONTAINER_NAME" >&2 || true
  remove_container
  if docker image inspect "$IMAGE_NAME:prev" >/dev/null 2>&1; then
    start_container --env-file "$ENV_FILE" "$IMAGE_NAME:prev"
    echo "!!! Возвращён прежний образ $IMAGE_NAME:prev" >&2
  else
    echo "!!! Прежнего образа $IMAGE_NAME:prev нет, сайт остановлен" >&2
  fi
  exit 1
}

case "${1:-}" in
  build) build_image ;;
  run) run_container ;;
  *) echo "Использование: ./deploy.sh build | run" >&2; exit 1 ;;
esac
