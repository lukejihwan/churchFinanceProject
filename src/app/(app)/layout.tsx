import Link from "next/link";
import { getLedgerContext, isTreasurer, ROLE_LABELS } from "@/lib/ledger";
import { LedgerSwitcher } from "@/components/ledger-switcher";
import { logout } from "@/app/login/actions";
import { NavLinks } from "@/components/nav-links";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getLedgerContext();

  return (
    <div className="app-shell mx-auto min-h-dvh max-w-4xl pb-28">
      <header className="sticky top-0 z-10 border-b border-line bg-bg/95 backdrop-blur pt-[env(safe-area-inset-top)]">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          {ctx.ledgers.length > 1 || ctx.canCreateLedger ? (
            <LedgerSwitcher ledgers={ctx.ledgers} currentId={ctx.ledgerId} canCreateLedger={ctx.canCreateLedger} />
          ) : (
            <Link href="/" className="text-lg font-bold">
              {ctx.ledgerName} 장부
            </Link>
          )}
          <div className="flex items-center gap-3 text-sm text-muted">
            <Link href="/account" className="underline-offset-2 hover:underline" aria-label="내 계정">
              {ctx.userName}
              <span className="ml-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">
                {ROLE_LABELS[ctx.role]}
              </span>
            </Link>
            <form action={logout}>
              <button type="submit" className="underline underline-offset-2">
                로그아웃
              </button>
            </form>
          </div>
        </div>
        <NavLinks treasurer={isTreasurer(ctx.role)} />
      </header>

      {children}
    </div>
  );
}
