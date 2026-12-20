export const PARTNER_TYPES = [
  { id: "franchise", label: "프랜차이즈 본사" },
  { id: "dealer", label: "지역 총판·대리점" },
  { id: "agency", label: "마케팅 대행사" },
  { id: "org", label: "단체·지자체" },
  { id: "other", label: "기타" },
] as const;

export type PartnerType = (typeof PARTNER_TYPES)[number]["id"];
export type PartnerStatus = "new" | "contacted" | "done";

export function isPartnerType(value: string): value is PartnerType {
  return PARTNER_TYPES.some((item) => item.id === value);
}

export function partnerTypeLabel(id: string) {
  return PARTNER_TYPES.find((item) => item.id === id)?.label || "기타";
}

export function partnerStatusLabel(status: string) {
  if (status === "contacted") return "연락함";
  if (status === "done") return "끝";
  return "새로 옴";
}
