"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

/**
 * 라이트/다크 테마. <html>에 `dark` 클래스를 붙이거나 떼서 globals.css의 `.dark` 토큰을 켠다.
 * - 처음 방문하면 OS 설정(prefers-color-scheme)을 따른다.
 * - 사용자가 테마 버튼을 누르면 그 선택을 localStorage("theme")에 저장해 다음 방문부터 우선한다.
 * - next-themes가 첫 페인트 전에 클래스를 붙이는 스크립트를 넣어, 새로고침 때 색이 깜빡이지 않는다.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
