"use client";

import { useState } from "react";

// Content-Disposition 에서 파일 이름을 꺼낸다. filename*(UTF-8) 을 먼저 본다.
function fileNameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // 잘못된 인코딩이면 아래 기본 이름으로 넘어간다.
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : fallback;
}

export function LedgerExportButton({ year }: { year: number }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/ledger/export?year=${year}`, { cache: "no-store" });
      if (!res.ok) {
        let message = "엑셀 파일을 내려받지 못했습니다.";
        if (res.status === 401) message = "로그인이 만료되었습니다. 다시 로그인해 주세요.";
        else if (res.status === 403) message = "회계담당만 엑셀을 내려받을 수 있습니다.";
        throw new Error(message);
      }
      const blob = await res.blob();
      const name = fileNameFromDisposition(
        res.headers.get("Content-Disposition"),
        `ledger_${year}.xlsx`,
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "엑셀 파일을 내려받지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={download}
        disabled={loading}
        aria-busy={loading}
        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-accent shadow-sm disabled:opacity-60"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className="h-4 w-4 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10 3v9m0 0 3.5-3.5M10 12 6.5 8.5M4 15.5h12" />
        </svg>
        {loading ? (
          "생성 중..."
        ) : (
          <>
            <span className="sm:hidden">엑셀 내보내기</span>
            <span className="hidden sm:inline">{year}년 엑셀 내보내기</span>
          </>
        )}
      </button>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
