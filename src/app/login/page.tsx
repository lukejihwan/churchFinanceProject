import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ setup?: string }>;
}) {
  const { setup } = await searchParams;
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center gap-8 px-4 py-10">
      <div className="grid gap-1">
        <h1 className="text-2xl font-bold">교회 장부</h1>
        <p className="text-sm text-muted">관리자에게 받은 이름과 비밀번호로 로그인하세요.</p>
      </div>
      {setup && (
        <p role="status" className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
          장부와 관리자 계정을 만들었습니다. 방금 정한 이름과 비밀번호로 로그인하세요.
        </p>
      )}
      <LoginForm />
    </main>
  );
}
