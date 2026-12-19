import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// 모든 요청에서 로그인 세션을 갱신하고, 로그인하지 않았으면 로그인 화면으로 보낸다.
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // getClaims: 로그인 토큰의 서명을 서버에서 직접 검증한다(공개키는 한 번 받아 캐시).
  // getUser 처럼 요청마다 Supabase 로그인 서버에 묻지 않아서 빠르다.
  // 토큰이 만료됐으면 이 과정에서 새 토큰으로 갱신되고 쿠키에 저장된다.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ? { id: data.claims.sub } : null;

  const path = request.nextUrl.pathname;
  const isLoginPage = path.startsWith("/login");
  const isPublic = isLoginPage || path.startsWith("/setup");
  // API 요청은 로그인 화면(HTML)으로 보내지 않고 각 API 가 401 JSON 으로 답하게 둔다.
  if (!user && !isPublic && !path.startsWith("/api/")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (user && isLoginPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}
