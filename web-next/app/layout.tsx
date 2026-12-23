import type { Metadata, Viewport } from "next";
import type { ReactElement, ReactNode } from "react";
import localFont from "next/font/local";
import { headers } from "next/headers";
import { ThemeProvider } from "@/lib/theme";
import { DEFAULT_THEME, THEMES, type Theme } from "@/lib/tokens";
import { AppShell } from "@/components/ui/app-shell";
import { TelemetryProvider } from "@/components/providers/TelemetryProvider";
import { Providers } from "./providers";
import "./globals.css";

// The font files and their licenses are in ./fonts, so a build needs no download.
const outfit = localFont({
  src: "./fonts/outfit.woff2",
  weight: "100 900",
  variable: "--font-outfit",
  display: "swap"
});

const jetBrainsMono = localFont({
  src: "./fonts/jetbrains-mono.woff2",
  weight: "100 800",
  variable: "--font-jetbrains-mono",
  display: "swap"
});

export const metadata: Metadata = {
  title: {
    template: "%s | LandraceOps",
    default: "LandraceOps"
  },
  description: "Cannabis industry catalog, dispensaries, and sales tools.",
  icons: {
    icon: "/icon.svg"
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

interface RootLayoutProps {
  children: ReactNode;
}

function resolveTheme(headerValue: string | null): Theme {
  if (headerValue && (THEMES as readonly string[]).includes(headerValue)) {
    return headerValue as Theme;
  }
  return DEFAULT_THEME;
}

export default async function RootLayout({ children }: RootLayoutProps): Promise<ReactElement> {
  const headersList = await headers();
  const theme = resolveTheme(headersList.get("x-canna-theme"));

  return (
    <html lang="en" data-theme={theme} className={`${outfit.variable} ${jetBrainsMono.variable}`}>
      <body>
        <noscript>
          <div style={{
            padding: "24px",
            margin: "24px",
            border: "1px solid #ccc",
            borderRadius: "8px",
            fontFamily: "system-ui, sans-serif",
            fontSize: "14px",
            lineHeight: "1.5"
          }}>
            <strong>JavaScript is required.</strong> LandraceOps is an
            interactive web application and needs JavaScript to function.
            Please enable JavaScript in your browser settings, or contact{" "}
            <a href="mailto:support@landraceops.com">support@landraceops.com</a>
            {" "}for help.
          </div>
        </noscript>
        <ThemeProvider initialTheme={theme}>
          <Providers>
            <TelemetryProvider>
              <AppShell>{children}</AppShell>
            </TelemetryProvider>
          </Providers>
        </ThemeProvider>
      </body>
    </html>
  );
}
