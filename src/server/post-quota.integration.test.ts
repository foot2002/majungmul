// @vitest-environment node
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { expect, it } from "vitest";
import { enforcePostQuota, PostQuotaError, readPostQuota } from "./post-quota";

// Opt-in against the development application's non-owner DB role. Always rolls back.
it.skipIf(process.env["TEST_MEMBER_DB"] !== "1")(
  "reads member quota and saves state without schema-owner permissions",
  async () => {
    expect(new URL(process.env["DATABASE_URL"]!).pathname).toBe("/majungmul_dev");
    const db = postgres(process.env["DATABASE_URL"]!, {
      ssl: "require",
      max: 1,
      connect_timeout: 6,
    });
    const rollback = new Error("fixture rollback");
    try {
      await db
        .begin(async (tx) => {
          const [role] = await tx`
          select current_user <> pg_get_userbyid(relowner) as non_owner
          from pg_class where oid = 'member_service_grants'::regclass
        `;
          expect(role!["non_owner"]).toBe(true);
          const id = randomUUID();
          await tx`
          insert into users(id,email,password_hash,name)
          values(${id}::uuid,${`quota-fixture-${id}@example.invalid`},'disabled-fixture','Quota test')
        `;
          const initial = await readPostQuota(tx, id, { posts: [] });
          expect(initial.created).toBe(0);
          await tx`
          update member_post_grants set status='active',create_limit=1,edit_limit=3
          where user_id=${id}::uuid
        `;
          // Active trial grants take priority over the legacy base grant.
          // Configure this fixture's effective bucket too; roll back both rows below.
          await tx`
          update member_service_grants g set create_limit=1,edit_limit=3
          from services s
          where g.user_id=${id}::uuid and s.id=g.service_id and s.code='trial'
        `;
          const state = { profile: { name: "가게 저장 검증" }, posts: [] };
          await enforcePostQuota(tx, id, null, state);
          await tx`insert into shop_state(user_id,state) values(${id}::uuid,${tx.json(state)})`;
          expect((await readPostQuota(tx, id, state)).remaining).toBe(1);

          const post = { id: "fixture-post", at: Date.now(), drafts: { blog: { body: "본문" } } };
          const next = { ...state, posts: [post] };
          await enforcePostQuota(tx, id, state, next);
          expect((await readPostQuota(tx, id, next)).remaining).toBe(0);
          await expect(
            enforcePostQuota(tx, id, next, {
              ...state,
              posts: [post, { ...post, id: "over-limit" }],
            }),
          ).rejects.toBeInstanceOf(PostQuotaError);
          throw rollback;
        })
        .catch((error) => {
          if (error !== rollback) throw error;
        });
    } finally {
      await db.end({ timeout: 1 });
    }
  },
  30000,
);
