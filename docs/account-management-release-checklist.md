# 계정 관리 보완: 삭제 계약과 배포 전 점검

> 이 문서는 1차 점검 시점의 기록입니다. 회원 탈퇴의 최신 정책·검증·배포 순서는 [공유 데이터 삭제 정책](shared-data-deletion-policy.md)을 따릅니다.

작성: 2026-11-29. 공유 정책 확정 후의 현재 동작과 검증은 [공유 데이터 삭제 정책](shared-data-deletion-policy.md)을 함께 확인합니다. 운영 DB 적용, 실제 계정 삭제, AAB 생성, staging/commit/push는 수행하지 않음.

## 서버 삭제 구조

`supabase/migrations/20261128090000_add_delete_my_account.sql`의 `delete_my_account(p_expected_user_id)`를 인증된 사용자가 호출합니다. 삭제 대상은 반드시 `auth.uid()`이며 파라미터는 현재 계정 일치 확인용입니다. anon/PUBLIC/service_role에 RPC 실행을 허용하지 않습니다. 관리자 키와 Auth Admin API를 앱에서 사용하지 않습니다. Edge Function은 필요하지 않습니다.

PostgREST가 JWT 서명을 검증하고 SQL은 인증 역할·subject·대상 일치를 다시 검사합니다. 서버 함수는 고정 search_path를 사용하고 catalog에서 얻은 식별자만 인용합니다. auth.users와 FK 관계를 가진 테이블 및 공유 관계 검사 대상 테이블을 잠근 뒤, 영향받는 실제 행의 소유자와 cascade를 검사합니다. 잠금 경합/SQL 실패는 rollback되므로 재시도할 수 있습니다. 계정 삭제와 본인 push outbox 삭제는 한 DB 트랜잭션입니다. 이미 삭제된 본인 계정에 대해서도 남은 계약을 검사하고 재시도 확인을 반환합니다. 클라이언트는 서버가 반환한 status/user_id를 검증하기 전 성공을 표시하거나 로컬 데이터를 지우지 않습니다.

## 테이블별 확인 결과

| 데이터 | 저장소 근거 | 이번 처리 |
| --- | --- | --- |
| auth.users / 내부 인증 데이터 | Supabase 관리 schema. 운영 FK/권한 UNKNOWN | 본인 auth.users 삭제; 내부 연결은 실제 FK 검사 대상 |
| profiles | 초기 생성 SQL 없음. 후속 migration에서 참조만 확인 | id 소유권과 auth.users까지 cascade 검사; 미확인/누락 시 중단 |
| 사용자 설정·개인 일정·메모·급여·초과근무 | 현재 로컬 계정별 저장소 | 성공 후 해당 사용자 prefix만 정리. 알 수 없는 서버 설정 테이블은 검토 필요 |
| together_spaces / memberships | 초기 DDL 없음; 기존 leave 함수는 owner 나가기 금지, UI는 owner 그룹 삭제/member 나가기 구분 | 일반 멤버 자동 나가기, 활성 일반 멤버 중 joined_at/UUID 순 승계, 단독 그룹 삭제. 권한/기존 자료 충돌만 중단 |
| shared_events / participants / share_policies / invitations | 초기 DDL 없음. update/leave 등 후속 계약만 있음 | 본인 참여·공유 설정 연결 제거, 타인 작성 일정 보존. 사용 중인 본인 작성 일정의 작성자 계약 충돌은 보류 |
| user_day_off_projections / sync_state | 20260824130000, profiles → CASCADE | 실제 row 소유권·FK 검사 후 본인 연결 데이터 삭제 |
| user_availability_projections / sync_state | 20260826140000, profiles → CASCADE | 동일 |
| user_shift_schedule_projections / sync_state | 20260923130000, profiles → CASCADE | 동일 |
| shift_presets / shift_preset_shares | 20260902130000, created_by → auth CASCADE; claimed_by → SET NULL | 공개 철회 후 본인 원본·코드·candidate 삭제. 타인 receipt가 cascade되거나 타인 단일 코드가 재개방되는 경우는 충돌로 보류 |
| shift_preset_candidates / claims / verifications | 20260928130000, auth/preset/share CASCADE | 본인 행만 허용. 다른 작성자/사용자의 행이 영향받으면 중단 |
| beta_feedback | 20260925140527, user_id → auth CASCADE | 본인 앱 내 피드백 삭제. 이메일 문의는 별도 요청 |
| user_push_tokens | 20261013170000, user_id → auth CASCADE | 본인 토큰 삭제 |
| together_shared_event_push_outbox | 같은 migration, FK 없음 | actor_id가 본인인 대기 행만 명시적으로 삭제 |
| user_entitlements / entitlement_code_redemptions | 20260928140000, user_id → auth CASCADE | 본인 이용권·사용 이력 삭제 |
| entitlement_codes / preset_requests | 사용자 소유 계정 FK 없음 | 서비스 공통 코드·집계는 유지. 코드 사용 카운터를 되돌리지 않음 |
| 알 수 없는 FK·추가 사용자 테이블·삭제 trigger | 운영 catalog UNKNOWN | 추측하여 삭제하지 않고 계약 검증 실패로 중단 |

