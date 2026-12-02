import type { MetadataRoute } from "next";

/** Web app manifest, served at /manifest.webmanifest (public, see proxy.ts). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "سکه",
    short_name: "سکه",
    description: "سامانهٔ شخصی بهره‌وری با اقتصاد سکه",
    lang: "fa",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#12141f",
    theme_color: "#12141f",
    categories: ["productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "تایمر", url: "/timer", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "آمار", url: "/stats", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
