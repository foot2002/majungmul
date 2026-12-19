/** Confirmed operator details. Footer, help, and legal pages read this file. */
export const COMPANY = {
  name: "(주)와이즈인컴퍼니",
  ceo: "김원표",
  address: "서울특별시 강남구 언주로 309, 기성빌딩 3층 (06229)",
  businessNumber: "113-86-13917",
  businessCheckUrl: "https://www.ftc.go.kr/bizCommPop.do?wrkr_no=1138613917",
  mailOrder: "제2010-서울강남-00331호",
  phone: "02-558-5144",
  fax: "02-558-5146",
  email: "customer@wiseinc.co.kr",
  privacyOfficer: "김원표",
  hosting: "Amazon Web Services",
  /** Empty until the owner sets hours. The help screen hides this line when empty. */
  supportHours: "",
} as const;

export function companyInfoLines(): string[] {
  return [
    `${COMPANY.name} · 대표 ${COMPANY.ceo}`,
    COMPANY.address,
    `사업자등록번호 ${COMPANY.businessNumber}`,
    `통신판매업 신고 ${COMPANY.mailOrder}`,
    `전화 ${COMPANY.phone} · 팩스 ${COMPANY.fax} · ${COMPANY.email}`,
    `개인정보 보호책임자 ${COMPANY.privacyOfficer} · 호스팅 ${COMPANY.hosting}`,
  ];
}
