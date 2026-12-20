# CURSOR TASK 03 — 요금제 페이지 + 토스페이먼츠 정기결제

> **시작 조건:** `CURSOR_TASK_02_결제전_서버보안.md`가 끝나고 테스트가 통과한 뒤에 시작한다.
> 02번 없이 결제를 붙이면, 돈을 내지 않아도 AI 기능을 무제한으로 쓸 수 있는 구멍이 남는다.
>
> **이번 작업은 토스페이먼츠 테스트 키(`test_ck_…`, `test_sk_…`)로만 한다.** 라이브 키 전환은 범위 밖이다.

## 0. 이 묶음에 든 것

```
CURSOR_TASK_03_요금제_결제.md   ← 이 파일
design/pricing/
  01-pricing.html    요금제 페이지 (PC 1280, 반응형)
  02-checkout.html   결제하기 (휴대폰 390)
  03-success.html    결제 완료
  04-failed.html     결제 실패
  05-manage.html     요금제 관리 (가입 후)
  06-cancel.html     구독 해지
  assets/            로고 (public/brand/ 와 같은 파일)
```

- 화면은 `design/pricing/*.html`을 **그대로** 따른다. 색·간격·글자 크기·문구를 임의로 바꾸지 않는다.
- 시안은 확정본이다. 디자인을 "개선"하지 말고, 문구도 다듬지 않는다.
- `[다음 결제일]`, `[카드사] ••••[끝 4자리]`처럼 대괄호로 된 자리는 실제 데이터로 채운다.
- 관리 화면의 숫자(12회, 3/4편 등)는 예시다. 실제 값으로 채운다.
- 색은 브랜드 키트의 `brand.css` 변수(`--mj-teal` 등)를 쓴다. 글꼴은 기존 Noto Sans KR 그대로다.
- `design/` 폴더는 참고용이다. 빌드에 넣지 않는다.

## 1. 요금제 정의 — 한 곳에서만

새 파일 `src/server/billing-plans.ts`를 만든다. 가격과 횟수는 **여기에만** 적는다. 요금제 페이지, 결제, 사용량이 전부 이 파일을 읽는다.

| 코드 | 이름 | 가격(부가세 포함) | 글 만들고 발행 | 쇼츠 |
|---|---|---|---|---|
| `basic` | 베이직 | 27,500원 / 월 | 하루 1번 (`period:'day'`, `createLimit:1`) | 월 4편 = 400포인트 (`pointPeriod:'month'`) |
| `pro` | 프로 | 49,500원 / 월 | 하루 2번 (`period:'day'`, `createLimit:2`) | 월 12편 = 1,200포인트 (`pointPeriod:'month'`) |
| `topup` | 쇼츠 충전 | 9,900원 (1회) | — | 5편 = 500포인트, **기한 없음** |

- 쇼츠 1편은 기존 `SHORTS_POINT_COST`(100포인트)와 같다.
- `edit_limit`은 기존 기본값 3을 그대로 쓴다.
- 요금제 페이지에 적힌 "월 30회", "월 60회"는 하루 횟수를 한 달로 풀어 쓴 설명이다. 서버가 실제로 거는 제한은 **하루 횟수**다.

**무료 체험**
- 비회원: `free_use_policy.create_limit`을 **5**로 바꾼다. 02번의 서명 쿠키·IP 제한은 그대로 둔다.
- 유료 요금제가 없는 회원:
  - `site_member_defaults`의 회원 무료 글 세트 5회는 기간 없음(`period:'none'`, `create_limit:5`)이다. 1년마다 다시 채워지지 않는다. 지금 값은 하루 1000회라, 사실상 무제한이다.
  - 가입할 때 한 번만 쇼츠 2편(200포인트)을 준다. 기존 `services` / `member_service_grants` 구조를 쓰고, 이름은 `trial`, `create_limit:0`, `point_amount:200`, `point_period:'year'`로 한다.
- 비회원도 쇼츠 2편(서버에서 쿠키·IP로 셈, 하루 전체 상한), 가입하면 2편 새로.

**기존 데이터**
- 관리자가 직접 준 서비스 권한(`member_service_grants`의 기존 행)은 건드리지 않는다.

## 2. 데이터베이스 — `deploy/rds/billing.sql` (새 파일)

모든 문장은 다시 실행해도 안전해야 한다. `IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`를 쓴다.

