# PRD: 새 장부 만들기 화면 (New Ledger Creation UI)

## 1. 개요 (Introduction / Overview)

현재 앱에는 새 장부(부서)를 만드는 화면이 없다. `/setup` 페이지는 맨 처음 장부가 0개일 때 최초 1개만 만드는 용도이고,
이후 장부를 추가하려면 Supabase SQL Editor에서 직접 `insert` 해야 한다.

이 기능은 상단 장부 전환 메뉴 맨 아래에 **`+ 새 장부 만들기`** 를 두고, 장부 이름만 입력하면 새 장부를 만든 뒤
바로 그 새 장부로 전환되게 한다. DB에는 이미 장부 생성 함수 `public.create_ledger` 가 있지만 전체 관리자만 호출할 수 있으므로,
**기존 장부의 회계담당**도 만들 수 있도록 권한을 넓히는 마이그레이션을 함께 적용한다.

## 2. 목표 (Goals)

- 전체 관리자와 기존 장부의 회계담당이 앱 안에서 직접 새 장부(부서)를 만들 수 있다.
- 회계담당이 새 장부를 만들면, 만든 사람이 곧바로 그 새 장부의 회계담당이 되어 항목·구성원을 관리할 수 있다.
- 생성 직후 새 장부로 바로 전환된다.
- 입력자(member)는 새 장부를 만들 수 없고, 메뉴에도 버튼이 보이지 않는다.
- 모바일·PC 모두에서 장부 전환 메뉴를 편하게 쓸 수 있다.

## 3. 사용자 스토리 (User Stories)

### US-001: DB 생성 권한 확장
**설명:** 회계담당으로서, 전체 관리자에게 부탁하지 않고 새 부서 장부를 직접 만들고 싶다.

**완료 조건:**
- [ ] `public.create_ledger` 를 전체 관리자 또는 어느 한 부서에서라도 `role = 'treasurer'` 인 사용자가 호출할 수 있다.
- [ ] 그 외 사용자(입력자, 비로그인)는 오류로 거부된다.
- [ ] 이름이 비어 있거나 공백뿐이면 거부되고, 회계연도 시작 월이 1~12 밖이면 거부된다.
- [ ] 회계담당이 만들면 새 장부의 `ledger_members` 에 만든 사람이 `treasurer` 로 들어간다.
- [ ] 전체 관리자가 만들면 기존처럼 구성원으로 넣지 않는다(전체 관리자는 모든 장부에 접근 가능).
- [ ] 기존 `ledger_members_guard` 트리거와 변경 이력(`audit_log`) 기록이 깨지지 않는다.

### US-002: 장부 전환 메뉴
**설명:** 사용자로서, 상단에서 장부를 바꾸고 새 장부 만들기로 이동하고 싶다.

**완료 조건:**
- [ ] 볼 수 있는 장부가 둘 이상이거나 새 장부를 만들 수 있으면, 상단에 현재 장부 이름 + 펼침 화살표 버튼이 보인다.
- [ ] 입력자가 장부 하나만 볼 수 있으면 기존처럼 제목 링크(`<Link href="/">`)만 보인다.
- [ ] 메뉴를 열면 볼 수 있는 장부 목록이 나오고, 하나를 누르면 기존과 같이 그 장부로 전환된다.
- [ ] 현재 장부는 강조 표시(✓)로 구분된다.
- [ ] 새 장부를 만들 수 있으면 목록 아래에 구분선과 `+ 새 장부 만들기` 가 보이고, 누르면 `/ledgers/new` 로 이동한다.
- [ ] 바깥 클릭, Esc 키, 항목 선택 시 메뉴가 닫힌다.
- [ ] 모바일에서 항목 높이가 40px 이상이고, 좁은 화면에서도 메뉴가 화면 밖으로 넘치지 않는다.

### US-003: 새 장부 만들기 화면
**설명:** 회계담당으로서, 장부 이름만 입력해 새 장부를 만들고 싶다.

