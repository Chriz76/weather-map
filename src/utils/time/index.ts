import { logger } from '../logger';

/**
 * Parses an index timestamp (`YYYYMMDD_HH` or `YYYYMMDD_HHmm`) as UTC.
 *
 * The index mixes hour precision (`20261208_09`) with quarter-hour precision (`20261208_0915`),
 * and a key without a time part is read as midnight.
 * @param timestampStr Timestamp key as published in `available_timestamps`.
 * @returns The parsed instant.
 * @throws {Error} When the key does not produce a valid date.
 */
export function parseModelTimestamp(timestampStr: string): Date {
  const year = parseInt(timestampStr.substring(0, 4), 10);
  const month = parseInt(timestampStr.substring(4, 6), 10) - 1;
  const day = parseInt(timestampStr.substring(6, 8), 10);

  // Both spellings end up in the same two reads: an `HH` key leaves the minute digits empty.
  const timePart = timestampStr.split('_')[1] ?? '';
  const hour = parseInt(timePart.substring(0, 2) || '0', 10);
  const minute = parseInt(timePart.substring(2, 4) || '0', 10);

  const date = new Date(Date.UTC(year, month, day, hour, minute, 0));
  if (Number.isNaN(date.getTime())) throw new Error('Invalid model timestamp format');
  return date;
}

/**
 * Runs a formatter and falls back to a placeholder when the input cannot be parsed.
 *
 * Every formatter below shares one contract: never throw into the UI, log once, and return a
 * readable placeholder instead.
 * @param label What failed, for the log line.
 * @param format Formatting operation.
 * @param fallback Value returned when the operation throws.
 * @returns The formatted value, or `fallback`.
 */
function withFallback<T>(label: string, format: () => T, fallback: T): T {
  try {
    return format();
  } catch (error: unknown) {
    logger.error(`❌ ${label}`, error);
    return fallback;
  }
}

function normalizeToDate(input: string | Date): Date {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid date input');
  return date;
}

/**
 * Formats a date as a zero-padded 24-hour clock time (`18:15`).
 *
 * The hour cycle is pinned to `h23`: the locale default would render `06:15 PM` on an English
 * system and `18:15` on a German one, so the same build would show two different formats.
 * @param date Date to format.
 * @returns Time in local timezone, `HH:MM`.
 */
function formatClockTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

/**
 * Formats the day of a date as `DD.MM` in the local timezone.
 * @param date Date to format.
 * @returns Day and month, `DD.MM`.
 */
function formatDatePart(date: Date): string {
  return date.toLocaleDateString([], { day: '2-digit', month: '2-digit' });
}

export function formatModelTimestampToTime(timestampStr: string): string {
  return withFallback(
    'Error formatting model timestamp to time',
    () => formatClockTime(parseModelTimestamp(timestampStr)),
    timestampStr
  );
}

export function formatModelTimestampToDateTime(timestampStr: string): string {
  return withFallback(
    'Error formatting model timestamp to date-time',
    () => {
      const date = parseModelTimestamp(timestampStr);
      return `${formatDatePart(date)} ${formatClockTime(date)}`;
    },
    timestampStr
  );
}

/**
 * Describes a day relative to today: `Today`, `Tomorrow`, `Yesterday`, or the short date.
 * @param date Date to describe.
 * @param diffDays Whole days between the date and today.
 * @returns Human-readable day description.
 */