```sql
-- 요금제와 기존 서비스 연결. 쇼츠 포인트는 글 횟수와 다른 주기로 채운다.
ALTER TABLE services              ADD COLUMN IF NOT EXISTS code TEXT UNIQUE;           -- 'basic' | 'pro' | 'trial'
ALTER TABLE services              ADD COLUMN IF NOT EXISTS point_period TEXT
  CHECK (point_period IN ('day','week','month','year'));                               -- NULL이면 period와 같음
ALTER TABLE member_service_grants ADD COLUMN IF NOT EXISTS point_period TEXT
  CHECK (point_period IN ('day','week','month','year'));

CREATE TABLE IF NOT EXISTS billing_customers (
  user_id            UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  customer_key       TEXT NOT NULL UNIQUE,        -- 무작위 UUID. 회원 id·이메일을 쓰지 않는다
  billing_key_enc    TEXT,                        -- encryptSecret()으로 암호화
  card_company       TEXT NOT NULL DEFAULT '',
  card_number_masked TEXT NOT NULL DEFAULT '',    -- 토스가 준 가려진 번호 그대로
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS billing_intents (       -- 결제창을 열기 전에 서버가 만든 "주문서"
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('subscribe','topup','card_change')),
  plan_code   TEXT,                               -- subscribe일 때 'basic' | 'pro'
  amount      INTEGER NOT NULL CHECK (amount >= 0),
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','done','failed','expired')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_code            TEXT NOT NULL CHECK (plan_code IN ('basic','pro')),
  pending_plan_code    TEXT CHECK (pending_plan_code IN ('basic','pro')),   -- 다음 결제일부터 바뀔 요금제
  status               TEXT NOT NULL CHECK (status IN ('active','past_due','canceled','expired')),
  billing_anchor_day   SMALLINT NOT NULL CHECK (billing_anchor_day BETWEEN 1 AND 31),
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end   TIMESTAMPTZ NOT NULL,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  cancel_reason        TEXT NOT NULL DEFAULT '',
  grace_until          TIMESTAMPTZ,
  service_grant_id     UUID REFERENCES member_service_grants(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_one_live_per_user
  ON subscriptions (user_id) WHERE status IN ('active','past_due','canceled');

CREATE TABLE IF NOT EXISTS payments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription_id UUID REFERENCES subscriptions(id) ON DELETE SET NULL,
  intent_id       UUID REFERENCES billing_intents(id) ON DELETE SET NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('subscribe','renew','upgrade','topup')),
  plan_code       TEXT,
  period_start    TIMESTAMPTZ,                     -- renew일 때 어느 기간 결제인지
  order_id        TEXT NOT NULL UNIQUE,
  order_name      TEXT NOT NULL,
  amount          INTEGER NOT NULL CHECK (amount > 0),
  status          TEXT NOT NULL CHECK (status IN ('pending','done','failed','unknown','canceled','partial_canceled')),
  payment_key     TEXT,
  receipt_url     TEXT,
  failure_code    TEXT,
  failure_message TEXT,
  canceled_amount INTEGER NOT NULL DEFAULT 0,
  approved_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_renew_per_period
  ON payments (subscription_id, period_start) WHERE kind = 'renew';

CREATE TABLE IF NOT EXISTS member_point_topups (   -- 충전한 쇼츠. 기간이 바뀌어도 사라지지 않는다
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_id UUID NOT NULL UNIQUE REFERENCES payments(id) ON DELETE CASCADE,
  points     INTEGER NOT NULL CHECK (points > 0),
  remaining  INTEGER NOT NULL CHECK (remaining >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS member_point_topups_user_idx ON member_point_topups (user_id, created_at);
```

- `services`에 `basic` / `pro` / `trial` 행을 만드는 `ensureBillingServices(db)`를 둔다. `billing-plans.ts` 값으로 upsert하고, key는 `code`로 잡는다.
- 관리자 화면에서 이 세 행은 지우지 못하게 막는다.

## 3. 토스페이먼츠 서버 모듈 — `src/server/toss.ts`

- **인증:** `Authorization: Basic base64(TOSS_SECRET_KEY + ":")`. 콜론을 빠뜨리지 않는다.
- **빌링키 발급:** `POST https://api.tosspayments.com/v1/billing/authorizations/issue`, 본문 `{ authKey, customerKey }`
  - 응답에서 `billingKey`, 카드사, 가려진 카드번호를 꺼낸다.
  - 응답 필드 이름은 토스 문서로 확인한다.
