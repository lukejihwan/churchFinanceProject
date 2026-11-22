"use client";

import { useTransition, type FormEvent } from "react";

// React 19 는 <form action={...}> 이 끝나면 입력칸을 비운다.
// 오류가 났을 때 사용자가 처음부터 다시 입력하지 않도록, 직접 제출해서 입력값을 유지한다.
export function useKeepFormSubmit(formAction: (formData: FormData) => void) {
  const [, startTransition] = useTransition();
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const formData = new FormData(event.currentTarget, submitter);
    startTransition(() => formAction(formData));
  };
}
