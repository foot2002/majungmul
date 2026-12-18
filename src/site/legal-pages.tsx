import type { ReactNode } from "react";
import { PublicFooter, PublicHeader } from "./chrome";
import { LEGAL_CONTACT, LEGAL_LINKS } from "./legal-info";

type LegalKind = "privacy" | "terms" | "data-deletion";
const updatedAt = "2026-12-18";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="mj-legal-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Contact({ deletion = false }: { deletion?: boolean }) {
  const subject = deletion ? "마중물ON 개인정보 삭제 요청" : "마중물ON 개인정보 문의";
  return (
    <div className="mj-legal-contact">
      <p>
        운영 사업자: {LEGAL_CONTACT.businessName || "확인 중"}
        <br />
        개인정보 담당자: {LEGAL_CONTACT.privacyOfficer || "확인 중"}
      </p>
      {LEGAL_CONTACT.email ? (
        <p>
          문의 이메일:{" "}
          <a href={`mailto:${LEGAL_CONTACT.email}?subject=${encodeURIComponent(subject)}`}>
            {LEGAL_CONTACT.email}
          </a>
        </p>
      ) : (
        <p>
          문의 및 삭제 요청 이메일은 운영자 확인 후 안내합니다. 현재 이 페이지에서는 삭제 요청을
          접수하지 않습니다.
        </p>
      )}
    </div>
  );
}

