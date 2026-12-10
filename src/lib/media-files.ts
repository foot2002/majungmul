import { z } from "zod";

export const mediaUploadSchema = z
  .object({
    requestId: z.string().uuid(),
    materialId: z.string().min(1).max(120).optional(),
    role: z.enum(["original", "video", "thumbnail"]),
    contentType: z.enum(["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"]),
    size: z
      .number()
      .int()
      .positive()
      .max(100 * 1024 * 1024),
    sha256: z.string().regex(/^[A-Za-z0-9+/]{43}=$/),
    title: z.string().trim().max(200).default(""),
    mode: z.enum(["narration", "video"]).optional(),
    sourceIds: z.array(z.string().min(1).max(120)).max(30).default([]),
    duration: z.number().positive().max(180).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if ((value.role === "video") !== value.contentType.startsWith("video/"))
      ctx.addIssue({ code: "custom", message: "파일 종류를 확인해 주세요." });
    if (value.role !== "video" && value.size > 20 * 1024 * 1024)
      ctx.addIssue({ code: "custom", message: "사진은 20MB까지 저장할 수 있어요." });
    if (value.role === "thumbnail" && !value.materialId)
      ctx.addIssue({ code: "custom", message: "연결할 자료가 필요해요." });
  });
export type MediaUpload = z.infer<typeof mediaUploadSchema>;
export type SavedMediaFile = {
  id: string;
  materialId: string;
  role: "original" | "video" | "thumbnail";
  contentType: string;
  size: number;
  createdAt: string;
  title: string;
  mode?: string;
  status: string;
};
