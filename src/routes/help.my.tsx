import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { HelpMyPage } from "@/site/help-my-page";

const helpRoute = getRouteApi("/help");

export const Route = createFileRoute("/help/my")({
  head: () => ({ meta: [{ title: "내 문의 · 마중물ON" }] }),
  component: HelpMyRoute,
});

function HelpMyRoute() {
  const search = helpRoute.useSearch();
  return <HelpMyPage fromApp={search.from === "app"} mode={search.mode} />;
}
