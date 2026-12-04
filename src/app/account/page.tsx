import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logout } from "@/app/login/actions";
import { NameForm, PasswordForm } from "./account-forms";

export default async function AccountPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("name").eq("id", user.id).single();

  return (
    <main className="mx-auto grid max-w-2xl gap-5 px-4 py-4 pt-[calc(1rem+env(safe-area-inset-top))]">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-bold">내 계정</h1>
        <Link href="/" className="text-sm text-muted underline underline-offset-2">
          장부로 돌아가기
        </Link>
      </div>
      <NameForm name={profile?.name ?? ""} />
      <PasswordForm />
      <form action={logout}>
        <button type="submit" className="text-sm text-muted underline underline-offset-2">
          로그아웃
        </button>
      </form>
    </main>
  );
}
