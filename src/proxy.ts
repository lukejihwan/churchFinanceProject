import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

// 로그인 검사에서 빼는 경로: Next.js 정적 파일, Vercel 분석·속도 측정 스크립트(/_vercel), 아이콘 등
export const config = {
  matcher: ["/((?!_next/static|_next/image|_vercel|favicon.ico|manifest.webmanifest|.*\\.(?:png|svg|ico)$).*)"],
};
