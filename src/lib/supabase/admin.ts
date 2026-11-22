import "server-only";
import { createClient } from "@supabase/supabase-js";

// service role 키를 쓰는 관리용 클라이언트. 권한 규칙(RLS)을 우회하므로 서버에서만,
// 계정 생성처럼 꼭 필요한 곳에서만 쓴다.
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY 환경변수가 없습니다.");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

// 로그인은 이름으로 하지만 Supabase Auth 는 이메일이 필요하므로 내부용 주소를 만든다.
// 실제로 메일이 가지 않는 주소(.invalid)를 쓴다.
export function newLoginEmail(): string {
  const domain = process.env.LOGIN_EMAIL_DOMAIN || "users.church-ledger.invalid";
  return `u-${crypto.randomUUID()}@${domain}`;
}
