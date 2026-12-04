import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CouncilAI — Autonomous Multi-Agent Decision Council",
  description:
    "BUILD 2036 autonomous multi-agent decision council with adversarial stress-testing and cross-provider audit.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
