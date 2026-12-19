"use client";

import { useEffect, useRef, useState } from "react";
import { RECEIPT_ACCEPT } from "@/lib/receipts-upload";

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i;

// 일부 기기에서는 사진의 type 이 비어 있어서 확장자로도 판단한다.
function isImageFile(f: File) {
  if (f.type === "application/pdf") return false;
  return f.type.startsWith("image/") || (!f.type && IMAGE_EXT.test(f.name));
}

function isPdfFile(f: File) {
  return f.type === "application/pdf" || /\.pdf$/i.test(f.name);
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

// 고른 파일마다 미리보기용 임시 주소를 만든다. 목록에서 빠지거나 화면을 떠나면 주소를 해제해 메모리를 돌려준다.
function useObjectUrls(files: File[]) {
  const [urls, setUrls] = useState<Map<File, string>>(new Map());
  const cache = useRef(new Map<File, string>());

  useEffect(() => {
    const prev = cache.current;
    const next = new Map<File, string>();
    for (const f of files) {
      if (!isImageFile(f)) continue;
      next.set(f, prev.get(f) ?? URL.createObjectURL(f));
    }
    for (const [f, url] of prev) {
      if (next.get(f) !== url) URL.revokeObjectURL(url);
    }
    cache.current = next;
    setUrls(next);
  }, [files]);

  // 화면을 떠날 때 남은 주소를 모두 해제한다.
  useEffect(
    () => () => {
      for (const url of cache.current.values()) URL.revokeObjectURL(url);
      cache.current = new Map();
    },
    [],
  );

  return urls;
}

// 영수증 파일 고르기: 사진 찍기/앨범/파일. 사진은 썸네일로 보여주고 누르면 크게 볼 수 있다. PDF 는 이름·크기로 보여준다.
export function ReceiptPicker({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const urls = useObjectUrls(files);
  // 크게 보기: 고른 파일 자체를 기억해서, 그 사이 목록이 바뀌어도 엉뚱한 사진을 보여주지 않는다.
  const [viewing, setViewing] = useState<File | null>(null);
  const viewingUrl = viewing && files.includes(viewing) ? urls.get(viewing) : undefined;

  const images = files.map((f, i) => ({ f, i })).filter(({ f }) => isImageFile(f));
  const others = files.map((f, i) => ({ f, i })).filter(({ f }) => !isImageFile(f));
  const remove = (i: number) => onChange(files.filter((_, j) => j !== i));

  return (
    <div className="grid gap-2">
      <input
        ref={inputRef}
        id="receipt-files"
        type="file"
        accept={RECEIPT_ACCEPT}
        multiple
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          onChange([...files, ...picked]);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="rounded-[10px] border border-dashed border-accent bg-accent-soft px-4 py-3 font-semibold text-accent"
      >
        + 영수증 사진·파일 추가
      </button>

      {images.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {images.map(({ f, i }) => (
            <li key={`${f.name}-${f.lastModified}-${i}`} className="relative overflow-hidden rounded-xl border border-line bg-surface">
              <button
                type="button"
                onClick={() => setViewing(f)}
                className="block w-full"
                aria-label={`${f.name} 크게 보기`}
              >
                <ImageThumb src={urls.get(f)} name={f.name} />
              </button>
              <button
                type="button"
                onClick={() => remove(i)}
                className="absolute right-1 top-1 grid size-7 place-content-center rounded-full bg-black/60 text-sm leading-none text-white shadow"
                aria-label={`${f.name} 빼기`}
              >
                ✕
              </button>
              <p className="truncate px-1.5 py-1 text-xs text-muted" title={f.name}>
                {f.name}
              </p>
            </li>
          ))}
        </ul>
      )}

      {others.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {others.map(({ f, i }) => (
            <li key={`${f.name}-${f.lastModified}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-bg px-3 py-2">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${
                    isPdfFile(f) ? "bg-danger/10 text-danger" : "bg-surface text-muted"
                  }`}
                >
                  {isPdfFile(f) ? "PDF" : "파일"}
                </span>
                <span className="min-w-0 truncate">{f.name}</span>
                <span className="num shrink-0 text-xs text-muted">{formatSize(f.size)}</span>
              </span>
              <button
                type="button"
                onClick={() => remove(i)}
                className="shrink-0 text-muted underline underline-offset-2"
                aria-label={`${f.name} 빼기`}
              >
                빼기
              </button>
            </li>
          ))}
        </ul>
      )}

      {viewing && viewingUrl && <ImageLightbox src={viewingUrl} name={viewing.name} onClose={() => setViewing(null)} />}
    </div>
  );
}

// 썸네일. 브라우저가 그리지 못하는 형식(일부 HEIC 등)은 사진 표시로 대신한다.
function ImageThumb({ src, name }: { src?: string; name: string }) {
  const [failedSrc, setFailedSrc] = useState<string>();
  if (!src || failedSrc === src) {
    return (
      <span className="grid aspect-square w-full place-content-center gap-1 bg-bg px-1 text-center text-xs text-muted">
        <span className="text-2xl" aria-hidden>
          🖼️
        </span>
        {src ? "미리보기 불가" : "사진"}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={name} className="aspect-square w-full bg-bg object-cover" onError={() => setFailedSrc(src)} />
  );
}

// 크게 보기: 배경 누르기, 닫기 버튼, Esc 로 닫는다. 모바일·PC 모두 화면에 맞춰 보여준다.
function ImageLightbox({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    closeRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-label={`${name} 크게 보기`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-black/85 p-0 text-white backdrop:bg-black/85 open:grid open:place-items-center"
    >
      <div className="flex h-dvh w-screen flex-col" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <span className="min-w-0 truncate text-sm text-white/80">{name}</span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-full bg-white/15 px-3 py-1.5 text-sm font-semibold text-white"
            aria-label="크게 보기 닫기"
          >
            닫기 ✕
          </button>
        </div>
        <div
          className="flex min-h-0 flex-1 items-center justify-center px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8"
          onClick={(e) => e.target === e.currentTarget && onClose()}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={name} className="max-h-full max-w-full rounded-lg object-contain" />
        </div>
      </div>
    </dialog>
  );
}
