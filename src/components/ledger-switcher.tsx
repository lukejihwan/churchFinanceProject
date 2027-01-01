"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LedgerSummary } from "@/lib/ledger";
import { selectLedger } from "@/app/(app)/ledger-actions";

// 상단의 부서(장부) 선택 메뉴.
// 볼 수 있는 부서가 둘 이상이거나, 새 장부를 만들 수 있는 사람에게 보인다.
export function LedgerSwitcher({
  ledgers,
  currentId,
  canCreateLedger,
}: {
  ledgers: LedgerSummary[];
  currentId: string;
  canCreateLedger: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const pathname = usePathname();
  const current = ledgers.find((l) => l.id === currentId);

  // 다른 화면으로 이동하면 메뉴를 닫는다
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function handleSelectLedger(ledgerId: string) {
    setOpen(false);
    if (ledgerId === currentId) return;
    const formData = new FormData();
    formData.set("ledger_id", ledgerId);
    startTransition(async () => {
      await selectLedger(formData);
    });
  }

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={buttonRef}
        type="button"
        disabled={isPending}
        aria-busy={isPending}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`현재 장부: ${current?.name ?? ""} 장부. 장부 선택 메뉴 열기`}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-10 max-w-[11rem] items-center gap-1 rounded-lg px-2 py-1 text-left text-lg font-bold hover:bg-surface disabled:opacity-60 sm:max-w-[16rem]"
      >
        <span className="truncate">{current?.name ?? "장부"} 장부</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="currentColor"
          className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.06l3.71-3.83a.75.75 0 1 1 1.08 1.04l-4.25 4.39a.75.75 0 0 1-1.08 0L5.21 8.27a.75.75 0 0 1 .02-1.06Z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="장부 선택"
          className="absolute left-0 top-full z-20 mt-1 w-60 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-lg"
        >
          {ledgers.map((l) => {
            const isCurrent = l.id === currentId;
            return (
              <button
                key={l.id}
                type="button"
                role="menuitem"
                aria-current={isCurrent ? "true" : undefined}
                onClick={() => handleSelectLedger(l.id)}
                className={`flex min-h-10 w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-accent-soft ${
                  isCurrent ? "font-semibold text-accent" : ""
                }`}
              >
                <span className="truncate">{l.name}</span>
                {isCurrent && (
                  <span aria-hidden="true" className="shrink-0 text-accent">
                    ✓
                  </span>
                )}
                {isCurrent && <span className="sr-only">(현재 장부)</span>}
              </button>
            );
          })}
          {canCreateLedger && (
            <>
              <div role="separator" className="my-1 border-t border-line" />
              <Link
                href="/ledgers/new"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex min-h-10 w-full items-center px-3 py-2 text-accent hover:bg-accent-soft"
              >
                + 새 장부 만들기
              </Link>
            </>
          )}
        </div>
      )}
    </div>
  );
}
