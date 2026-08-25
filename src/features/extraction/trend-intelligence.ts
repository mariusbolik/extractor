import type {
  EntityAttributes,
  ExtractedItem,
  ExtractionResult,
  ExtractionSource,
  TrendMode,
  TrendWindow,
} from '@webstractor/core';

export interface TrendSnapshot {
  source: string;
  entityKey: string;
  capturedAt: number;
  rank: number;
  metric: number;
}

interface TrendEvidenceOptions {
  mode: TrendMode;
  window: TrendWindow;
  now?: Date;
}

const TREND_FEED_SOURCES = new Set<ExtractionSource>(['social-search', 'social-trends', 'github']);
const STOP_WORDS = new Set(['a', 'an', 'and', 'are', 'at', 'by', 'for', 'from', 'in', 'is', 'it', 'of', 'on', 'or', 'the', 'to', 'with']);

function snapshotSeconds(window: TrendWindow): number {
  return window === '1h' ? 3_600 : window === '24h' ? 86_400 : 604_800;
}

function entityKey(item: ExtractedItem): string {
  // Public URLs remain stable when a source changes the item's current rank;
  // several native trend payloads include rank position in their transient ID.
  return item.url.normalize('NFKC').slice(0, 512);
}

function metric(item: ExtractedItem): { value: number; label: string } | null {
  const attributes = item.attributes;
  const first = (...candidates: Array<[unknown, string]>): { value: number; label: string } | null => {
    for (const [value, label] of candidates) {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return { value, label };
    }
    return null;
  };
  switch (item.source) {
    case 'x': return first([attributes.viewCount, 'views'], [attributes.likeCount, 'likes']);
    case 'bluesky': return first([attributes.postCount, 'posts'], [attributes.likeCount, 'likes']);
    case 'reddit': return first([attributes.score, 'upvotes'], [attributes.commentCount, 'comments']);
    case 'hacker-news': return first([attributes.score, 'points'], [attributes.commentCount, 'comments']);
    case 'github': return first([attributes.starsInPeriod, 'stars gained'], [attributes.starCount, 'stars']);
    case 'dev': return first([attributes.likeCount, 'reactions'], [attributes.viewCount, 'views']);
    case 'substack': return first([attributes.likeCount, 'likes'], [attributes.repostCount, 'restacks'], [attributes.commentCount, 'comments']);
    case 'stack-overflow': return first([attributes.score, 'score'], [attributes.viewCount, 'views']);
    case 'youtube': return first([attributes.viewCount, 'views']);
    default: return first([attributes.likeCount, 'likes'], [attributes.viewCount, 'views'], [attributes.score, 'score']);
  }
}

function titleTokens(item: ExtractedItem): Set<string> {
  const tokens = (item.title || '')
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/https?:\/\/\S+/g, ' ')
    .match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*/gu) ?? [];
  return new Set(tokens.filter((token) => token.length > 2 && !STOP_WORDS.has(token)).slice(0, 24));
}

function related(left: ExtractedItem, right: ExtractedItem): boolean {
  if (left.source === right.source) return false;
  const a = titleTokens(left);
  const b = titleTokens(right);
  if (a.size < 2 || b.size < 2) return false;
  let overlap = 0;
  for (const token of a) if (b.has(token)) overlap += 1;
  return overlap >= 2 && overlap / Math.min(a.size, b.size) >= 0.5;
}

function sourceGroups(items: ExtractedItem[]): ExtractedItem[][] {
  const order: string[] = [];
  const groups = new Map<string, ExtractedItem[]>();
  for (const item of items) {
    if (!groups.has(item.source)) {
      groups.set(item.source, []);
      order.push(item.source);
    }
    groups.get(item.source)!.push(item);
  }
  return order.map((source) => groups.get(source)!);
}

