# hlfs — локальный HTTP-файловый сервер

hlfs — компактный файловый сервер для своего хоста: браузер и загрузчик с
современными светлой и тёмной темами. Он держится на стандартной библиотеке
Python, хранит состояние в SQLite и читается целиком за вечер.

[English](README.md) · **Русский**

![Файловый браузер hlfs](docs/preview-dark.png)

## Возможности

- **Просмотр:** дерево папок, хлебные крошки, адресная строка, сетка и список,
  сортировка, поиск, скрытые файлы.
- **Скачивание:** Range-запросы позволяют перематывать медиа и продолжать
  прерванную передачу; файлы, папки и выделение можно скачать ZIP-архивом,
  который собирается на лету.
- **Предпросмотр:** изображения, видео, аудио, PDF и текст прямо в браузере.
- **Управление:** загрузка перетаскиванием или кнопкой, потоковая запись на
  диск и прогресс каждого файла; создание, переименование, копирование,
  вырезание/вставка, массовое удаление; распаковка ZIP/TAR и сжатие в ZIP.
  Пути проверяются, совпадения имён получают суффиксы, zip-slip исключён.
- **Аккаунты:** гости только читают, пользователи меняют файлы, администратор
  переключает хранилище и управляет учётными записями. Есть политика паролей,
  лимит попыток входа и сессионные cookie с HMAC-подписью.
- **Языки:** русский (основной) и английский; переключатель в шапке работает
  без перезагрузки и запоминает выбор. Новый язык — один JSON-файл в
  `static/locales/`.
- **Состояние:** SQLite в режиме WAL, старый JSON импортируется один раз при
  первом запуске.
- **Запуск:** ни одной внешней зависимости, один процесс, готовый к systemd;
  варианты с Docker и Compose; тесты бэкенда тоже на стандартной библиотеке.

## Установка

Нужен только Python **3.11+** (`pip install` не требуется). Docker необязателен,
systemd-установщик требует Linux.

| Способ | Для чего подходит | Где лежат файлы и состояние |
| --- | --- | --- |
| `docker compose up -d --build` | Большинство хостов с контейнерами | именованные тома |
| `docker compose -f docker-compose.hub.yml up -d` | Готовый образ из Docker Hub, без сборки | именованные тома |
| `docker compose -f docker-compose.bind.yml up -d --build` | Данные в каталогах хоста | `./files`, `./state` |
| `docker build` + `docker run` | Ручное управление контейнером | тома или каталоги хоста |
| `sudo ./install.sh` | Чистый Linux-сервер без Docker | `/srv/files`, `/var/lib/hlfs` |
| `python3 server.py` | Локальная проверка и разработка | выбранные вами пути |

Все варианты запускают тот же `server.py` и хранят пользователей, пароль
администратора и настройки в SQLite.

### Быстрый старт

```bash
git clone https://github.com/<owner>/hlfs.git && cd hlfs
HLFS_ROOT=./files \
HLFS_PASSWORD=secret \
HLFS_PORT=8080 \
HLFS_DB_FILE=./data/hlfs.sqlite3 \
HLFS_SECRET_FILE=./data/secret.key \
python3 server.py
```

Откройте <http://localhost:8080> и войдите как `admin` / `secret`. Каталог
`HLFS_ROOT` создаётся сам; `make run` делает то же самое. Стандартный пароль —
`admin`: смените его после первого входа (в базе он хранится хешем PBKDF2).

## Настройка

Все настройки задаются переменными окружения:

