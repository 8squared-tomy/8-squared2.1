import { useId, useState, type FormEvent } from 'react';
import { FormField, Notice } from '@/components/FormField';
import { useLanguage } from '@/i18n/LanguageProvider';
import type { TranslationKey } from '@/i18n/translations';
import type { EventState } from '@/lib/events';
import type { RegistrationStatus } from '@/types/club';
import { registerForEvent } from '@/lib/publicApi';
import {
  parseChessComElo,
  validateEventRegistration,
  type EventRegistrationInput,
  type FieldErrors,
} from '@/lib/validation';

const EMPTY: EventRegistrationInput = {
  fullName: '',
  studentId: '',
  telegramPhone: '',
  telegramUsername: '',
  university: '',
  chessComElo: '',
  needsAccommodation: false,
  residence: '',
  bacRegistrationNumber: '',
};

export function EventRegistrationForm({
  eventId,
  state,
  onRegistered,
}: {
  eventId: string;
  state: EventState;
  onRegistered?: () => void;
}) {
  const { t } = useLanguage();
  const uid = useId();
  const [form, setForm] = useState<EventRegistrationInput>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors<keyof EventRegistrationInput>>({});
  const [serverError, setServerError] = useState<TranslationKey | null>(null);
  const [result, setResult] = useState<RegistrationStatus | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (state === 'past' || state === 'closed') {
    return <p className="text-muted">{t(state === 'past' ? 'eventPast' : 'eventClosed')}</p>;
  }

  const update = (patch: Partial<EventRegistrationInput>) => setForm((current) => ({ ...current, ...patch }));
  const id = (field: string) => `${uid}-${field}`;

  const handleSubmit = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const found = validateEventRegistration(form);
    setErrors(found);
    setServerError(null);
    setResult(null);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    try {
      const response = await registerForEvent({
        eventId,
        fullName: form.fullName.trim(),
        studentId: form.studentId.trim(),
        telegramPhone: form.telegramPhone.trim(),
        telegramUsername: form.telegramUsername.trim(),
        university: form.university.trim(),
        chessComElo: parseChessComElo(form.chessComElo),
        needsAccommodation: form.needsAccommodation,
        residence: form.residence.trim(),
        bacRegistrationNumber: form.bacRegistrationNumber.trim(),
      });
      if (!response.ok) {
        setServerError(response.errorKey);
        return;
      }
      setResult(response.data);
      setForm(EMPTY);
      onRegistered?.();
    } catch {
      setServerError('errGeneric');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {result && <Notice tone="success">{t(result === 'confirmed' ? 'eventRegisterSuccess' : 'eventWaitlistSuccess')}</Notice>}
      {serverError && <Notice tone="error">{t(serverError)}</Notice>}

      <FormField label={t('fieldFullName')} htmlFor={id('name')} required error={errors.fullName && t(errors.fullName)}>
        <input
          id={id('name')}
          className="input"
          value={form.fullName}
          onChange={(e) => update({ fullName: e.target.value })}
          autoComplete="name"
          required
        />
      </FormField>

      <FormField label={t('fieldStudentId')} htmlFor={id('student')} required error={errors.studentId && t(errors.studentId)}>
        <input
          id={id('student')}
          dir="ltr"
          className="input"
          value={form.studentId}
          onChange={(e) => update({ studentId: e.target.value })}
          autoComplete="off"
          placeholder="2024000123"
          required
        />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          label={t('fieldTelegramPhone')}
          htmlFor={id('phone')}
          required
          error={errors.telegramPhone && t(errors.telegramPhone)}
        >
          <input
            id={id('phone')}
            type="tel"
            dir="ltr"
            className="input"
            value={form.telegramPhone}
            onChange={(e) => update({ telegramPhone: e.target.value })}
            autoComplete="tel"
            placeholder="+213 5XX XX XX XX"
            required
          />
        </FormField>
        <FormField
          label={t('fieldTelegramUsername')}
          htmlFor={id('telegram')}
          required
          error={errors.telegramUsername && t(errors.telegramUsername)}
        >
          <input
            id={id('telegram')}
            dir="ltr"
            className="input"
            value={form.telegramUsername}
            onChange={(e) => update({ telegramUsername: e.target.value })}
            autoComplete="off"
            placeholder="@username"
            required
          />
        </FormField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label={t('fieldUniversity')} htmlFor={id('university')} required error={errors.university && t(errors.university)}>
          <input
            id={id('university')}
            className="input"
            value={form.university}
            onChange={(e) => update({ university: e.target.value })}
            required
          />
        </FormField>
        <FormField label={t('fieldChessComElo')} htmlFor={id('elo')} required error={errors.chessComElo && t(errors.chessComElo)}>
          <input
            id={id('elo')}
            inputMode="numeric"
            dir="ltr"
            className="input"
            value={form.chessComElo}
            onChange={(e) => update({ chessComElo: e.target.value })}
            placeholder="1500"
            required
          />
        </FormField>
      </div>

      <fieldset className="space-y-2">
        <legend className="field-label">{t('colAccommodation')}</legend>
        <div className="flex gap-2">
          {[false, true].map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={form.needsAccommodation === value}
              onClick={() => update({ needsAccommodation: value })}
              className={`min-h-11 flex-1 rounded-md border px-3 text-sm font-semibold transition-colors ${
                form.needsAccommodation === value
                  ? 'border-gold bg-gold text-on-gold'
                  : 'border-border bg-surface text-ink hover:border-gold'
              }`}
            >
              {t(value ? 'answerYes' : 'answerNo')}
            </button>
          ))}
        </div>
      </fieldset>

      {form.needsAccommodation && (
        <div className="space-y-4 rounded-lg border border-border bg-surface-2 p-4">
          <FormField label={t('fieldResidence')} htmlFor={id('residence')} required error={errors.residence && t(errors.residence)}>
            <input
              id={id('residence')}
              className="input"
              value={form.residence}
              onChange={(e) => update({ residence: e.target.value })}
              required
            />
          </FormField>
          <FormField
            label={t('fieldBacNumber')}
            htmlFor={id('bac')}
            required
            error={errors.bacRegistrationNumber && t(errors.bacRegistrationNumber)}
          >
            <input
              id={id('bac')}
              inputMode="numeric"
              dir="ltr"
              className="input"
              value={form.bacRegistrationNumber}
              onChange={(e) => update({ bacRegistrationNumber: e.target.value })}
              required
            />
          </FormField>
        </div>
      )}

      <button type="submit" className="btn-primary w-full" disabled={submitting}>
        {submitting ? t('loading') : t(state === 'full' ? 'eventWaitlistButton' : 'eventRegisterButton')}
      </button>
    </form>
  );
}
