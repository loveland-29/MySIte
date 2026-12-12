import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Этаж — управление гостиницей", description: "Номерной фонд, бронирования и гости в одном пространстве", icons: {icon: "/favicon.svg"} };
export default function RootLayout({children}: Readonly<{children: React.ReactNode}>) { return <html lang="ru"><body>{children}</body></html>; }
