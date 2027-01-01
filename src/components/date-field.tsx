"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import {
  checkDateDigits,
  dateDigits,
  digitsFromIso,
  formatDateDigits,
  formatFullDayLabel,
} from "@/lib/date-input";

type Props = {
  id: string;
  name: string;
  /** 처음 값 (YYYY-MM-DD) */
  defaultValue: string;
  /** 고를 수 있는 가장 늦은 날짜 (YYYY-MM-DD). 청구 화면은 오늘을 넘겨 미래 날짜를 막는다. */
  max?: string;
  min?: string;
  required?: boolean;
  /** max 를 넘긴 날짜에 보여 줄 문구 */
  afterMaxMessage?: string;
};

/**
 * 키보드로 날짜를 입력하는 칸.
 * - 숫자 8자리(예: 20261230)를 치면 2026-12-30 으로 보여 준다. 2026-12-30, 2026.12.30, 2026/12/30 붙여넣기도 받는다.
 * - 오른쪽 달력 버튼으로 기본 달력에서도 고를 수 있다.
 * - 아래에 읽은 날짜를 한글로 보여 주고, 잘못된 날짜면 빨간 안내를 띄우고 저장을 막는다.
 * - 서버로는 숨긴 칸(name)으로 YYYY-MM-DD 를 보낸다.
 */
export function DateField({ id, name, defaultValue, max, min, required, afterMaxMessage }: Props) {
  const autoId = useId();
  const hintId = `${id}-hint-${autoId}`;
  const [digits, setDigits] = useState(() => digitsFromIso(defaultValue));
  const [touched, setTouched] = useState(false);
  const textRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const caretRef = useRef<number | null>(null);

  const text = formatDateDigits(digits);
  const check = checkDateDigits(digits, { min, max });
  const iso = check.status === "ok" ? check.iso : "";

  let message = "";
  let isError = false;
  if (check.status === "ok") {
    message = formatFullDayLabel(check.iso);
  } else if (check.status === "invalid") {
    message = "없는 날짜예요. 예: 20261230";
    isError = true;
  } else if (check.status === "after-max") {
    message = afterMaxMessage ?? `${formatFullDayLabel(max ?? check.iso)} 이후 날짜는 입력할 수 없어요`;
    isError = true;
  } else if (check.status === "before-min") {
    message = `${formatFullDayLabel(min ?? check.iso)} 이전 날짜는 입력할 수 없어요`;
    isError = true;
  } else if (touched) {
    // 입력하다 만 상태: 칸을 벗어났거나 저장을 눌렀을 때만 알린다.
    message = check.status === "empty" ? "날짜를 입력해 주세요. 예: 20261230" : "날짜를 8자리로 입력해 주세요. 예: 20261230";
    isError = true;
  }

  // 잘못된 값이면 브라우저가 저장을 막고, 날짜 칸으로 커서를 옮긴다.
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    if (check.status === "ok") el.setCustomValidity("");
    else if (check.status === "invalid") el.setCustomValidity("없는 날짜예요. 예: 20261230");
    else if (check.status === "after-max") el.setCustomValidity(afterMaxMessage ?? "입력할 수 없는 날짜예요.");
    else if (check.status === "before-min") el.setCustomValidity("입력할 수 없는 날짜예요.");
    else el.setCustomValidity("날짜를 8자리로 입력해 주세요. 예: 20261230");
  }, [check.status, afterMaxMessage]);

  // 입력 중간에 고쳐도 커서가 튀지 않도록, 커서 앞의 숫자 개수를 기준으로 위치를 되돌린다.
  useLayoutEffect(() => {
    const el = textRef.current;
    const want = caretRef.current;
    if (!el || want === null) return;
    caretRef.current = null;
    let pos = 0;
    let seen = 0;
    while (pos < el.value.length && seen < want) {
      if (/\d/.test(el.value[pos])) seen++;
      pos++;
    }
    el.setSelectionRange(pos, pos);
  });

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const el = event.currentTarget;
    const raw = el.value;
    const caret = el.selectionStart ?? raw.length;
    let next = dateDigits(raw);
    let digitsBefore = dateDigits(raw.slice(0, caret)).length;
    const inputType = (event.nativeEvent as InputEvent).inputType ?? "";

    // 하이픈만 지운 경우(숫자 개수가 그대로)에는 하이픈 옆 숫자 하나를 함께 지운다.
    if (next === digits && raw.length < text.length) {
      // 앞으로 지우기(Delete 키)일 때만 뒤 숫자를, 그 밖에는 앞 숫자를 지운다.
      const backward = inputType !== "deleteContentForward" && digitsBefore > 0;
      if (backward) {
        next = digits.slice(0, digitsBefore - 1) + digits.slice(digitsBefore);
        digitsBefore -= 1;
      } else if (digitsBefore < digits.length) {
        next = digits.slice(0, digitsBefore) + digits.slice(digitsBefore + 1);
      }
    }
    // 9번째 숫자부터는 받지 않는다 (dateDigits 가 8자리까지만 남긴다).
    digitsBefore = Math.min(digitsBefore, next.length);
    caretRef.current = digitsBefore;
    setDigits(next);
  };

  const onBlur = () => {
    setTouched(true);
  };

  // 아이콘 위를 덮은 기본 날짜 칸을 누르면 기본 달력을 연다. 브라우저가 스스로 열지 못하는 경우를 위한 보조.
  const openPicker = () => {
    try {
      pickerRef.current?.showPicker?.();
    } catch {
      // 이미 열려 있거나 지원하지 않으면 브라우저 기본 동작에 맡긴다.
    }
  };

  const applyPicked = (value: string) => {
    const picked = digitsFromIso(value);
    if (!picked) return;
    setDigits(picked);
    setTouched(false);
  };

  return (
    <div className="grid gap-1.5">
      <div className="relative">
        <input
          ref={textRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          enterKeyHint="next"
          placeholder="예: 20261230"
          className={`field num pr-14 ${isError ? "border-danger" : ""}`}
          value={text}
          onChange={onChange}
          onBlur={onBlur}
          onInvalid={() => setTouched(true)}
          aria-describedby={hintId}
          aria-invalid={isError || undefined}
          required={required}
          maxLength={14}
        />
        {/* 서버로 보내는 값: 올바른 날짜일 때만 YYYY-MM-DD, 아니면 빈 값 */}
        <input type="hidden" name={name} value={iso} />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-[10px] text-muted"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M3 10h18M8 3v4M16 3v4" />
          </svg>
        </span>
        {/* 달력 아이콘 위에 투명하게 덮은 기본 날짜 칸. 누르면(터치하면) 기본 달력이 열린다. */}
        <input
          ref={pickerRef}
          type="date"
          aria-label="달력에서 날짜 선택"
          value={check.status === "ok" || check.status === "after-max" || check.status === "before-min" ? check.iso : ""}
          min={min}
          max={max}
          onChange={(e) => applyPicked(e.target.value)}
          onClick={openPicker}
          className="absolute inset-y-0 right-0 w-12 cursor-pointer opacity-0"
        />
      </div>
      <p
        id={hintId}
        aria-live="polite"
        className={`min-h-5 text-sm ${isError ? "text-danger" : "text-muted"} ${message ? "" : "invisible"}`}
      >
        {message || "\u00a0"}
      </p>
    </div>
  );
}
