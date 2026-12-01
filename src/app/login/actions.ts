"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { toAuthPassword } from "@/lib/auth";

export type LoginState = { error?: string; name?: string };

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const name = String(formData.get("name") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!name || !password) {
    return { error: "이름과 비밀번호를 입력하세요.", name };
  }

  const missing = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"].filter(
    (key) => !process.env[key],
  );
  if (missing.length > 0) {
    return {
      error: `서버 설정이 빠졌습니다: Vercel 환경변수 ${missing.join(", ")}를 넣고 다시 배포(Redeploy)하세요.`,
      name,
    };
  }

  const supabase = await createClient();
  const { data: email, error: lookupError } = await supabase.rpc("resolve_login_email", {
    p_name: name,
  });
  if (lookupError) {
    // 원인 파악용: Vercel 로그(Logs 탭)와 화면에 Supabase 오류를 남긴다.
    console.error("resolve_login_email 실패", lookupError);
    return {
      error: `로그인 서버에 연결하지 못했습니다. (${describeError(lookupError)})`,
      name,
    };
  }
  if (!email) {
    return { error: "이름 또는 비밀번호가 맞지 않습니다.", name };
  }

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password: toAuthPassword(password),
  });
  if (error) {
    if (error.status === 400 || error.code === "invalid_credentials") {
      return { error: "이름 또는 비밀번호가 맞지 않습니다.", name };
    }
    console.error("signInWithPassword 실패", error);
    return { error: `로그인하지 못했습니다. (${describeError(error)})`, name };
  }
  redirect("/");
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

// Supabase 오류를 화면에 보여줄 짧은 설명으로 바꾼다. 키나 비밀번호는 포함되지 않는다.
function describeError(error: { message?: string; code?: string | null }): string {
  return [error.code, error.message].filter(Boolean).join(": ") || "알 수 없는 오류";
}