- **자동결제 승인:** `POST https://api.tosspayments.com/v1/billing/{billingKey}`
  - 본문 `{ customerKey, amount, orderId, orderName, customerEmail, customerName }`
  - 헤더 `Idempotency-Key: <orderId>`를 꼭 넣는다. 같은 주문을 두 번 보내도 한 번만 결제된다.
- **결제 조회:** `GET https://api.tosspayments.com/v1/payments/orders/{orderId}`
  - 승인 요청이 시간 초과나 네트워크 오류로 결과를 모를 때만 쓴다.
  - 그 결제는 `status:'unknown'`으로 남기고, 조회해서 맞춘다. 결과를 모른다고 실패로 처리하거나 다시 결제하지 않는다.
- **결제 취소(환불):** `POST https://api.tosspayments.com/v1/payments/{paymentKey}/cancel`, 본문 `{ cancelReason, cancelAmount? }`. 헤더에 `Idempotency-Key`를 넣는다.
- 모든 요청은 타임아웃 15초로 한다.
- 실패 응답의 `code`와 `message`는 그대로 돌려준다. 실패 화면에 보여 줄 문구다.
- **로그 금지:** 시크릿 키, 빌링키, authKey, 토스 응답 원문은 로그에 남기지 않는다.
- 이 모듈은 `fetch`를 주입받게 만든다. 테스트에서 가짜로 바꿀 수 있어야 한다.

**클라이언트 SDK**
- 패키지: `@tosspayments/tosspayments-sdk` (v2)

```ts
const toss = await loadTossPayments(clientKey);
const payment = toss.payment({ customerKey });
await payment.requestBillingAuth({
  method: "CARD",
  successUrl: `${origin}/billing/success?intent=${intentId}`,
  failUrl: `${origin}/billing/fail?intent=${intentId}`,
  customerEmail,
  customerName,
});
```

## 4. 흐름

### A. 구독 시작 (`/billing/checkout?plan=basic|pro`)

1. 비로그인이면 기존 로그인 화면으로 보내고, 로그인 뒤 이 주소로 돌아온다.
2. 이미 이용 중이면 `/billing`으로 보낸다.
3. 동의 체크 3개가 다 되어야 버튼이 눌린다.
4. 버튼을 누르면 `POST /api/billing/intent { kind:'subscribe', plan }`.
   - 서버가 금액을 `billing-plans.ts`에서 정한다. 클라이언트가 보낸 금액은 받지 않는다.
   - intent를 만든다. 유효기간은 30분이다.
   - `customerKey`가 없으면 무작위 UUID로 만들어 `billing_customers`에 저장한다.
   - 응답은 `{ intentId, customerKey, clientKey, customerEmail, customerName }`.
5. `requestBillingAuth`로 토스 카드 등록 창을 연다.
6. `/billing/success?intent=…&customerKey=…&authKey=…` 페이지가 열리면 바로 `POST /api/billing/confirm { intentId, customerKey, authKey }`.
   서버는 다음 순서로 처리한다.
   1. intent가 이 회원의 것이고, `pending` 상태이며, 만료되지 않았는지 확인한다.
   2. intent 상태를 바꾸며 잠근다: `UPDATE … SET status='processing' WHERE id=$1 AND status='pending' RETURNING *`. 결과가 없으면 이미 처리된 것이니, 그 결과를 그대로 돌려준다. 새로고침이나 두 번 클릭으로 결제가 두 번 되지 않게 하는 장치다.
   3. 받은 `customerKey`가 이 회원의 `billing_customers.customer_key`와 같은지 확인한다.
   4. 빌링키를 발급받아 암호화해서 저장한다. 카드사와 가려진 번호도 저장한다.
   5. 결제를 승인한다.
      - `orderId = sub-<intentId>`
      - `orderName = "마중물ON 베이직 (월)"`
   6. 성공(`DONE`)하면 트랜잭션 하나로 다음을 저장한다.
      - payments에 `done` 행을 넣는다.
      - subscriptions를 `active`로 만든다. 기간은 오늘부터 다음 결제일까지다(아래 "결제일 계산").
      - `member_service_grants`를 upsert한다. 요금제 서비스로, `active`, `point_period:'month'`이다.
      - intent를 `done`으로 바꾼다.
   7. 실패하면 payments에 `failed`를 넣고, intent를 `failed`로 바꾼 뒤 `{ code, message }`를 돌려준다.
