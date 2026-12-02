import { fetchEventById, fetchEventSeatCounts, fetchEventSponsors, fetchPublishedEvents } from '@/lib/publicApi';
import type { ClubEvent, Sponsor } from '@/types/club';

export type Loaded<T> = { data: T | null; error: boolean };

export type EventsData = { events: ClubEvent[]; counts: Record<string, number> };
export type EventDetailData = { event: ClubEvent; sponsors: Sponsor[]; confirmedCount: number };
export type EventsResult = Loaded<EventsData>;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Short browser-side cache: moving between pages must not refetch the list.
// The server never caches, so one visitor's data is never reused for another.
const BROWSER_CACHE_MS = 20_000;
let browserCache: { at: number; value: EventsData } | null = null;

export function resetEventsCache() {
  browserCache = null;
}

/**
 * Loads the event list with its seat counts in one round trip per endpoint.
 * Used by the route loader, so the first paint already contains the events.
 */
export async function loadEventsData(): Promise<EventsResult> {
  const isBrowser = typeof window !== 'undefined';
  if (isBrowser && browserCache && Date.now() - browserCache.at < BROWSER_CACHE_MS) {
    return { data: browserCache.value, error: false };
  }

  try {
    const [events, counts] = await Promise.all([fetchPublishedEvents(), fetchEventSeatCounts()]);
    const value = { events, counts };
    if (isBrowser) browserCache = { at: Date.now(), value };
    return { data: value, error: false };
  } catch {
    browserCache = null;
    return { data: null, error: true };
  }
}

export async function loadEventDetail(eventId: string): Promise<Loaded<EventDetailData>> {
  if (!UUID_PATTERN.test(eventId)) return { data: null, error: false };

  try {
    const [event, sponsors, counts] = await Promise.all([
      fetchEventById(eventId),
      fetchEventSponsors(eventId),
      fetchEventSeatCounts(),
    ]);
    if (!event) return { data: null, error: false };
    return { data: { event, sponsors, confirmedCount: counts[eventId] ?? 0 }, error: false };
  } catch {
    return { data: null, error: true };
  }
}
