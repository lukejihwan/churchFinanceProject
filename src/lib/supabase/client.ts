"use client";

import { createBrowserClient } from "@supabase/ssr";

// 브라우저에서 쓰는 Supabase 클라이언트. 영수증 파일을 저장소로 직접 올릴 때 쓴다
// (Vercel 서버를 거치면 요청 크기 제한에 걸리기 때문). 권한은 DB·저장소 규칙이 확인한다.
export function createClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}
