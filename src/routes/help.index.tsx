import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { HelpPage } from "@/site/help-page";

const helpRoute = getRouteApi("/help");

export const Route = createFileRoute("/help/")({
  head: () => ({
    meta: [
      { title: "자주 묻는 질문 · 마중물ON" },
      { name: "description", content: "마중물ON 자주 묻는 질문. 글, 쇼츠, 올리기, 요금 안내를 볼 수 있어요." },
    ],
  }),
  component: HelpRoute,
});

function HelpRoute() {
  const search = helpRoute.useSearch();
  return <HelpPage fromApp={search.from === "app"} mode={search.mode} />;
}
