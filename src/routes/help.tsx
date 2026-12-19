import { createFileRoute } from "@tanstack/react-router";
import { HelpPage } from "@/site/help-page";

export const Route = createFileRoute("/help")({
  validateSearch: (search: Record<string, unknown>) => ({
    from: search["from"] === "app" ? ("app" as const) : undefined,
    mode: search["mode"] === "guest" || search["mode"] === "example" ? search["mode"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "고객센터 · 마중물ON" },
      { name: "description", content: "마중물ON 고객센터. 전화와 이메일로 물어보고, 자주 묻는 질문을 볼 수 있어요." },
    ],
  }),
  component: HelpRoute,
});

function HelpRoute() {
  const search = Route.useSearch();
  return <HelpPage fromApp={search.from === "app"} mode={search.mode} />;
}
