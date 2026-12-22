import { describe, expect, it } from "vitest";
import { COMPANY, companyInfoLines } from "@/majungmul/company-info";
import { HELP_FAQ, helpFaqFor } from "@/majungmul/help-faq";
import { publicFooterMarkup } from "@/site/footer";
import { LEGAL_CONTACT } from "@/site/legal-info";
import { supportPlanLabel } from "@/majungmul/support-labels";

describe("help phase 1", () => {
  it("keeps company details in one place and on the footer", () => {
    const html = publicFooterMarkup();
    expect(html).toContain(COMPANY.businessNumber);
    expect(html).toContain(COMPANY.businessCheckUrl);
    expect(html).toContain("개인정보처리방침");
    expect(html).toContain('class="mj-privacy-link"');
    expect(html).toContain("/notice");
    expect(html).not.toContain("카카오");
    expect(LEGAL_CONTACT.email).toBe(COMPANY.email);
    expect(companyInfoLines()).toHaveLength(6);
  });

  it("points inquiry answers at the help form and keeps unused channels out", () => {
    const text = HELP_FAQ.map((item) => `${item.question} ${item.answer}`).join("\n");
    expect(HELP_FAQ.find((item) => item.id === "shorts-fail")?.answer).toContain("소통하기 › 문의에서");
    expect(HELP_FAQ.find((item) => item.id === "shorts-fail")?.answer).toContain("쇼츠 생성 횟수는 차감되지 않아요");
    expect(HELP_FAQ.find((item) => item.id === "refund")?.answer).toContain("소통하기 › 문의에서");
    expect(text).not.toContain("카카오");
    expect(helpFaqFor("자주 묻는").length).toBeGreaterThan(1);
    expect(HELP_FAQ.find((item) => item.id === "blog")?.answer).toContain("스위치를 켜고 올리기");
    expect(HELP_FAQ.find((item) => item.id === "password")?.answer).toContain("가입한 이메일");
    expect(HELP_FAQ.find((item) => item.id === "guest")?.answer).toContain("글 세트 5번");
    expect(HELP_FAQ.find((item) => item.id === "leave")?.answer).toContain("쇼츠");
    expect(HELP_FAQ.find((item) => item.id === "leave")?.answer).not.toContain("숏츠");
  });

  it("labels member plans for inquiry context", () => {
    expect(supportPlanLabel("베이직")).toBe("베이직");
    expect(supportPlanLabel("프로")).toBe("프로");
    expect(supportPlanLabel(null)).toBe("무료 체험");
    expect(supportPlanLabel("")).toBe("무료 체험");
  });
});
