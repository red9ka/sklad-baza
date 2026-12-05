# Sklad.Baza на Windows 11: сборка и запуск

Инструкция для того, кто впервые разворачивает проект на своём компьютере с Windows 11:
что установить, как собрать и как запустить. Отдельно — как сделать так, чтобы сервер
поднимался сам и чтобы QR-стикеры вели на правильный адрес.

Сервер здесь — обычный процесс Node.js, база — файл SQLite в каталоге `data`. Docker не нужен,
компилятор C++ и Visual Studio Build Tools тоже не нужны: единственная «нативная» часть,
`node:sqlite`, встроена в Node.js.

---

## 1. Что установить

| Программа | Зачем | Ссылка | Проверка |
|---|---|---|---|
| **Node.js 24 LTS или новее** | сервер и сборка клиента; в Node 24 есть встроенный `node:sqlite` | <https://nodejs.org/en/download> | `node -v` → `v24…` или новее |
| **Git for Windows** | получить код и обновлять его | <https://git-scm.com/download/win> | `git --version` |
| **pnpm 10+** | менеджер пакетов проекта (ставится через npm) | <https://pnpm.io/installation> | `pnpm -v` |
| Windows Terminal | удобный терминал (в Windows 11 уже есть) | <https://apps.microsoft.com/detail/9n0dx20hk701> | — |
| Visual Studio Code *(по желанию)* | редактировать код | <https://code.visualstudio.com/download> | — |

Установка одной строкой в PowerShell (обычном, не от администратора):

```powershell
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
```

`OpenJS.NodeJS.LTS` ставит актуальную LTS-версию. Проекту нужен Node **не ниже 24** — если после
установки `node -v` показывает меньше, скачайте установщик 24.x вручную со страницы
<https://nodejs.org/en/download>.

pnpm (после установки Node; `npm` идёт в комплекте):

```powershell
npm install -g pnpm
pnpm -v
```

Если PowerShell не даёт запускать `npm`, выполните один раз:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

Альтернатива — Corepack, встроенный в Node:

```powershell
corepack enable
corepack prepare pnpm@latest --activate
```

Проект проверен на pnpm 11.28.5 и Node 24.21.0. Если pnpm старый и ругается на
`allowBuilds` из `pnpm-workspace.yaml` — обновите его: `npm install -g pnpm@latest`.

---

## 2. Получить код

```powershell
git clone git@github.com:red9ka/sklad-baza.git C:\SkladBaza
cd C:\SkladBaza
```

Если SSH-ключа на компьютере нет, клонируйте по HTTPS (GitHub попросит пароль/токен):

```powershell
git clone https://github.com/red9ka/sklad-baza.git C:\SkladBaza
```

Путь `C:\SkladBaza` — пример; можно любой другой, но **без пробелов и кириллицы** в пути,
так надёжнее для сборки.

---

## 3. Установить зависимости и собрать

```powershell
cd C:\SkladBaza
pnpm install     # зависимости (включая esbuild для Vite)
pnpm build       # собрать клиент в web\dist
```

`pnpm build` пишет в `web\dist\build.json` версию, git-ревизию и время сборки — эти данные
показываются внизу админки, по ним удобно сверять «какая версия крутится».

---

## 4. Запустить

```powershell
pnpm start
```

В консоли появятся адрес и при первом запуске — учётная запись администратора:

```
Первый запуск: создана учётная запись администратора
   логин:  admin
   пароль: <случайный>
```

Пароль показывается **один раз**. Откройте <http://localhost:8008>, войдите и сразу смените
пароль — до смены остальные разделы закрыты.

Остановка — `Ctrl+C` в окне терминала. Пока окно открыто, сервер работает; для постоянной работы
см. раздел 8.

---

## 5. Доступ с других устройств и QR-стикеры

Сервер слушает `0.0.0.0:8008`, поэтому с телефона в той же сети он открывается по адресу
`http://<IP-компьютера>:8008`. IP смотрите так:

```powershell
ipconfig | findstr /C:"IPv4"
```

При первом запуске Windows спросит про доступ в сеть — разрешите **частные сети**. Если окно
пропустили, откройте порт правилом (PowerShell от администратора):

```powershell
New-NetFirewallRule -DisplayName "Sklad.Baza 8008" -Direction Inbound -LocalPort 8008 -Protocol TCP -Action Allow
```

**Адрес в QR-стикерах.** По умолчанию в `config.json` стоит `http://sklad.baza:8008`. Такой
адрес откроется только там, где имя `sklad.baza` резолвится, поэтому выберите один вариант:

1. **Поставить адрес этого компьютера** — в `config.json` (`"baseUrl": "http://192.168.1.10:8008"`)
   или прямо в интерфейсе: админка → «Настройки» → «Базовый адрес для QR». После изменения
   перепечатайте стикеры.
2. **Добавить имя `sklad.baza`** в `C:\Windows\System32\drivers\etc\hosts` (правка от
   администратора):
   ```
   127.0.0.1  sklad.baza
   ```
   На телефонах так не получится — там нужен DNS на роутере.

---

## 6. Режим разработки

Два терминала:

```powershell
# терминал 1 — API на :8008
pnpm dev:api

# терминал 2 — Vite с горячей перезагрузкой на :5173
pnpm dev:web
```

Интерфейс открывается на <http://localhost:5173>, запросы `/api` проксируются на `127.0.0.1:8008`
(см. `vite.config.ts`). После правок клиента `pnpm build` не нужен — Vite собирает на лету.
Правки сервера `dev:api` перезапускает сам.

---

## 7. Проверки

