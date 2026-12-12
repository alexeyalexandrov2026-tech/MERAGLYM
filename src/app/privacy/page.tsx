import type { Metadata } from "next";
import Link from "next/link";
import { getRequestLocale } from "@/lib/requestLocale";

// Privacy policy for the website, the installed web app and the Android app
// (Google Play links here). Keep it in step with what the code actually stores.

export const metadata: Metadata = {
  title: "Privacy policy — MERAGLYM",
};

const UPDATED = "2026-12-12";

const en = {
  title: "Privacy policy",
  updated: `Last updated: ${UPDATED}`,
  sections: [
    [
      "Who we are",
      "MERAGLYM (meraglym.gorgona-one.com, the installed web app and the MERAGLYM Android app) is published by Gorgona One AI. It is a catalogue of open-source intelligence (OSINT) tools.",
    ],
    [
      "No account, no tracking",
      "You do not need an account. We do not show ads, do not use analytics or advertising trackers, and do not sell or share personal data. The Android app only opens this website; it asks for no device permissions.",
    ],
    [
      "What is stored on your device",
      "A cookie with your chosen language (kept for one year). A note in your browser's local storage when you close the “install the app” card. If you use the admin jobs panel, the admin token you enter stays in the browser's session storage until you close the tab. You can clear all of these in your browser settings.",
    ],
    [
      "What our servers process",
      "Like any website, our hosting provider Cloudflare processes your IP address and request details to deliver pages and protect the service. To limit password guessing on the admin panel, requests that carry an admin token are counted per IP address for one minute; these counters are deleted automatically. Search queries are answered and not stored.",
    ],
    [
      "Admin jobs",
      "Only an administrator can create OSINT jobs. Their inputs and results are stored in our database (Supabase) for the administrator and are not shown to visitors.",
    ],
    [
      "Links to other sites",
      "The catalogue links to third-party tools and websites. They have their own privacy policies; we do not control what they collect.",
    ],
    [
      "Children",
      "MERAGLYM is not directed at children under 13.",
    ],
    [
      "Changes and contact",
      "We will update this page when what we process changes. Questions: use the developer contact on the MERAGLYM page in Google Play.",
    ],
  ],
};

const ru = {
  title: "Политика конфиденциальности",
  updated: `Обновлено: ${UPDATED}`,
  sections: [
    [
      "Кто мы",
      "MERAGLYM (сайт meraglym.gorgona-one.com, установленное веб-приложение и приложение MERAGLYM для Android) публикует Gorgona One AI. Это каталог инструментов разведки по открытым источникам (OSINT).",
    ],
    [
      "Без аккаунта и слежки",
      "Регистрация не нужна. Мы не показываем рекламу, не используем аналитику и рекламные трекеры, не продаём и не передаём персональные данные. Приложение для Android только открывает этот сайт и не запрашивает разрешений на устройстве.",
    ],
    [
      "Что хранится на вашем устройстве",
      "Cookie с выбранным языком (хранится год). Отметка в локальном хранилище браузера, если вы закрыли карточку «Установите приложение». Если вы пользуетесь панелью задач администратора, введённый токен хранится в сессионном хранилище браузера до закрытия вкладки. Всё это можно удалить в настройках браузера.",
    ],
    [
      "Что обрабатывают наши серверы",
      "Как и любой сайт, хостинг-провайдер Cloudflare обрабатывает ваш IP-адрес и данные запроса, чтобы показывать страницы и защищать сервис. Чтобы мешать подбору пароля к панели администратора, запросы с токеном администратора считаются по IP-адресу в течение одной минуты; эти счётчики удаляются автоматически. Поисковые запросы обрабатываются и не сохраняются.",
    ],
    [
      "Задачи администратора",
      "Создавать OSINT-задачи может только администратор. Их входные данные и результаты хранятся в нашей базе данных (Supabase) для администратора и посетителям не показываются.",
    ],
    [
      "Ссылки на другие сайты",
      "Каталог ссылается на сторонние инструменты и сайты. У них свои политики конфиденциальности, и мы не управляем тем, что они собирают.",
    ],
    [
      "Дети",
      "MERAGLYM не предназначен для детей младше 13 лет.",
    ],
    [
      "Изменения и связь",
      "Мы обновим эту страницу, если изменится то, что мы обрабатываем. Вопросы: через контакт разработчика на странице MERAGLYM в Google Play.",
    ],
  ],
};

export default async function PrivacyPage() {
  const locale = await getRequestLocale();
  const text = locale === "ru" ? ru : en;
  return (
    <main className="privacy-page">
      <Link href="/" className="privacy-back">
        ← MERAGLYM
      </Link>
      <h1 className="home-title">{text.title}</h1>
      <p className="home-hint">{text.updated}</p>
      {text.sections.map(([heading, body]) => (
        <section key={heading}>
          <h2 className="home-section-title">{heading}</h2>
          <p className="home-hint">{body}</p>
        </section>
      ))}
    </main>
  );
}
