import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { guardAiCall } from "@/server/ai-guard";
import {
  shortsImageSchema,
  shortsSpeechSchema,
  shortsVideoSchema,
  shortsVideoTicketSchema,
} from "./shorts-contracts";

export const getShortsConfiguration = createServerFn({ method: "GET" }).handler(async () => {
  const { shortsConfiguration } = await import("./shorts-service.server");
  const { replicateVideoConfiguration } = await import("./replicate-shorts.server");
  return { ...shortsConfiguration(), ...replicateVideoConfiguration() };
});
export const requestShortsImage = createServerFn({ method: "POST" })
  .validator(shortsImageSchema)
  .handler(async ({ data }) => {
    const { generateShortsImage } = await import("./shorts-service.server");
    return guardAiCall(getRequest(), { task: "shortsImage", shape: "text" }, () => generateShortsImage(data));
  });
export const requestShortsSpeech = createServerFn({ method: "POST" })
  .validator(shortsSpeechSchema)
  .handler(async ({ data }) => {
    const { generateShortsSpeech } = await import("./shorts-service.server");
    return guardAiCall(getRequest(), { task: "shortsSpeech", shape: "text" }, () => generateShortsSpeech(data));
  });

export const requestShortsVideo = createServerFn({ method: "POST" })
  .validator(shortsVideoSchema)
  .handler(async ({ data }) => {
    const { submitShortsVideo } = await import("./replicate-shorts.server");
    return guardAiCall(getRequest(), { task: "shortsVideo", shape: "text" }, () => submitShortsVideo(data));
  });
export const chargeFinishedShorts = createServerFn({ method: "POST" }).handler(async () => {
  const { getUserFromRequest } = await import("@/server/auth");
  const { getDb } = await import("@/server/db");
  const { readPointBalance, spendPoints, SHORTS_POINT_COST } = await import("@/server/points");
  const request = getRequest();
  const user = await getUserFromRequest(request);
  if (!user) {
    const { chargeGuestShortsRequest } = await import("@/server/guest-shorts");
    return chargeGuestShortsRequest(request);
  }
  const db = getDb();
  const balance = await readPointBalance(db, user.id);
  if (Math.floor(balance.balance / SHORTS_POINT_COST) < 1) {
    return { ok: false as const, error: "남은 쇼츠가 없어요." };
  }
  const spent = await spendPoints(db, user.id, SHORTS_POINT_COST);
  return spent.ok ? { ok: true as const } : { ok: false as const, error: spent.error };
});
export const checkShortsVideo = createServerFn({ method: "POST" })
  .validator(shortsVideoTicketSchema)
  .handler(async ({ data }) => {
    const { pollShortsVideo } = await import("./replicate-shorts.server");
    return guardAiCall(
      getRequest(),
      { task: "shortsVideoStatus", shape: "text", charge: false },
      () => pollShortsVideo(data.ticket),
    );
  });
