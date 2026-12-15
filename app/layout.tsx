import type { Metadata } from "next";
import "./globals.css";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const metadata: Metadata = {
  title: {
    default: "Nosh, skip the queue at OAU",
    template: "%s · Nosh",
  },
  description:
    "Nosh is campus food pre-order for OAU. Order ahead, pay with Novac, collect with a code or get it delivered.",
  applicationName: "Nosh",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        {/* Novac hosted checkout lives on its own origin and can take a few
            seconds to load. Warm the connection on every page so the redirect
            after Pay does not pay for DNS and TLS first. */}
        <link
          rel="preconnect"
          href="https://checkout.novacpayment.com"
          crossOrigin="anonymous"
        />
        <link rel="dns-prefetch" href="https://checkout.novacpayment.com" />
      </head>
      <body className="flex min-h-screen flex-col">
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
