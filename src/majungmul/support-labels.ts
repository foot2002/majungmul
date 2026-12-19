export const SUPPORT_CATEGORIES = [
  { id: "how", label: "이용 방법" },
  { id: "billing", label: "결제·환불" },
  { id: "bug", label: "오류 신고" },
  { id: "account", label: "계정" },
  { id: "other", label: "기타" },
] as const;

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number]["id"];

export function supportPlanLabel(planName?: string | null) {
  return planName === "베이직" || planName === "프로" ? planName : "무료 체험";
}
