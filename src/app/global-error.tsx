"use client";

import ErrorScreen from "@/components/ErrorScreen";

export default function GlobalError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#faf6f0", color: "#2f2b26" }}>
        <ErrorScreen {...props} />
      </body>
    </html>
  );
}
