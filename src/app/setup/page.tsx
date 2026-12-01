import Link from "next/link";
import { isSetupDone } from "./actions";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  let done = false;
  let connectionError: string | null = null;
  try {
    done = await isSetupDone();
  } catch (e) {
    console.error("setup 상태 확인 실패", e);
    connectionError = e instanceof Error ? e.message : String(e);
  }
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center gap-6 px-4 py-10">
      <div className="grid gap-1">
        <h1 className="text-2xl font-bold">처음 설정</h1>
        <p className="text-sm text-muted">장부와 관리자 계정을 만듭니다. 한 번만 하면 됩니다.</p>
      </div>
      {connectionError ? (
        <p role="alert" className="rounded-[10px] border border-danger/40 px-3 py-2 text-sm text-danger">
          {connectionError}
        </p>
      ) : done ? (
        <p>
          설정이 이미 끝났습니다.{" "}
          <Link href="/login" className="text-accent underline underline-offset-2">
            로그인하기
          </Link>
        </p>
      ) : (
        <SetupForm />
      )}
    </main>
  );
}