| Переменная | По умолчанию | Описание |
| --- | --- | --- |
| `HLFS_ROOT` | `/srv/files` | Каталог, доступный посетителям |
| `HLFS_HOST` | `0.0.0.0` | Адрес прослушивания |
| `HLFS_PORT` | `8080` | Порт прослушивания |
| `HLFS_USER` | `admin` | Логин администратора |
| `HLFS_PASSWORD` | `admin` | Начальный пароль, используется только при создании учётной записи |
| `HLFS_SESSION_DAYS` | `7` | Время жизни сессионной cookie, дни |
| `HLFS_MAX_UPLOAD` | `2147483648` | Предельный размер тела запроса, байты (2 ГиБ) |
| `HLFS_SITE_NAME` | `hlfs` | Имя сайта из API настроек; встроенный интерфейс его не показывает |
| `HLFS_SHOW_HIDDEN` | `0` | `1` — показывать скрытые файлы |
| `HLFS_LANGUAGE` | `ru` | Язык сообщений сервера; должен совпадать с каталогом в `static/locales/` |
| `HLFS_DB_FILE` | `HLFS_SETTINGS_FILE` с `.sqlite3` | База SQLite: пользователи, пароль администратора, настройки |
| `HLFS_SECRET_FILE` | `/var/lib/hlfs/secret.key` | Ключ подписи сессионных cookie |
| `HLFS_SETTINGS_FILE` | `/var/lib/hlfs/settings.json` | Устаревший JSON, импортируется один раз при первом запуске |

`HLFS_PASSWORD` срабатывает только при первом создании администратора: позже
побеждает значение из базы. Пароль меняют в интерфейсе или сбросом базы. Сервер
и Compose по умолчанию слушают `8080`; systemd-установщик и `hlfs.env.example` —
`80` благодаря `CAP_NET_BIND_SERVICE`.

## Языки интерфейса

В комплекте русский (основной) и английский. Кнопка в шапке переключает язык
мгновенно и сохраняет выбор в `localStorage`; впервые зашедший посетитель
получает язык браузера, если он доступен, иначе язык сервера — `HLFS_LANGUAGE`
(по умолчанию `ru`).

Каталоги `static/locales/<code>.json` подхватываются во время работы через
`GET /api/languages`. В каждом — плоский набор ключей и блок `_meta`:

```json
{
  "_meta": {"code": "de", "name": "Deutsch", "english_name": "German", "dir": "ltr"},
  "files.empty_title": "Der Ordner ist leer",
  "upload.uploaded.one": "Die Datei wurde hochgeladen",
  "upload.uploaded.other": "{count} Dateien hochgeladen"
}
```

Ключи плоские (`files.empty_title`), `{подстановки}` заполняются на месте.
Множественные числа используют суффиксы `Intl.PluralRules` (`.one`, `.few`,
`.many`, `.other`); недостающие формы берутся из `.other`, затем из английского.
Ошибки API переводятся по стабильному `code`, а текст `error` от сервера —
лишь запасной вариант для скриптов и старых клиентов.

Новый язык: скопируйте `en.json` в `<код>.json`, переведите значения, заполните
`_meta` и перезапустите сервер. Код править не нужно — язык появится в
переключателе, а `HLFS_LANGUAGE=<код>` сделает его языком серверных сообщений.
Ключи должны совпадать с `en.json`: это проверяют тесты.

## systemd (Linux)

Установщик не привязан к конкретным путям: создаёт непривилегированного
пользователя `hlfs`, пишет `/etc/hlfs/hlfs.env`, ставит ужесточённый юнит и
запускает сервис. По умолчанию: приложение в `/opt/hlfs`, конфигурация в
`/etc/hlfs`, состояние в `/var/lib/hlfs`, хранилище в `/srv/files`, порт `80`,
логин и пароль `admin` / `admin`.

```bash
git clone https://github.com/<owner>/hlfs.git && cd hlfs
sudo ./install.sh
```

Параметры: `--port`, `--storage`, `--login`, `--password`, `--user`/`--group`,
`--app-dir`/`--config-dir`/`--data-dir`, `--force` (пересоздать `hlfs.env`) и
`--no-start`. Повторный запуск сохраняет существующий `hlfs.env`, если не задан
`--force`.

```bash
systemctl status hlfs
journalctl -u hlfs -f
sudo ./uninstall.sh            # сохранить конфигурацию и данные
sudo ./uninstall.sh --purge    # удалить и конфигурацию, и данные
```

Каталог с файлами деинсталлятор не трогает. Без скрипта: скопируйте `server.py`
и `static/` в `/opt/hlfs`, `hlfs.env.example` — в `/etc/hlfs/hlfs.env`,
`hlfs.service` — в `/etc/systemd/system/`, создайте пользователя и каталоги из
юнита, затем выполните `systemctl daemon-reload && systemctl enable --now hlfs`.