```powershell
pnpm typecheck          # типы сервера и клиента
pnpm test               # интеграционные тесты API
pnpm check:consistency  # сверка остатков в коробках и на складе с журналом
```

Тесты поднимают временный сервер и временную базу, боевые данные в `data\` не трогают.

---

## 8. Автозапуск (чтобы сервер работал без открытого терминала)

Самый простой способ без сторонних программ — Планировщик заданий.

1. Создайте `C:\SkladBaza\start-sklad.cmd`:
   ```bat
   @echo off
   cd /d C:\SkladBaza
   "C:\Program Files\nodejs\node.exe" --disable-warning=ExperimentalWarning server\index.ts
   ```
2. «Планировщик заданий» → «Создать простую задачу»:
   - имя: `Sklad.Baza`;
   - триггер: «При входе в систему» (или «При запуске компьютера»);
   - действие: «Запустить программу» → `C:\SkladBaza\start-sklad.cmd`,
     «Рабочая папка» → `C:\SkladBaza`;
   - в свойствах задачи: «Выполнять только при подключении к сети» — снять.
3. Проверка: перезайдите в систему, откройте <http://localhost:8008>.

Если нужен именно служба Windows (стартует до входа пользователя, перезапускается при падении),
используйте NSSM — <https://nssm.cc/download>: `nssm install SkladBaza`, Application —
`C:\Program Files\nodejs\node.exe`, Arguments — `--disable-warning=ExperimentalWarning server\index.ts`,
Startup directory — `C:\SkladBaza`.

---

## 9. Где данные и резервные копии

| Что | Где |
|---|---|
| База | `C:\SkladBaza\data\sklad-baza.db` (рядом `-wal` и `-shm` — это нормально) |
| Копии | `C:\SkladBaza\data\backups\`, хранение 30 дней |
| Настройки | `C:\SkladBaza\config.json` (порт, адрес для QR, расписание копий, параметры стикеров) |
| Собранный клиент | `C:\SkladBaza\web\dist\` (пересобирается командой `pnpm build`) |

Расписание копий, их создание и скачивание — админка → «Бэкапы». Копию стоит периодически
забирать на другой диск или в облако.

Восстановление: остановить сервер (`Ctrl+C`), заменить файл базы копией и удалить рядом
`sklad-baza.db-wal` и `sklad-baza.db-shm`, затем запустить снова.

Каталог `data`, `web\dist` и `node_modules` в git не попадают — переносите их отдельно.

---

## 10. Настройки через переменные окружения

`config.json` лежит в корне проекта. Чтобы не трогать общий файл, можно переопределить значения
на время сеанса (PowerShell):

```powershell
$env:SKLAD_BAZA_PORT = "8010"
$env:SKLAD_BAZA_DATA_DIR = "D:\sklad-data"
$env:SKLAD_BAZA_BASE_URL = "http://192.168.1.10:8010"
pnpm start
```

Доступные переменные: `SKLAD_BAZA_PORT`, `SKLAD_BAZA_HOST`, `SKLAD_BAZA_DATA_DIR`,
`SKLAD_BAZA_BASE_URL`, `SKLAD_BAZA_CONFIG` (путь к другому файлу конфигурации — например,
`config.local.json`; он в `.gitignore`).

Переменные действуют только в текущем окне PowerShell; после перезапуска задайте их снова
или поправьте `config.json`.

---

## 11. Как обновлять

```powershell
cd C:\SkladBaza
git pull
pnpm install     # если менялись зависимости
pnpm build       # если менялся клиент
# перезапустить сервер: Ctrl+C в его окне и снова pnpm start (или перезапустить задачу)
```

После обновления внизу админки видна строка вида `0.1.8 · c378067 · собран …` — по ней видно,
что обновились и клиент, и сервер. Если клиент и сервер показывают разные ревизии, сервер не
перезапущен: он читает `web\dist\build.json` только при старте.

---

## 12. Частые проблемы

| Симптом | Причина и что делать |
|---|---|
| `node : Имя "node" не распознано` | терминал открыт до установки Node — закройте и откройте заново; проверьте `node -v` |
| `pnpm : выполнение сценариев отключено` | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` и новый терминал |
| `ERR_PNPM_UNSUPPORTED_ENGINE` | Node старее 24 — установите 24 LTS или новее |
| `Порт 8008 уже занят` | занят другим процессом: `netstat -ano \| findstr :8008`; смените порт в `config.json` |
| Страница открывается, но пустая / «Фронтенд не собран» | не выполнен `pnpm build`, либо сервер запущен не из корня проекта |
| После `git pull` видна старая версия | не перезапущен сервер и/или не сделан `pnpm build` |
| QR-стикер ведёт на `sklad.baza` и не открывается | в `config.json` / настройках укажите адрес по IP, перепечатайте стикеры |
| С телефона не открывается | правило брандмауэра для порта 8008, сеть должна быть «частной», телефон в той же сети |
| Тесты пишут `ExperimentalWarning` | это не ошибка: так Node сообщает о статусе `node:sqlite`. В скриптах `pnpm start/test` предупреждение уже отключено |
| Установка `pnpm install` идёт очень долго | антивирус проверяет `node_modules`; добавьте папку проекта в исключения |

---

## Чем это отличается от серверной установки

В репозитории есть `deploy/install.sh` — он для Ubuntu: создаёт системного пользователя,
systemd-службу, каталог `/opt/sklad-baza`, открывает порт в `ufw`. На Windows этот скрипт не
запускается и не нужен: те же шаги выполняются вручную (`pnpm install` → `pnpm build` →
`pnpm start`), а вместо systemd — Планировщик заданий или NSSM.

Остальное идентично: та же база SQLite, те же настройки, тот же интерфейс.
