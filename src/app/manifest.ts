import type { MetadataRoute } from "next";

// 휴대폰 홈 화면에 추가했을 때 앱처럼 열리게 한다.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "교회 장부",
    short_name: "장부",
    start_url: "/",
    display: "standalone",
    background_color: "#f4f6f5",
    theme_color: "#1f6f5c",
    lang: "ko",
  };
}