## Docker

### Готовый образ

```bash
docker compose -f docker-compose.hub.yml up -d
```

Это `artyvr/hlfs:latest` на <http://localhost:8080>; данные хранятся в томах
`hlfs-files` и `hlfs-state`. Пароль, порт и другие параметры правятся прямо в
файле. Обновление образа:

```bash
docker compose -f docker-compose.hub.yml pull && docker compose -f docker-compose.hub.yml up -d
```

### Локальная сборка

```bash
cp .env.example .env          # порт и учётные данные
docker compose up -d --build
```

Состояние — в `hlfs-files` (`/data`, файлы посетителей) и `hlfs-state` (`/state`,
база, ключ подписи, старый JSON). Значения можно переопределить в `.env` или в
командной строке:

```bash
HLFS_PASSWORD='change-me' HLFS_PORT=9090 docker compose up -d --build
```

```bash
docker compose logs -f        # смотреть логи
docker compose down           # остановить, сохранить данные
docker compose down -v        # остановить и удалить тома
```

Для каталогов хоста вместо томов:

```bash
mkdir -p files state && sudo chown -R 10001:10001 files state
docker compose -f docker-compose.bind.yml up -d --build
```

Пути и владельца задают `HLFS_FILES_DIR`, `HLFS_STATE_DIR`, `HLFS_UID` и
`HLFS_GID` в `.env`; после смены ID образ пересобирают.

### Без Compose

```bash
docker build -t hlfs:local .
docker run -d --name hlfs -p 8080:8080 \
  -e HLFS_PASSWORD='change-me' \
  -v hlfs-files:/data -v hlfs-state:/state hlfs:local
```

Для каталогов хоста замените два `-v` на
`-v "$PWD/files:/data" -v "$PWD/state:/state"`; если каталоги принадлежат вашему
пользователю, соберите образ с
`--build-arg HLFS_UID="$(id -u)" --build-arg HLFS_GID="$(id -g)"`. В образе есть
`HEALTHCHECK` для `/healthz`, он работает без привилегий и корректно завершается
по `docker stop`; Compose-стеки дополнительно отключают все возможности
(`cap_drop: ALL`).

### Публикация образов

Теги вида `v*.*.*` и ручной запуск **Publish Docker image** собирают образы для
`linux/amd64` и `linux/arm64` и публикуют `<DOCKERHUB_USERNAME>/hlfs` в Docker
Hub с тегами `latest`, semver и `sha-*`. Задайте переменную репозитория
`DOCKERHUB_USERNAME` и секрет `DOCKERHUB_TOKEN`.

## Данные и резервные копии

Состояние — в SQLite (`HLFS_DB_FILE`): `app_settings` (активная папка и маркер
миграции), `users` (хеши PBKDF2-SHA256 с солью на пользователя) и
`admin_credentials` (хеш администратора). При первом запуске hlfs один раз
импортирует старый JSON (`HLFS_SETTINGS_FILE`), после чего файл можно
заархивировать.

Копируйте базу **и** ключ подписи вместе: ключ не нужен для восстановления
паролей, но без него старые сессии станут недействительными. Перед ручным
копированием остановите сервис или воспользуйтесь онлайн-копией ниже — режим
WAL держит свежие записи в `hlfs.sqlite3-wal`.

```bash
sudo install -d -m 700 /var/backups/hlfs
sudo python3 - <<'PY'
import sqlite3
src = sqlite3.connect('/var/lib/hlfs/hlfs.sqlite3')
dst = sqlite3.connect('/var/backups/hlfs/hlfs.sqlite3')
src.backup(dst)
PY
sudo cp -a /var/lib/hlfs/secret.key /var/backups/hlfs/
```

## Безопасность

- Учётные данные по умолчанию — `admin` / `admin`: смените пароль сразу.
- hlfs говорит по обычному HTTP; при доступе извне ставьте HTTPS-прокси.
- Запускайте от непривилегированного пользователя (установщик так и делает), а
  базу, ключ и env-файл держите с правами `0600`.