7. 화면 처리
   - 성공 → `03-success.html`. 다음 결제일, 카드, 영수증 링크(`receipt_url`)를 보여 준다.
   - 실패 → `04-failed.html`. 토스 메시지를 그대로 보여 준다.
   - 토스 창에서 취소하거나 카드 등록에 실패하면 `/billing/fail?code=…&message=…`로 와서 `04-failed.html`을 보여 준다.

### B. 카드 바꾸기

- intent를 `kind:'card_change'`, `amount:0`으로 만든다. 같은 방식으로 카드 등록 창을 연다.
- confirm에서는 빌링키만 바꾸고, 결제는 하지 않는다.
- 구독이 `past_due`(결제 실패로 유예 중)이면, 카드를 바꾼 직후 밀린 결제를 바로 한 번 다시 시도한다.

### C. 쇼츠 충전 (9,900원)

- **카드가 이미 등록된 회원:** "등록된 카드로 9,900원 결제할게요" 확인 창을 띄운다. 확인하면 `POST /api/billing/topup`이 바로 결제한다.
- **카드가 없는 회원:** 무료 회원도 살 수 있다. intent를 `kind:'topup'`으로 만들고, 카드 등록 창을 거쳐 confirm에서 결제한다.
- 결제에 성공하면 `member_point_topups`에 500포인트를 넣는다.
- `orderId`는 `topup-<uuid>`로 만든다.

### D. 매달 자동 갱신

- 내부 엔드포인트 `POST /api/billing/renew`
  - 헤더 `x-cron-secret: $BILLING_CRON_SECRET`이 맞을 때만 동작한다.
  - nginx에서 이 경로를 외부 접근 금지로 막는다: `location = /api/billing/renew { return 404; }`. 서버 안에서 `127.0.0.1:3000`으로 직접 부른다.
- systemd 타이머로 **매일 10:00 KST**에 부른다. 기존 `deploy/ec2/majungmul-certbot-renew.timer` 방식을 따라 `majungmul-billing-renew.service` / `.timer`를 만든다.
- 동시에 두 번 돌지 않게 `pg_try_advisory_lock`으로 막는다.
- 대상은 `current_period_end <= now()`인 구독이다.

| 상태 | 처리 |
|---|---|
| `canceled` (해지 예약) | 결제하지 않는다. `expired`로 바꾸고, 권한을 `inactive`로 바꾼다. |
| `active` | 결제한다. 먼저 `pending_plan_code`가 있으면 그 요금제로 바꾸고 결제한다. |
| `past_due` | `grace_until`이 지나지 않았으면 다시 결제한다. 지났으면 `expired`, 권한 `inactive`. |

- **갱신 결제 규칙**
  - `orderId = renew-<subscriptionId 앞 8자>-<기간 시작 YYYYMMDD>`로 정한다. 같은 기간은 항상 같은 번호가 되고, `payments_one_renew_per_period` 인덱스와 같이 두 번 결제를 막는다.
  - 성공하면 기간을 다음 달로 넘기고, 상태를 `active`로, `grace_until`을 null로 바꾼다.
  - 실패하면 상태를 `past_due`로 바꾸고 `grace_until = 기존 기간 끝 + 7일`로 정한다. 유예 기간에도 권한은 유지한다. 다음 날 다시 시도한다.
- **결제일 계산:** 첫 결제일의 날짜(1–31)를 `billing_anchor_day`로 저장한다.
  - 다음 결제일은 다음 달의 그 날짜다. 그 달에 그 날이 없으면 말일로 한다. 예: 1/31 → 2/28(윤년 2/29) → 3/31.
  - 기간 끝은 그 날짜의 00:00 KST로 정한다. 기존 `KST_OFFSET_MS` 처리 방식을 따른다.

### E. 요금제 바꾸기

- **베이직 → 프로:** 즉시 바뀐다. 차액을 남은 기간만큼 나눠 계산해 바로 결제한다.
  - 금액 = `floor((49,500 − 27,500) × 남은 시간 ÷ 이번 기간 전체 시간 ÷ 10) × 10`
  - 결제에 성공하면 권한을 프로 서비스로 바꾼다. 기간 끝은 그대로 둔다.
  - 계산한 금액이 100원보다 작으면 결제 없이 바로 바꾼다.
  - `kind:'upgrade'`, `orderId:'upgrade-<uuid>'`
- **프로 → 베이직:** `pending_plan_code='basic'`만 저장한다. 다음 결제일에 바뀐다. 관리 화면에 "[날짜]부터 베이직" 안내를 보여 준다.

