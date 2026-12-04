#!/usr/bin/env bash
# Установка Sklad.Baza на Ubuntu 24.04. Запускать из каталога с исходниками:
#   sudo bash deploy/install.sh
# Переменные: SKLAD_BAZA_PORT (по умолчанию 8008), SKLAD_BAZA_APP_DIR,
# SKLAD_BAZA_DATA_DIR, SKLAD_BAZA_HOME (домашний каталог сервиса).
set -euo pipefail

SERVICE_USER="sklad-baza"
SERVICE_HOME="${SKLAD_BAZA_HOME:-/opt/sklad-baza}"
APP_DIR="${SKLAD_BAZA_APP_DIR:-${SERVICE_HOME}/app}"
DATA_DIR="${SKLAD_BAZA_DATA_DIR:-${SERVICE_HOME}/data}"
PORT="${SKLAD_BAZA_PORT:-8008}"
SITE_URL="http://sklad.baza:${PORT}"
# Свой кэш corepack: не зависим от прав на /root и не ломаемся на HOME.
COREPACK_DIR="${SERVICE_HOME}/.corepack"

if [ "${EUID}" -ne 0 ]; then
  echo "Запустите через sudo: sudo bash deploy/install.sh" >&2
  exit 1
fi

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if ! command -v node >/dev/null 2>&1; then
  cat >&2 <<'EOF'
Node.js не найден. Установите Node.js 24 LTS:
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt install -y nodejs
EOF
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "${NODE_MAJOR}" -lt 24 ]; then
  echo "Нужен Node.js 24 или новее, установлен $(node -v)" >&2
  exit 1
fi

# pnpm: используем существующий, иначе включаем шим corepack.
if ! command -v pnpm >/dev/null 2>&1 && command -v corepack >/dev/null 2>&1; then
  echo "Включаю corepack"
  corepack enable || true
fi
if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm не найден. Установите его: sudo npm install -g pnpm@11" >&2
  exit 1
fi

if ! id -u "${SERVICE_USER}" >/dev/null 2>&1; then
  echo "Создаю пользователя ${SERVICE_USER}"
  useradd --system --create-home --home-dir "${SERVICE_HOME}" --shell /usr/sbin/nologin "${SERVICE_USER}"
fi

# Каталоги могут быть созданы ранее под root (типичная ошибка после mkdir) —
# возвращаем владельца сервисному пользователю, иначе corepack не сможет писать в HOME.
install -d -m 0755 -o "${SERVICE_USER}" -g "${SERVICE_USER}" "${SERVICE_HOME}"
install -d -m 0755 -o "${SERVICE_USER}" -g "${SERVICE_USER}" "${COREPACK_DIR}" "${APP_DIR}" "${DATA_DIR}"

if [ ! -w "${SERVICE_HOME}" ]; then
  echo "Нет прав на запись в ${SERVICE_HOME}" >&2
  exit 1
fi

if [ "${SRC_DIR}" != "${APP_DIR}" ]; then
  echo "Копирую приложение из ${SRC_DIR} в ${APP_DIR}"
  tar -C "${SRC_DIR}" \
    --exclude='./node_modules' \
    --exclude='./data' \
    --exclude='./.pnpm-store' \
    --exclude='./web/dist' \
    --exclude='./.git' \
    -cf - . | tar -C "${APP_DIR}" -xf -
fi

chown -R "${SERVICE_USER}:${SERVICE_USER}" "${APP_DIR}" "${DATA_DIR}" "${COREPACK_DIR}"

run_as_service() {
  sudo -u "${SERVICE_USER}" env HOME="${SERVICE_HOME}" COREPACK_HOME="${COREPACK_DIR}" "$@"
}

if ! run_as_service pnpm --version >/dev/null 2>&1; then
  echo "Готовлю pnpm в ${COREPACK_DIR}"
  if ! run_as_service corepack prepare pnpm@11 --activate; then
    echo "Не удалось подготовить pnpm. Установите вручную: sudo npm install -g pnpm@11" >&2
    exit 1
  fi
fi

echo "Устанавливаю зависимости и собираю фронтенд"
# Ревизия для строки версии в админке: берём из git-клона, потому что APP_DIR копируется без .git.
# safe.directory — чтобы git не отказал, когда установку запускают через sudo под другим владельцем.
BUILD_REVISION="$(git -c safe.directory="${SRC_DIR}" -C "${SRC_DIR}" rev-parse --short HEAD 2>/dev/null || true)"
if [ -n "${BUILD_REVISION}" ]; then
  echo "Ревизия сборки: ${BUILD_REVISION}"
  run_as_service env SKLAD_BAZA_BUILD_REVISION="${BUILD_REVISION}" \
    bash -c "cd '${APP_DIR}' && pnpm install --frozen-lockfile && pnpm build"
else
  echo "Ревизия сборки неизвестна (нет git в ${SRC_DIR})"
  run_as_service bash -c "cd '${APP_DIR}' && pnpm install --frozen-lockfile && pnpm build"
fi

echo "Устанавливаю systemd-сервис"
install -m 0644 "${APP_DIR}/deploy/sklad-baza.service" /etc/systemd/system/sklad-baza.service
mkdir -p /etc/systemd/system/sklad-baza.service.d
printf '[Service]\nEnvironment=SKLAD_BAZA_PORT=%s\n' "${PORT}" \
  > /etc/systemd/system/sklad-baza.service.d/port.conf
systemctl daemon-reload
systemctl enable sklad-baza
# enable --now не перезапускает уже работающую службу, а обновление файлов и web/dist
# без перезапуска даёт рассинхрон: новый интерфейс обращается к старому API.
systemctl restart sklad-baza

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  echo "Открываю порт ${PORT} в ufw"
  ufw allow "${PORT}/tcp" >/dev/null
fi

IP_ADDRESS="$(hostname -I 2>/dev/null | awk '{print $1}')"
echo
echo "Готово. Сервис: systemctl status sklad-baza"
echo "Адрес:  ${SITE_URL}"
echo "Если имя sklad.baza ещё не резолвится, добавьте DNS-запись или hosts:"
echo "  ${IP_ADDRESS:-<IP-сервера>}  sklad.baza"
echo
echo "Пароль администратора (показывается один раз):"
echo "  journalctl -u sklad-baza --no-pager | grep -A3 'Первый запуск'"
echo
echo "Не забудьте: статический IP и резервная копия каталога ${DATA_DIR}."
