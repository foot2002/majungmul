import { outputSchemas, type AiResult, type GenerateInput, type PostRules } from "./contracts";
import { buildPhotoRevisionPrompt, formatPhotoDrafts, photoDraftQuality } from "./photo-promotion";
import { findPromotionFactProblems } from "./promotion-facts";
import { findBannedExpressions, removeBannedExpressions } from "./promotion-text-policy";

type Draft = { title?: string | undefined; body: string };
type Drafts = Record<string, Draft>;

function cleanField(value: string, rules: PostRules) {
  let text = value;
  for (const problem of findPromotionFactProblems(value, rules)) {
    if (problem.suggest) {
      text = text.replace(problem.token, problem.suggest);
    } else {
      text = text
        .split(/(?<=[.!?。\n])/)
        .filter((part) => !part.includes(problem.token))
        .join("");
    }
  }
  return removeBannedExpressions(text, rules.banned).trim();
}

function cleanDrafts(drafts: Drafts, rules: PostRules | undefined) {
  if (rules) {
    for (const draft of Object.values(drafts)) {
      if (draft.title) draft.title = cleanField(draft.title, rules);
      draft.body = cleanField(draft.body, rules);
    }
  }
  return Object.values(drafts).every((draft) => draft.body.trim());
}

const unusable: AiResult = {
  ok: false,
  error: {
    code: "invalid_response",
    message:
      "매장 정보와 금지 표현을 확인한 뒤 남은 글이 충분하지 않아요. 주제나 설명을 보완해 다시 만들어 주세요.",
  },
};

/** The guard owns one reservation through validation and the optional photo revision. */
export async function generatePostSet(
  input: GenerateInput,
  generate: (data: GenerateInput) => Promise<AiResult>,
  signal: AbortSignal,
): Promise<AiResult & { analysisOnly?: true }> {
  const first = await generate(input);
  if (!first.ok) return first;
  const rules = input.postRules;
  if (input.task === "drafts") {
    const drafts = outputSchemas.drafts.parse(JSON.parse(first.json));
    return cleanDrafts(drafts, rules) ? { ...first, json: JSON.stringify(drafts) } : unusable;
  }
  const photo = outputSchemas.photoPromotion.parse(JSON.parse(first.json));
  const needsPermission = photo.photos.some((item) => {
    const ack = rules?.photoPermissions[item.index];
    return (item.faces && !ack?.face) || (!item.storePhoto && !ack?.store);
  });
  if (needsPermission) {
    return { ...first, analysisOnly: true, json: JSON.stringify({ ...photo, drafts: null }) };
  }
  let drafts = formatPhotoDrafts(photo.drafts);
  const issues = photoDraftQuality(drafts);
  for (const [channel, draft] of Object.entries(drafts)) {
    for (const term of findBannedExpressions(
      `${draft.title ?? ""}\n${draft.body}`,
      rules?.banned ?? [],
    )) {
      issues.push(`${channel}: 쓰지 말 표현 ‘${term}’을 바꿔주세요.`);
    }
  }
  if (issues.length && !signal.aborted) {
    const prompt = buildPhotoRevisionPrompt(input.prompt, { ...photo, drafts }, issues);
    if (prompt.length <= 40_000) {
      const revision = await generate({ ...input, task: "drafts", prompt, images: [] });
      if (revision.ok)
        drafts = formatPhotoDrafts(outputSchemas.drafts.parse(JSON.parse(revision.json)));
    }
  }
  return cleanDrafts(drafts, rules)
    ? { ...first, json: JSON.stringify({ ...photo, drafts }) }
    : unusable;
}
