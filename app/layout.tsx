import { Activity } from "react";
import Script from "next/script";
import Link from "./Link";
import HomeLink from "./HomeLink";
import { body, sans, mono } from "./fonts";
import "./global.css";

const GA_MEASUREMENT_ID = "G-QPCSJFXMHV";

export const metadata = {
  metadataBase: new URL("https://blogs.psriram.com/"),
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${body.className} ${body.variable} ${sans.variable} ${mono.variable}`}>
      <body className="mx-auto max-w-2xl bg-[--bg] px-5 py-12 text-[--text] antialiased">
        <header className="mb-14 flex flex-row place-content-between">
          <HomeLink />
          <span className="relative top-[4px] text-sm text-gray-600 dark:text-gray-300">
            by{" "}
            <Link
              href="https://www.linkedin.com/in/sriram-prasanth/"
              target="_blank"
            >
              <img
                alt="dragon-slayer"
                src="https://avatars.githubusercontent.com/u/141391722?s=64&v=4"
                className="relative -top-1 mx-1 inline h-8 w-8 rounded-full"
              />
            </Link>
          </span>
        </header>
        <main>
          <Activity mode="visible">{children}</Activity>
        </main>
        <Script
          src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
          strategy="afterInteractive"
        />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', '${GA_MEASUREMENT_ID}');
          `}
        </Script>
      </body>
    </html>
  );
}
