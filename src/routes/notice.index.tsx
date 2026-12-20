import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { NoticeListPage } from "@/site/notice-pages";

const noticeRoute = getRouteApi("/notice");

export const Route = createFileRoute("/notice/")({
  head: () => ({ meta: [{ title: "소통하기 · 마중물ON" }] }),
  component: NoticeIndexRoute,
});

function NoticeIndexRoute() {
  const search = noticeRoute.useSearch();
  return <NoticeListPage fromApp={search.from === "app"} mode={search.mode} />;
}
