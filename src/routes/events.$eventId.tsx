import { createFileRoute } from "@tanstack/react-router";
import { EventDetailPage } from "@/pages/EventDetailPage";
import { loadEventDetail } from "@/lib/events-data";

export const Route = createFileRoute("/events/$eventId")({
  // Runs on the server for the first visit, so the event is already in the HTML.
  loader: ({ params }) => loadEventDetail(params.eventId),
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Event details — 8squared Chess Club" },
      { name: "description", content: "Event details and registration at the 8squared chess club." },
      { property: "og:title", content: "Event details — 8squared Chess Club" },
      { property: "og:description", content: "Event details and registration at the 8squared chess club." },
    ],
  }),
  component: EventRoute,
});

function EventRoute() {
  const { eventId } = Route.useParams();
  const loaded = Route.useLoaderData();
  return <EventDetailPage eventId={eventId} loaded={loaded} />;
}
