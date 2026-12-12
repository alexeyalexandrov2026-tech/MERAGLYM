import type { MetadataRoute } from "next";

/**
 * Web app manifest: lets phones (Android Chrome, iOS Safari) and desktop
 * browsers install the site as an app with its own icon and window.
 * Served at /manifest.webmanifest and linked from every page by Next.js.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "MERAGLYM OSINT",
    short_name: "MERAGLYM",
    description:
      "A catalogue of 1,100+ open-source intelligence (OSINT) tools by what you have: username, email, phone, photo, domain, company and more.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0a0e17",
    theme_color: "#0a0e17",
    categories: ["utilities", "productivity", "security"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
