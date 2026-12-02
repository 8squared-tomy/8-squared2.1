import { createServerFn } from '@tanstack/react-start';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { normalizeTelegramUsername, telegramRegistrationSchema } from '@/lib/validation';
import type { TranslationKey } from '@/i18n/translations';
import type { RegistrationStatus } from '@/types/club';

// Event registration used to run through the `register_for_event_telegram`
// database function. That function is broken in the connected project: it calls
// `check_rate_limit(text, integer, interval)`, which no longer exists, so every
// submission failed with `function check_rate_limit(...) does not exist`
// (PostgREST 404 / PostgreSQL 42883) and the form only ever showed a generic
// error. Registration now runs here with the service role key and keeps the same
// rules: the event must still be published and open, one Telegram account per
// event, and a capacity check that decides between confirmed and waitlisted.
// The database still enforces its own constraints (unique index + trigger), so a
// race or a bypass cannot store an invalid row.

const registrationInput = z.object({
  eventId: z.string().uuid(),
  fullName: z.string(),
  studentId: z.string(),
  telegramPhone: z.string(),
  telegramUsername: z.string(),
  university: z.string(),
  chessComElo: z.number().int().nullable(),
  needsAccommodation: z.boolean(),
  residence: z.string(),
  bacRegistrationNumber: z.string(),
});

export type RegistrationOutcome =
  | { ok: true; status: RegistrationStatus }
  | { ok: false; errorKey: TranslationKey };

// Small in-process guard so the public endpoint cannot be used to flood the
// table. It is intentionally per-instance: the real protection stays the
// per-event unique index on the Telegram username.
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS_PER_WINDOW = 5;
const attempts = new Map<string, number[]>();

function isThrottled(key: string): boolean {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter((time) => now - time < ATTEMPT_WINDOW_MS);
  recent.push(now);
  attempts.set(key, recent);
  if (attempts.size > 5000) attempts.clear();
  return recent.length > MAX_ATTEMPTS_PER_WINDOW;
}

export const registerForEventOnServer = createServerFn({ method: 'POST' })
  .inputValidator(registrationInput)
  .handler(async ({ data }): Promise<RegistrationOutcome> => {
    const parsed = telegramRegistrationSchema.safeParse(data);
    if (!parsed.success) return { ok: false, errorKey: 'invalidRequired' };
    const input = parsed.data;

    const username = normalizeTelegramUsername(input.telegramUsername);
    const phone = input.telegramPhone.trim();
    const fullName = input.fullName.trim();
    const studentId = input.studentId.trim();
    const university = input.university.trim();
    const residence = input.needsAccommodation ? input.residence.trim() : '';
    const bacNumber = input.needsAccommodation ? input.bacRegistrationNumber.trim() : '';

    if (isThrottled(`${data.eventId}:${username}`)) return { ok: false, errorKey: 'errRateLimited' };

    try {
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const admin = supabaseAdmin as unknown as SupabaseClient;

      const { data: event, error: eventError } = await admin
        .from('events')
        .select('id, capacity, status, registration_open')
        .eq('id', data.eventId)
        .maybeSingle();

      if (eventError) {
        console.error('[registrations] event lookup failed:', eventError.message);
        return { ok: false, errorKey: 'errGeneric' };
      }
      if (!event || event.status !== 'published' || !event.registration_open) {
        return { ok: false, errorKey: 'errEventUnavailable' };
      }

      const { data: existing, error: existingError } = await admin
        .from('event_registrations')
        .select('id')
        .eq('event_id', data.eventId)
        .ilike('telegram_username', username)
        .limit(1);

      if (existingError) {
        console.error('[registrations] duplicate check failed:', existingError.message);
        return { ok: false, errorKey: 'errGeneric' };
      }
      if ((existing ?? []).length > 0) return { ok: false, errorKey: 'errAlreadyRegistered' };

      const { count, error: countError } = await admin
        .from('event_registrations')
        .select('id', { count: 'exact', head: true })
        .eq('event_id', data.eventId)
        .eq('status', 'confirmed');

      if (countError) {
        console.error('[registrations] capacity check failed:', countError.message);
        return { ok: false, errorKey: 'errGeneric' };
      }

      const capacity = event.capacity as number | null;
      const taken = count ?? 0;
      const status: RegistrationStatus =
        capacity === null || taken < capacity ? 'confirmed' : 'waitlisted';

      const { error: insertError } = await admin.from('event_registrations').insert({
        event_id: data.eventId,
        full_name: fullName,
        student_id: studentId,
        email: null,
        university,
        phone,
        telegram_username: username,
        chess_com_elo: input.chessComElo,
        status,
        needs_accommodation: input.needsAccommodation,
        residence: residence || null,
        bac_registration_number: bacNumber || null,
      });

      if (insertError) {
        const message = insertError.message ?? '';
        if (insertError.code === '23505' || message.includes('event_telegram_key')) {
          return { ok: false, errorKey: 'errAlreadyRegistered' };
        }
        if (message.includes('INVALID_RESIDENCE')) return { ok: false, errorKey: 'errResidence' };
        if (message.includes('INVALID_BAC_NUMBER')) return { ok: false, errorKey: 'errBacNumber' };
        if (message.includes('INVALID_TELEGRAM_PHONE')) {
          return { ok: false, errorKey: 'errAccommodationPhone' };
        }
        console.error('[registrations] insert failed:', message);
        return { ok: false, errorKey: 'errGeneric' };
      }

      return { ok: true, status };
    } catch (error) {
      console.error('[registrations] unavailable:', error);
      return { ok: false, errorKey: 'errGeneric' };
    }
  });