function PrivacyContent() {
  return (
    <>
      <Section id="purpose" title="1. 개인정보의 처리 목적">
        <p>
          마중물ON은 회원 가입과 로그인, 가게 정보 관리, AI 홍보 콘텐츠 생성, 자료 보관, 이용자가
          요청한 SNS 게시, 이용 한도·포인트 관리, 결제 및 문의 처리를 위해 개인정보를 처리합니다.
        </p>
        <p>
          서비스 제공에 필요한 범위에서 정보를 처리하며, 처리 목적이 변경되어 추가 동의가 필요한
          경우 별도로 안내합니다.
        </p>
      </Section>
      <Section id="information" title="2. 처리하는 정보와 수집 방법">
        <ul>
          <li>회원 가입·로그인: 이메일, 이름, 비밀번호의 해시값, 로그인 세션 정보.</li>
          <li>
            가게·콘텐츠: 이용자가 입력한 가게명, 업종, 위치, 영업시간, 메뉴, 연락처,
            사진·영상·문서와 생성한 글·이미지·숏츠.
          </li>
          <li>
            SNS 연결·게시: 연결한 계정·페이지의 식별자와 이름, 승인한 권한, 접근 토큰, 게시 요청과
            결과. 공식 API 연결에서는 SNS 비밀번호를 마중물에 입력하지 않습니다.
          </li>
          <li>
            별도 로그인 방식의 채널: 이용자가 직접 저장을 요청한 채널 로그인 정보. 저장하는
            비밀번호는 암호화해 보관합니다.
          </li>
          <li>
            이용·결제: 무료사용 식별자, 생성·수정 횟수, 포인트 사용 내역, 주문·구독·결제 승인 및
            취소 정보. 결제수단 등록은 결제대행사의 화면에서 진행합니다.
          </li>
          <li>
            서비스 운영: 접속·오류 기록과 쿠키 등 서비스 제공 및 부정 이용 방지에 필요한 정보.
          </li>
        </ul>
        <p>
          정보는 이용자의 직접 입력·업로드, SNS 연결 승인, 결제 및 서비스 이용 과정에서 수집됩니다.
          콘텐츠에 타인의 개인정보나 초상이 포함된 경우 적법한 이용 권한을 확인해 주세요.
        </p>
      </Section>
      <Section id="storage" title="3. 보관과 삭제">
        <p>
          회원 정보와 저장한 가게·콘텐츠 자료는 회원 서비스 제공을 위해 보관하며, 이용자의 삭제
          요청이나 이용 종료에 따라 필요한 확인을 거쳐 삭제합니다. 법령에 따라 보관해야 하는
          결제·거래 기록 등은 해당 목적과 기간에 한해 별도로 보관합니다.
        </p>
        <p>
          무료사용의 작성 내용과 자료는 주로 사용 중인 브라우저에 저장됩니다. 무료사용 횟수 등
          서버에서 관리하는 기록은 브라우저 데이터 삭제만으로 없어지지 않습니다.
        </p>
        <p>
          SNS 연결 토큰은 연결 유지에 사용하며 연결 해제 시 저장된 연결 정보를 삭제합니다. 이미
          접수된 게시 기록과 별도로 저장한 콘텐츠는 연결 해제와 구분해 관리합니다.
        </p>
        <p>
          삭제 대상 전자 정보는 복구하기 어려운 방법으로 삭제합니다. 삭제 범위와 처리 결과, 법령상
          보관이 필요한 항목은 요청 처리 시 안내합니다.
        </p>
      </Section>
      <Section id="external" title="4. 외부 서비스 이용과 SNS 제공">
        <p>
          이용자가 선택한 기능을 실행할 때 해당 처리에 필요한 정보가 외부 서비스로 전달될 수
          있습니다.
        </p>
        <ul>
          <li>
            OpenAI·Anthropic 등 AI 제공자: 선택한 모델에 따라 사진과 입력 내용의 분석,
            글·이미지·음성 생성.
          </li>
          <li>Replicate 등 영상 제공자: 요청한 AI 동영상 생성에 필요한 이미지와 프롬프트 처리.</li>
          <li>Amazon Web Services(AWS): 서버 운영 및 회원 자료·미디어 파일 보관.</li>
          <li>토스페이먼츠: 이용자가 요청한 결제, 정기결제 및 취소 처리.</li>
          <li>
            이용자가 연결한 SNS: 게시를 요청한 글, 사진, 영상 및 게시에 필요한 계정 정보 전달.
          </li>
        </ul>
        <p>
          외부 서비스의 처리 위치에 따라 국외에서 정보가 처리될 수 있습니다. 실제 위탁·제공·국외
          이전의 대상, 항목, 국가, 시점·방법 및 보유 기간 등 세부 사항은 운영 계약과 설정을 확인해
          별도로 고지해야 하는 항목입니다.
        </p>
      </Section>
      <Section id="browser" title="5. 쿠키와 브라우저 저장소">
        <p>
          로그인 유지에는 쿠키를, 무료사용 구분과 작성 중인 콘텐츠 복원에는 브라우저 저장소를
          사용합니다. 브라우저 설정에서 쿠키 및 사이트 데이터를 삭제하거나 저장을 제한할 수
          있습니다.
        </p>
        <p>
          사이트 데이터를 삭제하면 해당 기기의 로그인 상태, 무료사용 자료와 작성 중인 내용이 사라질
          수 있습니다. 회원의 서버 저장 자료와 이미 SNS에 게시된 콘텐츠는 별도로 삭제해야 합니다.
        </p>
      </Section>
      <Section id="rights" title="6. 이용자의 권리와 행사 방법">
        <p>
          이용자는 자신의 개인정보에 대한 열람, 정정, 삭제, 처리 정지 및 동의 철회를 요청할 수
          있습니다. 회원 정보 수정, 자료함의 자료 삭제, SNS 연결 해제 기능을 이용하거나 아래
          연락처로 문의해 주세요.
        </p>
        <p>
          요청 처리에 필요한 최소한의 본인 확인을 진행할 수 있으며, 법령에 따른 제한이나 보관 사유가
          있으면 안내합니다. 전체 계정 및 관련 데이터 삭제 방법은{" "}
          <a href="/data-deletion">사용자 데이터 삭제 안내</a>에서 확인할 수 있습니다.
        </p>
      </Section>
      <Section id="protection" title="7. 개인정보 보호 조치">
        <p>
          계정 비밀번호는 해시 처리하고, 저장하는 SNS 인증 정보는 암호화합니다. 회원별 접근 권한을
          확인하고 서버와 저장소의 접근을 제한합니다. 이용자도 계정 정보를 안전하게 관리하고 공유
          기기에서는 사용 후 로그아웃해 주세요.
        </p>
      </Section>
      <Section id="contact" title="8. 개인정보 문의와 변경 안내">
        <Contact />
        <p>
          처리방침이 변경되면 이 페이지의 수정일과 내용을 갱신하고, 필요한 경우 서비스 내 별도
          안내를 제공합니다.
        </p>
      </Section>
    </>
  );
}