### F. 해지 (`06-cancel.html`)

- "해지할게요"를 누르면 `cancel_at_period_end=true`, `status='canceled'`로 바꾼다. 고른 이유를 `cancel_reason`에 저장한다.
- 기간 끝까지는 그대로 쓴다.
- 기간이 끝나기 전에는 관리 화면에서 "해지 취소"로 되돌릴 수 있다. 되돌리면 `active`, `cancel_at_period_end=false`.
- "계속 쓸게요"와 "해지할게요"는 시안대로 둘 다 똑같이 잘 보이게 둔다. 한 번 더 묻는 창이나 숨긴 버튼을 넣지 않는다.

### G. 환불 (관리자만)

- 관리자 화면에 "결제 내역" 목록을 추가한다. 회원, 종류, 금액, 상태, 날짜를 보여 준다.
- 각 결제에 "환불" 버튼을 둔다. 전액·부분 금액과 사유를 받아 토스 취소 API를 부르고, `canceled_amount`와 상태를 고친다.
- 이번 기간 구독 결제를 전액 환불하면 구독을 즉시 `expired`, 권한을 `inactive`로 바꾼다.
- 충전 결제를 환불하면 그 `member_point_topups.remaining`을 0으로 바꾼다. 이미 쓴 포인트는 되돌리지 않는다.
- 환불 규칙 문구(언제 얼마를 돌려주는지)는 이번 범위가 아니다. 버튼과 처리만 만든다.

## 5. 사용량 연결

- **글 발행:** 요금제 권한은 `member_service_grants`(`period:'day'`, `create_limit:1|2`)로 들어간다.
  - 기존 `post-quota.ts`가 서비스 권한을 하루 단위로 제대로 세는지 확인한다.
  - "1회"는 **사진 + 소개글 한 번으로 6개 채널 글 묶음을 만든 것**이다. 지금 ledger가 다른 단위(채널 글 하나씩 등)로 세고 있으면 멈추고 알려 달라.
- **쇼츠 포인트:** `points.ts`의 `openCycle`이 권한의 `point_period`(없으면 `period`)로 기간을 잡게 고친다.
  - 이렇게 해야 글은 하루마다, 쇼츠는 매달 1일(KST)마다 채워진다.
  - `spendPoints`는 이번 기간 포인트를 먼저 쓰고, 모자라면 `member_point_topups`를 오래된 것부터 쓴다. 한 트랜잭션 안에서 처리한다.
- **02번과 연결:** 02번에서 비워 둔 `getMemberLimits`를 이번에 실제 요금제 값으로 채운다.
- **`GET /api/billing/me`:** 관리 화면에 필요한 값을 한 번에 돌려준다.
  - 요금제와 상태, 다음 결제일, 해지 예약 여부, 다음에 바뀔 요금제
  - 카드사와 가려진 번호
  - 오늘 발행 수 / 하루 한도, 이번 달 발행 수
  - 이번 기간 쇼츠 남은 수 / 기간 한도, 충전한 쇼츠 남은 수
  - 최근 결제 12건 (날짜, 내용, 금액, 영수증 링크)
- **무료 횟수를 다 썼을 때:** 기존 안내에 `/pricing`으로 가는 버튼을 붙인다.

## 6. 화면과 주소

| 주소 | 시안 | 로그인 |
|---|---|---|
| `/pricing` | 01-pricing.html | 필요 없음 |
| `/billing/checkout?plan=…` | 02-checkout.html | 필요 |
| `/billing/success` | 03-success.html | 필요 |
| `/billing/fail` | 04-failed.html | 필요 |
| `/billing` | 05-manage.html | 필요 |
| `/billing/cancel` | 06-cancel.html | 필요 |

- TanStack Start 라우트(`src/routes/pricing.tsx`, `src/routes/billing.*.tsx`)로 만든다. 기존 `app.ts`의 innerHTML 화면 안에 넣지 않는다.
- 링크 연결
  - 랜딩 상단 메뉴에 "요금제" → `/pricing`
  - 앱의 "우리 가게" 메뉴에 "요금제" → `/billing`
- 결제하기 화면 아래의 "(시안 보기용) 결제가 실패하면 →" 링크는 시안 전용이다. 만들지 않는다.
- 요금제 페이지의 가격과 횟수는 `billing-plans.ts`에서 읽는다.

## 7. API 목록

