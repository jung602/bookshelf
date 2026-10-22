import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Bookshelf",
  description: "도트 스타일로 렌더링되는 3D 방 꾸미기",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko">
      <body suppressHydrationWarning={true}>{children}</body>
    </html>
  );
}
