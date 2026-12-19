import { createFileRoute } from "@tanstack/react-router";
import { NoticeDetailPage } from "@/site/notice-pages";

export const Route = createFileRoute("/notice/$id")({
  head: () => ({ meta: [{ title: "공지사항 · 마중물ON" }] }),
  component: NoticeDetailRoute,
});

function NoticeDetailRoute() {
  const { id } = Route.useParams();
  return <NoticeDetailPage id={id} />;
}
