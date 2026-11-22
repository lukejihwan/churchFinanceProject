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

  const supabase = await createClient();
  const { data: email, error: lookupError } = await supabase.rpc("resolve_login_email", {
    p_name: name,
  });
  if (lookupError) {
    return { error: "로그인 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.", name };
  }
  if (!email) {
    return { error: "이름 또는 비밀번호가 맞지 않습니다.", name };
  }

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password: toAuthPassword(password),
  });
  if (error) {
    return { error: "이름 또는 비밀번호가 맞지 않습니다.", name };
  }
  redirect("/");
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
