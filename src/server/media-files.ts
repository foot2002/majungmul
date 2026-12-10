import { randomUUID } from "node:crypto";
import { getDb } from "./db";
import { mediaUploadSchema, type SavedMediaFile } from "@/lib/media-files";
import {
  mediaStorageConfig,
  mediaObjectKey,
  objectStorage,
  MediaStorageError,
  type StoredObject,
} from "./media-storage";

type FileRow = StoredObject & {
  user_id: string;
  material_id: string;
  request_id: string;
  storage_env: string;
  role: SavedMediaFile["role"];
  status: string;
  created_at: Date;
  data?: Record<string, unknown>;
};
const visible = (file: FileRow): SavedMediaFile => ({
  id: file.id,
  materialId: file.material_id,
  role: file.role,
  status: file.status,
  contentType: file.content_type,
  size: Number(file.size_bytes),
  createdAt: file.created_at.toISOString(),
  title: String(file.data?.["summary"] || "저장한 파일"),
  ...(typeof file.data?.["shortsMode"] === "string" ? { mode: file.data["shortsMode"] } : {}),
});
function config() {
  const value = mediaStorageConfig();
  if (!value)
    throw new MediaStorageError(
      "파일 보관 연결을 준비 중이에요. 다운로드로 먼저 저장해 주세요.",
      503,
    );
  return value;
}