초기 profiles/그룹/공동 일정 schema 및 실제 서버 권한은 확보하지 못했습니다. 위 표는 운영 schema를 전수 검증했다고 의미하지 않습니다. 카탈로그 검사와 synthetic schema 테스트만으로 운영 적용을 승인하지 않습니다.

## 공유 정책 확정 및 남은 계약 충돌

일반 멤버 자동 나가기, 소유자의 결정적 활성 멤버 승계, 본인만 있는 그룹 삭제, 공개 프리셋 철회·원본 정리는 확정되어 기존 RPC에 구현했습니다. 그룹 참여/공개 프리셋 보유 자체로 차단하지 않습니다.

기존 작성자 UUID 필수·NULL 비교 권한 검사, 단독 그룹의 타인 자료, 프리셋 타인 claim/verification cascade와 단일 코드 수신자 NULL=미사용 상태는 별도 계약 충돌입니다. 이 경우 전체 rollback 후 안내하며 FK/RLS를 임의 변경하지 않았습니다. 최신 근거와 테스트는 공유 데이터 삭제 정책 문서를 기준으로 합니다.

## 로컬 정리와 실패

성공 확인 후 `modu-work.user.<본인 UUID>.` 데이터만 정리하고, 현재 세션이 해당 계정일 때만 알림·위젯·인증 세션을 비웁니다. 다른 계정 데이터와 인증 상태를 삭제하지 않습니다. 실패 기록을 저장할 수 있는 경우 다음 시작 시 정리를 재시도합니다. 이미 내보낸 파일, 다른 기기, 외부 사본 및 소유자를 확인할 수 없는 구형 공용 키는 일괄 삭제하지 않습니다. 서버 커밋 후 응답 유실은 무조건 성공으로 표시하지 않고 재시도 안내합니다. JWT가 만료되어 재확인할 수 없으면 이메일 문의가 필요합니다.

## 비밀번호 재설정

기존 Supabase 클라이언트의 signInWithPassword/signUp 흐름은 유지합니다. 별도 PKCE recovery 클라이언트의 storageKey·verifier를 사용하여 메인 계정 세션과 분리했습니다. 요청 기기에서 `teum://reset-password?code=...`를 열어 교환하며, 정확한 scheme/host/path·단일 code만 허용합니다. 토큰 fragment나 임의 redirect를 받지 않습니다. recovery redirectType·유효기간·서버 사용자 확인 후 새 비밀번호를 저장합니다. 재사용·만료·취소·중복 요청은 검사 대상으로 포함합니다.

Android app.json과 기존 native manifest에 `teum` scheme이 있어 이번 native 변경은 필요하지 않습니다. 다른 기기에서 PKCE 링크를 여는 것은 지원하지 않으며 최신 링크를 요청 기기에서 다시 열도록 안내합니다. 운영 Supabase의 Redirect URLs에 정확한 `teum://reset-password`를 추가하고 이메일 템플릿 ConfirmationURL/메일 전송과 콜드 스타트를 검증해야 합니다. 운영 설정은 변경하지 않았습니다.

## 로컬 검사 실행

- `node --test src/features/auth/*.test.cjs`
- SQL 테스트는 앱 dependencies에 추가하지 않은 임시 PGlite 0.6.1로 실행. `PGLITE_MODULE_PATH`를 해당 패키지 위치로 지정하고 `node supabase/tests/accountDeletion.test.cjs` 실행.
- SQL fixture는 초기 DDL이 없는 부분을 synthetic schema로 구성합니다. 실제 Supabase 권한, JWT 서명 검증, 운영 migration 적용 여부, production auth service의 세션 반응은 UNKNOWN입니다.
- Production TypeScript는 backups를 제외하여 검사하고 기존 backups 진단과 분리합니다.

## 운영 반영 전 필수 확인 (미실행)

