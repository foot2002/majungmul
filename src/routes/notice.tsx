import { Outlet, createFileRoute } from "@tanstack/react-router";
import { talkSearch } from "@/site/talk-chrome";

export const Route = createFileRoute("/notice")({
  validateSearch: talkSearch,
  component: () => <Outlet />,
});
