import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Arena Draft Shooter",
  description: "A realtime multiplayer 3D shooter for the web.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
