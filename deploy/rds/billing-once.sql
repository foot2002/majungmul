-- 1개월 일반결제 종류를 기존 결제 표에 추가한다. majungmul_dev 에만 적용한다.
ALTER TABLE billing_intents DROP CONSTRAINT IF EXISTS billing_intents_kind_check;
ALTER TABLE billing_intents ADD CONSTRAINT billing_intents_kind_check
  CHECK (kind IN ('subscribe','topup','card_change','once'));
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_kind_check;
ALTER TABLE payments ADD CONSTRAINT payments_kind_check
  CHECK (kind IN ('subscribe','renew','upgrade','topup','once'));
