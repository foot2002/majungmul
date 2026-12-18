const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function kstDay(value: Date) {
  const seoul = new Date(value.getTime() + KST_OFFSET_MS);
  const month = String(seoul.getUTCMonth() + 1).padStart(2, "0");
  const day = String(seoul.getUTCDate()).padStart(2, "0");
  return `${seoul.getUTCFullYear()}-${month}-${day}`;
}

export function kstStart(day: string) {
  const matched = DAY_RE.exec(day);
  if (!matched) return null;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const date = Number(matched[3]);
  const start = new Date(Date.UTC(year, month - 1, date) - KST_OFFSET_MS);
  if (kstDay(start) !== day) return null;
  return start;
}

export function kstEnd(day: string) {
  const start = kstStart(day);
  if (!start) return null;
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

export function monthEndDay(startDay: string) {
  const start = kstStart(startDay);
  if (!start) return startDay;
  const seoul = new Date(start.getTime() + KST_OFFSET_MS);
  const last = new Date(Date.UTC(seoul.getUTCFullYear(), seoul.getUTCMonth() + 1, 0));
  return kstDay(new Date(last.getTime() - KST_OFFSET_MS));
}

export function defaultEndDay(startDay: string, period: string) {
  const start = kstStart(startDay);
  if (!start) return startDay;
  const seoul = new Date(start.getTime() + KST_OFFSET_MS);
  const year = seoul.getUTCFullYear();
  const month = seoul.getUTCMonth();
  const date = seoul.getUTCDate();
  const next = period === "year"
    ? new Date(Date.UTC(year + 1, month, date))
    : period === "week"
      ? new Date(Date.UTC(year, month, date + 7))
      : period === "day"
        ? new Date(Date.UTC(year, month, date + 1))
        : new Date(Date.UTC(year, month + 1, date));
  next.setUTCDate(next.getUTCDate() - 1);
  return kstDay(new Date(next.getTime() - KST_OFFSET_MS));
}

export function parseGrantDates(startsOn: unknown, endsOn: unknown) {
  const startDay = String(startsOn || "");
  const endDay = String(endsOn || "");
  const start = kstStart(startDay);
  const end = kstEnd(endDay);
  if (!start || !end) return { error: "시작일과 종료일을 확인해 주세요" as const };
  if (start.getTime() > end.getTime()) return { error: "종료일은 시작일보다 빠를 수 없어요" as const };
  if (end.getTime() - start.getTime() > 366 * 10 * 24 * 60 * 60 * 1000) {
    return { error: "기간은 10년 안으로 정해 주세요" as const };
  }
  return { start, end };
}

export function grantCovers(startsAt: Date | null, endsAt: Date | null, now: Date) {
  if (startsAt && startsAt.getTime() > now.getTime()) return false;
  if (endsAt && endsAt.getTime() < now.getTime()) return false;
  return true;
}
