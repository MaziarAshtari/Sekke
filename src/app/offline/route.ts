/**
 * Offline fallback, cached by the service worker at install time and shown when a page load
 * fails without a network. Plain HTML with inline styles and no scripts, so it works under
 * the CSP without a nonce and needs no other cached assets. Public (see PUBLIC_PATHS in proxy.ts).
 */
const HTML = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#12141f">
<title>آفلاین · سکه</title>
<style>
  :root { color-scheme: dark light; --bg: #12141f; --fg: #f4f1ea; --muted: #a3a8bd; --card: #1b1f2e; --gold: #f5b83d; }
  @media (prefers-color-scheme: light) { :root { --bg: #fbf8f2; --fg: #22263a; --muted: #6b7086; --card: #ffffff; } }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px;
    background: var(--bg); color: var(--fg); font-family: "Vazirmatn Variable", Vazirmatn, Tahoma, system-ui, sans-serif; }
  main { max-width: 360px; width: 100%; text-align: center; background: var(--card); border-radius: 20px; padding: 32px 24px;
    box-shadow: 0 10px 40px rgb(0 0 0 / 0.25); }
  img { width: 72px; height: 72px; }
  h1 { font-size: 1.25rem; margin: 16px 0 8px; }
  p { color: var(--muted); font-size: 0.9rem; line-height: 1.9; margin: 0 0 20px; }
  a { display: inline-block; background: var(--gold); color: #2b1d04; font-weight: 700; text-decoration: none;
    padding: 10px 22px; border-radius: 12px; }
  a:focus-visible { outline: 3px solid var(--fg); outline-offset: 3px; }
</style>
</head>
<body>
<main>
  <img src="/icons/icon-192.png" alt="" width="72" height="72">
  <h1>اتصال برقرار نیست</h1>
  <p>سکه برای ثبت زمان و سکه به سرور نیاز دارد و در حالت آفلاین چیزی ذخیره نمی‌کند. تایمرها روی سرور ادامه دارند.</p>
  <a href="/">تلاش دوباره</a>
</main>
</body>
</html>`;

export function GET() {
  return new Response(HTML, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
