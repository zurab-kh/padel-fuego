# Padel Fuego 2.0 · World Tour

Для Windows-архива см. [START-RU.txt](START-RU.txt). [Устройство движка и тесты](ENGINE.md).

3D-падел для телефонов: 1 на 1 и 2 на 2, против ботов или онлайн по коду/ссылке комнаты.

- `server.js` — Node.js: отдаёт игру из `public/` и держит WebSocket-комнаты (`/ws`) для мультиплеера.
- `public/` — игра на Fuego Engine, локальные модули геометрии, игроки и звуки.
- `render.yaml` — развёртывание на Render.com.

## Запуск локально

```bash
npm install
npm start
```

Открыть http://localhost:3000

## Деплой на Render

1. Зайти на https://render.com через GitHub.
2. New → Blueprint → выбрать этот репозиторий → Apply.
3. Через пару минут игра будет на `https://padel-fuego.onrender.com` (или похожем адресе).

Конфигурация render.yaml запрашивает тариф starter. Проверьте стоимость перед публикацией.

## База данных (имена и турниры)

Имена игроков и турниры хранятся на сервере. Если задана переменная `DATABASE_URL` (PostgreSQL, например бесплатный
[Neon](https://neon.tech)), всё хранится там. Без неё сервер пишет файл `data/db.json`, а на бесплатном Render
диск стирается при каждом деплое: имена восстановятся с устройств игроков сами, но турниры пропадут.

1. Создай бесплатный проект на neon.tech, скопируй строку подключения (`postgresql://…?sslmode=require`).
2. Render → сервис padel-fuego → Environment → добавь `DATABASE_URL` с этой строкой → Save (сервис перезапустится).
3. Проверка: `https://<сайт>/api/status` покажет `"store":"postgres"`.

Владелец игры — имя «Зураб», его защищает ключ владельца (в коде хранится только SHA-256 ключа,
переменная `OWNER_KEY_SHA256` может его заменить). С этим ключом можно создавать турниры.

## Вход через Telegram

1. В Telegram открой @BotFather → `/newbot` → придумай имя и username бота (например `PadelFuegoBot`) → получишь токен.
2. Render → Environment → добавь `TELEGRAM_BOT_TOKEN` с этим токеном → Save.
3. Сервер сам зарегистрирует вебхук (`/api/tg/hook`) по адресу сервиса. Проверка: `https://<сайт>/api/tg` → `"enabled":true`.