function latestPrevious(
  history: TrendSnapshot[],
  item: ExtractedItem,
  nowSeconds: number,
  window: TrendWindow,
): TrendSnapshot | undefined {
  const candidates = history
    .filter((snapshot) => snapshot.source === item.source && snapshot.entityKey === entityKey(item) && snapshot.capturedAt < nowSeconds - 300)
    .sort((left, right) => right.capturedAt - left.capturedAt);
  const target = nowSeconds - snapshotSeconds(window);
  return candidates.find((snapshot) => snapshot.capturedAt <= target) ?? candidates.at(-1);
}

function ageReason(item: ExtractedItem, now: Date): string {
  const published = Date.parse(item.publishedAt ?? '');
  if (!Number.isFinite(published)) return 'Latest available item in the selected source window';
  const minutes = Math.max(0, Math.round((now.getTime() - published) / 60_000));
  return minutes < 60 ? `Published ${minutes}m ago` : `Published ${Math.round(minutes / 60)}h ago`;
}

/** Add transparent within-source evidence and source corroboration to one trend feed. */
export function applyTrendEvidence(
  items: ExtractedItem[],
  history: TrendSnapshot[],
  options: TrendEvidenceOptions,
): ExtractedItem[] {
  const now = options.now ?? new Date();
  const nowSeconds = Math.floor(now.getTime() / 1_000);
  const sourceRanks = new Map<string, number>();
  const enriched = items.map((item) => {
    const currentRank = (sourceRanks.get(item.source) ?? 0) + 1;
    sourceRanks.set(item.source, currentRank);
    const current = metric(item);
    const previous = current ? latestPrevious(history, item, nowSeconds, options.window) : undefined;
    const elapsedHours = previous ? Math.max((nowSeconds - previous.capturedAt) / 3_600, 1 / 60) : undefined;
    const delta = current && previous ? current.value - previous.metric : undefined;
    const velocity = delta !== undefined && elapsedHours ? delta / elapsedHours : undefined;
    const rankChange = previous ? previous.rank - currentRank : undefined;
    let reason: string;
    if (options.mode === 'latest') reason = ageReason(item, now);
    else if (options.mode === 'popular') reason = current ? `${current.value.toLocaleString('en-US')} ${current.label} in the selected source ranking` : 'Source-native popular ranking';
    else if (velocity !== undefined && current && elapsedHours !== undefined) {
      const elapsedMinutes = Math.max(1, Math.round(elapsedHours * 60));
      const baseline = elapsedMinutes < 120 ? `${elapsedMinutes}m` : `${Math.round(elapsedHours)}h`;
      reason = `${velocity >= 0 ? '+' : ''}${Math.round(velocity).toLocaleString('en-US')} ${current.label}/hour measured over a ${baseline} snapshot baseline`;
    }
    else reason = 'Source-native rising order · collecting a comparison baseline';
    const attributes: EntityAttributes = {
      ...item.attributes,
      trendMode: options.mode,
      trendWindow: options.window,
      ...(current ? { trendMetric: current.value, trendMetricLabel: current.label } : {}),
      ...(delta !== undefined ? { trendDelta: delta } : {}),
      ...(velocity !== undefined ? { trendVelocity: velocity } : {}),
      ...(rankChange !== undefined ? { rankChange } : {}),
      trendReason: reason,
    };
    return { ...item, attributes };
  });

  const corroborated = enriched.map((item) => {
    const sources = new Set<string>([item.source]);
    for (const candidate of enriched) if (related(item, candidate)) sources.add(candidate.source);
    if (sources.size < 2) return item;
    return {
      ...item,
      attributes: {
        ...item.attributes,
        corroborationCount: sources.size,
        corroboratedSources: [...sources],
      },
    };
  });

  const sorted = sourceGroups(corroborated).flatMap((group) => group.sort((left, right) => {
    if (options.mode === 'rising') {
      const a = left.attributes.trendVelocity;
      const b = right.attributes.trendVelocity;
      if (typeof a === 'number' || typeof b === 'number') return (b ?? Number.NEGATIVE_INFINITY) - (a ?? Number.NEGATIVE_INFINITY);
    }
    if (options.mode === 'popular') {
      const a = left.attributes.trendMetric;
      const b = right.attributes.trendMetric;
      if (typeof a === 'number' || typeof b === 'number') return (b ?? Number.NEGATIVE_INFINITY) - (a ?? Number.NEGATIVE_INFINITY);
    }
    if (options.mode === 'latest') {
      return (Date.parse(right.publishedAt ?? '') || 0) - (Date.parse(left.publishedAt ?? '') || 0);
    }
    return 0;
  }));
  const finalRanks = new Map<string, number>();
  return sorted.map((item) => {
    const rank = (finalRanks.get(item.source) ?? 0) + 1;
    finalRanks.set(item.source, rank);
    const previous = latestPrevious(history, item, nowSeconds, options.window);
    return previous ? { ...item, attributes: { ...item.attributes, rankChange: previous.rank - rank } } : item;
  });
}

