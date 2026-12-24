import { istClock, parseCaptureTime } from './collectionCaptures';

/**
 * The buckets of a CC weighing.
 *
 * On the app's Weight screen a farmer's milk can be weighed in several buckets
 * (the + button). They are one sample, saved as one weighing with the total,
 * and since December 2026 each bucket is kept with it, with the time it was
 * weighed. The server sends them as `buckets` on each weighing
 * (/web/cc-collection) and as `weighing_buckets` on a collection tested from
 * one (GET /collections with a date).
 */

export interface WeighingBucket {
  seq?: number;
  quantity: number | string;
  /** 'YYYY-MM-DD HH:MM:SS', the IST wall clock. */
  captured_at?: string | null;
}

type WithBuckets = { buckets?: WeighingBucket[] | null; weighing_buckets?: WeighingBucket[] | null };

/** The buckets to list under a sample or collection: only when there are two or more. */
export function bucketsToShow(row: WithBuckets | null | undefined): WeighingBucket[] {
  const buckets = row?.buckets ?? row?.weighing_buckets ?? [];
  return buckets.length > 1 ? buckets : [];
}

/** '06:41 AM' for a bucket's time, '' when it has none. */
export function bucketTime(bucket: WeighingBucket): string {
  const ms = parseCaptureTime(bucket.captured_at ?? null);
  return ms === null ? '' : istClock(ms);
}

/** 'Bucket 1 • 12.10L • 06:41 AM' */
export function bucketLabel(bucket: WeighingBucket, index: number): string {
  const litres = parseFloat(String(bucket.quantity));
  return [`Bucket ${bucket.seq ?? index + 1}`, `${(Number.isFinite(litres) ? litres : 0).toFixed(2)}L`, bucketTime(bucket)]
    .filter(Boolean)
    .join(' • ');
}
