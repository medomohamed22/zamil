import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic, Inter, Playfair_Display } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { isBeta, siteHost } from "@/lib/edition";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const arabic = IBM_Plex_Sans_Arabic({
  variable: "--font-arabic",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: isBeta() ? "Zamil (test version)" : "Zamil — your AI teammate on Pi",
  // The test edition is for invited people, not for search engines.
  ...(isBeta() ? { robots: { index: false, follow: false } } : {}),
  description: isBeta() ? "Zamil, an AI assistant. Invited testers only." :
    "Zamil is an AI assistant app on Pi Network: it chats, writes, designs, makes files and gets tasks done in your language. Sign in with Pi, pay in Pi.",
  metadataBase: new URL(`https://${siteHost()}`),
  applicationName: "Zamil",
  openGraph: { siteName: "Zamil", type: "website", images: ["/icon-512.png"] },
  appleWebApp: { capable: true, title: "Zamil", statusBarStyle: "default" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // The on-screen keyboard shrinks the layout (composer stays visible above it).
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${arabic.variable} ${playfair.variable} h-full`}>
      <body className="min-h-full bg-white text-black antialiased dark:bg-black dark:text-white">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
