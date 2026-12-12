import type { Metadata, Viewport } from "next";
import { Inter, Roboto_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./Providers";
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration";
import { getRequestLocale } from "@/lib/requestLocale";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "cyrillic"],
});

const robotoMono = Roboto_Mono({
  variable: "--font-roboto-mono",
  subsets: ["latin", "cyrillic"],
});

export const metadata: Metadata = {
  title: "MERAGLYM OSINT",
  description:
    "A catalogue of 1,100+ open-source intelligence (OSINT) tools by what you have: username, email, phone, photo, domain, company and more.",
  applicationName: "MERAGLYM",
  appleWebApp: { capable: true, title: "MERAGLYM", statusBarStyle: "black" },
  icons: {
    icon: [{ url: "/favicon.ico" }, { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0e17",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getRequestLocale();
  return (
    <html lang={locale} className={`${inter.variable} ${robotoMono.variable}`}>
      <body className="antialiased">
        <Providers initialLocale={locale}>{children}</Providers>
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
