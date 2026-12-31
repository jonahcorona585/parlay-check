/** Convert a zoned wall-clock value to UTC without relying on the host time zone. */
export function wallTimeToUtc(date: string, time: string, timeZone: string): string | undefined {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!dateMatch || !timeMatch) return undefined;
  const [, yearText, monthText, dayText] = dateMatch;
  const [, hourText, minuteText, secondText = '0'] = timeMatch;
  const [year, month, day, hour, minute, second] = [yearText, monthText, dayText, hourText, minuteText, secondText].map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return undefined;
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  const dateCheck = new Date(target);
  if (dateCheck.getUTCFullYear() !== year || dateCheck.getUTCMonth() !== month - 1 || dateCheck.getUTCDate() !== day) return undefined;

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
  } catch {
    return undefined;
  }
  const offsets = new Set<number>();
  for (const delta of [-24, 0, 24]) {
    const probe = new Date(target + delta * 60 * 60 * 1000);
    const parts = Object.fromEntries(formatter.formatToParts(probe).map(part => [part.type, part.value]));
    const localAsUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    offsets.add((localAsUtc - probe.getTime()) / 60_000);
  }

  const matches: number[] = [];
  for (const offsetMinutes of offsets) {
    const candidate = target - offsetMinutes * 60_000;
    const parts = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map(part => [part.type, part.value]));
    if (Number(parts.year) === year && Number(parts.month) === month && Number(parts.day) === day &&
        Number(parts.hour) === hour && Number(parts.minute) === minute && Number(parts.second) === second) {
      matches.push(candidate);
    }
  }
  // A nonexistent spring-forward time has no match. A repeated fall-back time has two.
  if (matches.length !== 1) return undefined;
  return new Date(matches[0]).toISOString();
}

/** Convert an Eastern wall-clock value to UTC without relying on the host time zone. */
export function easternWallTimeToUtc(date: string, time: string): string | undefined {
  return wallTimeToUtc(date, time, 'America/New_York');
}

export function parseIsoUtc(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}
