import { Outlet, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/help")({
  validateSearch: (search: Record<string, unknown>) => ({
    from: search["from"] === "app" ? ("app" as const) : undefined,
    mode: search["mode"] === "guest" || search["mode"] === "example" ? search["mode"] : undefined,
    category: typeof search["category"] === "string" ? search["category"] : undefined,
  }),
  component: () => <Outlet />,
});
