import type { FixedContent } from './types';

export function stageForDate(calendar: FixedContent['teaCalendar'], date: Date) {
  const month = date.getMonth() + 1;
  const day = month === 2 && date.getDate() === 29 ? 28 : date.getDate();
  const key = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return calendar.find((stage) => stage.BeginTime.slice(0, 5) <= key && key <= stage.EndTime.slice(0, 5));
}
