import type { Metadata } from "next";
import { Geist, Newsreader, Nunito, Vazirmatn } from "next/font/google";
import { Providers } from "./providers";
import "./globals.css";
import type { Viewport } from "next";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans" });
const friendly = Nunito({
	subsets: ["latin"],
	weight: ["500", "600"],
	variable: "--font-friendly",
	display: "swap",
});
const serif = Newsreader({ subsets: ["latin"], variable: "--font-serif" });
const fa = Vazirmatn({
	subsets: ["arabic", "latin"],
	variable: "--font-fa",
	display: "swap",
});

export const metadata: Metadata = {
	title: "Stub",
	description: "A quiet list of the films and series you are watching.",
};

export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	maximumScale: 1,
	userScalable: false,
	viewportFit: "cover",
};

export default function RootLayout({
	children,
}: { children: React.ReactNode }) {
	return (
		<html lang="en">
			<body
				className={`${sans.variable} ${friendly.variable} ${serif.variable} ${fa.variable} ${sans.className}`}
			>
				<Providers>{children}</Providers>
			</body>
		</html>
	);
}