export function mediaFileService(db = getDb(), storage = objectStorage) {
  async function owned(userId: string, id: string) {
    const env = config().environment;
    const rows = await db<FileRow[]>`select f.*, m.data from media_files f join materials m
      on m.user_id=f.user_id and m.id=f.material_id
      where f.user_id=${userId}::uuid and f.id=${id}::uuid and f.storage_env=${env}`;
    if (!rows[0]) throw new MediaStorageError("저장한 파일을 찾지 못했어요.", 404);
    return rows[0];
  }
  return {
    async reserve(userId: string, raw: unknown) {
      const input = mediaUploadSchema.parse(raw),
        cfg = config();
      const row = await db.begin(async (tx) => {
        // Serialize a member's reservations, including retries from two tabs.
        await tx`select id from users where id=${userId}::uuid for update`;
        const existing = await tx<
          FileRow[]
        >`select * from media_files where user_id=${userId}::uuid and request_id=${input.requestId}::uuid`;
        if (existing[0]) {
          const f = existing[0];
          if (
            f.sha256 !== input.sha256 ||
            Number(f.size_bytes) !== input.size ||
            f.content_type !== input.contentType ||
            f.role !== input.role ||
            f.storage_env !== cfg.environment ||
            (input.materialId && f.material_id !== input.materialId)
          )
            throw new MediaStorageError(
              "이전에 요청한 파일과 달라요. 새 파일로 저장해 주세요.",
              409,
            );
          if (!["pending", "ready"].includes(f.status))
            throw new MediaStorageError("삭제 중이거나 종료된 파일이에요.", 409);
          return f;
        }
        const count =
          await tx`select count(*)::int as count from media_files where user_id=${userId}::uuid and status='pending' and created_at > now()-interval '1 hour'`;
        if (Number(count[0]?.["count"]) >= 40)
          throw new MediaStorageError(
            "업로드 중인 파일이 많아요. 잠시 후 다시 저장해 주세요.",
            429,
          );
        const id = randomUUID(),
          materialId = input.materialId || `media-${input.requestId}`;
        if (input.materialId) {
          const material =
            await tx`select id from materials where user_id=${userId}::uuid and id=${materialId} for update`;
          if (!material[0]) throw new MediaStorageError("먼저 사진 자료를 저장해 주세요.", 404);
        } else {
          const sources = input.sourceIds.length
            ? await tx`select id from materials where user_id=${userId}::uuid and id in ${tx(input.sourceIds)}`
            : [];
          const data = {
            id: materialId,
            src: input.role === "video" ? "video" : "photo",
            kind: input.role === "video" ? "숏츠" : null,
            summary: input.title || "저장한 파일",
            status: "uploading",
            at: Date.now(),
            excluded: input.role === "video",
            tags: [],
            menu: [],
            used: 0,
            archived: false,
            ...(input.mode ? { shortsMode: input.mode } : {}),
            ...(input.duration ? { duration: input.duration } : {}),
            sourceMaterialIds: sources.map((row) => String(row["id"])),
          };
          await tx`insert into materials(user_id,id,data) values(${userId}::uuid,${materialId},${tx.json(data)})`;
        }
        const rows = await tx<FileRow[]>`insert into media_files
          (id,user_id,material_id,request_id,storage_env,bucket,object_key,role,content_type,size_bytes,sha256)
          values (${id}::uuid,${userId}::uuid,${materialId},${input.requestId}::uuid,${cfg.environment},${cfg.bucket},
          ${mediaObjectKey(cfg.environment, userId, id, input.role, input.contentType)},${input.role},${input.contentType},${input.size},${input.sha256}) returning *`;
        return rows[0]!;
      });
      if (row.status === "ready") return { file: visible(row), complete: true as const };
      return {
        file: visible(row),
        complete: false as const,
        uploadUrl: await storage.uploadUrl(row),
        headers: {
          "Content-Type": row.content_type,
          "If-None-Match": "*",
          "x-amz-checksum-sha256": row.sha256,
          "x-amz-meta-media-id": row.id,
        },
      };
    },
    async complete(userId: string, id: string) {
      const file = await owned(userId, id);
      if (file.status === "ready") return visible(file);
      if (file.status !== "pending") throw new MediaStorageError("완료할 수 없는 업로드예요.", 409);
      return db.begin(async (tx) => {
        // Same material lock order as reservation/deletion.
        await tx`select id from materials where user_id=${userId}::uuid and id=${file.material_id} for update`;
        const rows = await tx<
          FileRow[]
        >`select * from media_files where user_id=${userId}::uuid and id=${id}::uuid for update`;
        if (!rows[0] || !["pending", "ready"].includes(rows[0].status))
          throw new MediaStorageError("업로드가 종료됐어요.", 409);
        if (rows[0].status !== "ready") {
          await storage.verify(rows[0]);
          await tx`update media_files set status='ready',updated_at=now() where id=${id}::uuid`;
          await tx`update materials set data=jsonb_set(data,'{status}','"ready"'),updated_at=now()
            where user_id=${userId}::uuid and id=${file.material_id} and data->>'status'='uploading'`;
        }
        return visible({ ...file, status: "ready" });
      });
    },
    async list(userId: string, before?: { at: string; id: string }) {
      const env = config().environment;
      const rows = await db<
        FileRow[]
      >`select f.*,m.data from media_files f join materials m on m.user_id=f.user_id and m.id=f.material_id
        where f.user_id=${userId}::uuid and f.storage_env=${env} and f.status='ready' and f.role <> 'thumbnail'
        ${before ? db`and (f.created_at,f.id) < (${before.at}::timestamptz,${before.id}::uuid)` : db``}
        order by f.created_at desc,f.id desc limit 31`;
      return { files: rows.slice(0, 30).map(visible), hasMore: rows.length > 30 };
    },
    async access(userId: string, id: string, download = false) {
      const file = await owned(userId, id);
      if (file.status !== "ready")
        throw new MediaStorageError("파일 저장이 아직 완료되지 않았어요.", 409);
      return { url: await storage.accessUrl(file, download), file: visible(file) };
    },
    async removeMaterial(userId: string, materialId: string) {
      await db.begin(async (tx) => {
        await tx`select id from materials where user_id=${userId}::uuid and id=${materialId} for update`;
        const rows = await tx<
          FileRow[]
        >`select * from media_files where user_id=${userId}::uuid and material_id=${materialId} for update`;
        for (const row of rows) {
          if (row.storage_env !== config().environment)
            throw new MediaStorageError("이 자료를 저장한 환경에서 삭제해 주세요.", 409);
          await storage.remove(row);
        }
        await tx`delete from media_files where user_id=${userId}::uuid and material_id=${materialId}`;
        await tx`delete from materials where user_id=${userId}::uuid and id=${materialId}`;
      });
    },
  };
}
