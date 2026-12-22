import { describe, expect, it } from "vitest";
import { HELP_FAQ } from "@/majungmul/help-faq";
import { createMemoryFaqStore, publicFaq } from "./faqs";

describe("faqs", () => {
  it("hides a faq from the public list", async () => {
    const store = createMemoryFaqStore();
    const saved = await store.save({
      category: "시작하기",
      frequent: true,
      question: "가입 없이 써 볼 수 있나요?",
      answer: HELP_FAQ[0]?.answer || "답을 적어요.",
    });
    expect(await store.listPublic()).toHaveLength(1);
    await store.hide(saved.id);
    expect(await store.listPublic()).toHaveLength(0);
    await store.publish(saved.id);
    expect(await store.listPublic()).toHaveLength(1);
  });

  it("keeps a hidden faq hidden when it is saved again", async () => {
    const store = createMemoryFaqStore();
    const saved = await store.save({
      category: "계정",
      frequent: false,
      question: "비밀번호를 잊었어요",
      answer: "가입한 이메일을 알려 주세요.",
    });
    await store.hide(saved.id);
    const updated = await store.save({
      id: saved.id,
      category: "계정",
      frequent: false,
      question: "비밀번호를 잊었어요",
      answer: "가입한 이메일을 전화로 알려 주세요.",
    });
    expect(updated.hiddenAt).toBeTruthy();
    expect(await store.listPublic()).toHaveLength(0);
  });

  it("deletes a faq from the store", async () => {
    const store = createMemoryFaqStore();
    const saved = await store.save({
      category: "글",
      frequent: false,
      question: "한 번에 어떤 글이 만들어지나요?",
      answer: "고른 채널에 맞는 글을 한 번에 만들어요.",
    });
    expect(await store.remove(saved.id)).toBe(true);
    expect(await store.listAdmin()).toHaveLength(0);
  });

  it("exposes the public slug as the faq id", async () => {
    const store = createMemoryFaqStore();
    const saved = await store.save({
      slug: "guest",
      category: "시작하기",
      frequent: true,
      question: "가입 없이 써 볼 수 있나요?",
      answer: "네.",
    });
    expect(publicFaq(saved).id).toBe("guest");
  });
});
