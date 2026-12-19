import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { HelpAskPage } from "@/site/help-ask-page";

const helpRoute = getRouteApi("/help");

export const Route = createFileRoute("/help/ask")({
  head: () => ({ meta: [{ title: "문의 남기기 · 마중물ON" }] }),
  component: HelpAskRoute,
});

function HelpAskRoute() {
  const search = helpRoute.useSearch();
  return <HelpAskPage fromApp={search.from === "app"} mode={search.mode} category={search.category} />;
}
