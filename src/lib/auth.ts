// Supabase 로그인은 비밀번호 최소 6자를 요구한다.
// 사용자는 "1111"처럼 짧은 비밀번호를 쓰므로, 실제로 저장되는 비밀번호에는 고정 접미사를 붙인다.
// 로그인, 비밀번호 변경, 계정 생성(스크립트)에서 모두 이 함수를 거쳐야 한다.
export const PASSWORD_SUFFIX = "::church-ledger";

export function toAuthPassword(password: string): string {
  return `${password}${PASSWORD_SUFFIX}`;
}