**완료 조건:**
- [ ] `/ledgers/new` 는 새 장부를 만들 수 있는 사람만 들어올 수 있고, 아니면 `/` 로 이동한다.
- [ ] 입력 칸은 **장부 이름** 하나뿐이다(필수, 앞뒤 공백 제거, 최대 50자, 예시 `예: 청년부, 아동부`). 회계연도 입력은 보이지 않는다(DB 기본값 12 사용).
- [ ] `만들기` 버튼은 처리 중 `만드는 중...` 으로 바뀌고 비활성화되어 중복 클릭을 막는다. `취소` 는 `/` 로 돌아간다.
- [ ] 서버 액션도 권한을 다시 확인하고, 실패하면 이해하기 쉬운 한국어 오류를 화면에 보여 준다.
- [ ] 성공하면 기존 장부 전환과 같은 쿠키(`ledger_id`)로 새 장부를 선택하고, `/` 로 이동해 새 장부가 보인다.

## 4. 기능 요구사항 (Functional Requirements)

1. 마이그레이션 `supabase/migrations/20261220000000_allow_treasurer_create_ledger.sql` 로 `public.create_ledger(p_name text, p_fiscal_year_start_month int default 12)` 를 교체한다.
2. `src/lib/ledger.ts` 의 `LedgerContext` 에 `canCreateLedger: boolean` 을 추가한다(전체 관리자 또는 어느 부서에서든 회계담당).
3. `src/app/(app)/layout.tsx` 는 `ctx.ledgers.length > 1 || ctx.canCreateLedger` 일 때 `LedgerSwitcher` 를 보여 준다.
4. `src/components/ledger-switcher.tsx` 를 모바일·PC 공용 드롭다운 메뉴로 바꾸고, `canCreateLedger` 일 때 `+ 새 장부 만들기` 를 넣는다.
5. `src/app/(app)/ledgers/new/page.tsx`, `new-ledger-form.tsx`, `actions.ts` 를 추가한다.
6. 서버 액션은 `supabase.rpc("create_ledger", { p_name: name })` 를 호출하고, 성공 시 쿠키 설정 → `revalidatePath("/", "layout")` → `redirect("/")` 한다.

## 5. 제외 범위 (Non-Goals)

- 장부 이름 변경·삭제 화면
- 회계연도 시작 월 입력·설정 화면 (DB 기본값 12 사용)
- 새 장부를 만들 때 기존 장부의 항목·구성원 복사
- 입력자에게 생성 권한 부여

## 6. 디자인 고려 사항 (Design Considerations)

- 기존 화면(`/transactions/new`, `/categories`, `/setup`)의 카드·입력칸(`.field`)·버튼 스타일을 따른다.
- 드롭다운은 기존 제목과 같은 굵은 글씨로 현재 장부 이름을 보여 주고, `+ 새 장부 만들기` 는 강조색으로 은은하게 구분한다.

## 7. 기술 고려 사항 (Technical Considerations)

- `create_ledger` 는 `security definer` 라 RLS 를 거치지 않으므로 권한 검사를 함수 안에서 한다.
- `ledger_members_guard()` 는 INSERT 시 권한을 검사하지 않으므로(막는 것은 부서·사람 변경, 마지막 회계담당 해제뿐) 트리거를 바꾸지 않아도 된다.
- `ledger_members` 의 변경은 `audit_ledger_members` 트리거로 변경 이력에 남는다.
- `create_ledger` 실행 권한은 로그인한 사용자(`authenticated`)와 `service_role` 에만 둔다.
- DB 함수의 권한 기준과 앱의 `canCreateLedger` 기준을 같게 유지한다.

## 8. 성공 기준 (Success Metrics)

- 회계담당이 Supabase 없이 앱에서 새 장부를 만들고 바로 관리를 시작할 수 있다.
- 입력자에게는 새 장부 만들기 경로가 보이지 않고, 직접 주소를 입력해도 `/` 로 돌아간다.

## 9. 미해결 질문 (Open Questions)

- 없음 (핵심 질문 3가지: 기존 장부 회계담당도 생성 가능 / 상단 장부 전환 목록 맨 아래 / 이름만 입력 후 새 장부로 전환 — 모두 확정됨)
