import { describe, expect, it } from 'vitest';
import { stageForDate } from '../src/calendar-stage';
import { weatherAdapter } from '../src/adapter';

describe('fixed farm calendar', () => {
  it('selects the fixed date ranges including leap day', () => {
    const result = weatherAdapter.loadFixedContent();
    if (result.status !== 'ready') throw new Error('calendar unavailable');
    const calendar = result.value.teaCalendar;
    expect(stageForDate(calendar, new Date(2026, 10, 6))?.id).toBe(13);
    expect(stageForDate(calendar, new Date(2026, 3, 19))?.id).toBe(5);
    expect(stageForDate(calendar, new Date(2026, 3, 20))?.id).toBe(6);
    expect(stageForDate(calendar, new Date(2028, 1, 29))?.id).toBe(2);
  });
});