- В `HLFS_ROOT` указывайте только тот каталог, которым хотите поделиться.
- Об уязвимостях — в [SECURITY.md](SECURITY.md).

## HTTP API

Интерфейс — статический клиент над небольшим JSON API. Пути отсчитываются от
`HLFS_ROOT`; загруженный контент отдаётся в песочнице CSP.

| Метод | Эндпоинт | Назначение |
| --- | --- | --- |
| `GET` | `/healthz` | Проверка живости |
| `GET` | `/api/languages` | Языки интерфейса и язык по умолчанию |
| `GET` | `/api/session` | Сессия и роль |
| `GET` | `/api/list?path=` | Содержимое папки, счётчики, место на диске |
| `GET` | `/api/raw?path=`, `/api/text?path=` | Файл / текстовый предпросмотр |
| `GET` | `/api/download?path=` | Скачивание файла |
| `GET` | `/api/archive?path=` | ZIP папки или выделения |
| `POST` | `/api/login`, `/api/logout` | Управление сессией |
| `POST` | `/api/password` | Смена своего пароля |
| `POST` | `/api/upload?path=` | Загрузка файлов |
| `POST` | `/api/mkdir`, `/api/rename`, `/api/copy`, `/api/move`, `/api/delete` | Операции с файлами |
| `POST` | `/api/extract`, `/api/compress` | Операции с архивами |
| `GET`/`POST` | `/api/users` | Пользователи: список, добавление, сброс, удаление (админ) |
| `GET`/`POST` | `/api/settings` | Активная папка: чтение и смена (админ) |
| `GET` | `/api/settings/browse?path=` | Выбор папки (админ) |

Аутентификация — подписанная cookie `hlfs_session`; изменяющие запросы
сверяют заголовок `Origin`. Частота попыток входа ограничена по адресу клиента.

## Структура проекта

```
server.py                   сервер, API, авторизация, состояние SQLite
static/                     клиент на чистом HTML/CSS/JS
  index.html, app.js        разметка и логика интерфейса
  style.css, theme.js       темы и ранняя инициализация темы
  i18n.js, locales/         переводы и переключатель языка
  favicon.svg               иконка
test_hlfs.py                end-to-end тесты бэкенда
hlfs.service, contrib/      юнит systemd и шаблон установщика
install.sh, uninstall.sh    установка и удаление
Dockerfile                  образ (настраиваемые UID/GID)
docker-compose*.yml         локальная сборка, каталоги хоста, Docker Hub
.github/workflows/          CI и публикация образа
.env.example                шаблон конфигурации Compose
hlfs.env.example            шаблон конфигурации systemd
docs/                       скриншоты для README
```

## Тесты

```bash
python3 -m py_compile server.py test_hlfs.py
python3 test_hlfs.py
```

`test_hlfs.py` проверяет навигацию, авторизацию, передачи, архивы, массовые
операции, пользователей, пароли, миграцию JSON→SQLite, API языков,
совпадение ключей каталогов и атрибуты i18n в разметке. Тест поднимает собственный
сервер во временном каталоге. CI прогоняет его на Python 3.11–3.13, проверяет
shell-скрипты и делает smoke-тест образа Docker.

## Устранение неполадок

- **Сервис не стартует** — `journalctl -u hlfs -n 50`; проверьте доступ к
  `HLFS_ROOT` и каталогам `HLFS_DB_FILE` / `HLFS_SECRET_FILE`.
- **Загрузка отклонена** — хранилище должно быть доступно пользователю сервиса
  на запись.
- **Порт 80 занят** — переустановите с `--port 8080`.
- **Забыт пароль администратора** — остановите сервис, сделайте копию базы,
  удалите запись командой
  `sqlite3 /var/lib/hlfs/hlfs.sqlite3 "DELETE FROM admin_credentials;"` и
  запустите hlfs с новым `HLFS_PASSWORD`. Либо смените пароль из другой
  учётной записи администратора в интерфейсе.
- **Изменения интерфейса не видны** — статические файлы кэшируются; обновите
  страницу с очисткой кэша.

## Лицензия

MIT — см. [LICENSE](LICENSE).
