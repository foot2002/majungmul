import { randomUUID } from "node:crypto";
import { HELP_FAQ_CHIPS, type HelpFaq } from "@/majungmul/help-faq";
import { getDb } from "./db";

export const FAQ_CATEGORIES = HELP_FAQ_CHIPS.filter((item) => item !== "자주 묻는");

export type FaqCategory = Exclude<(typeof HELP_FAQ_CHIPS)[number], "자주 묻는">;

export type Faq = HelpFaq & {
  slug: string;
  sortOrder: number;
  hiddenAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type FaqDraft = {
  id?: string;
  slug?: string;
  category: string;
  frequent: boolean;
  question: string;
  answer: string;
  sortOrder?: number;
};

export function isFaqCategory(value: string): value is FaqCategory {
  return (FAQ_CATEGORIES as readonly string[]).includes(value);
}

function iso(value: unknown) {
  return value ? new Date(String(value)).toISOString() : null;
}

function rowOf(row: Record<string, unknown>): Faq {
  const category = String(row["category"] || "");
  return {
    id: String(row["id"]),
    slug: String(row["slug"] || row["id"]),
    category: isFaqCategory(category) ? category : "시작하기",
    frequent: Boolean(row["frequent"]),
    question: String(row["question"] || ""),
    answer: String(row["answer"] || ""),
    sortOrder: Number(row["sort_order"] || 0),
    hiddenAt: iso(row["hidden_at"]),
    createdAt: iso(row["created_at"]) || new Date().toISOString(),
    updatedAt: iso(row["updated_at"]) || new Date().toISOString(),
  };
}

export function publicFaq(row: Faq): HelpFaq {
  return {
    id: row.slug || row.id,
    category: row.category,
    frequent: row.frequent,
    question: row.question,
    answer: row.answer,
  };
}

export type FaqStore = {
  listPublic(): Promise<Faq[]>;
  listAdmin(): Promise<Faq[]>;
  getAdmin(id: string): Promise<Faq | null>;
  save(draft: FaqDraft): Promise<Faq>;
  hide(id: string): Promise<boolean>;
  publish(id: string): Promise<boolean>;
  remove(id: string): Promise<boolean>;
};

function cleanDraft(draft: FaqDraft) {
  if (!isFaqCategory(draft.category)) throw new Error("분류를 골라 주세요.");
  const question = draft.question.trim();
  const answer = draft.answer.trim();
  if (!question || !answer) throw new Error("질문과 답을 적어 주세요.");
  return { ...draft, question, answer, category: draft.category };
}

export function createPostgresFaqStore(db = getDb()): FaqStore {
  return {
    async listPublic() {
      const rows = await db`select * from help_faqs where hidden_at is null order by sort_order asc, created_at asc`;
      return rows.map((row) => rowOf(row as Record<string, unknown>));
    },
    async listAdmin() {
      const rows = await db`select * from help_faqs order by sort_order asc, created_at asc`;
      return rows.map((row) => rowOf(row as Record<string, unknown>));
    },
    async getAdmin(id) {
      const rows = await db`select * from help_faqs where id = ${id}::uuid limit 1`;
      return rows[0] ? rowOf(rows[0] as Record<string, unknown>) : null;
    },
    async save(draft) {
      const clean = cleanDraft(draft);
      if (clean.id) {
        const rows = await db`
          update help_faqs set
            category = ${clean.category}, frequent = ${clean.frequent},
            question = ${clean.question}, answer = ${clean.answer},
            sort_order = ${clean.sortOrder ?? 0}, updated_at = now()
          where id = ${clean.id}::uuid
          returning *
        `;
        if (!rows[0]) throw new Error("질문을 찾을 수 없어요.");
        return rowOf(rows[0] as Record<string, unknown>);
      }
      const id = randomUUID();
      const slug = (clean.slug || id).trim() || id;
      const rows = await db`
        insert into help_faqs (id, slug, category, frequent, question, answer, sort_order)
        values (${id}::uuid, ${slug}, ${clean.category}, ${clean.frequent}, ${clean.question}, ${clean.answer}, ${clean.sortOrder ?? 0})
        returning *
      `;
      return rowOf(rows[0] as Record<string, unknown>);
    },
    async hide(id) {
      const rows = await db`update help_faqs set hidden_at = now(), updated_at = now() where id = ${id}::uuid returning id`;
      return rows.length > 0;
    },
    async publish(id) {
      const rows = await db`update help_faqs set hidden_at = null, updated_at = now() where id = ${id}::uuid returning id`;
      return rows.length > 0;
    },
    async remove(id) {
      const rows = await db`delete from help_faqs where id = ${id}::uuid returning id`;
      return rows.length > 0;
    },
  };
}

export function createMemoryFaqStore(rows: Faq[] = []): FaqStore & { rows: Faq[] } {
  return {
    rows,
    async listPublic() {
      return rows.filter((item) => !item.hiddenAt).sort((a, b) => a.sortOrder - b.sortOrder);
    },
    async listAdmin() {
      return [...rows].sort((a, b) => a.sortOrder - b.sortOrder);
    },
    async getAdmin(id) {
      return rows.find((item) => item.id === id) || null;
    },
    async save(draft) {
      const clean = cleanDraft(draft);
      const now = new Date().toISOString();
      if (clean.id) {
        const current = rows.find((item) => item.id === clean.id);
        if (!current) throw new Error("질문을 찾을 수 없어요.");
        Object.assign(current, {
          category: clean.category,
          frequent: clean.frequent,
          question: clean.question,
          answer: clean.answer,
          sortOrder: clean.sortOrder ?? current.sortOrder,
          updatedAt: now,
        });
        return current;
      }
      const id = randomUUID();
      const created: Faq = {
        id,
        slug: (clean.slug || id).trim() || id,
        category: clean.category,
        frequent: clean.frequent,
        question: clean.question,
        answer: clean.answer,
        sortOrder: clean.sortOrder ?? rows.length + 1,
        hiddenAt: null,
        createdAt: now,
        updatedAt: now,
      };
      rows.push(created);
      return created;
    },
    async hide(id) {
      const current = rows.find((item) => item.id === id);
      if (!current) return false;
      current.hiddenAt = new Date().toISOString();
      current.updatedAt = current.hiddenAt;
      return true;
    },
    async publish(id) {
      const current = rows.find((item) => item.id === id);
      if (!current) return false;
      current.hiddenAt = null;
      current.updatedAt = new Date().toISOString();
      return true;
    },
    async remove(id) {
      const index = rows.findIndex((item) => item.id === id);
      if (index < 0) return false;
      rows.splice(index, 1);
      return true;
    },
  };
}
