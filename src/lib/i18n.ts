export const i18nConfig = {
  defaultLocale: 'en',
  locales: ['en', 'ru'],
} as const;

export type Locale = (typeof i18nConfig)['locales'][number];

export const dictionaries = {
  en: {
    nav: {
      overview: "HOME",
      osint: "CATALOG TREE",
      search: "SEARCH",
      jobs: "JOBS (ADMIN)",
    },
    home: {
      tagline: "OPEN-SOURCE INTELLIGENCE // TOOL CATALOG",
      title: "Find information in open sources — fast",
      intro: "MERAGLYM is a free catalog of {tools} tools for open-source intelligence (OSINT): finding information about people, companies, websites, phone numbers, photos and more from publicly available data. Every tool is explained: what it does, what to enter, what you get, whether it is free and whether the person you check can notice.",
      statTools: "TOOLS",
      statCategories: "CATEGORIES",
      statFree: "FREE OR FREE TIER",
      statLive: "WORKING NOW",
      searchPlaceholder: "What are you looking for? e.g. phone number, email, dating apps",
      searchButton: "FIND",
      examples: "TRY:",
      exampleQueries: "phone number|email|dating apps|face search|company",
      haveTitle: "WHAT DO YOU HAVE? // PICK A STARTING POINT",
      haveHint: "Choose what you already know about the target — a username, an email, a phone number, a photo — and open the tools that work with it.",
      howTitle: "HOW IT WORKS",
      step1Title: "1. CHOOSE",
      step1: "Pick a category above by what you have, or type what you need into the search.",
      step2Title: "2. READ",
      step2: "Each tool says what it does, what to enter, what you get, the price and how visible it is to the target.",
      step3Title: "3. OPEN",
      step3: "Press “OPEN SITE ↗” — the tool opens on its own website. MERAGLYM does not collect anything you search for there.",
      legendTitle: "WHAT THE MARKS MEAN",
      legendR: "(R) — needs a free or paid account on the site",
      legendT: "(T) — a program you install on your computer",
      legendD: "(D) — a ready-made Google search query (Google dork)",
      legendM: "(M) — the link needs your search term added by hand",
      legendStatus: "WORKING / UNSTABLE / DOWN — whether the site responded at the last check",
      legendOpsec: "PASSIVE — the target cannot see you; ACTIVE — the target can notice the check (e.g. in its logs)",
      legalTitle: "USE RESPONSIBLY",
      legal: "Only for lawful purposes: respect privacy and data-protection laws and each service's terms. The catalog links to third-party sites and does not run searches on them.",
      privacy: "Privacy policy",
      copyright: "© 2026 MERAGLYM. All rights reserved. Copying the code, design or translation requires written permission.",
      credit: "The tool list is based on OSINT Framework (MIT License).",
    },
    categoryView: {
      back: "← HOME",
      all: "ALL",
      freeOnly: "Free only",
      liveOnly: "Working only",
      noSignup: "No sign-up",
      showing: "{n} OF {total} TOOLS",
      noTools: "[NO TOOLS MATCH THE FILTERS]",
      loading: "[LOADING TOOLS...]",
      details: "DETAILS",
      hide: "HIDE",
    },
    badges: {
      live: "WORKING",
      degraded: "UNSTABLE",
      down: "DOWN",
      defunct: "CLOSED",
      liveHint: "The site responded at the last check.",
      degradedHint: "The site works with interruptions or partly.",
      downHint: "The site did not respond at the last check.",
      defunctHint: "The service has shut down.",
      free: "FREE",
      freemium: "FREE TIER",
      paid: "PAID",
      freeHint: "Free to use.",
      freemiumHint: "Basic use is free; more needs a paid plan.",
      paidHint: "Needs payment.",
      passive: "PASSIVE",
      active: "ACTIVE",
      passiveHint: "Passive: the target cannot see that you are looking.",
      activeHint: "Active: the tool touches the target directly; it can notice (e.g. in its logs).",
      registration: "SIGN-UP NEEDED",
      registrationHint: "Needs an account on the site.",
      localInstall: "INSTALL ON PC",
      localInstallHint: "A program you download and run on your computer.",
      googleDork: "GOOGLE QUERY",
      googleDorkHint: "A ready-made Google search query.",
      editUrl: "EDIT THE LINK",
      editUrlHint: "Add your search term to the link by hand before opening it.",
      api: "HAS API",
      apiHint: "Can be used from your own programs through an API.",
      invitationOnly: "INVITE ONLY",
      invitationOnlyHint: "Access only by invitation.",
      deprecated: "OUTDATED",
      deprecatedHint: "No longer maintained; may not work.",
    },
    dashboard: {
      title: "MERAGLYM SYSTEM OVERVIEW",
      welcome: "Welcome to the Meraglym OSINT Intelligence Platform. Select a module from the left navigation array to begin."
    },
    sidebar: {
      sysIndex: "CATALOG",
      categories: "CATEGORIES",
      loading: "..."
    },
    nodeView: {
      awaitingSelection: "SELECT A CATEGORY OR TOOL ON THE LEFT",
      initiateUplink: "OPEN SITE ↗",
      folderHint: "This is a category. Open it on the left to browse its parts, or see all its tools as a list.",
      showAll: "SHOW ALL TOOLS IN THIS CATEGORY →",
      description: "WHAT IT DOES",
      status: "STATUS",
      bestFor: "BEST FOR",
      pricing: "PRICE",
      input: "WHAT TO ENTER",
      output: "WHAT YOU GET",
      opsec: "VISIBILITY TO THE TARGET",
      opsecNote: "SAFETY NOTE"
    },
    searchPanel: {
      title: "SEARCH // ALL TOOLS",
      placeholder: "What are you looking for? e.g. phone number, email, dating apps",
      hint: "Type at least 3 letters. Search works in English and Russian.",
      typeFolder: "CATEGORY",
      typeTool: "TOOL",
      searching: "[SEARCHING...]",
      noResults: "[NO RESULTS FOUND]",
      matches: "MATCHES // RANKED BY RELEVANCE"
    },
    jobsPanel: {
      title: "SYSTEM WORKER JOBS //",
      recent: "RECENT",
      refresh: "REFRESH",
      loading: "[LOADING JOB SCHEDULER...]",
      noJobs: "[NO JOBS FOUND IN DATABASE]",
      created: "CREATED:",
      started: "STARTED:",
      completed: "COMPLETED:",
      id: "ID:",
      adminNote: "For the administrator: runs checks on the server. Seeing targets and results needs the admin token.",
      newJob: "NEW OSINT JOB //",
      adapter: "Adapter",
      target: "Target",
      token: "Admin token",
      tokenInvalid: "Token not accepted",
      submit: "RUN",
      submitting: "QUEUING...",
      queued: "Queued job",
      requires: "Needs:",
      results: "RESULTS:",
      outOf: "OF",
      dropped: "DROPPED (NO VALUE):",
      truncated: "[cut to the first WORKER_MAX_OBSERVATIONS results; the adapter found more]",
      show: "SHOW RESULTS",
      hide: "HIDE",
      redacted: "[details hidden — enter the admin token to see targets and results]"
    },
    install: {
      title: "Install MERAGLYM as an app",
      textPrompt: "Add MERAGLYM to your home screen: it opens full screen like a normal app, no app store needed.",
      textIos: "On iPhone or iPad: open this site in Safari, tap Share (the square with an arrow), then “Add to Home Screen”.",
      textOther: "Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”.",
      button: "INSTALL",
      close: "Close"
    },
    common: {
      language: "Language"
    }
  },
  ru: {
    nav: {
      overview: "ГЛАВНАЯ",
      osint: "КАТАЛОГ (ДЕРЕВО)",
      search: "ПОИСК",
      jobs: "ЗАДАЧИ (АДМИН)",
    },
    home: {
      tagline: "РАЗВЕДКА ПО ОТКРЫТЫМ ИСТОЧНИКАМ // КАТАЛОГ ИНСТРУМЕНТОВ",
      title: "Найдите информацию в открытых источниках — быстро",
      intro: "MERAGLYM — бесплатный каталог из {tools} инструментов для разведки по открытым источникам (OSINT): поиска информации о людях, компаниях, сайтах, телефонах, фото и многом другом по общедоступным данным. Для каждого инструмента объяснено: что он делает, что нужно ввести, что вы получите, бесплатен ли он и может ли проверяемый человек это заметить.",
      statTools: "ИНСТРУМЕНТОВ",
      statCategories: "КАТЕГОРИЙ",
      statFree: "БЕСПЛАТНЫХ ИЛИ С БЕСПЛАТНЫМ ТАРИФОМ",
      statLive: "РАБОТАЮТ СЕЙЧАС",
      searchPlaceholder: "Что ищете? Например: номер телефона, email, знакомства",
      searchButton: "НАЙТИ",
      examples: "ПОПРОБУЙТЕ:",
      exampleQueries: "номер телефона|email|знакомства|поиск по лицу|компания",
      haveTitle: "ЧТО У ВАС ЕСТЬ? // ВЫБЕРИТЕ, С ЧЕГО НАЧАТЬ",
      haveHint: "Выберите то, что вы уже знаете о человеке или объекте — ник, email, номер телефона, фото, — и откройте инструменты, которые с этим работают.",
      howTitle: "КАК ПОЛЬЗОВАТЬСЯ",
      step1Title: "1. ВЫБЕРИТЕ",
      step1: "Нажмите на категорию выше по тому, что у вас есть, или напишите в поиске, что нужно найти.",
      step2Title: "2. ПРОЧИТАЙТЕ",
      step2: "У каждого инструмента написано, что он делает, что ввести, что вы получите, сколько стоит и заметит ли это проверяемый.",
      step3Title: "3. ОТКРОЙТЕ",
      step3: "Нажмите «ОТКРЫТЬ САЙТ ↗» — инструмент откроется на своём сайте. MERAGLYM не собирает то, что вы там ищете.",
      legendTitle: "ЧТО ОЗНАЧАЮТ ПОМЕТКИ",
      legendR: "(R) — нужна бесплатная или платная регистрация на сайте",
      legendT: "(T) — программа, которую устанавливают на компьютер",
      legendD: "(D) — готовый поисковый запрос в Google (Google dork)",
      legendM: "(M) — в ссылку нужно вручную вписать то, что ищете",
      legendStatus: "РАБОТАЕТ / С ПЕРЕБОЯМИ / НЕ РАБОТАЕТ — отвечал ли сайт при последней проверке",
      legendOpsec: "ПАССИВНЫЙ — проверяемый вас не видит; АКТИВНЫЙ — проверяемый может заметить проверку (например, в логах)",
      legalTitle: "ИСПОЛЬЗУЙТЕ ОТВЕТСТВЕННО",
      legal: "Только в законных целях: соблюдайте законы о персональных данных и правила каждого сервиса. Каталог даёт ссылки на сторонние сайты и сам по ним ничего не ищет.",
      privacy: "Политика конфиденциальности",
      copyright: "© 2026 MERAGLYM. Все права защищены. Копировать код, дизайн или перевод можно только с письменного разрешения.",
      credit: "Список инструментов основан на OSINT Framework (лицензия MIT).",
    },
    categoryView: {
      back: "← ГЛАВНАЯ",
      all: "ВСЕ",
      freeOnly: "Только бесплатные",
      liveOnly: "Только работающие",
      noSignup: "Без регистрации",
      showing: "{n} ИЗ {total}",
      noTools: "[НЕТ ИНСТРУМЕНТОВ ПОД ЭТИ ФИЛЬТРЫ]",
      loading: "[ЗАГРУЗКА ИНСТРУМЕНТОВ...]",
      details: "ПОДРОБНЕЕ",
      hide: "СКРЫТЬ",
    },
    badges: {
      live: "РАБОТАЕТ",
      degraded: "С ПЕРЕБОЯМИ",
      down: "НЕ РАБОТАЕТ",
      defunct: "ЗАКРЫТ",
      liveHint: "Сайт отвечал при последней проверке.",
      degradedHint: "Сайт работает с перебоями или частично.",
      downHint: "Сайт не отвечал при последней проверке.",
      defunctHint: "Сервис закрылся.",
      free: "БЕСПЛАТНО",
      freemium: "ЕСТЬ БЕСПЛАТНЫЙ ТАРИФ",
      paid: "ПЛАТНО",
      freeHint: "Пользоваться можно бесплатно.",
      freemiumHint: "Базовые возможности бесплатны, остальное — за плату.",
      paidHint: "Нужна оплата.",
      passive: "ПАССИВНЫЙ",
      active: "АКТИВНЫЙ",
      passiveHint: "Пассивный: проверяемый не видит, что вы его ищете.",
      activeHint: "Активный: инструмент обращается к цели напрямую, это можно заметить (например, в логах).",
      registration: "НУЖНА РЕГИСТРАЦИЯ",
      registrationHint: "Нужна учётная запись на сайте.",
      localInstall: "УСТАНОВКА НА ПК",
      localInstallHint: "Программу нужно скачать и запустить на своём компьютере.",
      googleDork: "ЗАПРОС В GOOGLE",
      googleDorkHint: "Готовый поисковый запрос в Google.",
      editUrl: "ССЫЛКУ НУЖНО ДОПОЛНИТЬ",
      editUrlHint: "Перед открытием впишите в ссылку то, что ищете.",
      api: "ЕСТЬ API",
      apiHint: "Можно подключить к своим программам через API.",
      invitationOnly: "ТОЛЬКО ПО ПРИГЛАШЕНИЮ",
      invitationOnlyHint: "Доступ только по приглашению.",
      deprecated: "УСТАРЕЛ",
      deprecatedHint: "Больше не поддерживается, может не работать.",
    },
    dashboard: {
      title: "СИСТЕМНЫЙ ОБЗОР MERAGLYM",
      welcome: "Добро пожаловать в платформу разведки Meraglym OSINT. Выберите модуль из левого навигационного массива, чтобы начать."
    },
    sidebar: {
      sysIndex: "КАТАЛОГ",
      categories: "КАТЕГОРИЙ",
      loading: "..."
    },
    nodeView: {
      awaitingSelection: "ВЫБЕРИТЕ КАТЕГОРИЮ ИЛИ ИНСТРУМЕНТ СЛЕВА",
      initiateUplink: "ОТКРЫТЬ САЙТ ↗",
      folderHint: "Это категория. Раскройте её слева, чтобы увидеть разделы, или откройте все её инструменты списком.",
      showAll: "ПОКАЗАТЬ ВСЕ ИНСТРУМЕНТЫ КАТЕГОРИИ →",
      description: "ЧТО ДЕЛАЕТ",
      status: "СОСТОЯНИЕ",
      bestFor: "ЛУЧШЕ ВСЕГО ДЛЯ",
      pricing: "ЦЕНА",
      input: "ЧТО ВВЕСТИ",
      output: "ЧТО ПОЛУЧИТЕ",
      opsec: "ЗАМЕТНОСТЬ ДЛЯ ЦЕЛИ",
      opsecNote: "ЗАМЕТКА О БЕЗОПАСНОСТИ"
    },
    searchPanel: {
      title: "ПОИСК // ВСЕ ИНСТРУМЕНТЫ",
      placeholder: "Что ищете? Например: номер телефона, email, знакомства",
      hint: "Введите от 3 букв. Поиск работает по-русски и по-английски.",
      typeFolder: "КАТЕГОРИЯ",
      typeTool: "ИНСТРУМЕНТ",
      searching: "[ПОИСК...]",
      noResults: "[РЕЗУЛЬТАТЫ НЕ НАЙДЕНЫ]",
      matches: "СОВПАДЕНИЙ // ОТСОРТИРОВАНО ПО РЕЛЕВАНТНОСТИ"
    },
    jobsPanel: {
      title: "СИСТЕМНЫЕ ЗАДАЧИ //",
      recent: "НЕДАВНИХ",
      refresh: "ОБНОВИТЬ",
      loading: "[ЗАГРУЗКА ПЛАНИРОВЩИКА ЗАДАЧ...]",
      noJobs: "[ЗАДАЧИ В БАЗЕ ДАННЫХ НЕ НАЙДЕНЫ]",
      created: "СОЗДАНА:",
      started: "НАЧАТА:",
      completed: "ЗАВЕРШЕНА:",
      id: "ID:",
      adminNote: "Раздел для администратора: запуск проверок на сервере. Чтобы видеть цели и результаты, нужен токен администратора.",
      newJob: "НОВАЯ OSINT-ЗАДАЧА //",
      adapter: "Адаптер",
      target: "Цель",
      token: "Токен администратора",
      tokenInvalid: "Токен не принят",
      submit: "ЗАПУСТИТЬ",
      submitting: "СТАВЛЮ В ОЧЕРЕДЬ...",
      queued: "Задача поставлена",
      requires: "Нужно:",
      results: "РЕЗУЛЬТАТОВ:",
      outOf: "ИЗ",
      dropped: "ОТБРОШЕНО (БЕЗ ЗНАЧЕНИЯ):",
      truncated: "[показаны только первые WORKER_MAX_OBSERVATIONS результатов; адаптер нашёл больше]",
      show: "ПОКАЗАТЬ РЕЗУЛЬТАТЫ",
      hide: "СКРЫТЬ",
      redacted: "[детали скрыты — введите токен администратора, чтобы видеть цели и результаты]"
    },
    install: {
      title: "Установите MERAGLYM как приложение",
      textPrompt: "Добавьте MERAGLYM на главный экран: он откроется на весь экран, как обычное приложение, без магазина приложений.",
      textIos: "На iPhone или iPad: откройте сайт в Safari, нажмите «Поделиться» (квадрат со стрелкой), затем «На экран „Домой“».",
      textOther: "Откройте меню браузера (⋮) и выберите «Установить приложение» или «Добавить на главный экран».",
      button: "УСТАНОВИТЬ",
      close: "Закрыть"
    },
    common: {
      language: "Язык"
    }
  }
};


/** Pick the Russian plural form for n: one (1, 21), few (2-4, 22-24), many. */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** "13 tools" / "13 инструментов". */
export function toolCount(n: number, locale: Locale): string {
  return locale === "ru"
    ? `${n} ${pluralRu(n, "инструмент", "инструмента", "инструментов")}`
    : `${n} ${n === 1 ? "tool" : "tools"}`;
}

/** Format a number with thin grouping ("1 138" / "1,138"). */
export function formatNumber(n: number, locale: Locale): string {
  return n.toLocaleString(locale === "ru" ? "ru-RU" : "en-US");
}
