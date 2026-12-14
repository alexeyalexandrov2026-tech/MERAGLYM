Объединённый каталог из всех трёх подборок — 71 инструмент, движок и база данных (глобальный OSINT + СНГ/РФ утилиты + открытые реестры и базы) без дублей, разложенный по 9 разделам с описанием, инструкцией и командой PowerShell.
1. Графы расследований, комбайны и движки своих баз
 * Flowsint — https://github.com/flowsint/flowsint
   * Описание: Open-source платформа для графовых расследований — связывает домены, IP, людей и сущности с автоматическим обогащением данных.
   * Инструкция: Склонируй репо, подними контейнеры через Docker Compose и открой веб-интерфейс.
   * PowerShell: git clone [https://github.com/flowsint/flowsint.git](https://github.com/flowsint/flowsint.git); cd flowsint; docker compose up -d
 * SpiderFoot — https://github.com/smicallef/spiderfoot
   * Описание: Автоматический OSINT-комбайн с веб-панелью и 200+ модулями: по IP, домену, email, телефону, нику или криптокошельку собирает поддомены, утечки, WHOIS и рисует графы.
   * Инструкция: Запусти команду ниже и открой [http://127.0.0.1:5001](http://127.0.0.1:5001).
   * PowerShell: git clone [https://github.com/smicallef/spiderfoot.git](https://github.com/smicallef/spiderfoot.git); cd spiderfoot; pip install -r requirements.txt; python sf.py -l 127.0.0.1:5001
 * InfoScape — https://github.com/ivocreates/InfoScape
   * Описание: Десктопный OSINT-комбайн с тёмным интерфейсом, интерактивными графами связей на D3.js, таймлайном, картой геолокации и локальной зашифрованной базой.
   * Инструкция: Склонируй проект (нужны Node.js 18+ и Python 3.10+) и установи пакеты.
   * PowerShell: git clone [https://github.com/ivocreates/InfoScape.git](https://github.com/ivocreates/InfoScape.git); cd InfoScape; npm install
 * OpenAleph (наследник OCCRP Aleph) — https://github.com/openaleph/openaleph
   * Описание: Промышленная open-source платформа для создания своей поисковой базы: индексирует миллионы PDF, Word, Excel, CSV, SQL и связывает людей, компании и адреса в граф (FollowTheMoney).
   * Инструкция: Склонируй проект, настрой .env и подними стек (Postgres + Elasticsearch + Redis) через Docker Compose.
   * PowerShell: git clone [https://github.com/openaleph/openaleph.git](https://github.com/openaleph/openaleph.git); cd openaleph; docker compose -f docker-compose.example.yml up -d
 * FollowTheMoney (followthemoney) — https://github.com/opensanctions/followthemoney
   * Описание: Стандартная онтология и CLI-утилита для превращения разрозненных таблиц (компании, директора, адреса, суды, недвижимость) в единый граф расследования.
   * Инструкция: Установи через pip и используй CLI ftm для конвертации CSV/JSON в графовые сущности.
   * PowerShell: pip install followthemoney; ftm --help
2. GEOINT: 3D-карты, спутники, авиация и фото
 * GeoINT — https://github.com/sraccah/geoint
   * Описание: Интерактивный 3D-глобус в реальном времени: 14 000+ самолётов (с автодетектом военных бортов), орбиты спутников, 940+ публичных уличных камер по миру и AI-алерты.
   * Инструкция: Склонируй проект, запусти контейнеры и открой карту локально.
   * PowerShell: git clone [https://github.com/sraccah/geoint.git](https://github.com/sraccah/geoint.git); cd geoint; docker compose up -d
 * CodeWithVamp OSINT Toolkit — https://github.com/codewithvamp/OSINT
   * Описание: Готовый каталог в JSON/CSV (106 источников) по спутниковым снимкам, трекингу авиации (ADS-B), судов (AIS), дорожным камерам и мониторингу катастроф.
   * Инструкция: Скачай репозиторий и импортируй готовые JSON/CSV-базы в поиск платформы.
   * PowerShell: git clone [https://github.com/codewithvamp/OSINT.git](https://github.com/codewithvamp/OSINT.git)
 * ShowMePlace (OSINT-mindset) — https://github.com/OSINT-mindset/ShowMePlace
   * Описание: По координатам (широта/долгота) или запросу Overpass API автоматически подтягивает спутниковые снимки нужных точек.
   * Инструкция: Установи зависимости и передай CSV с координатами.
   * PowerShell: git clone [https://github.com/OSINT-mindset/ShowMePlace.git](https://github.com/OSINT-mindset/ShowMePlace.git); cd ShowMePlace; pip install -r requirements.txt
 * LingoLens (OSINT-mindset) — https://github.com/OSINT-mindset/lingolens
   * Описание: Мультиязычный обратный поиск по изображениям через Google Lens с автоматической генерацией HTML-отчёта.
   * Инструкция: Склонируй проект и запусти локально по инструкции в README.
   * PowerShell: git clone [https://github.com/OSINT-mindset/lingolens.git](https://github.com/OSINT-mindset/lingolens.git); cd lingolens
3. Пробив по нику, почте, телефону и соцсетям (Мир + СНГ)
 * Snoop Project — https://github.com/snooppr/snoop
   * Описание: Главный СНГ OSINT-инструмент поиска по никнейму (5400+ сайтов с упором на Рунет и СНГ), с плагинами Yandex_parser, GEO_IP/domain и отчётами на карте OSM. Есть готовый .exe.
   * Инструкция: Склонируй репо (или скачай snoop_cli.exe), затем запускай поиск по нику.
   * PowerShell: git clone [https://github.com/snooppr/snoop.git](https://github.com/snooppr/snoop.git); cd snoop; pip install -r requirements.txt; python snoop.py --help
 * Maigret — https://github.com/soxoj/maigret
   * Описание: Сборщик досье по никнейму без API-ключей: проверяет до 10 000+ сайтов, вытаскивает данные профилей, строит граф, делает PDF/HTML-отчёты и AI-сводку. Есть веб-интерфейс и .exe.
   * Инструкция: Установи через pip, затем запусти maigret USERNAME --html.
   * PowerShell: pip install maigret; maigret --help
 * Sherlock — https://github.com/sherlock-project/sherlock
   * Описание: Быстрый классический инструмент для поиска аккаунтов по никнейму на 400+ соцсетях и форумах.
   * Инструкция: Установи пакет и выполни sherlock USERNAME.
   * PowerShell: pip install sherlock-project; sherlock --help
 * Blackbird — https://github.com/p1ngul1n0/blackbird
   * Описание: Поиск аккаунтов по никнейму и email по базе WhatsMyName (700+ площадок) с экспортом в PDF/CSV и встроенным AI-анализом профиля.
   * Инструкция: Установи зависимости и запускай python blackbird.py --username NICK или --email MAIL.
   * PowerShell: git clone [https://github.com/p1ngul1n0/blackbird.git](https://github.com/p1ngul1n0/blackbird.git); cd blackbird; pip install -r requirements.txt
 * Emora — https://github.com/idefasoft/Emora-Project
   * Описание: Десктопное Windows-приложение на C# с графическим интерфейсом (как Sherlock, но без консоли) для поиска аккаунтов по никнейму.
   * Инструкция: Склонируй репо или скачай .exe из релизов и запускай напрямую.
   * PowerShell: git clone [https://github.com/idefasoft/Emora-Project.git](https://github.com/idefasoft/Emora-Project.git)
 * Social Analyzer — https://github.com/qeeqbox/social-analyzer
   * Описание: Веб-приложение, CLI и API для поиска и корреляции профилей на 1000+ сайтах с генерацией перестановок имён.
   * Инструкция: Установи глобально через npm и запусти веб-интерфейс.
   * PowerShell: npm install -g social-analyzer; social-analyzer --gui
 * Holehe — https://github.com/megadose/holehe
   * Описание: Проверяет по email, на каких из 120+ сервисов зарегистрирован аккаунт, используя форму восстановления пароля без уведомления владельца.
   * Инструкция: Установи пакет и выполни holehe target@example.com.
   * PowerShell: pip install holehe; holehe --help
 * GHunt — https://github.com/mxrch/GHunt
   * Описание: Исследование Google-аккаунта по email: публичный профиль, аватар, привязанный YouTube, отзывы на Google Maps и следы активности.
   * Инструкция: Установи ghunt, авторизуй сессию командой ghunt login, затем запускай ghunt email TARGET.
   * PowerShell: pipx install ghunt
 * PhoneInfoga — https://github.com/sundowndev/phoneinfoga
   * Описание: Фреймворк с веб-интерфейсом для анализа номеров телефонов: страна, оператор, тип линии и автоматический подбор поисковых дорков.
   * Инструкция: Запусти Docker-контейнер и открой http://localhost:5000.
   * PowerShell: docker run --rm -p 5000:5000 sundowndev/phoneinfoga serve -p 5000
 * MailCat — https://github.com/sharsil/mailcat
   * Описание: Находит реально существующие почтовые ящики по никнейму через API/SMTP-проверки без уведомления владельца (хорошо работает по почтовым сервисам СНГ).
   * Инструкция: Склонируй, поставь зависимости и запусти python mailcat.py NICK.
   * PowerShell: git clone [https://github.com/sharsil/mailcat.git](https://github.com/sharsil/mailcat.git); cd mailcat; pip install -r requirements.txt
 * socid-extractor (soxoj) — https://github.com/soxoj/socid-extractor
   * Описание: Движок извлечения данных из Maigret: по ссылке на профиль со 150+ площадок вытягивает скрытые ID, имена, привязки и метаданные.
   * Инструкция: Установи через pip и передай URL профиля: socid-extractor --url URL.
   * PowerShell: pip install socid-extractor; socid-extractor --help
 * Marple (soxoj) — https://github.com/soxoj/marple
   * Описание: Собирает ссылки на аккаунты по никнейму через поисковые системы (в обход прямых блокировок сайтов) и прогоняет их через плагины анализа.
   * Инструкция: Склонируй, установи зависимости и запусти поиск по нику.
   * PowerShell: git clone [https://github.com/soxoj/marple.git](https://github.com/soxoj/marple.git); cd marple; pip install -r requirements.txt
 * YaSeekerUltra (OSINT-mindset) — https://github.com/OSINT-mindset/YaSeekerUltra
   * Описание: Продвинутый инструмент от российского сообщества OSINT mindset для сбора открытых данных об аккаунтах Яндекса.
   * Инструкция: Склонируй репо, установи зависимости и передай логин/ID цели.
   * PowerShell: git clone [https://github.com/OSINT-mindset/YaSeekerUltra.git](https://github.com/OSINT-mindset/YaSeekerUltra.git); cd YaSeekerUltra; pip install -r requirements.txt
 * vk-osint-ru (OSINT-mindset) — https://github.com/OSINT-mindset/vk-osint-ru
   * Описание: Структурированный набор инструментов и методик для расследований и поиска информации во ВКонтакте.
   * Инструкция: Склонируй базу и импортируй инструменты в раздел соцсетей.
   * PowerShell: git clone [https://github.com/OSINT-mindset/vk-osint-ru.git](https://github.com/OSINT-mindset/vk-osint-ru.git)
 * OSINTvk — https://github.com/AdrianGuretto/OSINTvk
   * Описание: Python-утилита для выгрузки открытых данных профиля ВКонтакте: стена с фото, лайки, комментарии, друзья, пересечения с другим пользователем и группы.
   * Инструкция: Установи зависимости, заполни config/settings.ini и запусти python main.py.
   * PowerShell: git clone [https://github.com/AdrianGuretto/OSINTvk.git](https://github.com/AdrianGuretto/OSINTvk.git); cd OSINTvk; pip install -r requirements.txt
 * odnoklassniki-checker (OSINT-mindset) — https://github.com/OSINT-mindset/odnoklassniki-checker
   * Описание: Получает открытую информацию об аккаунтах Одноклассников (ok.ru) по номеру телефона или email.
   * Инструкция: Склонируй репо, поставь пакеты и укажи телефон или почту в параметрах.
   * PowerShell: git clone [https://github.com/OSINT-mindset/odnoklassniki-checker.git](https://github.com/OSINT-mindset/odnoklassniki-checker.git); cd odnoklassniki-checker; pip install -r requirements.txt
4. Telegram OSINT и форензика
 * tgspyder — https://github.com/Darksight-Analytics/tgspyder
   * Описание: Python-инструмент для OSINT-анализа публичных Telegram-каналов, сбора связей и мониторинга публикаций.
   * Инструкция: Склонируй репо, поставь зависимости и укажи Telegram API-ключи в конфиге.
   * PowerShell: git clone [https://github.com/Darksight-Analytics/tgspyder.git](https://github.com/Darksight-Analytics/tgspyder.git); cd tgspyder; pip install -r requirements.txt
 * telegram-bot-dumper (soxoj) — https://github.com/soxoj/telegram-bot-dumper
   * Описание: Форензик-утилита с веб-интерфейсом (как Telegram Web) для дампа и изучения Telegram-бота по токену — для расследования фишинговых и вредоносных ботов.
   * Инструкция: Склонируй, установи зависимости и запусти с токеном бота.
   * PowerShell: git clone [https://github.com/soxoj/telegram-bot-dumper.git](https://github.com/soxoj/telegram-bot-dumper.git); cd telegram-bot-dumper; pip install -r requirements.txt
 * Tosint — https://github.com/drego85/tosint
   * Описание: Форензика Telegram: извлекает метаданные ботов, чатов и каналов, связанные группы, политику приватности, выгружает переписку/медиа с хешами SHA-256 и JSON-отчётами.
   * Инструкция: Склонируй репо и запускай python tosint.py -t TOKEN -c CHAT_ID --json.
   * PowerShell: git clone [https://github.com/drego85/tosint.git](https://github.com/drego85/tosint.git); cd tosint; pip install -r requirements.txt
 * telegram-similar-channels (SocialLinks) — https://github.com/SocialLinks-IO/telegram-similar-channels
   * Описание: Ищет похожие и аффилированные Telegram-каналы через CLI или Maltego — удобно раскручивать сетки каналов.
   * Инструкция: Установи зависимости, задай Telegram API ID/Hash и укажи стартовый канал.
   * PowerShell: git clone [https://github.com/SocialLinks-IO/telegram-similar-channels.git](https://github.com/SocialLinks-IO/telegram-similar-channels.git); cd telegram-similar-channels; pip install -r requirements.txt
 * tg-hidden-messages-decoder — https://github.com/rawrdcore/tg-hidden-messages-decoder
   * Описание: Python-утилита для декодирования скрытых сообщений и нестандартных текстовых артефактов в Telegram.
   * Инструкция: Склонируй и запусти Python-скрипт на нужном тексте или дампе.
   * PowerShell: git clone [https://github.com/rawrdcore/tg-hidden-messages-decoder.git](https://github.com/rawrdcore/tg-hidden-messages-decoder.git); cd tg-hidden-messages-decoder
5. Госреестры, санкции, PEP, юрлица и суды (РФ и СНГ)
 * OpenSanctions — https://github.com/opensanctions/opensanctions
   * Описание: Крупнейшая открытая база санкций, публичных должностных лиц (PEP), аффилированных компаний, судов и криптокошельков по всему миру (включая РФ, РБ и РК).
   * Инструкция: Склонируй репо или забирай готовые JSON/CSV-дампы для локального скрининга.
   * PowerShell: git clone [https://github.com/opensanctions/opensanctions.git](https://github.com/opensanctions/opensanctions.git)
 * Yente + Yente-Client (API и MCP для OpenSanctions) — https://github.com/opensanctions/yente и https://github.com/opensanctions/yente-client
   * Описание: Self-hosted API-движок для мгновенного нечёткого поиска по базам OpenSanctions (кириллица/латиница, ИНН, BIC, IMO, криптоадреса) плюс готовый MCP-сервер для AI-агентов.
   * Инструкция: Подними локальный API через Docker на порту 8000.
   * PowerShell: docker run --rm -p 8000:8000 ghcr.io/opensanctions/yente:latest
 * RuPEP — https://rupep.org
   * Описание: Открытая структурированная база публичных должностных лиц РФ, Беларуси и Казахстана, их родственников, активов и связанных компаний (доступна также в датасетах OpenSanctions).
   * Инструкция: Подключи датасет ru_rupep в свой локальный индекс или OpenSanctions/Yente.
   * PowerShell: irm "[https://data.opensanctions.org/datasets/latest/ru_rupep/index.json](https://data.opensanctions.org/datasets/latest/ru_rupep/index.json)" | ConvertTo-Json -Depth 3
 * ru-egrul (AlephCommons) — https://github.com/alephcommons/ru-egrul
   * Описание: Инструмент с двумя методами парсинга и выгрузки данных из российского реестра юрлиц ЕГРЮЛ (ФНС) в структурированный формат.
   * Инструкция: Склонируй репо, поставь зависимости и запускай выгрузку по ИНН/ОГРН.
   * PowerShell: git clone [https://github.com/alephcommons/ru-egrul.git](https://github.com/alephcommons/ru-egrul.git); cd ru-egrul
 * kad_arbitr_ru + kad-parser-doc — https://github.com/yuglebov/kad_arbitr_ru и https://github.com/olegantonov88/kad-parser-doc
   * Описание: Парсеры Картотеки арбитражных дел (kad.arbitr.ru) и текстов судебных актов (ras.arbitr.ru) для проверки судебной истории компаний и исков.
   * Инструкция: Склонируй парсер, установи зависимости и передай ИНН или номер дела.
   * PowerShell: git clone [https://github.com/yuglebov/kad_arbitr_ru.git](https://github.com/yuglebov/kad_arbitr_ru.git); cd kad_arbitr_ru
 * KontragentPro и Checko (API/MCP по компаниям РФ) — https://github.com/paulpogoda/OSINT-Tools-Russia
   * Описание: Бесплатные REST API и готовые MCP-серверы по ЕГРЮЛ, бухгалтерской отчётности (ГИР БО), банкротствам, товарным знакам и проверкам (у KontragentPro есть открытые CC-BY датасеты).
   * Инструкция: Получи бесплатный API-ключ или подключи MCP-конфиг из каталога OSINT-Tools-Russia напрямую к поиску по ИНН.
   * PowerShell: git clone [https://github.com/paulpogoda/OSINT-Tools-Russia.git](https://github.com/paulpogoda/OSINT-Tools-Russia.git); Select-String -Path .\OSINT-Tools-Russia\README.md -Pattern "Checko|Kontragent"
 * awesome-opendata-rus (Инфокультура) — https://github.com/infoculture/awesome-opendata-rus
   * Описание: Крупнейший русскоязычный каталог открытых датасетов: федеральные и региональные порталы (Минфин, Казначейство, МВД, ЦИК, Москва, СПб), Госзатраты, ГИС-Лаб и реестры НКО.
   * Инструкция: Склонируй список для наполнения раздела «Открытые данные РФ».
   * PowerShell: git clone [https://github.com/infoculture/awesome-opendata-rus.git](https://github.com/infoculture/awesome-opendata-rus.git)
 * OSINT-for-countries-V2.0 (Provereno-Media) — https://github.com/Provereno-Media/OSINT-for-countries-V2.0
   * Описание: Мета-индекс баз по всем странам СНГ (РФ, Казахстан, Беларусь, Украина, Армения, Азербайджан, Грузия, Молдова, Узбекистан, Кыргызстан, Таджикистан) в едином формате из 7 категорий.
   * Инструкция: Склонируй репо — папка data/ готова к прямой загрузке в поиск платформы.
   * PowerShell: git clone [https://github.com/Provereno-Media/OSINT-for-countries-V2.0.git](https://github.com/Provereno-Media/OSINT-for-countries-V2.0.git)
 * OSINT-Tools-Russia (paulpogoda) — https://github.com/paulpogoda/OSINT-Tools-Russia
   * Описание: Актуальный каталог инструментов по РФ: суды, ЕГРЮЛ и финансы компаний, кадастровые карты, автономера, ж/д и морские реестры, базы PEP и поиск людей.
   * Инструкция: Склонируй базу и подгрузи README.md в раздел РФ.
   * PowerShell: git clone [https://github.com/paulpogoda/OSINT-Tools-Russia.git](https://github.com/paulpogoda/OSINT-Tools-Russia.git)
 * OSINT-Tools-Kazakhstan — https://github.com/paulpogoda/OSINT-Tools-Kazakhstan
   * Описание: База открытых реестров Казахстана: поиск по ИИН/БИН, E-Gov Open Data, данные биржи KASE (бенефициары/акционеры), автономера и штрафы (Aster.kz, ADATA), госзакупки.
   * Инструкция: Склонируй и спарси README.md в раздел «СНГ / Казахстан».
   * PowerShell: git clone [https://github.com/paulpogoda/OSINT-Tools-Kazakhstan.git](https://github.com/paulpogoda/OSINT-Tools-Kazakhstan.git)
 * OSINT-Tools-Belarus — https://github.com/int-sector/OSINT-Tools-Belarus
   * Описание: Каталог открытых баз по Республике Беларусь: реестры юрлиц, открытые данные, кадастровые карты, госзакупки, WHOIS и поиск по соцсетям.
   * Инструкция: Склонируй и добавь ссылки в раздел «СНГ / Беларусь».
   * PowerShell: git clone [https://github.com/int-sector/OSINT-Tools-Belarus.git](https://github.com/int-sector/OSINT-Tools-Belarus.git)
 * OSINT-Tools-Armenia — https://github.com/paulpogoda/OSINT-Tools-Armenia
   * Описание: Базы Армении: госреестр юрлиц и декларации бенефициаров (включая JSON/MCP-реестр Reestri), суды, кадастр недвижимости, госконтракты и тендеры.
   * Инструкция: Склонируй репозиторий для индексации в поиске.
   * PowerShell: git clone [https://github.com/paulpogoda/OSINT-Tools-Armenia.git](https://github.com/paulpogoda/OSINT-Tools-Armenia.git)
 * OSINT-Tools-Azerbaijan — https://github.com/paulpogoda/OSINT-Tools-Azerbaijan
   * Описание: Базы Азербайджана: портал открытых данных, Верховный суд, статистика преступности, реестры юрлиц, госзакупки и справочники.
   * Инструкция: Склонируй репозиторий для раздела «Кавказ / СНГ».
   * PowerShell: git clone [https://github.com/paulpogoda/OSINT-Tools-Azerbaijan.git](https://github.com/paulpogoda/OSINT-Tools-Azerbaijan.git)
 * wddadk/OSINT-for-countries — https://github.com/wddadk/OSINT-for-countries
   * Описание: Географический справочник OSINT-баз по 193 странам и территориям (включая все регионы СНГ и Центральной Азии) с картами и реестрами.
   * Инструкция: Склонируй и подключи как страновой фильтр в поиск.
   * PowerShell: git clone [https://github.com/wddadk/OSINT-for-countries.git](https://github.com/wddadk/OSINT-for-countries.git)
6. Инфраструктура, сети, уязвимости, утечки и даркнет
 * theHarvester — https://github.com/laramies/theHarvester
   * Описание: Сбор поддоменов, email-адресов, IP, ASN, сертификатов и упоминаний по домену/компании, с локальной панелью HarvestView и историей в SQLite.
   * Инструкция: Установи через uv и запусти uv run theHarvester -d example.com -b crtsh,certspotter.
   * PowerShell: git clone [https://github.com/laramies/theHarvester.git](https://github.com/laramies/theHarvester.git); cd theHarvester; uv sync
 * OWASP Amass — https://github.com/owasp-amass/amass
   * Описание: Промышленный стандарт глубокого картирования внешней поверхности атаки, поддоменов и сетевой инфраструктуры компании.
   * Инструкция: Установи через Go и запусти amass enum -passive -d example.com.
   * PowerShell: go install -v [github.com/owasp-amass/amass/v5/...@master](https://github.com/owasp-amass/amass/v5/...@master)
 * Subfinder (ProjectDiscovery) — https://github.com/projectdiscovery/subfinder
   * Описание: Сверхбыстрый пассивный поисковик поддоменов — находит забытые тестовые, служебные и внутренние поддомены по открытым источникам.
   * Инструкция: Установи через Go и запусти subfinder -d example.com.
   * PowerShell: go install -v [github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest](https://github.com/projectdiscovery/subfinder/v2/cmd/subfinder@latest); subfinder -h
 * Nuclei (ProjectDiscovery) — https://github.com/projectdiscovery/nuclei
   * Описание: Промышленный сканер мисконфигураций, открытых панелей, слитых .env/ключей и известных уязвимостей (CVE) на базе тысяч YAML-шаблонов.
   * Инструкция: Запусти сканирование целевого URL через Docker без ручной установки зависимостей.
   * PowerShell: docker run --rm projectdiscovery/nuclei:latest -u [https://example.com](https://example.com)
 * TruffleHog — https://github.com/trufflesecurity/trufflehog
   * Описание: Ищет слитые секреты (800+ типов: AWS, Stripe, Cloudflare, токены БД, приватные ключи) в публичных Git-репозиториях, сайтах и логах — и сам проверяет, живой ли ключ.
   * Инструкция: Запусти проверку репозитория через Docker с флагом --only-verified.
   * PowerShell: docker run --rm trufflesecurity/trufflehog:latest git [https://github.com/owner/repo](https://github.com/owner/repo) --only-verified
 * Wireshark и Nmap — официальный реестр Winget
   * Описание: Базовая связка для анализа сетевого трафика (Wireshark) и разведки открытых портов/сервисов (Nmap).
   * Инструкция: Выполни команду в PowerShell — обе программы поставятся в тихом режиме.
   * PowerShell: winget install --id WiresharkFoundation.Wireshark --id Insecure.Nmap -e --silent --accept-package-agreements --accept-source-agreements
 * OnionSearch — https://github.com/megadose/OnionSearch
   * Описание: Парсит выдачу сразу по нескольким поисковикам .onion-сайтов (Ahmia и др.) из одной команды без ручного обхода.
   * Инструкция: Установи через pip и ищи по ключевому слову (onionsearch "запрос").
   * PowerShell: pip install onionsearch
 * Leak Analyzer — https://github.com/DokPlay/leak-analyzer
   * Описание: Компактный модуль на русском для анализа утечек данных, парсинга открытых баз и мониторинга Tor-форумов.
   * Инструкция: Склонируй репо, установи зависимости и настрой источники поиска.
   * PowerShell: git clone [https://github.com/DokPlay/leak-analyzer.git](https://github.com/DokPlay/leak-analyzer.git); cd leak-analyzer
7. Сеть, приватность и обход DPI
 * GoodbyeDPI — https://github.com/ValdikSS/GoodbyeDPI
   * Описание: Культовая лёгкая Windows-утилита для обхода DPI-фильтрации на уровне сетевых пакетов без просадки скорости.
   * Инструкция: Скачай релиз из GitHub Releases, распакуй и запусти нужный .cmd от имени администратора.
   * PowerShell: git clone [https://github.com/ValdikSS/GoodbyeDPI.git](https://github.com/ValdikSS/GoodbyeDPI.git)
 * zapret / zapret-discord-youtube — https://github.com/bol-van/zapret и https://github.com/Flowseal/zapret-discord-youtube
   * Описание: Самый гибкий open-source инструмент работы с DPI-фильтрацией для Windows, Linux и роутеров (OpenWrt).
   * Инструкция: Для Windows склонируй сборку Flowseal/zapret-discord-youtube и запусти готовый пресет.
   * PowerShell: git clone [https://github.com/Flowseal/zapret-discord-youtube.git](https://github.com/Flowseal/zapret-discord-youtube.git)
 * Amnezia VPN — https://github.com/amnezia-vpn/amnezia-client
   * Описание: Open-source VPN-клиент с маскировкой трафика (AmneziaWG, XRay, OpenVPN over Cloak), который сам разворачивает приватный VPN в Docker на твоём VPS по SSH за минуту.
   * Инструкция: Установи клиент через Winget, введи IP/SSH своего сервера и включи раздельный туннель.
   * PowerShell: winget install --id AmneziaVPN.AmneziaVPN -e --silent --accept-package-agreements --accept-source-agreements
8. Архивация доказательств, история сайтов и базы 1С
 * Auto Archiver (Bellingcat) — https://github.com/bellingcat/auto-archiver
   * Описание: Инструмент расследователей Bellingcat: автоматически сохраняет посты, видео, фото и страницы с хешами и временными метками, чтобы контент нельзя было бесследно удалить.
   * Инструкция: Установи через pip, создай YAML-конфиг и скорми ссылку, CSV или Google Таблицу.
   * PowerShell: pip install auto-archiver; auto-archiver --help
 * ArchiveBox — https://github.com/ArchiveBox/ArchiveBox
   * Описание: Личный локальный «Wayback Machine» с веб-интерфейсом и расширением для браузера: сохраняет сайты сразу в HTML, PDF, скриншоты и медиафайлы.
   * Инструкция: Запусти контейнер командой ниже и открой http://localhost:5797.
   * PowerShell: mkdir archivebox-data; cd archivebox-data; docker run -d --name archivebox -v ${PWD}:/data -p 5797:5797 archivebox/archivebox:dev
 * Kronikier (soxoj) — https://github.com/soxoj/kronikier
   * Описание: Автоматически вытаскивает старые (удалённые) контакты, телефоны и email любого сайта из исторических снимков web.archive.org.
   * Инструкция: Установи зависимости и передай домен сайта для парсинга архива.
   * PowerShell: git clone [https://github.com/soxoj/kronikier.git](https://github.com/soxoj/kronikier.git); cd kronikier; pip install -r requirements.txt
 * 1c-database-converter (soxoj) — https://github.com/soxoj/1c-database-converter
   * Описание: Конвертирует бинарные файлы баз 1С (.1CD, .cf, .epf, .efd) в обычный CSV для мгновенного полнотекстового поиска — незаменимо при анализе дампов компаний СНГ.
   * Инструкция: Склонируй проект и укажи путь к файлу базы 1С.
   * PowerShell: git clone [https://github.com/soxoj/1c-database-converter.git](https://github.com/soxoj/1c-database-converter.git); cd 1c-database-converter; pip install -r requirements.txt
9. Каталоги, дорки, браузерные расширения, MCP и кейсы
 * osintshifu/awesome-osint-repos — https://github.com/osintshifu/awesome-osint-repos
   * Описание: Свежий реестр 2026 года: 485 реальных OSINT-репозиториев с исходным кодом, включая 130 проектов Agentic AI OSINT, MCP-серверы и готовый osint-repositories.csv.
   * Инструкция: Склонируй репо — файл osint-repositories.csv можно сразу загрузить в поиск платформы.
   * PowerShell: git clone [https://github.com/osintshifu/awesome-osint-repos.git](https://github.com/osintshifu/awesome-osint-repos.git)
 * awesome-osint-mcp-servers (soxoj) — https://github.com/soxoj/awesome-osint-mcp-servers
   * Описание: Курируемый список MCP-серверов для OSINT от автора Maigret — позволяет подключать инструменты разведки напрямую к AI-агентам.
   * Инструкция: Склонируй список, выбери нужный MCP-сервер и подключи в конфиг агента.
   * PowerShell: git clone [https://github.com/soxoj/awesome-osint-mcp-servers.git](https://github.com/soxoj/awesome-osint-mcp-servers.git)
 * K2SOsint/Legendary_OSINT — https://github.com/K2SOsint/Legendary_OSINT
   * Описание: База для расследований мошенничества, KYC/AML, авиации, морских судов, железных дорог, госреестров и видео-OSINT.
   * Инструкция: Склонируй и спарси README.md в разделы платформы.
   * PowerShell: git clone [https://github.com/K2SOsint/Legendary_OSINT.git](https://github.com/K2SOsint/Legendary_OSINT.git)
 * osint-ru (Realmec21) — https://github.com/Realmec21/osint-ru
   * Описание: Русскоязычный каталог сервисов для OSINT, поиска по людям, соцсетям и анализа утечек.
   * Инструкция: Склонируй репо — все категории разложены по отдельным .md-файлам в categories/.
   * PowerShell: git clone [https://github.com/Realmec21/osint-ru.git](https://github.com/Realmec21/osint-ru.git)
 * osint_stuff_tool_collection (cipher387) — https://github.com/cipher387/osint_stuff_tool_collection
   * Описание: Крупная коллекция из сотен рабочих онлайн-инструментов для разведки от русскоязычного исследователя Cyb_detective.
   * Инструкция: Склонируй каталог для импорта ссылок в поиск.
   * PowerShell: git clone [https://github.com/cipher387/osint_stuff_tool_collection.git](https://github.com/cipher387/osint_stuff_tool_collection.git)
 * Dorks-collections-list (cipher387) — https://github.com/cipher387/Dorks-collections-list
   * Описание: Сборник баз поисковых дорков (Google, Yandex, Shodan и др.) для поиска скрытых документов, баз, камер и админок через поисковики.
   * Инструкция: Склонируй репозиторий и используй готовые подборки дорков.
   * PowerShell: git clone [https://github.com/cipher387/Dorks-collections-list.git](https://github.com/cipher387/Dorks-collections-list.git)
 * Awesome Browser Extensions for OSINT — https://github.com/osinttoolsio/Awesome-Browser-Extensions-for-OSINT
   * Описание: Подборка расширений для Chrome/Firefox: обратный поиск по фото, EXIF прямо в браузере, детектор дипфейков (Resemble AI), мониторинг изменений страниц и кэш.
   * Инструкция: Склонируй список для добавления в раздел браузерных инструментов.
   * PowerShell: git clone [https://github.com/osinttoolsio/Awesome-Browser-Extensions-for-OSINT.git](https://github.com/osinttoolsio/Awesome-Browser-Extensions-for-OSINT.git)
 * OSINT-Toolkit Pro (Chrome Extension) — https://github.com/kurobaaka/OSINT-Toolkit
   * Описание: Русскоязычное расширение для Chrome, объединяющее быстрые OSINT-проверки прямо в окне браузера без переключения вкладок.
   * Инструкция: Склонируй папку, открой chrome://extensions, включи режим разработчика и загрузи распакованное расширение.
   * PowerShell: git clone [https://github.com/kurobaaka/OSINT-Toolkit.git](https://github.com/kurobaaka/OSINT-Toolkit.git)
 * ru-osint-infosec-map (lorien) — https://github.com/lorien/ru-osint-infosec-map
   * Описание: Интерактивная граф-карта русскоязычных OSINT- и InfoSec-ресурсов (каналы, базы, блоги, утилиты, сообщества) с веб-визуализацией.
   * Инструкция: Склонируй проект — внутри исходники графа и готовый index.html.
   * PowerShell: git clone [https://github.com/lorien/ru-osint-infosec-map.git](https://github.com/lorien/ru-osint-infosec-map.git)
 * SherlokBotOsint/osint-instrumenty — https://github.com/SherlokBotOsint/osint-instrumenty
   * Описание: Матрица OSINT-инструментов 2026 года на русском языке по принципу «задача — конкретный инструмент» (email, домены/RDAP, IP, соцсети, утечки).
   * Инструкция: Склонируй для раздела быстрых сценариев на сайте.
   * PowerShell: git clone [https://github.com/SherlokBotOsint/osint-instrumenty.git](https://github.com/SherlokBotOsint/osint-instrumenty.git)
 * non-typical-OSINT-guide — https://github.com/OffcierCia/non-typical-OSINT-guide
   * Описание: Нестандартные техники, схемы расследований, майндмэпы и редкие OSINT-инструменты для продвинутых пользователей.
   * Инструкция: Склонируй гайд для справочного раздела.
   * PowerShell: git clone [https://github.com/OffcierCia/non-typical-OSINT-guide.git](https://github.com/OffcierCia/non-typical-OSINT-guide.git)
 * osint-cases-ru (OSINT-mindset) — https://github.com/OSINT-mindset/osint-cases-ru
   * Описание: Сборник реальных разборов (writeups) OSINT-задач на русском языке — готовая база для раздела «Практика / Гайды».
   * Инструкция: Склонируй Markdown-гайды в раздел документации или поиска.
   * PowerShell: git clone [https://github.com/OSINT-mindset/osint-cases-ru.git](https://github.com/OSINT-mindset/osint-cases-ru.git)
