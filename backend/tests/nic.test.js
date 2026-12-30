/*
  Tests for the Sri Lankan NIC helpers (src/modules/drivers/nic.js).
  Every number here is made up.
*/
import { describe, it, expect } from 'vitest';
import { makeNic, parseNic } from '../src/modules/drivers/nic.js';

const utc = (y, m, d) => new Date(Date.UTC(y, m - 1, d));

describe('parseNic', () => {
  it('reads a new 12-digit NIC (man)', () => {
    // 1990, day 32 = 1 February
    expect(parseNic('199003212345')).toEqual({
      valid: true, format: 'new', birthDate: '1990-02-01', gender: 'male',
    });
  });

  it('reads an old NIC with V and adds 500 for women', () => {
    // 85, day 532 - 500 = 32 = 1 February 1985, woman
    expect(parseNic('855321234V')).toEqual({
      valid: true, format: 'old', birthDate: '1985-02-01', gender: 'female',
    });
  });

  it('accepts lower case and spaces', () => {
    expect(parseNic(' 855321234v ').valid).toBe(true);
  });

  it('counts February as 29 days in every year (NIC rule)', () => {
    // day 61 = 1 March, even in 1990 which is not a leap year
    expect(parseNic('199006112345').birthDate).toBe('1990-03-01');
  });

  it('rejects 29 February in a year that is not a leap year', () => {
    expect(parseNic('199006012345')).toEqual({ valid: false, reason: 'birth_day' });
  });

  it('rejects day numbers that do not exist', () => {
    expect(parseNic('199000012345').reason).toBe('birth_day'); // day 0
    expect(parseNic('199040012345').reason).toBe('birth_day'); // 400
    expect(parseNic('199090012345').reason).toBe('birth_day'); // 900
  });

  it('rejects the wrong shape', () => {
    for (const bad of ['12345V', '85532123V', '8553212345', '19900321234', 'ABCDEFGHIJKL', '', null, undefined]) {
      expect(parseNic(bad)).toEqual({ valid: false, reason: 'format' });
    }
  });
});

describe('makeNic (fake seed data)', () => {
  it('builds a NIC that parseNic reads back to the same birth date and gender', () => {
    const dates = [utc(1975, 1, 1), utc(1988, 2, 29), utc(1999, 12, 31), utc(2004, 7, 15)];
    for (const dob of dates) {
      for (const gender of ['male', 'female']) {
        for (const format of ['old', 'new']) {
          const parsed = parseNic(makeNic(dob, gender, 1234, format));
          expect(parsed.valid).toBe(true);
          expect(parsed.birthDate).toBe(dob.toISOString().slice(0, 10));
          expect(parsed.gender).toBe(gender);
        }
      }
    }
  });

  it('uses the new format for people born from 2000, even when old is asked', () => {
    expect(makeNic(utc(2001, 5, 5), 'male', 1, 'old')).toMatch(/^\d{12}$/);
  });
});
