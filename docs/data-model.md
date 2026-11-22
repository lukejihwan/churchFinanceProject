# 데이터 구조 (1단계)

스키마: `supabase/migrations/20261117000000_init.sql`
테스트: `supabase/tests/rls_test.sql`

## 테이블

| 테이블 | 내용 |
|---|---|
| `ledgers` | 장부(부서). 회계연도 시작 월(기본 12월) |
| `profiles` | 사용자. `name`이 로그인 아이디(대소문자 무시, 중복 불가), `login_email`은 내부용 |
| `ledger_members` | 장부 구성원과 권한(`admin` / `treasurer` / `member`) |
| `categories` | 계층형 항목 (`시심나/운영비/CM모임/4CM`). 사용 중인 항목은 삭제 대신 숨김 |
| `category_claimants` | 항목별 청구자 지정. 조회 범위 `own`(본인 청구만) / `category`(항목 전체) |
| `transaction_kinds` | 거래 유형. 행을 추가해서 확장 |
| `transactions` | 거래와 청구 |
| `audit_log` | 변경 이력(자동 기록, 회계 담당만 조회) |

## 거래 유형

| 코드 | 이름 | 방향 | 항목 | 집계 | 입력자 사용 |
|---|---|---|---|---|---|
| `budget` | 예산수령 | 수입 | 필수 | 포함 | ✕ |
| `dues` | 회비 | 수입 | 필수 | 포함 | ✕ |
| `income` | 기타수입 | 수입 | 필수 | 포함 | ✕ |
| `expense` | 지출 | 지출 | 필수 | 포함 | ○ |
| `refund` | 환불 | 양방향 | 필수 | 포함 | ✕ |
| `transfer` | 이체 | 양방향 | 없음 | **제외** (잔액에만 반영) | ✕ |

## 청구 흐름

```
입력자 청구 ──▶ pending(승인 대기) ──▶ approved(이체 대기) ──▶ completed(완료, 이체일 입력)
                   │  ▲
                   ▼  │ 입력자가 고치면 다시 승인 대기
                rejected(반려, 사유 기록)
```

- 날짜는 두 가지입니다. `occurred_on`은 사용일(영수증 날짜), `posted_on`은 통장 반영일(회계 담당의 이체일)입니다.
- 장부 잔액은 `completed` 거래만 `posted_on` 순서로 계산합니다.
- 회계 담당이 직접 입력하는 거래(예산수령 등)는 바로 `completed`로 저장하고, 반영일을 비워두면 거래일로 채웁니다.

## 권한

| | 관리자 | 회계 담당 | 입력자 |
|---|---|---|---|
| 계정 생성, 권한 변경 | ○ | | |
| 이름(아이디) 변경 | 모든 구성원 | 본인 | 본인 |
| 항목 관리, 청구자 지정 | ○ | ○ | |
| 장부 전체·누적 잔액 조회 | ○ | ○ | |
| 거래 조회 | 전체 | 전체 | 본인 청구 + (`category` 지정 항목의 거래) |
| 남은 예산 조회 | ○ | ○ | 지정 항목만 (`my_claim_categories`) |
| 입력 | 모든 유형 | 모든 유형 | 지정 항목의 지출 청구만 |
| 수정 | ○ | ○ | 승인 전 본인 청구만 |
| 승인, 반려, 이체 처리 | ○ | ○ | |
| 삭제 | 숨김만 가능, 물리 삭제 불가 | | |

권한은 DB(RLS와 트리거)에서 강제합니다. 화면을 우회해서 API를 직접 호출해도 같은 규칙이 적용됩니다.

## 로그인

- 관리자가 이름과 초기 비밀번호로 계정을 만듭니다. 서버가 service role로 Supabase Auth 계정을 만들면서 내부 이메일을 자동으로 붙이고, 같은 요청에서 장부 구성원으로 등록합니다.
- 로그인 화면은 `resolve_login_email(이름)`으로 내부 이메일을 찾은 뒤 비밀번호로 로그인합니다.
- 비밀번호는 본인이 바꿀 수 있고, 관리자가 초기화할 수 있습니다(서버에서 처리).

## 테스트 실행 (로컬 PostgreSQL 15 이상)

```bash
createdb ledger_test
psql -d ledger_test -f supabase/tests/supabase_stub.sql
psql -d ledger_test -f supabase/migrations/20261117000000_init.sql
psql -d ledger_test -v ON_ERROR_STOP=1 -f supabase/tests/rls_test.sql
```

`supabase_stub.sql`은 Supabase의 `auth` 스키마와 역할을 흉내 내는 테스트 전용 파일입니다. 실제 Supabase 프로젝트에는 적용하지 마세요.