function TermsContent() {
  return (
    <>
      <Section id="purpose" title="제1조 목적과 적용">
        <p>
          이 약관은 마중물ON이 제공하는 AI 홍보 콘텐츠 생성, 자료 보관 및 SNS 게시 서비스의 이용
          조건과 운영자·이용자의 권리 및 의무를 안내합니다. 개별 기능의 화면에 안내한 조건과 관련
          법령이 함께 적용됩니다.
        </p>
      </Section>
      <Section id="account" title="제2조 회원과 무료사용">
        <p>
          이용자는 자신의 정확한 정보로 가입하고 계정과 비밀번호를 관리해야 합니다. 다른 사람의
          계정을 도용하거나 허위 정보로 서비스를 이용해서는 안 됩니다.
        </p>
        <p>
          무료사용은 회원 가입 없이 제공되는 범위에서 이용할 수 있습니다. 무료사용 횟수, 회원별 이용
          한도, 포인트와 유료 기능의 조건은 해당 이용 화면에 표시됩니다.
        </p>
      </Section>
      <Section id="service" title="제3조 서비스 제공">
        <p>
          마중물ON은 이용자가 제공한 사진과 가게 정보 등을 바탕으로 홍보 글·이미지·숏츠를 생성하고,
          이용자가 연결한 SNS에 게시를 요청할 수 있도록 돕습니다. 제공 기능은 연결한 외부 서비스와
          계정 권한에 따라 달라집니다.
        </p>
        <p>
          점검, 장애 또는 외부 서비스 변경으로 기능이 일시 중단되거나 변경될 수 있습니다. 예정된
          중요 변경은 사전에 안내하고, 긴급한 경우에는 확인 후 안내합니다.
        </p>
      </Section>
      <Section id="content" title="제4조 콘텐츠와 AI 결과물">
        <p>
          이용자는 업로드하는 사진, 영상, 상표, 글과 타인의 개인정보·초상에 대해 필요한 권한을
          확보해야 합니다. 운영자는 서비스 제공에 필요한 범위에서 해당 콘텐츠를 처리합니다.
        </p>
        <p>
          AI 결과물에는 오류나 실제와 다른 표현이 포함될 수 있습니다. 이용자는 게시 전에 가격, 메뉴,
          영업시간, 효능·효과, 저작권과 초상권 등을 확인하고 수정해야 합니다. 생성 결과의 독창성,
          권리 성립 또는 홍보 성과를 보장하지 않습니다.
        </p>
      </Section>
      <Section id="publishing" title="제5조 SNS 연결과 게시">
        <p>
          SNS 연결은 이용자가 해당 SNS의 공식 화면에서 권한을 승인하는 방식 등을 통해 이루어집니다.
          이용자는 게시할 계정·페이지와 공개 범위, 글·사진·영상을 확인한 후 게시를 요청해야 합니다.
        </p>
        <p>
          SNS의 정책, 추가 인증, 권한 만료, 이용 제한, 네트워크 상태에 따라 게시가 실패하거나 지연될
          수 있습니다. 결과가 불명확하면 실제 SNS의 게시 상태를 확인한 뒤 다시 시도해 주세요.
          마중물에서 자료를 삭제하거나 연결을 해제해도 이미 게시된 SNS 콘텐츠는 자동 삭제되지
          않습니다.
        </p>
      </Section>
      <Section id="billing" title="제6조 유료 서비스와 정기결제">
        <p>
          유료 요금제, 포인트의 가격·사용 조건·유효기간 및 결제 주기는 결제 전 화면에 안내합니다.
          정기결제는 이용자가 표시된 조건에 동의한 경우에 진행하며, 결제·사용 내역은 이용 화면에서
          확인할 수 있습니다.
        </p>
        <p>
          구독 해지는 이후 정기결제를 중단하는 절차이며 이미 이루어진 결제의 환불과 구분됩니다. 구독
          관리 화면의 안내에 따라 해지를 신청할 수 있습니다.
        </p>
      </Section>
      <Section id="refund" title="제7조 청약철회·환불">
        <p>
          청약철회와 환불은 관련 법령 및 결제 당시 고지한 조건에 따라 처리합니다. 이용한 서비스와
          포인트, 콘텐츠 제공 여부 등을 확인하며, 법령이 보장하는 소비자의 권리를 제한하지 않습니다.
        </p>
        <p>
          중복 결제, 서비스 미제공 등 환불이 필요한 경우 가입 이메일, 결제일, 주문번호와 요청 사유를
          운영자에게 전달해 주세요. 확인 후 환불 가능 여부, 범위 및 처리 절차를 안내합니다.
        </p>
      </Section>
      <Section id="conduct" title="제8조 금지 행위와 이용 제한">
        <p>
          타인 사칭, 권리 침해, 불법·기만 광고, 스팸 게시, 비정상적인 자동 요청, 이용 한도 회피,
          서비스 보안 침해 행위를 금지합니다. 위반 시 사유와 필요한 조치를 안내하고 이용을 제한할 수
          있으며, 긴급한 보호 조치가 필요한 경우 우선 제한할 수 있습니다.
        </p>
      </Section>
      <Section id="termination" title="제9조 이용 종료와 개인정보">
        <p>
          이용자는 SNS 연결 해제와 데이터 삭제를 요청할 수 있습니다. 전체 회원 탈퇴·삭제는{" "}
          <a href="/data-deletion">사용자 데이터 삭제 안내</a>를 따릅니다. 개인정보의 처리에 관한
          사항은 <a href="/privacy">개인정보처리방침</a>에서 확인할 수 있습니다.
        </p>
      </Section>
      <Section id="contact" title="제10조 문의·분쟁 및 약관 변경">
        <p>
          운영자와 이용자는 서비스 관련 문제의 해결을 위해 성실히 협의합니다. 책임과 분쟁 해결에는
          관련 법령이 적용되며, 이 약관은 운영자의 고의·과실에 따른 법적 책임을 일괄 배제하지
          않습니다.
        </p>
        <p>
          약관 변경 시 변경 내용과 적용 시점을 안내하며, 법령에 따라 필요한 고지와 동의 절차를
          진행합니다.
        </p>
        <Contact />
      </Section>
    </>
  );
}

