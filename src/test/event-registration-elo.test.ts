import { describe, expect, it } from 'vitest';
import { validateEventRegistration, type EventRegistrationInput } from '@/lib/validation';

const base: EventRegistrationInput = {
  fullName: 'Test Player',
  studentId: '2024000123',
  telegramPhone: '0555123456',
  telegramUsername: 'test_player',
  university: 'Test University',
  chessComElo: '1500',
  needsAccommodation: false,
  residence: '',
  bacRegistrationNumber: '',
};

describe('event registration chess.com ELO rules', () => {
  it('accepts a complete registration that includes the ELO', () => {
    expect(validateEventRegistration(base)).toEqual({});
  });

  it('requires the chess.com ELO field instead of treating it as optional', () => {
    expect(validateEventRegistration({ ...base, chessComElo: '' }).chessComElo).toBe('errRequired');
    expect(validateEventRegistration({ ...base, chessComElo: '   ' }).chessComElo).toBe('errRequired');
  });

  it('rejects an out-of-range or malformed ELO', () => {
    expect(validateEventRegistration({ ...base, chessComElo: '50' }).chessComElo).toBe('errElo');
    expect(validateEventRegistration({ ...base, chessComElo: '4000' }).chessComElo).toBe('errElo');
    expect(validateEventRegistration({ ...base, chessComElo: 'abc' }).chessComElo).toBe('errElo');
  });

  it('requires the student ID field', () => {
    expect(validateEventRegistration({ ...base, studentId: '' }).studentId).toBe('errStudentId');
    expect(validateEventRegistration({ ...base, studentId: '   ' }).studentId).toBe('errStudentId');
    expect(validateEventRegistration({ ...base, studentId: 'x' }).studentId).toBe('errStudentId');
  });
});
