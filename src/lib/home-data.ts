import { fetchMembers, type ClubMember } from '@/lib/club-ui';
import { loadEventsData, type EventsData, type Loaded } from '@/lib/events-data';
import { fetchActiveLinks, fetchSiteContent } from '@/lib/publicApi';
import type { ExternalLink, SiteContentEntry } from '@/types/club';

export type { Loaded };

export type HomeData = {
  content: Loaded<SiteContentEntry[]>;
  links: Loaded<ExternalLink[]>;
  events: Loaded<EventsData>;
  members: Loaded<ClubMember[]>;
};

// One failing section should not blank the whole page, so each part settles on its own.
async function settle<T>(promise: Promise<T>): Promise<Loaded<T>> {
  try {
    return { data: await promise, error: false };
  } catch {
    return { data: null, error: true };
  }
}

export async function loadHomeData(): Promise<HomeData> {
  const [content, links, events, members] = await Promise.all([
    settle<SiteContentEntry[]>(fetchSiteContent()),
    settle<ExternalLink[]>(fetchActiveLinks()),
    loadEventsData(),
    settle<ClubMember[]>(fetchMembers()),
  ]);
  return { content, links, events, members };
}
