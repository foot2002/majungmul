import { createFileRoute, getRouteApi } from "@tanstack/react-router";
import { NoticeDetailPage } from "@/site/notice-pages";

const noticeRoute = getRouteApi("/notice");

export const Route = createFileRoute("/notice/$id")({
  head: () => ({ meta: [{ title: "공지사항 · 마중물ON" }] }),
  component: NoticeDetailRoute,
});

function NoticeDetailRoute() {
  const { id } = Route.useParams();
  const search = noticeRoute.useSearch();
  return <NoticeDetailPage id={id} fromApp={search.from === "app"} mode={search.mode} />;
}
