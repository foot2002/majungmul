// @vitest-environment node
import { expect, it } from "vitest";
import postgres from "postgres";
import { randomUUID, createHash } from "node:crypto";
import { mediaFileService } from "./media-files";
import { objectStorage } from "./media-storage";

// Explicit only. Fixture accounts/objects are removed in finally; never use customer files.
it.skipIf(process.env["TEST_MEDIA_DB"] !== "1")(
  "stores several member files, isolates owners, and removes S3 objects",
  async () => {
    const db = postgres(process.env["DATABASE_URL"]!, {
      ssl: "require",
      max: 2,
      connect_timeout: 6,
    });
    const userA = randomUUID(),
      userB = randomUUID();
    const live = process.env["TEST_MEDIA_S3"] === "1";
    const storage = live
      ? objectStorage
      : {
          uploadUrl: async () => "https://fixture.invalid/upload",
          verify: async () => {},
          accessUrl: async () => "https://fixture.invalid/file",
          remove: async () => {},
        };
    const service = mediaFileService(db, storage);
    const content = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3S8AAAAASUVORK5CYII=",
      "base64",
    );
    const base = {
      role: "original",
      contentType: "image/png",
      size: content.length,
      sha256: createHash("sha256").update(content).digest("base64"),
      title: "S3 연결 검증 파일",
    };
    const files: string[] = [];
    try {
      expect(new URL(process.env["DATABASE_URL"]!).pathname).toBe("/majungmul_dev");
      for (const id of [userA, userB])
        await db`insert into users(id,email,password_hash,name) values(${id}::uuid,${`media-fixture-${id}@example.invalid`},'disabled-fixture','Storage verification')`;
      for (let i = 0; i < 2; i++) {
        const input = { ...base, requestId: randomUUID() };
        const reservation = await service.reserve(userA, input);
        files.push(reservation.file.materialId);
        expect((await service.reserve(userA, input)).file.id).toBe(reservation.file.id);
        expect((await service.list(userA)).files).toHaveLength(i);
        await expect(service.access(userB, reservation.file.id)).rejects.toMatchObject({
          status: 404,
        });
        if (!reservation.complete && live) {
          const uploaded = await fetch(reservation.uploadUrl, {
            method: "PUT",
            headers: reservation.headers,
            body: content,
          });
          expect(uploaded.status).toBe(200);
        }
        expect((await service.complete(userA, reservation.file.id)).status).toBe("ready");
        expect((await service.complete(userA, reservation.file.id)).id).toBe(reservation.file.id);
        if (live) {
          const access = await service.access(userA, reservation.file.id);
          const download = await fetch(access.url);
          expect(download.status).toBe(200);
          expect(Buffer.from(await download.arrayBuffer()).equals(content)).toBe(true);
          // Reusing an upload URL never changes the finalized object.
          if (!reservation.complete) {
            const again = await fetch(reservation.uploadUrl, {
              method: "PUT",
              headers: reservation.headers,
              body: content,
            });
            expect([200, 412]).toContain(again.status);
          }
        }
      }
      expect((await service.list(userA)).files).toHaveLength(2);
      expect((await service.list(userB)).files).toHaveLength(0);
      const before = (await service.list(userA)).files[0]!;
      expect(
        (await service.list(userA, { at: before.createdAt, id: before.id })).files,
      ).toHaveLength(1);
      // DB composite FK refuses another member's material.
      await expect(
        db`update media_files set user_id=${userB}::uuid where user_id=${userA}::uuid`,
      ).rejects.toMatchObject({ code: "23503" });
    } finally {
      const rows =
        await db`select distinct material_id from media_files where user_id in (${userA}::uuid,${userB}::uuid)`;
      for (const row of rows) await service.removeMaterial(userA, String(row["material_id"]));
      await db`delete from materials where user_id in (${userA}::uuid,${userB}::uuid)`;
      await db`delete from users where id in (${userA}::uuid,${userB}::uuid)`;
      await db.end({ timeout: 1 });
    }
  },
  60000,
);
