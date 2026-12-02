import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EventRegistrationForm } from '@/components/EventRegistrationForm';
import { LanguageProvider } from '@/i18n/LanguageProvider';

const { registerForEvent } = vi.hoisted(() => ({ registerForEvent: vi.fn() }));

vi.mock('@/lib/publicApi', () => ({ registerForEvent }));

function renderForm() {
  return render(
    <LanguageProvider initialLanguage="en">
      <EventRegistrationForm eventId="11111111-1111-1111-1111-111111111111" state="open" />
    </LanguageProvider>,
  );
}

function field(container: HTMLElement, suffix: string): HTMLInputElement {
  const element = container.querySelector<HTMLInputElement>(`input[id$="-${suffix}"]`);
  if (!element) throw new Error(`missing input for ${suffix}`);
  return element;
}

function fillValidRegistration(container: HTMLElement) {
  fireEvent.change(field(container, 'name'), { target: { value: 'Test Player' } });
  fireEvent.change(field(container, 'student'), { target: { value: '2024000123' } });
  fireEvent.change(field(container, 'phone'), { target: { value: '0555123456' } });
  fireEvent.change(field(container, 'telegram'), { target: { value: 'test_player' } });
  fireEvent.change(field(container, 'university'), { target: { value: 'Test University' } });
  fireEvent.change(field(container, 'elo'), { target: { value: '1500' } });
}

describe('event registration form student ID field', () => {
  beforeEach(() => {
    registerForEvent.mockReset();
    registerForEvent.mockResolvedValue({ ok: false, errorKey: 'errGeneric' });
  });

  it('renders the student ID field as a required question', () => {
    const { container } = renderForm();

    const studentInput = screen.getByPlaceholderText('2024000123');

    expect(studentInput).toBeInTheDocument();
    expect(studentInput).toBeRequired();
    expect(field(container, 'student')).toBe(studentInput);
  });

  it('blocks submission and flags the field when the student ID is empty', async () => {
    const { container } = renderForm();

    fireEvent.change(field(container, 'name'), { target: { value: 'Test Player' } });
    fireEvent.change(field(container, 'phone'), { target: { value: '0555123456' } });
    fireEvent.change(field(container, 'telegram'), { target: { value: 'test_player' } });
    fireEvent.change(field(container, 'university'), { target: { value: 'Test University' } });
    fireEvent.change(field(container, 'elo'), { target: { value: '1500' } });

    fireEvent.submit(container.querySelector('form') as HTMLFormElement);

    await waitFor(() => expect(container.querySelector('p[id$="-student-error"]')).not.toBeNull());
    expect(registerForEvent).not.toHaveBeenCalled();
  });

  it('sends the student ID with an otherwise valid registration', async () => {
    const { container } = renderForm();

    fillValidRegistration(container);
    fireEvent.submit(container.querySelector('form') as HTMLFormElement);

    await waitFor(() => expect(registerForEvent).toHaveBeenCalledTimes(1));
    expect(registerForEvent).toHaveBeenCalledWith(
      expect.objectContaining({ studentId: '2024000123', fullName: 'Test Player' }),
    );
  });
});
