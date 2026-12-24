import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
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
  const { serverRendererAvailable } = await import("@/server/shorts-encoder");
  return { ...shortsConfiguration(), ...replicateVideoConfiguration(), serverRender: await serverRendererAvailable() };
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
export const beginShortsCompletion = createServerFn({ method: "POST" })
  .validator(z.object({ requestId: z.string().uuid(), accountId: z.string().min(1).nullable() }))
  .handler(async ({ data }) => {
    const { beginShortsCompletionRequest } = await import("@/server/shorts-completion");
    return beginShortsCompletionRequest(getRequest(), data);
  });
export const chargeFinishedShorts = createServerFn({ method: "POST" })
  .validator(z.object({ requestId: z.string().uuid() }))
  .handler(async ({ data }) => {
    const { completeShortsRequest } = await import("@/server/shorts-completion");
    return completeShortsRequest(getRequest(), data.requestId);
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