function DeletionContent() {
  return (
    <>
      <Section id="request" title="1. 계정 또는 데이터 삭제 요청">
        <p>
          마중물ON에 저장된 회원 정보, 가게 정보, 사진·숏츠, SNS 연결 정보의 삭제를 요청할 수
          있습니다. 아래 이메일이 등록되면 가입한 이메일 주소로 다음 내용을 보내 주세요.
        </p>
        <ol>
          <li>메일 제목: 마중물ON 개인정보 삭제 요청</li>
          <li>
            가입 이메일과 이름. 무료사용자는 사용한 브라우저·기기와 식별에 도움이 되는 이용 시점을
            적어 주세요.
          </li>
          <li>삭제 범위: 전체 계정, 특정 사진·숏츠, 특정 SNS 연결 정보 중 원하는 항목.</li>
          <li>연결한 SNS의 종류와 계정명 등 삭제 대상을 확인할 수 있는 정보.</li>
        </ol>
        <p>비밀번호, SNS 접근 토큰, 카드번호 전체나 신분증 사본은 보내지 마세요.</p>
        <Contact deletion />
      </Section>
      <Section id="self-service" title="2. 직접 삭제하거나 연결을 해제하는 방법">
        <ul>
          <li>
            <strong>저장한 사진·숏츠:</strong> 마중물에 로그인한 뒤 자료함에서 해당 자료의 삭제
            기능을 사용하세요. 삭제 완료 안내를 확인해 주세요.
          </li>
          <li>
            <strong>공식 SNS 연결:</strong> 올리기 화면의 해당 채널에서 연결 해제를 사용하세요. 다시
            게시하려면 계정 연결 승인이 필요합니다.
          </li>
          <li>
            <strong>무료사용의 기기 저장 자료:</strong> 브라우저 설정에서 마중물의 사이트 데이터를
            삭제할 수 있습니다. 서버에 남는 이용 기록까지 삭제하려면 별도 요청이 필요합니다.
          </li>
        </ul>
        <p>
          SNS 자체의 앱 접근 권한도 철회하려면 해당 SNS의 연결된 앱·웹사이트 또는 비즈니스 통합
          설정에서 마중물을 제거하세요.
        </p>
      </Section>
      <Section id="process" title="3. 요청 확인과 처리 결과">
        <p>
          요청을 받으면 계정과 삭제 범위를 확인하고, 필요한 경우 최소한의 추가 정보를 요청합니다.
          확인된 삭제 대상은 지체 없이 처리하고, 처리 결과 또는 지연 사유를 회신합니다.
        </p>
        <p>
          결제·거래 기록 등 법령상 보관 의무가 있는 정보는 해당 기간 동안 제한된 목적으로 보관할 수
          있습니다. 이 경우 보관하는 항목과 사유를 안내합니다. 전체 계정을 삭제하기 전에 필요한
          자료를 다운로드하고 구독 상태도 확인해 주세요.
        </p>
      </Section>
      <Section id="scope" title="4. 삭제 범위에서 구분할 사항">
        <p>
          마중물 자료함 삭제, SNS 연결 해제, 회원 탈퇴는 서로 다른 작업입니다. 연결 해제만으로
          자료함과 게시 이력이 모두 삭제되지는 않습니다.
        </p>
        <p>
          이미 Instagram·Threads·Facebook·YouTube·네이버 등에 공개된 게시물과 외부에 공유된 사본은
          마중물의 데이터 삭제로 자동 삭제되지 않습니다. 각 SNS에서 해당 게시물을 직접 삭제해
          주세요.
        </p>
        <p>
          이 페이지는 <strong>데이터 삭제 요청 방법을 안내하는 페이지</strong>입니다. 페이지
          방문이나 메일 앱 열기만으로 요청이 접수되거나 데이터가 삭제되지는 않습니다.
        </p>
      </Section>
    </>
  );
}