function trendFeeds(result: ExtractionResult): ExtractedItem[] {
  const feeds: ExtractedItem[] = [];
  const visit = (item: ExtractedItem): void => {
    if (item.type === 'feed' && TREND_FEED_SOURCES.has(item.source) && item.items?.some((child) => child.type !== 'feed')) feeds.push(item);
    for (const child of item.items ?? []) if (child.type === 'feed') visit(child);
  };
  visit(result);
  return feeds;
}

async function readHistory(db: D1Database, nowSeconds: number): Promise<TrendSnapshot[]> {
  const rows = await db.prepare(`SELECT source, entity_key, captured_at, rank, metric
    FROM trend_snapshots WHERE captured_at >= ? ORDER BY captured_at DESC LIMIT 10000`)
    .bind(nowSeconds - 8 * 86_400)
    .all<{ source: string; entity_key: string; captured_at: number; rank: number; metric: number }>();
  return (rows.results ?? []).map((row) => ({
    source: row.source,
    entityKey: row.entity_key,
    capturedAt: row.captured_at,
    rank: row.rank,
    metric: row.metric,
  }));
}

async function writeSnapshots(db: D1Database, feeds: ExtractedItem[], nowSeconds: number): Promise<void> {
  // Five-minute buckets keep repeated uncached queries from creating duplicate
  // observations for the same public entity while preserving useful velocity.
  const capturedAt = nowSeconds - (nowSeconds % 300);
  const statements = feeds.flatMap((feed) => {
    const sourceRanks = new Map<string, number>();
    return (feed.items ?? []).flatMap((item) => {
      const rank = (sourceRanks.get(item.source) ?? 0) + 1;
      sourceRanks.set(item.source, rank);
      const current = metric(item);
      return current ? [db.prepare(`INSERT OR IGNORE INTO trend_snapshots
        (source, entity_key, captured_at, rank, metric) VALUES (?, ?, ?, ?, ?)`)
        .bind(item.source, entityKey(item), capturedAt, rank, current.value)] : [];
    });
  });
  statements.push(db.prepare('DELETE FROM trend_snapshots WHERE captured_at < ?').bind(nowSeconds - 8 * 86_400));
  await db.batch(statements);
}

/** Enrich a freshly fetched result. Missing migrations degrade to native rankings. */
export async function enrichTrendIntelligence(
  result: ExtractionResult,
  db: D1Database | undefined,
  options: TrendEvidenceOptions,
): Promise<ExtractionResult> {
  const feeds = trendFeeds(result);
  if (!feeds.length) return result;
  const now = options.now ?? new Date();
  const nowSeconds = Math.floor(now.getTime() / 1_000);
  let history: TrendSnapshot[] = [];
  if (db) {
    try { history = await readHistory(db, nowSeconds); } catch { /* The deployment may be waiting for its D1 migration. */ }
  }
  for (const feed of feeds) {
    feed.items = applyTrendEvidence(feed.items ?? [], history, { ...options, now });
    feed.attributes = { ...feed.attributes, trendMode: options.mode, trendWindow: options.window };
  }
  if (db) {
    try { await writeSnapshots(db, feeds, nowSeconds); } catch { /* Native rankings remain usable if snapshot storage is unavailable. */ }
  }
  return result;
}