1. 초기 schema와 전체 FK/trigger를 확보하고 아래 read-only SQL로 현재 catalog를 대조.
2. 별도 staging Supabase에서 함수 소유자·auth.users DELETE 권한과 삭제 전후 RLS를 확인. 운영 DB에는 아직 적용하지 않음.
3. 서로 다른 테스트 계정 A/B, 그룹 소유자/구성원, 공개 프리셋·타인 claim 등으로 차단 동작 검증.
4. 잘못된/만료된/위조 JWT를 실제 PostgREST에 보내 거부 확인. 테스트 계정 삭제 후 모든 관련 테이블과 인증 세션 확인.
5. auth 내부 로그·백업 및 외부 제공자의 보관 정책은 별도 확인. 기간을 임의로 약속하지 않음.
6. 이메일 reset 전송·서명 교환·만료·재사용·cold/warm link 및 기존 로그인 회귀 실기기 검증.
7. `docs/privacy.html`/`delete-account.html` 배포와 앱 내 링크 확인. 푸시 migration/Edge Function의 실제 활성화 여부도 확인.
8. 확정 정책의 작성자·타인 FK 충돌을 해결하기 전에는 해당 충돌 상황만 자동 처리 제한 유지.

### 운영/스테이징에서 검토할 read-only catalog SQL

```sql
select sn.nspname as source_schema, s.relname as source_table,
       tn.nspname as target_schema, t.relname as target_table,
       c.conname, pg_get_constraintdef(c.oid) as definition
from pg_constraint c
join pg_class s on s.oid=c.conrelid join pg_namespace sn on sn.oid=s.relnamespace
join pg_class t on t.oid=c.confrelid join pg_namespace tn on tn.oid=t.relnamespace
where c.contype='f' and (sn.nspname in ('public','auth','storage') or tn.nspname='auth')
order by source_schema,source_table,c.conname;
```

## 변경 파일 (25개)

- app/(tabs)/my.tsx
- app/_layout.tsx
- app/account.tsx
- app/auth.tsx
- app/delete-account.tsx (신규)
- app/forgot-password.tsx (신규)
- app/reset-password.tsx (신규)
- src/lib/supabase.ts
- src/features/support/supportLinks.ts (신규)
- src/features/auth/AuthContext.tsx
- src/features/auth/AuthFormScreen.tsx
- src/features/auth/accountDeletion.ts (신규)
- src/features/auth/deletedAccountCleanup.ts (신규)
- src/features/auth/passwordRecovery.ts (신규)
- src/features/auth/passwordRecoveryClient.ts (신규)
- src/features/auth/accountDeletion.test.cjs (신규)
- src/features/auth/accountManagement.test.cjs (신규)
- src/features/auth/passwordRecovery.test.cjs (신규)
- src/features/settings/myMenu.test.cjs
- supabase/migrations/20261128090000_add_delete_my_account.sql (신규, 운영 미적용)
- supabase/tests/accountDeletion.test.cjs (신규)
- docs/privacy.html
- docs/delete-account.html
- docs/README.md
- docs/account-management-release-checklist.md (이 문서)

## 1차 보완 당시 로컬 검증 결과 (정책 확정 후 결과는 별도 문서)

- 신규 인증/계정 관리 21개 테스트 PASS. 실제 사용자 계정·메일 전송 없이 transport/native adapter로 검증.
- 임시 PostgreSQL(PGlite) SQL 통합 시나리오 16개 PASS. 익명/대상 변경 차단, 공유 자료 보존, unknown FK 차단, 중간 오류 rollback, 재시도, 다른 사용자 보존.
- MY 18개 메뉴·지원 링크·기존 라우트 검사 PASS. 백업/복원/초기화 핸들러는 HEAD와 동일하다는 검사 유지 및 PASS.
- 전체 CJS/TS 테스트 78개 파일 중 직접 실행 75개 PASS. 네이티브 로더로 실행되지 않은 초과근무 백업/팀 근무 저장 2개는 네이티브 의존성만 분리한 보조 실행에서 PASS. 기존 memoCalendarPreview.test.ts의 시간 표기 기대값 불일치 1개는 이번 범위 밖으로 남김. 실패를 숨기기 위한 fixture 변경 없음.
- Production TypeScript 오류 0건. 전체 TypeScript 오류 388건은 기존 backups에만 존재.
- 문서 내부 파일/앵커 링크, 시행일/이메일/광고 미도입/실제 전송 항목 검사 PASS.
- 공개 privacy.html 및 delete-account.html URL HTTP 200. 이번 수정 문서는 아직 배포하지 않음.
- git diff --check PASS. staging/commit/push 및 AAB 빌드 없음.
- 실제 Supabase JWT 서명 거부·서버 권한·운영 schema·삭제 완료, 실제 복구 메일, Android cold/warm deep link와 화면 조작은 UNKNOWN.

남은 출시 차단: 운영 schema와 공유 자료의 남은 작성자·FK 계약 충돌 해결, staging 검증 후 migration 승인/적용, 복구 redirect/메일 설정 및 실기기 검증, 문서 배포. 카카오 REST 키 클라이언트 포함 문제는 이번 작업 제한에 따라 변경하지 않았으며 별도 보완이 필요합니다.
