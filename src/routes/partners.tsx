import { createFileRoute } from "@tanstack/react-router";
import { PartnersPage } from "@/site/partners-page";
import { talkSearch } from "@/site/talk-chrome";

export const Route = createFileRoute("/partners")({
  validateSearch: talkSearch,
  head: () => ({ meta: [{ title: "소통하기 · 마중물ON" }] }),
  component: PartnersRoute,
});

function PartnersRoute() {
  const search = Route.useSearch();
  return <PartnersPage fromApp={search.from === "app"} mode={search.mode} />;
}
