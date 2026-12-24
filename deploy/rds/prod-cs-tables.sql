-- Production SQL for customer-support inquiries.
-- Do not run this file against production unless the owner asks.
-- Dev uses the same statements through scripts/migrate-cs-dev.mjs.

CREATE TABLE IF NOT EXISTS support_inquiries (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  guest_id     TEXT,
  category     TEXT NOT NULL CHECK (category IN ('how', 'billing', 'bug', 'account', 'other')),
  body         TEXT NOT NULL,
  reply_email  TEXT NOT NULL,
  attachments  JSONB NOT NULL DEFAULT '[]'::jsonb,
  context      JSONB,
  status       TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'answered')),
  answer_body  TEXT,
  answered_at  TIMESTAMPTZ,
  answered_by  TEXT,
  admin_memo   TEXT,
  helpful      BOOLEAN,
  ip_hash      TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_inquiries_user_idx ON support_inquiries (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_inquiries_guest_idx ON support_inquiries (guest_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_inquiries_ip_idx ON support_inquiries (ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS support_inquiries_status_idx ON support_inquiries (status, created_at DESC);

CREATE TABLE IF NOT EXISTS notices (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category      TEXT NOT NULL CHECK (category IN ('notice', 'update', 'maintenance')),
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  is_important  BOOLEAN NOT NULL DEFAULT false,
  show_from     TIMESTAMPTZ,
  show_until    TIMESTAMPTZ,
  published_at  TIMESTAMPTZ,
  hidden_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notices_published_idx ON notices (published_at DESC);

CREATE TABLE IF NOT EXISTS partner_leads (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company       TEXT NOT NULL,
  contact_name  TEXT NOT NULL,
  phone         TEXT NOT NULL,
  email         TEXT,
  type          TEXT NOT NULL CHECK (type IN ('franchise', 'dealer', 'agency', 'org', 'other')),
  region        TEXT,
  store_count   INTEGER,
  body          TEXT,
  consent_at    TIMESTAMPTZ NOT NULL,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'done')),
  admin_memo    TEXT,
  answer_body   TEXT,
  answered_at   TIMESTAMPTZ,
  answered_by   TEXT,
  ip_hash       TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS answer_body TEXT;
ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS answered_at TIMESTAMPTZ;
ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS answered_by TEXT;

CREATE INDEX IF NOT EXISTS partner_leads_status_idx ON partner_leads (status, created_at DESC);
CREATE INDEX IF NOT EXISTS partner_leads_ip_idx ON partner_leads (ip_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS help_faqs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        TEXT NOT NULL UNIQUE,
  category    TEXT NOT NULL CHECK (category IN ('시작하기', '글', '쇼츠', '올리기', '요금·결제', '계정')),
  frequent    BOOLEAN NOT NULL DEFAULT false,
  question    TEXT NOT NULL,
  answer      TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  hidden_at   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS help_faqs_public_idx ON help_faqs (hidden_at, sort_order, created_at);

INSERT INTO help_faqs (slug, category, frequent, question, answer, sort_order) VALUES
  ('guest', '시작하기', true, '가입 없이 써 볼 수 있나요?', '네. 가입 없이 글 세트 5번, 쇼츠 2편을 만들어 볼 수 있어요. 가입하면 글 세트 5번과 쇼츠 2편을 새로 받아요.', 1),
  ('trial', '시작하기', false, '무료 체험은 기간이 있나요?', '기간은 없어요. 횟수를 다 쓰면 가입하거나 요금제를 골라 이어서 쓸 수 있어요.', 2),
  ('posts', '글', false, '한 번에 어떤 글이 만들어지나요?', '사진과 한 줄을 넣으면 고른 채널에 맞는 글을 한 번에 만들어요. 확인 화면에서 직접 고칠 수 있어요.', 3),
  ('blog', '올리기', true, '블로그에는 어떻게 올리나요?', '올리기 화면에서 네이버 연결하기를 누르고 필요한 로그인과 보안인증을 완료해 주세요. 연결된 뒤 네이버 스위치를 켜고 올리기를 누르면 글과 사진을 게시해요.', 4),
  ('sns', '올리기', false, '인스타그램·페이스북·유튜브에 바로 올라가나요?', '올리기 화면에서 계정을 연결한 뒤 스위치를 켜고 올리기를 눌러 주세요. 네이버는 필요한 로그인과 보안인증을 완료하면 연결돼요.', 5),
  ('shorts-fail', '쇼츠', true, '쇼츠가 만들어지지 않아요', '화면을 새로 고친 뒤 다시 해 보세요. 영상이 다 만들어지기 전에 멈추면 쇼츠 횟수는 빠지지 않아요. 계속 안 되면 ‘문의 남기기’에서 오류 신고로 알려 주세요. 보고 있던 화면이 함께 전달돼요.', 6),
  ('shorts-more', '쇼츠', false, '쇼츠를 더 만들고 싶어요', '요금제 화면에서 쇼츠 5편을 9,900원에 충전할 수 있어요.', 7),
  ('plans', '요금·결제', false, '요금제는 어떻게 되나요?', '베이직 월 27,500원(하루 1번, 월 30회, 쇼츠 월 4편), 프로 월 49,500원(하루 2번, 월 60회, 쇼츠 월 12편)이에요.', 8),
  ('cancel', '요금·결제', true, '요금제를 바꾸거나 해지하려면요?', '우리 가게 › 요금제에서 바꾸거나 해지할 수 있어요. 해지해도 다음 결제일 전날까지는 그대로 쓸 수 있어요.', 9),
  ('refund', '요금·결제', false, '환불은 어떻게 하나요?', '소통하기 ‘문의 남기기’에서 결제·환불로 남겨 주세요.', 10),
  ('password', '계정', false, '비밀번호를 잊었어요', '가입한 이메일을 전화 02-558-5144 또는 customer@wiseinc.co.kr 로 알려 주시면 확인해서 도와드려요.', 11),
  ('leave', '계정', false, '탈퇴하면 자료는 어떻게 되나요?', '사용자 데이터 삭제 안내에서 요청 방법을 볼 수 있어요. 사진과 쇼츠는 자료함에서 지울 수 있고, 가입 없이 만든 자료는 브라우저의 사이트 데이터를 지우면 그 기기에서 사라져요.', 12)
ON CONFLICT (slug) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'majungmul_dev') THEN
    GRANT SELECT, INSERT, UPDATE ON support_inquiries TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON notices TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE ON partner_leads TO majungmul_dev;
    GRANT SELECT, INSERT, UPDATE, DELETE ON help_faqs TO majungmul_dev;
  END IF;
END $$;