function describeDay(date: Date, diffDays: number): string {
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatModelTimestampToTimeAndDescription(timestampStr: string): { time: string; description: string } {
  return withFallback(
    'Error formatting model timestamp to time and description',
    () => {
      const date = parseModelTimestamp(timestampStr);
      const today = new Date();
      const compareDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      const diffDays = Math.round((compareDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));

      return { time: formatClockTime(date), description: describeDay(date, diffDays) };
    },
    { time: '--:--', description: '--' }
  );
}

export function formatToDateTime(input: string | Date): string {
  return withFallback(
    'Error formatting to date-time',
    () => {
      const date = normalizeToDate(input);
      return `${formatDatePart(date)} ${formatClockTime(date)}`;
    },
    String(input)
  );
}

export function formatMinutesAgo(input: string | Date): string {
  return withFallback(
    'Error formatting minutes ago',
    () => {
      const date = normalizeToDate(input);
      const minutes = Math.round((Date.now() - date.getTime()) / 60000);
      return `${minutes} minutes ago`;
    },
    ''
  );
}

export function formatToTime(input: string | Date): string {
  return withFallback(
    'Error formatting to time',
    () => formatClockTime(normalizeToDate(input)),
    String(input)
  );
}

export function determineActiveIndex(sortedTimestamps: string[], prevActiveTimestamp: string | null): number {
  if (sortedTimestamps.length === 0) return 0;

  if (prevActiveTimestamp) {
    const matchedIndex = findMatchingTimestampIndex(sortedTimestamps, prevActiveTimestamp);
    if (matchedIndex !== -1) return matchedIndex;
  }

  const now = new Date();
  for (const [index, timestamp] of sortedTimestamps.entries()) {
    try {
      if (parseModelTimestamp(timestamp) >= now) return index;
    } catch {
      // An unparsable key can never be "now or later", so the search continues.
    }
  }

  return sortedTimestamps.length - 1;
}

/**
 * Returns the timestamp truncated to the hour so mixed hh and hhmm keys can be compared.
 */
function getHourBucket(timestampStr: string): string {
  return getHourBucketFromDate(parseModelTimestamp(timestampStr));
}

/**
 * Returns the UTC hour bucket of a date.
 * @param date Date to bucket.
 * @returns The date as `YYYYMMDD_HH` in UTC.
 */
function getHourBucketFromDate(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hour = String(date.getUTCHours()).padStart(2, '0');
  return `${year}${month}${day}_${hour}`;
}

/**
 * Finds the closest timestamp index with a tolerant hour-bucket fallback.
 * Falls back to the globally closest timestamp when no matching hour bucket exists.
 * @param items Sorted timestamp-bearing items to search.
 * @param targetTimestamp Timestamp key to match.
 * @param getTimestamp Function that extracts a timestamp key from each item.
 * @returns The best matching index, or -1 when no match exists.
 */
export function findMatchingTimestampIndexBy<T>(
  items: T[],
  targetTimestamp: string | null | undefined,
  getTimestamp: (item: T) => string | null | undefined
): number {
  if (items.length === 0 || !targetTimestamp) return -1;

  try {
    const targetBucket = getHourBucket(targetTimestamp);
    const targetDate = parseModelTimestamp(targetTimestamp);
    let bestIdx = -1;
    let bestDiff = Infinity;
    let bestSameHourIdx = -1;
    let bestSameHourDiff = Infinity;

    for (const [index, item] of items.entries()) {
      const candidate = getTimestamp(item);
      if (!candidate) continue;

      if (candidate === targetTimestamp) return index;

      try {
        const candidateDate = parseModelTimestamp(candidate);
        const diff = Math.abs(candidateDate.getTime() - targetDate.getTime());
        if (getHourBucketFromDate(candidateDate) === targetBucket && diff < bestSameHourDiff) {
          bestSameHourDiff = diff;
          bestSameHourIdx = index;
        }
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = index;
        }
      } catch {
        // Keys the parser cannot read never win a match.
      }
    }

    return bestSameHourIdx !== -1 ? bestSameHourIdx : bestIdx;
  } catch {
    return -1;
  }
}

/**
 * Finds the closest timestamp index with a tolerant hour-bucket fallback.
 * Falls back to the globally closest timestamp when no matching hour bucket exists.
 * @param sortedTimestamps Sorted timestamp keys to search.
 * @param targetTimestamp Timestamp key to match.
 * @returns The best matching index, or -1 when no match exists.
 */
export function findMatchingTimestampIndex(sortedTimestamps: string[], targetTimestamp: string | null | undefined): number {
  return findMatchingTimestampIndexBy(sortedTimestamps, targetTimestamp, (item) => item);
}

/**
 * Resolves the best matching timestamp string for a target key.
 * @param sortedTimestamps Sorted timestamp keys to search.
 * @param targetTimestamp Timestamp key to match.
 * @returns The matching timestamp key, or null when no match exists.
 */
export function findMatchingTimestamp(sortedTimestamps: string[], targetTimestamp: string | null | undefined): string | null {
  const index = findMatchingTimestampIndex(sortedTimestamps, targetTimestamp);
  return index === -1 ? null : (sortedTimestamps[index] ?? null);
}

/**
 * Adds minutes to a date or ISO string.
 *
 * The input is copied, so a passed `Date` is never mutated.
 * @param input Date or ISO string.
 * @param minutes Minutes to add; negative values subtract.
 * @returns The shifted date, or null when the input cannot be parsed.
 */
export function addMinutesToIso(input: string | Date, minutes: number): Date | null {
  try {
    const date = input instanceof Date ? new Date(input.getTime()) : new Date(input);
    if (Number.isNaN(date.getTime())) return null;
    date.setMinutes(date.getMinutes() + minutes);
    return date;
  } catch (error: unknown) {
    logger.error('❌ Error adding minutes to ISO/date', error);
    return null;
  }
}
