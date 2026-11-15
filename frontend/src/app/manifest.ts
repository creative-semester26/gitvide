import type { MetadataRoute } from "next";

/**
 * PWA 설치 지원(11회차 D, 여유 시). 홈 화면·앱 목록에 설치할 수 있게 하는 매니페스트만 둔다.
 * 서비스 워커·오프라인·푸시 알림은 넣지 않는다(로드맵: 푸시 제외). 목업 모드의 MSW 워커와도 겹치지 않는다.
 * 색은 라이트 테마 배경 토큰(globals.css :root --background)과 같다.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GitVide",
    short_name: "GitVide",
    description: "GitHub 연동 AI Task 분해 + 진행도 자동화 Dashboard",
    start_url: "/projects",
    display: "standalone",
    background_color: "#f7f8f7",
    theme_color: "#f7f8f7",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
