import { v2Icon } from "@/majungmul/v2-icons";
import { PublicHeader } from "./chrome";

export function helpQuery(fromApp: boolean, mode?: string, extra?: Record<string, string>) {
  const query = new URLSearchParams();
  if (fromApp) query.set("from", "app");
  if (mode === "guest" || mode === "example") query.set("mode", mode);
  if (extra) {
    for (const [key, value] of Object.entries(extra)) query.set(key, value);
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}

export function HelpBar({
  title,
  fromApp,
  mode,
  backHref,
}: {
  title: string;
  fromApp: boolean;
  mode?: string | undefined;
  backHref: string;
}) {
  if (!fromApp) return <PublicHeader current="talk" />;
  return (
    <header className="mj-v2-top mj-help-appbar">
      <a className="mj-v2-icon" aria-label="뒤로" href={backHref} dangerouslySetInnerHTML={{ __html: v2Icon("back", 22) }} />
      <h1>{title}</h1>
      <span className="mj-v2-icon" aria-hidden="true" />
    </header>
  );
}

export function helpHomeHref(fromApp: boolean, mode?: string) {
  return `/help${helpQuery(fromApp, mode)}`;
}