export function LegalPage({ kind }: { kind: LegalKind }) {
  const current = LEGAL_LINKS.find(({ href }) => href === `/${kind}`)!;
  const needsContact =
    !LEGAL_CONTACT.businessName || !LEGAL_CONTACT.privacyOfficer || !LEGAL_CONTACT.email;
  return (
    <div className="mj-legal">
      <PublicHeader current="home" />
      <main className="mj-legal-main">
        <a className="mj-legal-home" href="/?mode=landing">
          마중물ON 홈으로
        </a>
        <header className="mj-legal-heading">
          <h1>{current.label}</h1>
          <p>
            최종 수정일: <time dateTime={updatedAt}>2026년 12월 18일</time>
          </p>
        </header>
        <nav className="mj-legal-nav" aria-label="정책 페이지">
          {LEGAL_LINKS.map(({ href, label }) => (
            <a key={href} href={href} aria-current={href === current.href ? "page" : undefined}>
              {label}
            </a>
          ))}
        </nav>
        {needsContact ? (
          <aside className="mj-legal-notice">
            운영자 정보와 문의·삭제 요청 연락처를 확인 중인 기본 안내입니다. 확인이 끝나면 이
            페이지에 반영합니다.
          </aside>
        ) : null}
        <article>
          {kind === "privacy" ? (
            <PrivacyContent />
          ) : kind === "terms" ? (
            <TermsContent />
          ) : (
            <DeletionContent />
          )}
        </article>
      </main>
      <PublicFooter />
    </div>
  );
}
