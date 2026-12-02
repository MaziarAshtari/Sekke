// Renders the PWA icons in public/icons from the coin mark (src/app/icon.svg).
// Run with `node scripts/make-icons.mjs` after changing the mark; the PNGs are committed.
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "public", "icons");
const coin = await readFile(path.join(root, "src", "app", "icon.svg"), "utf8");
// Keep only the inner markup so the coin can be placed on a background.
const inner = coin.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
// The glyph needs a font with Arabic script; fall back through common system fonts.
const coinMarkup = inner.replace('font-family="sans-serif"', 'font-family="Vazirmatn, Tahoma, DejaVu Sans, sans-serif"');

const BACKGROUND = "#12141f";

/** `scale` is the coin diameter relative to the canvas; `bg` fills the whole square. */
function svg({ scale, bg }) {
  const size = 64 / scale;
  const offset = (size - 64) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-offset} ${-offset} ${size} ${size}">
    ${bg ? `<rect x="${-offset}" y="${-offset}" width="${size}" height="${size}" fill="${bg}"/>` : ""}
    ${coinMarkup}
  </svg>`;
}

const targets = [
  { file: "icon-192.png", px: 192, scale: 1, bg: null },
  { file: "icon-512.png", px: 512, scale: 1, bg: null },
  // Maskable icons must keep the mark inside the central 80% safe zone.
  { file: "maskable-512.png", px: 512, scale: 0.62, bg: BACKGROUND },
  { file: "apple-touch-icon.png", px: 180, scale: 0.78, bg: BACKGROUND },
];

await mkdir(out, { recursive: true });
for (const t of targets) {
  await sharp(Buffer.from(svg(t)), { density: 72 * (t.px / 64) * t.scale + 72 })
    .resize(t.px, t.px)
    .png({ compressionLevel: 9 })
    .toFile(path.join(out, t.file));
  console.log(`Wrote public/icons/${t.file}`);
}
