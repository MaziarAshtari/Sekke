"use client";

/**
 * Last-resort error page when the root layout itself fails. It replaces the whole document,
 * so it carries its own minimal inline styles (dark, like the app's default theme).
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="fa" dir="rtl">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: "#12141f",
          color: "#f4f1ea",
          fontFamily: "Vazirmatn, Tahoma, system-ui, sans-serif",
          padding: 24,
          textAlign: "center",
        }}
      >
        <title>خطا · سکه</title>
        <main>
          <h1 style={{ fontSize: "1.25rem" }}>سکه با خطا روبه‌رو شد</h1>
          <p style={{ color: "#a3a8bd", lineHeight: 1.9 }}>داده‌های شما سالم است. صفحه را دوباره بارگذاری کنید.</p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              background: "#f5b83d",
              color: "#2b1d04",
              border: 0,
              borderRadius: 12,
              padding: "10px 22px",
              fontWeight: 700,
              fontFamily: "inherit",
              cursor: "pointer",
            }}
          >
            تلاش دوباره
          </button>
        </main>
      </body>
    </html>
  );
}
