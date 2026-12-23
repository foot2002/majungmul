import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { guardAiCall } from "@/server/ai-guard";
import { generateSchema } from "./contracts";

export const getAiConfiguration = createServerFn({ method: "GET" }).handler(async () => {
  const { getAiStatus } = await import("./service.server");
  return getAiStatus();
});

export const requestAiJson = createServerFn({ method: "POST" })
  .validator(generateSchema)
  .handler(async ({ data }) => {
    const { generateJson } = await import("./service.server");
    const request = getRequest();
    return guardAiCall(request, { task: data.task, shape: "json" }, async () => {
      if (data.task !== "drafts" && data.task !== "photoPromotion") return generateJson(data);
      const { generatePostSet } = await import("./post-generation.server");
      return generatePostSet(data, generateJson, request.signal);
    });
  });
