import type { Locale } from "./i18n";

/**
 * Home-page details for the top-level categories, keyed by the category's
 * English name in the tree. The order here is the order of the cards; a
 * category missing from this list still shows, at the end, without a blurb.
 */
export const CATEGORY_INFO: Record<string, { icon: string; en: string; ru: string }> = {
  "Username": {
    icon: "@",
    en: "Find where a nickname is registered across sites and social networks.",
    ru: "Узнать, на каких сайтах и в каких соцсетях зарегистрирован ник.",
  },
  "Email Address": {
    icon: "✉",
    en: "Check an email: linked accounts, leaks, validity and owner.",
    ru: "Проверить email: привязанные аккаунты, утечки, существование и владельца.",
  },
  "Telephone Numbers": {
    icon: "☎",
    en: "Look up a phone number: owner, operator, region, messengers.",
    ru: "Пробить номер телефона: владелец, оператор, регион, мессенджеры.",
  },
  "People Search Engines": {
    icon: "☺",
    en: "Search for a person by name, address or other details.",
    ru: "Найти человека по имени, адресу или другим данным.",
  },
  "Social Networks": {
    icon: "⌘",
    en: "Search and analyse profiles and posts on social networks.",
    ru: "Поиск и анализ профилей и публикаций в соцсетях.",
  },
  "Instant Messaging": {
    icon: "✆",
    en: "Telegram, WhatsApp, Discord and other messengers: users, groups, channels.",
    ru: "Telegram, WhatsApp, Discord и другие мессенджеры: пользователи, группы, каналы.",
  },
  "Dating": {
    icon: "♥",
    en: "Dating apps and sites: find and check profiles.",
    ru: "Приложения и сайты знакомств: поиск и проверка анкет.",
  },
  "Images / Videos / Docs": {
    icon: "▣",
    en: "Reverse image and face search, photo metadata, video and document analysis.",
    ru: "Поиск по фото и лицу, метаданные снимков, анализ видео и документов.",
  },
  "Domain Name": {
    icon: "◎",
    en: "Everything about a website: owner (WHOIS), DNS, subdomains, history, technologies.",
    ru: "Всё о сайте: владелец (WHOIS), DNS, поддомены, история, технологии.",
  },
  "IP & MAC Address": {
    icon: "⌖",
    en: "Where an IP address is, who owns it, open ports; device makers by MAC.",
    ru: "Где находится IP-адрес, кому принадлежит, открытые порты; производитель по MAC.",
  },
  "Cloud Infrastructure": {
    icon: "☁",
    en: "Find open cloud storage and exposed cloud services.",
    ru: "Поиск открытых облачных хранилищ и доступных облачных сервисов.",
  },
  "Business Records": {
    icon: "▤",
    en: "Companies: registration data, owners, directors, finances.",
    ru: "Компании: регистрационные данные, владельцы, руководители, финансы.",
  },
  "Public Records": {
    icon: "§",
    en: "Official registers: courts, property, licences, government data.",
    ru: "Официальные реестры: суды, недвижимость, лицензии, госданные.",
  },
  "Compliance & Risk Intelligence": {
    icon: "⚖",
    en: "Sanctions lists, politically exposed persons, counterparty checks.",
    ru: "Санкционные списки, политически значимые лица, проверка контрагентов.",
  },
  "Transportation": {
    icon: "✈",
    en: "Track planes, ships, trains and vehicles; check number plates.",
    ru: "Отслеживание самолётов, судов, поездов и машин; проверка номеров.",
  },
  "Geolocation Tools / Maps": {
    icon: "⌕",
    en: "Maps, satellite images and tools to find where a photo was taken.",
    ru: "Карты, спутниковые снимки и инструменты, чтобы понять, где сделано фото.",
  },
  "Search Engines": {
    icon: "⌸",
    en: "Specialised search engines beyond Google: by country, topic, code, files.",
    ru: "Специальные поисковики помимо Google: по странам, темам, коду, файлам.",
  },
  "Online Communities": {
    icon: "☷",
    en: "Forums, Reddit and other communities: users and discussions.",
    ru: "Форумы, Reddit и другие сообщества: пользователи и обсуждения.",
  },
  "Archives": {
    icon: "⌛",
    en: "Old versions of web pages and deleted content.",
    ru: "Старые версии сайтов и удалённые материалы.",
  },
  "Language Translation": {
    icon: "文",
    en: "Translate text, images and speech from other languages.",
    ru: "Перевод текста, картинок и речи с других языков.",
  },
  "Mobile OSINT": {
    icon: "▯",
    en: "Mobile apps: analysis, app stores and phone data.",
    ru: "Мобильные приложения: анализ, магазины приложений и данные телефонов.",
  },
  "Dark Web": {
    icon: "◐",
    en: "Search Tor (.onion) sites and the dark web.",
    ru: "Поиск по сайтам Tor (.onion) и даркнету.",
  },
  "Disinformation & Media Verification": {
    icon: "✓",
    en: "Fact-checking, fake photo and video detection.",
    ru: "Проверка фактов, распознавание поддельных фото и видео.",
  },
  "Blockchain & Cryptocurrency": {
    icon: "₿",
    en: "Trace crypto wallets and transactions.",
    ru: "Отслеживание криптокошельков и транзакций.",
  },
  "Classifieds": {
    icon: "☰",
    en: "Classified ads sites: search listings and sellers.",
    ru: "Сайты объявлений: поиск объявлений и продавцов.",
  },
  "Encoding / Decoding": {
    icon: "⌗",
    en: "Decode and convert data: Base64, hashes, ciphers and formats.",
    ru: "Декодирование и преобразование данных: Base64, хеши, шифры, форматы.",
  },
  "AI Tools": {
    icon: "◈",
    en: "AI assistants and tools that help with investigations.",
    ru: "ИИ-помощники и инструменты, которые помогают в расследованиях.",
  },
  "Tools": {
    icon: "⚒",
    en: "General-purpose OSINT programs and frameworks.",
    ru: "Универсальные программы и платформы для OSINT.",
  },
  "Malicious File Analysis": {
    icon: "☣",
    en: "Check suspicious files and links for viruses.",
    ru: "Проверка подозрительных файлов и ссылок на вирусы.",
  },
  "Cyber Threat Intelligence": {
    icon: "⚠",
    en: "Data on hackers, attacks, malicious IPs and domains.",
    ru: "Данные о хакерах, атаках, вредоносных IP и доменах.",
  },
  "OpSec": {
    icon: "⛨",
    en: "Protect your own privacy and anonymity while you investigate.",
    ru: "Защита собственной приватности и анонимности во время поиска.",
  },
  "Documentation / Evidence Capture": {
    icon: "⎙",
    en: "Save web pages and evidence properly: screenshots, archives, notes.",
    ru: "Правильно сохранять страницы и доказательства: скриншоты, архивы, заметки.",
  },
  "Training": {
    icon: "✎",
    en: "Courses, guides and exercises to learn OSINT.",
    ru: "Курсы, руководства и задания, чтобы научиться OSINT.",
  },
  // General software from the imported tool lists, after the OSINT sections.
  "Desktop Apps": {
    icon: "▣",
    en: "Programs for Windows, macOS and Linux, and command-line tools.",
    ru: "Программы для Windows, macOS и Linux и утилиты командной строки.",
  },
  "Developer Libraries": {
    icon: "{ }",
    en: "Libraries for Go, Rust, C++, Python, JavaScript, iOS and Android.",
    ru: "Библиотеки для Go, Rust, C++, Python, JavaScript, iOS и Android.",
  },
  "Developer Tools & Services": {
    icon: "⚙",
    en: "Free developer services, design tools, editors and open-source alternatives.",
    ru: "Бесплатные сервисы для разработчиков, дизайн, редакторы и открытые альтернативы.",
  },
  "Self-Hosted & Sysadmin": {
    icon: "⌂",
    en: "Software to run on your own server, Docker and tunnels.",
    ru: "Программы для своего сервера, Docker и туннели.",
  },
};

const ORDER = Object.keys(CATEGORY_INFO);

/** Sort categories by the curated order above; unknown ones go last. */
export function sortByCuratedOrder<T extends { key: string }>(items: T[]): T[] {
  const rank = (k: string) => {
    const i = ORDER.indexOf(k);
    return i === -1 ? ORDER.length : i;
  };
  return [...items].sort((a, b) => rank(a.key) - rank(b.key));
}

export function categoryBlurb(key: string, locale: Locale): string | undefined {
  const info = CATEGORY_INFO[key];
  return info ? info[locale] : undefined;
}

export function categoryIcon(key: string): string {
  return CATEGORY_INFO[key]?.icon ?? "◇";
}
