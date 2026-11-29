import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "资金与筹码看板",
  description: "宽基ETF资金流、主力资金、Agent 分析与自算筹码",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
