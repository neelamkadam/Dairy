/**
 * One collection row per capture.
 *
 * Until December 2026 a second pour in the same shift was added into the
 * farmer's one row for that shift ("multiple collection"). Now every pour is
 * its own row with its own time, and a row edited by hand carries edited_at.
 * These helpers pick a farmer's captures for a shift and label them. Rows
 * saved before the change stay merged and read the same way.
 *
 * Times arrive in two shapes:
 *   - ISO with a zone ('2026-12-19T01:12:10.000Z'), as the collection list
 *     endpoints send a DATETIME, and
 *   - 'YYYY-MM-DD HH:MM:SS', the IST wall clock, as the reports send it.
 * Both are shown on the IST clock, whatever zone the browser is in.
 * (The same helpers live in the Play Store app: src/utils/collectionCaptures.ts.)
 */

export interface CaptureRow {
  id?: number | string;
  shift?: string;
  type?: string | null;
  milkType?: string | null;
  created_at?: string | number | Date | null;
  edited_at?: string | Date | null;
  quantity?: string | number | null;
  qty?: string | number | null;
  fat?: string | number | null;
  snf?: string | number | null;
  rate?: string | number | null;
  amount?: string | number | null;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export const sameMilkType = (a?: string | null, b?: string | null) =>
  (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/** Milliseconds since the epoch, or null when the value is not a time. */
export function parseCaptureTime(value: string | number | Date | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  // The IST wall clock, no zone: read it as IST.
  const wall = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (wall) {
    const [, y, mo, d, h, mi, s] = wall;
    return Date.UTC(+y, +mo - 1, +d, +h, +mi, +(s ?? 0)) - IST_OFFSET_MS;
  }
  const parsed = Date.parse(text);
  return Number.isNaN(parsed) ? null : parsed;
}

/** The IST clock of a moment: '06:42 AM'. */
export function istClock(ms: number): string {
  const ist = new Date(ms + IST_OFFSET_MS);
  const hours24 = ist.getUTCHours();
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const minutes = ist.getUTCMinutes();
  return `${String(hours12).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${hours24 < 12 ? 'AM' : 'PM'}`;
}

/** The IST day of a moment, 'DD-MM'. */
function istDayMonth(ms: number): string {
  const ist = new Date(ms + IST_OFFSET_MS);
  return `${String(ist.getUTCDate()).padStart(2, '0')}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** '06:42 AM', or '' when the row has no time. */
export function captureTimeLabel(row: CaptureRow): string {
  const ms = parseCaptureTime(row.created_at ?? null);
  return ms === null ? '' : istClock(ms);
}

/**
 * 'Edited 09:12 AM' for a capture edited by hand, with the day too when the
 * edit was on another day ('Edited 20-12 09:12 AM'); null when never edited.
 * A bulk rate change does not count as an edit and never sets edited_at.
 */
export function editedLabel(row: CaptureRow): string | null {
  const edited = parseCaptureTime(row.edited_at ?? null);
  if (edited === null) return null;
  const captured = parseCaptureTime(row.created_at ?? null);
  const sameDay = captured !== null && istDayMonth(captured) === istDayMonth(edited);
  return sameDay ? `Edited ${istClock(edited)}` : `Edited ${istDayMonth(edited)} ${istClock(edited)}`;
}

/** A farmer's captures of one milk type (in the rows given), oldest first. */
export function capturesOfType<T extends CaptureRow>(rows: T[] | null | undefined, milkType: string): T[] {
  return (rows ?? [])
    .filter((row) => row && sameMilkType(row.type ?? row.milkType, milkType))
    .map((row, index) => ({ row, index, ms: parseCaptureTime(row.created_at ?? null) }))
    // Rows with no time keep their order, after the timed ones.
    .sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity) || a.index - b.index)
    .map(({ row }) => row);
}

const toNumber = (value: unknown): number => {
  const n = parseFloat(String(value ?? '').replace(/[₹,L]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** One line describing a capture, for the list to pick which one to change. */
export function captureSummary(row: CaptureRow): string {
  const quantity = toNumber(row.quantity ?? row.qty);
  const amount = row.amount !== undefined && row.amount !== null
    ? toNumber(row.amount)
    : quantity * toNumber(row.rate);
  return [
    captureTimeLabel(row),
    `${quantity}L`,
    `FAT ${toNumber(row.fat).toFixed(1)}`,
    `SNF ${toNumber(row.snf).toFixed(1)}`,
    `₹${amount.toFixed(2)}`,
  ].filter(Boolean).join(' • ');
}

const sameFarmer = (a: unknown, b: unknown) => {
  const strip = (value: unknown) => String(value ?? '').trim().replace(/^0+/, '');
  return strip(a) !== '' && strip(a) === strip(b);
};

/**
 * Whether a CC weighing has been tested into a collection already.
 *
 * Since December 2026 the test links them: cc_collection.collection_id is the
 * collection it became. A weighing with no link may still be an older one,
 * tested before the link existed; for those, as before, a collection of the
 * same farmer, milk and quantity in the shift counts, but only one no other
 * weighing is linked to (`linkedCollectionIds`), so a farmer's second weighing
 * of the same quantity is not taken for done by the first one's collection.
 */
export function weighingIsTested(
  weighing: { collection_id?: number | string | null; farmer_id?: string | number; quantity?: string | number; type?: string | null },
  collections: Array<{ id?: number | string; uname?: string; farmer_id?: string; qty?: string | number; quantity?: string | number; type?: string | null }>,
  linkedCollectionIds: Set<string>
): boolean {
  if (weighing.collection_id !== null && weighing.collection_id !== undefined && weighing.collection_id !== '') return true;
  return (collections ?? []).some((collection) =>
    !(collection.id !== undefined && linkedCollectionIds.has(String(collection.id))) &&
    sameFarmer(collection.uname ?? collection.farmer_id, weighing.farmer_id) &&
    Math.abs(parseFloat(String(collection.qty ?? collection.quantity)) - parseFloat(String(weighing.quantity))) < 0.01 &&
    sameMilkType(collection.type, weighing.type)
  );
}

/** A collection row as the bill templates get it (numbers may come as text). */
export interface BillPour {
  shift?: string | null;
  type?: string | null;
  farmer_id?: string | number | null;
  quantity: number | string;
  amount: number | string;
  fat?: number | string | null;
  snf?: number | string | null;
  clr?: number | string | null;
  rate?: number | string | null;
  water?: number | string | null;
}

/**
 * Bills print one line per shift (decided 2026-12-20). Every pour is its own
 * collection row now, so a farmer's pours of the same milk in a shift are added
 * together: quantity and amount summed, FAT, SNF, CLR, water and rate averaged
 * by litres. `dayOf` is the day the template files a row under. A shift with
 * one pour comes back exactly as it was. Lines keep the order of each shift's
 * last pour, so a template that shows one milk per shift still shows the one
 * poured last, as it did before.
 */
export function addShiftPoursTogether<T extends BillPour>(rows: T[], dayOf: (row: T) => string): T[] {
  const groups = new Map<string, T[]>();
  for (const row of rows ?? []) {
    const key = [
      String(row.farmer_id ?? ''),
      dayOf(row),
      String(row.shift ?? '').trim(),
      String(row.type ?? '').trim().toLowerCase(),
    ].join('|');
    const pours = groups.get(key) ?? [];
    groups.delete(key); // set again below: the group moves to its last pour
    groups.set(key, [...pours, row]);
  }
  return [...groups.values()].map((pours) => {
    if (pours.length === 1) return pours[0];
    const litresOf = (pour: T) => Number(pour.quantity) || 0;
    const quantity = pours.reduce((sum, pour) => sum + litresOf(pour), 0);
    const byLitres = (field: 'fat' | 'snf' | 'clr' | 'rate' | 'water') =>
      quantity > 0
        ? pours.reduce((sum, pour) => sum + (Number(pour[field]) || 0) * litresOf(pour), 0) / quantity
        : Number(pours[pours.length - 1][field]) || 0;
    return {
      ...pours[0],
      quantity,
      amount: pours.reduce((sum, pour) => sum + (Number(pour.amount) || 0), 0),
      fat: byLitres('fat'),
      snf: byLitres('snf'),
      clr: byLitres('clr'),
      rate: byLitres('rate'),
      water: byLitres('water'),
    } as T;
  });
}
