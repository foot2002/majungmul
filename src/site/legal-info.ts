import { COMPANY } from "@/majungmul/company-info";

// Public business/contact information only. Never put credentials in this file.
export const LEGAL_CONTACT = {
  businessName: COMPANY.name,
  privacyOfficer: COMPANY.privacyOfficer,
  email: COMPANY.email,
};

export const LEGAL_LINKS = [
  { href: "/privacy", label: "개인정보처리방침" },
  { href: "/terms", label: "이용약관" },
  { href: "/data-deletion", label: "사용자 데이터 삭제" },
] as const;
