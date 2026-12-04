// 이름(로그인 아이디) 검사. 문제가 있으면 안내 문구, 없으면 null.
export function validateName(name: string): string | null {
  if (!name) return "이름을 입력하세요.";
  if (name.includes("@")) return "이름에는 @를 쓸 수 없습니다.";
  if (name.length > 30) return "이름은 30자 이하로 입력하세요.";
  return null;
}

// DB 오류를 이름 변경 안내 문구로 바꾼다
export function nameErrorMessage(message: string): string {
  if (message.includes("profiles_name_unique") || message.includes("duplicate key")) {
    return "이미 다른 사람이 쓰는 이름입니다. 동명이인이면 '김수연2'처럼 구분해 주세요.";
  }
  return message;
}

export const MIN_PASSWORD_LENGTH = 4;

// 회계담당이 비밀번호를 초기화할 때 쓰는 값 (계정 만들 때 기본값과 같음)
export const RESET_PASSWORD = "1111";
