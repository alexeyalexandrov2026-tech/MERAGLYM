import type { Metadata } from "next";
import Link from "next/link";
import { getRequestLocale } from "@/lib/requestLocale";

// Privacy policy for the website, the installed web app and the Android app
// (Google Play links here). Keep it in step with what the code actually stores.

export const metadata: Metadata = {
  title: "Privacy policy — MERAGLYM",
};

const UPDATED = "2026-12-13";

const en = {
  title: "Privacy policy",
  updated: `Last updated: ${UPDATED}`,
  sections: [
    [
      "Who we are",
      "MERAGLYM (meraglym.gorgona-one.com, the installed web app and the MERAGLYM Android app) is published by Gorgona One AI. It is a catalogue of open-source intelligence (OSINT) tools.",
    ],
    [
      "No account for visitors, no tracking",
      "You do not need an account to use the catalogue. We do not show ads, do not use analytics or advertising trackers, and do not sell or share personal data. The Android app only opens this website; it asks for no device permissions.",
    ],
    [
      "What is stored on your device",
      "A cookie with your chosen language (kept for one year). A note in your browser's local storage when you close the “install the app” card. Staff who sign in to the jobs panel keep their sign-in session (issued by Supabase Auth) in the browser's local storage until they sign out; where the panel uses an admin token instead, the token stays in the browser's session storage until the tab is closed. You can clear all of these in your browser settings.",
    ],
    [
      "What our servers process",
      "Like any website, our hosting provider Cloudflare processes your IP address and request details to deliver pages and protect the service. To limit password guessing on the admin panel, requests that carry an admin token are counted per IP address for one minute; these counters are deleted automatically. Search queries are answered and not stored.",
    ],
    [
      "OSINT jobs and accounts",
      "Only staff with an analyst or administrator role can run OSINT jobs. Every job belongs to a case that records the legal basis for the check. A job's input and results can contain personal data about the person or company checked; they are stored in our database (Supabase), are shown only to the analyst who ran the job and to administrators, and are never shown to visitors. Staff accounts consist of an email address and a role; sign-in is handled by Supabase Auth.",
    ],
    [
      "Audit log and retention",
      "We record who ran a job, who opened its results and who changed cases, accounts or data: the account's email address, the action, the record concerned, the time and the IP address. After 180 days a job's input, results and error are deleted, and so are the findings stored from it that have not been seen again; audit log entries are deleted after two years.",
    ],
    [
      "Your rights",
      "If you believe we hold data about you, you can ask us to tell you what it is or to delete it, using the contact below. An administrator can erase a person's record with its findings at once.",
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
      "Без аккаунта для посетителей и без слежки",
      "Чтобы пользоваться каталогом, регистрация не нужна. Мы не показываем рекламу, не используем аналитику и рекламные трекеры, не продаём и не передаём персональные данные. Приложение для Android только открывает этот сайт и не запрашивает разрешений на устройстве.",
    ],
    [
      "Что хранится на вашем устройстве",
      "Cookie с выбранным языком (хранится год). Отметка в локальном хранилище браузера, если вы закрыли карточку «Установите приложение». Сотрудники, которые входят в панель задач, хранят сессию входа (её выдаёт Supabase Auth) в локальном хранилище браузера до выхода; если панель работает по токену администратора, токен хранится в сессионном хранилище браузера до закрытия вкладки. Всё это можно удалить в настройках браузера.",
    ],
    [
      "Что обрабатывают наши серверы",
      "Как и любой сайт, хостинг-провайдер Cloudflare обрабатывает ваш IP-адрес и данные запроса, чтобы показывать страницы и защищать сервис. Чтобы мешать подбору пароля к панели администратора, запросы с токеном администратора считаются по IP-адресу в течение одной минуты; эти счётчики удаляются автоматически. Поисковые запросы обрабатываются и не сохраняются.",
    ],
    [
      "OSINT-задачи и учётные записи",
      "Запускать OSINT-задачи могут только сотрудники с ролью аналитика или администратора. Каждая задача относится к кейсу, в котором записано правовое основание проверки. Входные данные и результаты задачи могут содержать персональные данные проверяемого человека или компании; они хранятся в нашей базе данных (Supabase), видны только запустившему задачу аналитику и администраторам и никогда не показываются посетителям. Учётная запись сотрудника — это адрес электронной почты и роль; вход обеспечивает Supabase Auth.",
    ],
    [
      "Журнал аудита и сроки хранения",
      "Мы записываем, кто запустил задачу, кто открывал её результаты и кто менял кейсы, учётные записи или данные: адрес почты учётной записи, действие, запись, время и IP-адрес. Через 180 дней входные данные, результаты и ошибка задачи удаляются, как и сохранённые из неё сведения, которые больше не встречались; записи журнала аудита удаляются через два года.",
    ],
    [
      "Ваши права",
      "Если вы считаете, что у нас есть данные о вас, вы можете запросить, какие именно, или потребовать их удалить, написав по контакту ниже. Администратор может сразу удалить запись о человеке вместе с найденными сведениями.",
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
