import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "GitVide",
  description: "GitHub 연동 AI Task 분해 + 진행도 자동화 Dashboard",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // 테마 클래스(dark)는 next-themes가 첫 페인트 전에 붙인다. 서버 렌더 결과와 달라지는 게 정상이라
    // 이 요소의 속성 차이 경고만 끈다(자식 요소에는 적용되지 않는다).
    <html
      lang="ko"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <ThemeProvider>
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
