import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { HelpPage } from "@/site/help-page";

const helpRoute = getRouteApi("/help");

export const Route = createFileRoute("/help/")({
  head: () => ({
    meta: [
      { title: "고객센터 · 마중물ON" },
      { name: "description", content: "마중물ON 고객센터. 문의를 남기고, 전화와 이메일로 물어보고, 자주 묻는 질문을 볼 수 있어요." },
    ],
  }),
  component: HelpRoute,
});

function HelpRoute() {
  const search = helpRoute.useSearch();
  return <HelpPage fromApp={search.from === "app"} mode={search.mode} />;
}
