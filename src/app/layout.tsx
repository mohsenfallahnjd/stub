import type { Metadata } from "next";
import { Geist, Newsreader, Vazirmatn } from "next/font/google";
import { Providers } from "./providers";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans" });
const serif = Newsreader({ subsets: ["latin"], variable: "--font-serif" });
const fa = Vazirmatn({ subsets: ["arabic", "latin"], variable: "--font-fa", display: "swap" });

export const metadata: Metadata = {
  title: "Stub",
  description: "A quiet list of the films and series you are watching.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${sans.variable} ${serif.variable} ${fa.variable} ${sans.className}`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
