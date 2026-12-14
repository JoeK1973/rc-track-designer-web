import type { Metadata } from "next";
import "./globals.css";
import "./theme-dark.generated.css";
import "./site-theme.css";
import Header from "@/components/Header";

export const metadata: Metadata = {
  title: "RC Track Designer",
  description: "Design and save RC race tracks",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <Header />
        {children}
      </body>
    </html>
  );
}
