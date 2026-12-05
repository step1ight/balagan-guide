# Балаган безумия в Telegram

Бот [@BalaganGuidebot](https://t.me/BalaganGuidebot). В `dist` лежит готовый Mini App, в `worker` обработчик Telegram для Cloudflare, а в `tgcloud` проект для Telegram Serverless.

## Запуск пока действует очередь Serverless

1. Добавь содержимое архива в ветку `main` репозитория GitHub. В **Settings → Pages → Build and deployment** выбери **GitHub Actions**. Запусти **Actions → Publish GitHub Pages and update stats**. После публикации возьми HTTPS-адрес из результата деплоя.
2. Создай закрытую Telegram-группу «Балаган · Репорты» и добавь @BalaganGuidebot. Для супергруппы можно скопировать ссылку на сообщение вида `https://t.me/c/1234567890/42`. Идентификатор группы для этого примера — `-1001234567890`. Для репортов в отдельную тему сохрани также её идентификатор. В группе достаточно разрешения боту отправлять сообщения и фото.
3. Включи адрес `workers.dev` в аккаунте Cloudflare. В **Settings → Secrets and variables → Actions** репозитория добавь переменные `MINI_APP_URL` (HTTPS-адрес GitHub Pages) и `WEBHOOK_URL` (например, `https://balagan-guide-bot.<поддомен>.workers.dev`). В секреты GitHub Actions добавь `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` с правом редактирования Workers, обычный Telegram `BOT_TOKEN`, `REPORT_CHAT_ID` и при необходимости `REPORT_THREAD_ID`. Токены вводятся прямо в Secrets.
4. Запусти **Actions → Deploy Telegram bot to Cloudflare**. Workflow загрузит обработчик и настроит меню, команды и webhook Telegram. Открой бота, попробуй `/start`, затем отправь тестовый баг и предложение. Подтверждение приходит после доставки в закрытый чат.

GitHub Pages отдаёт статический сайт. Cloudflare отвечает за репорты и сообщения бота. GitHub Actions каждый день около 06:15 МСК обновляет DotaCounterPick и StatsDota. Если один источник упал, сайт сохраняет последнюю доступную выборку для него. Снимок из архива служит запасным вариантом.

Чтобы ответить автору репорта, владелец закрытой группы нажимает **Ответить** на сообщение бота и отправляет ответ в группе. Бот доставляет его в личный чат автора. Обычные сообщения группы не пересылаются.

При первом `/start` бот предлагает **RU** и **EN**. Он запоминает выбор для сообщений, репортов и кнопок запуска Mini App. Чтобы сменить язык, отправь `/language`. Справочник применит выбор при следующем открытии.

## Профиль через чат BotFather

- `/setdescription` — выбрать @BalaganGuidebot и отправить «Справочник по режиму The Midway of Madness в Dota 2. Смотри тиры и сборки героев, ищи рецепты реликвий, примочки и сувениры. Собирай свой билд, выбирай улучшения и планируй покупки прямо в Telegram.»
- `/setabouttext` — «Справочник по The Midway of Madness в Dota 2. Тиры героев, билды, реликвии и примочки.»
- `/setuserpic` — отправить аватарку Cogliacci. В **/mybots → @BalaganGuidebot → Edit Bot → Edit Description Picture** загрузи баннер 640 × 360 для экрана до нажатия «Старт». Тот же баннер уже встроен в ответ на `/start`.
- `/setmenubutton` — позволяет вручную поменять адрес и подпись меню. Для кнопки запуска из профиля используй **Bot Settings → Configure Mini App**.

## Переход на Telegram Serverless

1. После одобрения доступа открой **Serverless → CLI Access → Access token**. CLI-токен формата `app…` используется отдельно от обычного Bot API токена.
2. В GitHub положи CLI-токен в секрет `TGCLOUD_TOKEN`. Запусти **Deploy Mini App to Telegram**. Также можно запустить [Connect Bot.cmd](./Connect%20Bot.cmd) на ПК и ввести CLI-токен в приглашении. При локальном запуске задай в окружении `REPORT_CHAT_ID` и при необходимости `REPORT_THREAD_ID`.
3. Когда Telegram предложит перевести доставку с внешнего webhook на Serverless, выполни это для @BalaganGuidebot. Проверь `/start` и оба вида репортов в том же закрытом чате. Обнови URL запуска из профиля бота, если он включён.
4. Установи переменную GitHub Actions `STATS_HOST` в значение `telegram`. Ежедневный workflow будет обновлять снимок в Telegram. Cloudflare Worker после проверки можно отключить. Старый адрес Pages сохранится, но его статистика перестанет обновляться.

Сборки, избранное и отмеченные реликвии хранятся в браузере отдельно для каждого адреса. При переходе с GitHub Pages на адрес Telegram они не перенесутся автоматически. После переключения с Cloudflare пользователи могут выбрать язык через `/language`, чтобы обновить свою кнопку **Open**.

- [Telegram Serverless](https://core.telegram.org/bots/serverless/)
- [Публикация через GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- [Cloudflare Workers](https://developers.cloudflare.com/workers/get-started/guide/)
