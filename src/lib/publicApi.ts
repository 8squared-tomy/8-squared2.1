import { supabase } from '@/lib/supabase';
import { isMissingSchema, warnMissingSchemaOnce } from '@/lib/schemaGuard';
import { normalizeTelegramUsername, telegramRegistrationSchema } from '@/lib/validation';
import { normalizeEmail } from '@/lib/validation';
import { registerForEventOnServer } from '@/lib/registrations.functions';
import type { TranslationKey } from '@/i18n/translations';
import type { ClubEvent, ChessLevel, ExternalLink, RegistrationStatus, Sponsor, SiteContentEntry, TrainingTime, YearsPlaying } from '@/types/club';

export type ActionResult<T> = { ok: true; data: T } | { ok: false; errorKey: TranslationKey };

export function errorKeyFrom(error: { message?: string } | null): TranslationKey {
  const message = error?.message ?? '';
  if (message.includes('RATE_LIMITED')) return 'errRateLimited';
  if (message.includes('ALREADY_REGISTERED')) return 'errAlreadyRegistered';
  if (message.includes('EVENT_UNAVAILABLE')) return 'errEventUnavailable';
  if (message.includes('INVALID_RESIDENCE')) return 'errResidence';
  if (message.includes('INVALID_BAC_NUMBER')) return 'errBacNumber';
  if (message.includes('INVALID_ACCOMMODATION_PHONE')) return 'errAccommodationPhone';
  return 'errGeneric';
}

// Explicit columns keep the events payload small enough to render on the server.
const EVENT_COLUMNS =
  'id, title_en, title_ar, description_en, description_ar, location_en, location_ar, starts_at, ends_at, capacity, status, registration_open, created_at';

export async function fetchPublishedEvents(): Promise<ClubEvent[]> {
  const { data, error } = await supabase
    .from('events')
    .select(EVENT_COLUMNS)
    .eq('status', 'published')
    .order('starts_at', { ascending: true })
    .limit(200);
  if (error) {
    if (isMissingSchema(error)) {
      warnMissingSchemaOnce(error);
      return [];
    }
    throw error;
  }
  return data ?? [];
}

export async function fetchEventById(id: string): Promise<ClubEvent | null> {
  const { data, error } = await supabase
    .from('events')
    .select(EVENT_COLUMNS)
    .eq('id', id)
    .eq('status', 'published')
    .maybeSingle();
  if (error) {
    if (isMissingSchema(error)) {
      warnMissingSchemaOnce(error);
      return null;
    }
    throw error;
  }
  return data;
}

export async function fetchEventSeatCounts(): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc('get_event_seat_counts');
  if (error) {
    if (isMissingSchema(error)) {
      warnMissingSchemaOnce(error);
      return {};
    }
    throw error;
  }
  const rows = (data ?? []) as { event_id: string; confirmed_count: number }[];
  return Object.fromEntries(rows.map((row) => [row.event_id, row.confirmed_count]));
}

export async function fetchEventSponsors(eventId: string): Promise<Sponsor[]> {
  const { data, error } = await supabase
    .from('event_sponsors')
    .select('sponsor:sponsors(*)')
    .eq('event_id', eventId);
  if (error) {
    if (isMissingSchema(error)) {
      warnMissingSchemaOnce(error);
      return [];
    }
    throw error;
  }
  return (data ?? []).map((row) => row.sponsor as unknown as Sponsor).filter((sponsor) => sponsor?.is_active);
}

export async function fetchActiveSponsors(): Promise<Sponsor[]> {
  const { data, error } = await supabase
    .from('sponsors')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .limit(200);
  if (error) {
    if (isMissingSchema(error)) {
      warnMissingSchemaOnce(error);
      return [];
    }
    throw error;
  }
  return data ?? [];
}

export async function fetchActiveLinks(): Promise<ExternalLink[]> {
  const { data, error } = await supabase
    .from('external_links')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true })
    .limit(100);
  if (error) {
    if (isMissingSchema(error)) {
      warnMissingSchemaOnce(error);
      return [];
    }
    throw error;
  }
  return data ?? [];
}

let siteContentRequest: Promise<SiteContentEntry[]> | null = null;

// The header and the home page both need site content. Share one request in the
// browser; never cache on the server, where the cache would outlive a request.
export function fetchSiteContent(): Promise<SiteContentEntry[]> {
  if (typeof window === 'undefined') return loadSiteContent();
  if (!siteContentRequest) {
    siteContentRequest = loadSiteContent().catch((error) => {
      siteContentRequest = null;
      throw error;
    });
  }
  return siteContentRequest;
}

// Admin writes must drop the shared browser cache, otherwise the header and the
// home page keep rendering the previous values for the rest of the session.
export function resetSiteContentCache(): void {
  siteContentRequest = null;
}

async function loadSiteContent(): Promise<SiteContentEntry[]> {
  const { data, error } = await supabase.from('site_content').select('key, value_en, value_ar').limit(100);
  if (error) {
    if (isMissingSchema(error)) {
      warnMissingSchemaOnce(error);
      return [];
    }
    throw error;
  }
  return data ?? [];
}

export type MembershipPayload = {
  fullName: string;
  email: string;
  university: string;
  level: ChessLevel;
  yearsPlaying: YearsPlaying;
  trainingTime: TrainingTime;
};

export async function submitMembershipRequest(payload: MembershipPayload): Promise<ActionResult<null>> {
  const { error } = await supabase.rpc('submit_membership_request', {
    p_full_name: payload.fullName.trim(),
    p_email: normalizeEmail(payload.email),
    p_university: payload.university.trim(),
    p_phone: null,
    p_level: payload.level,
    p_years_playing: payload.yearsPlaying,
    p_fide_rating: null,
    p_interests: null,
    p_message: null,
    p_training_time: payload.trainingTime,
  });
  if (error) return { ok: false, errorKey: errorKeyFrom(error) };
  return { ok: true, data: null };
}

export type RegistrationPayload = {
  eventId: string;
  fullName: string;
  studentId: string;
  telegramPhone: string;
  telegramUsername: string;
  university: string;
  chessComElo: number | null;
  needsAccommodation: boolean;
  residence: string;
  bacRegistrationNumber: string;
};

export async function registerForEvent(payload: RegistrationPayload): Promise<ActionResult<RegistrationStatus>> {
  const parsed = telegramRegistrationSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, errorKey: 'invalidRequired' };
  const input = parsed.data;

  // The database function this used to call is broken (it references a missing
  // check_rate_limit helper), so registration runs in a server function that
  // keeps the same validation, duplicate and capacity rules.
  const outcome = await registerForEventOnServer({
    data: {
      eventId: payload.eventId,
      fullName: input.fullName,
      studentId: input.studentId,
      telegramPhone: input.telegramPhone,
      telegramUsername: normalizeTelegramUsername(input.telegramUsername),
      university: input.university,
      chessComElo: input.chessComElo,
      needsAccommodation: input.needsAccommodation,
      residence: input.needsAccommodation ? input.residence.trim() : '',
      bacRegistrationNumber: input.needsAccommodation ? input.bacRegistrationNumber.trim() : '',
    },
  });

  return outcome.ok
    ? { ok: true, data: outcome.status }
    : { ok: false, errorKey: outcome.errorKey };
}