| 메서드 | 경로 | 하는 일 |
|---|---|---|
| GET | `/api/billing/me` | 관리 화면 데이터 |
| POST | `/api/billing/intent` | `{kind, plan?}` → 주문서 만들기 (회원당 시간당 10회 제한) |
| POST | `/api/billing/confirm` | `{intentId, customerKey, authKey}` |
| POST | `/api/billing/topup` | 등록된 카드로 충전 |
| POST | `/api/billing/change-plan` | `{plan}` |
| POST | `/api/billing/cancel` | `{reason?}` |
| POST | `/api/billing/resume` | 해지 취소 |
| POST | `/api/billing/renew` | 내부용. 크론 비밀값 필요 |
| GET/POST | `/api/admin/payments` | 관리자. 목록과 환불 |

- 모든 경로는 `getUserFromRequest`로 회원을 확인한다. 관리자 경로는 `isAdminGrade`로 확인한다.
- `plan`과 `kind`는 정해진 값만 받는다.
- 금액은 어떤 경로에서도 클라이언트 값을 쓰지 않는다.

## 8. 환경변수 — `.env.example`에 설명과 함께 추가

```
TOSS_CLIENT_KEY=test_ck_...        # 브라우저에 내려가도 되는 키
TOSS_SECRET_KEY=test_sk_...        # 서버 전용. 절대 클라이언트 번들·로그에 넣지 않는다
BILLING_KEY_SECRET=                # 빌링키 암호화용. 32바이트 이상 무작위 값 (credentialKey()로 파생)
BILLING_CRON_SECRET=               # /api/billing/renew 호출용 무작위 값
APP_ORIGIN=https://maonai.co.kr    # 토스 successUrl/failUrl 기준 주소 (개발: http://localhost:5180)
```

- `TOSS_SECRET_KEY`가 `live_`로 시작하면, `NODE_ENV`가 production이 아닐 때 서버가 시작을 거부하게 한다.

## 9. 테스트 (vitest)

토스 호출은 가짜 `fetch`로 바꿔서 테스트한다.

- `billing-plans.ts` 값과 요금제 페이지에 보이는 가격·횟수가 같다.
- 결제일 계산: 1/31 → 2/28 → 3/31, 윤년 2/29, 12월 → 다음 해 1월.
- 업그레이드 차액 계산: 기간 시작·중간·끝, 100원 미만이면 결제 없음.
- confirm을 같은 intent로 두 번 부르면 토스 승인 요청은 1번만 가고, 두 번째도 같은 결과를 돌려준다.
- 다른 회원의 intent나 customerKey로 confirm하면 거절한다.
- 클라이언트가 amount를 보내도 무시하고 요금제 가격으로 결제한다.
- renew를 두 번 돌려도 같은 기간은 한 번만 결제한다(orderId·인덱스).
- renew는 해지 예약한 구독을 결제하지 않고 만료시킨다.
- 결제 실패 → `past_due` → 유예 7일 안에 성공하면 `active`, 지나면 `expired`.
- 승인 요청이 시간 초과되면 `unknown`으로 남기고, 주문 조회로 맞춘다. 다시 결제하지 않는다.
- `spendPoints`는 이번 기간 포인트를 먼저, 그다음 충전분을 오래된 것부터 쓴다.
- 기간 포인트는 매달 1일 KST에 바뀌고, 충전분은 그대로 남는다.
- 하루 발행 한도: 베이직은 하루 2번째에서 막히고, 다음 날 00:00 KST에 풀린다.
- 무료 회원은 5회를 쓰고 나면 막힌다.

기존 테스트(401개)는 모두 계속 통과해야 한다.

## 10. 끝나고 알려 줄 것

- 바꾼 파일 목록과 새 SQL 실행 순서
- 테스트 결과(개수)
- 테스트 키로 직접 해 본 것: 구독 시작, 충전, 카드 바꾸기, 해지·해지 취소, 업그레이드, renew 수동 호출
- ledger가 무엇을 1회로 세는지 확인한 결과 (5번 항목)
- 정하지 못해서 멈춘 곳

## 범위 밖 (하지 말 것)

- 라이브 키 전환, 실제 결제
- 알림톡·이메일 발송 (결제 실패·갱신 안내 문구는 다음 작업)
- 이용약관·개인정보처리방침·환불정책 문구
- 토스 웹훅 (선택. 하게 되면 별도 보고)
- 세금계산서 발행. 카드 결제는 카드 영수증이 증빙이라 만들지 않는다.
