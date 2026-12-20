import { createFileRoute, notFound } from "@tanstack/react-router";
import { guideChannel } from "@/guide/channels";
import { ChannelGuide } from "@/guide/screens";

export const Route = createFileRoute("/guide/accounts/$channel")({
  beforeLoad: ({ params }) => {
    if (!guideChannel(params.channel)) throw notFound();
  },
  head: ({ params }) => {
    const channel = guideChannel(params.channel);
    return {
      meta: [
        { title: channel?.pageTitle ?? "계정 만들기 · 마중물ON" },
        { name: "description", content: channel?.description ?? "" },
      ],
    };
  },
  component: ChannelRoute,
});

function ChannelRoute() {
  const { channel: slug } = Route.useParams();
  const channel = guideChannel(slug);
  if (!channel) throw notFound();
  return <ChannelGuide channel={channel} />;
}
