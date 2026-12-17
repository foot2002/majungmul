import { Outlet, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/guide/accounts")({
  component: () => <Outlet />,
});
