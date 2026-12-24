import { randomUUID } from "node:crypto";
import { isNoticeCategory, noticeIsVisible, pickHomeNotice, type NoticeCategory } from "@/majungmul/notice-text";
import { getDb } from "./db";

export type Notice = {
  id: string;
  category: NoticeCategory;
  title: string;
  body: string;
  isImportant: boolean;
  showFrom: string | null;
  showUntil: string | null;
  publishedAt: string | null;
  hiddenAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type NoticeDraft = {
  id?: string;
  category: string;
  title: string;
  body: string;
  isImportant: boolean;
  showFrom: string | null;
  showUntil: string | null;
};

function iso(value: unknown) {
  return value ? new Date(String(value)).toISOString() : null;
}

function rowOf(row: Record<string, unknown>): Notice {
  return {
    id: String(row["id"]),
    category: isNoticeCategory(String(row["category"])) ? (String(row["category"]) as NoticeCategory) : "notice",
    title: String(row["title"] || ""),
    body: String(row["body"] || ""),
    isImportant: Boolean(row["is_important"]),
    showFrom: iso(row["show_from"]),
    showUntil: iso(row["show_until"]),
    publishedAt: iso(row["published_at"]),
    hiddenAt: iso(row["hidden_at"]),
    createdAt: iso(row["created_at"]) || new Date().toISOString(),
    updatedAt: iso(row["updated_at"]) || new Date().toISOString(),
  };
}

export type NoticeStore = {
  listPublic(): Promise<Notice[]>;
  getPublic(id: string): Promise<Notice | null>;
  home(): Promise<Notice | null>;
  listAdmin(): Promise<Notice[]>;
  getAdmin(id: string): Promise<Notice | null>;
  save(draft: NoticeDraft): Promise<Notice>;
  hide(id: string): Promise<boolean>;
  publish(id: string): Promise<boolean>;
  remove(id: string): Promise<boolean>;
};

export function createPostgresNoticeStore(db = getDb()): NoticeStore {
  return {
    async listPublic() {
      const rows = await db`select * from notices where published_at is not null and hidden_at is null order by published_at desc`;
      return rows.map((row) => rowOf(row as Record<string, unknown>)).filter((item) => noticeIsVisible(item));
    },
    async getPublic(id) {
      const rows = await db`select * from notices where id = ${id}::uuid limit 1`;
      const notice = rows[0] ? rowOf(rows[0] as Record<string, unknown>) : null;
      return notice && noticeIsVisible(notice) ? notice : null;
    },
    async home() {
      return pickHomeNotice(await this.listPublic());
    },
    async listAdmin() {
      const rows = await db`select * from notices order by updated_at desc`;
      return rows.map((row) => rowOf(row as Record<string, unknown>));
    },
    async getAdmin(id) {
      const rows = await db`select * from notices where id = ${id}::uuid limit 1`;
      return rows[0] ? rowOf(rows[0] as Record<string, unknown>) : null;
    },
    async save(draft) {
      if (!isNoticeCategory(draft.category)) throw new Error("분류를 골라 주세요.");
      const title = draft.title.trim();
      const body = draft.body.trim();
      if (!title || !body) throw new Error("제목과 본문을 적어 주세요.");
      if (draft.id) {
        const rows = await db`
          update notices set
            category = ${draft.category}, title = ${title}, body = ${body}, is_important = ${draft.isImportant},
            show_from = ${draft.showFrom}, show_until = ${draft.showUntil},
            published_at = coalesce(published_at, now()), updated_at = now()
          where id = ${draft.id}::uuid
          returning *
        `;
        if (!rows[0]) throw new Error("공지를 찾을 수 없어요.");
        return rowOf(rows[0] as Record<string, unknown>);
      }
      const id = randomUUID();
      const rows = await db`
        insert into notices (id, category, title, body, is_important, show_from, show_until, published_at)
        values (${id}::uuid, ${draft.category}, ${title}, ${body}, ${draft.isImportant}, ${draft.showFrom}, ${draft.showUntil}, now())
        returning *
      `;
      return rowOf(rows[0] as Record<string, unknown>);
    },
    async hide(id) {
      const rows = await db`update notices set hidden_at = now(), updated_at = now() where id = ${id}::uuid returning id`;
      return rows.length > 0;
    },
    async publish(id) {
      const rows = await db`
        update notices set
          hidden_at = null,
          published_at = coalesce(published_at, now()),
          updated_at = now()
        where id = ${id}::uuid
        returning id
      `;
      return rows.length > 0;
    },
    async remove(id) {
      const rows = await db`delete from notices where id = ${id}::uuid returning id`;
      return rows.length > 0;
    },
  };
}

export function createMemoryNoticeStore(rows: Notice[] = []): NoticeStore & { rows: Notice[] } {
  return {
    rows,
    async listPublic() {
      return rows.filter((item) => noticeIsVisible(item)).sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));
    },
    async getPublic(id) {
      const notice = rows.find((item) => item.id === id) || null;
      return notice && noticeIsVisible(notice) ? notice : null;
    },
    async home() {
      return pickHomeNotice(await this.listPublic());
    },
    async listAdmin() {
      return [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async getAdmin(id) {
      return rows.find((item) => item.id === id) || null;
    },
    async save(draft) {
      if (!isNoticeCategory(draft.category)) throw new Error("분류를 골라 주세요.");
      const title = draft.title.trim();
      const body = draft.body.trim();
      if (!title || !body) throw new Error("제목과 본문을 적어 주세요.");
      const now = new Date().toISOString();
      if (draft.id) {
        const current = rows.find((item) => item.id === draft.id);
        if (!current) throw new Error("공지를 찾을 수 없어요.");
        Object.assign(current, {
          category: draft.category,
          title,
          body,
          isImportant: draft.isImportant,
          showFrom: draft.showFrom,
          showUntil: draft.showUntil,
          publishedAt: current.publishedAt || now,
          updatedAt: now,
        });
        return current;
      }
      const created: Notice = {
        id: randomUUID(),
        category: draft.category,
        title,
        body,
        isImportant: draft.isImportant,
        showFrom: draft.showFrom,
        showUntil: draft.showUntil,
        publishedAt: now,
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
      const now = new Date().toISOString();
      current.hiddenAt = null;
      current.publishedAt = current.publishedAt || now;
      current.updatedAt = now;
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
