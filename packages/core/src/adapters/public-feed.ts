import { XMLParser } from 'fast-xml-parser';
import { parseHTML } from 'linkedom';
import { ExtractionError } from '../errors';
import type { ExtractedMedia } from '../types';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  processEntities: true,
  trimValues: true,
});

type XmlObject = Record<string, unknown>;

export interface PublicFeedEntry {
  id: string | null;
  url: string;
  title: string | null;
  author: string | null;
  publishedAt: string | null;
  summaryHtml: string;
  contentHtml: string;
  categories: string[];
  media: ExtractedMedia[];
}

export interface PublicFeedDocument {
  title: string | null;
  description: string;
  url: string | null;
  generator: string;
  language: string | null;
  updatedAt: string | null;
  imageUrl: string | null;
  entries: PublicFeedEntry[];
}

function object(value: unknown): XmlObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as XmlObject : null;
}

function list<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

export function feedText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  const data = object(value);
  return data ? feedText(data['#text']) : '';
}

export function feedPlainText(value: unknown): string {
  const raw = feedText(value);
  if (!raw) return '';
  const { document } = parseHTML(`<html><body>${raw}</body></html>`);
  return (document.body?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function isoDate(value: unknown): string | null {
  const raw = feedText(value);
  const timestamp = Date.parse(raw);
  return raw && Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

export function publicFeedUrl(value: unknown, base?: string): string | null {
  const raw = feedText(value);
  if (!raw) return null;
  try {
    const url = new URL(raw, base);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function alternateLink(value: unknown, base?: string): string | null {
  for (const link of list(value as unknown | unknown[] | undefined)) {
    const data = object(link);
    const relationship = feedText(data?.['@_rel']);
    if (relationship && relationship !== 'alternate') continue;
    const candidate = data?.['@_href'] ?? data?.['#text'] ?? link;
    const url = publicFeedUrl(candidate, base);
    if (url) return url;
  }
  return null;
}

function mediaType(value: unknown): 'image' | 'video' | 'audio' | null {
  const raw = feedText(value).toLowerCase();
  if (raw.startsWith('image/')) return 'image';
  if (raw.startsWith('video/')) return 'video';
  if (raw.startsWith('audio/')) return 'audio';
  return null;
}

function positiveInteger(value: unknown): number | undefined {
  const parsed = Number(feedText(value));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function entryMedia(entry: XmlObject, base: string): ExtractedMedia[] {
  const candidates = [
    ...list(entry.enclosure as unknown | unknown[] | undefined),
    ...list(entry['media:content'] as unknown | unknown[] | undefined),
  ];
  const media = candidates.flatMap((candidate) => {
    const data = object(candidate);
    if (!data) return [];
    const url = publicFeedUrl(data['@_url'] ?? data['@_href'], base);
    const type = mediaType(data['@_type'] ?? data['@_medium']);
    if (!url || !type) return [];
    const description = feedPlainText(object(data['media:description'])?.['#text'] ?? data['media:description']);
    const width = positiveInteger(data['@_width']);
    const height = positiveInteger(data['@_height']);
    return [{
      type,
      url,
      ...(description ? { alt: description } : {}),
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
    }];
  });
  return media.filter((item, index) => media.findIndex((candidate) => candidate.url === item.url) === index).slice(0, 20);
}

function entryAuthor(entry: XmlObject): string | null {
  const author = object(entry.author);
  return feedPlainText(entry['dc:creator'])
    || feedPlainText(author?.name)
    || feedPlainText(entry.author)
    || null;
}

function normalizedEntry(value: unknown, base: string): PublicFeedEntry | null {
  const entry = object(value);
  if (!entry) return null;
  const url = alternateLink(entry.link, base) ?? publicFeedUrl(entry.guid, base) ?? publicFeedUrl(entry.id, base);
  if (!url) return null;
  const title = feedPlainText(entry.title) || null;
  const categories = list(entry.category as unknown | unknown[] | undefined)
    .map((category) => feedPlainText(object(category)?.['@_term'] ?? category))
    .filter(Boolean)
    .slice(0, 50);
  return {
    id: feedText(entry.guid) || feedText(entry.id) || null,
    url,
    title,
    author: entryAuthor(entry),
    publishedAt: isoDate(entry.pubDate) ?? isoDate(entry.published) ?? isoDate(entry.updated),
    summaryHtml: feedText(entry.description) || feedText(entry.summary),
    contentHtml: feedText(entry['content:encoded']) || feedText(entry.content),
    categories,
    media: entryMedia(entry, url),
  };
}

/** Parse a bounded RSS or Atom document without making any additional requests. */
export function parsePublicFeedXml(xml: string, base: string, limit: number): PublicFeedDocument {
  let parsed: XmlObject;
  try {
    parsed = object(parser.parse(xml)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'The source returned invalid public feed data.', 502);
  }

  const channel = object(object(parsed.rss)?.channel);
  const atom = object(parsed.feed);
  const root = channel ?? atom;
  if (!root) throw new ExtractionError('not_found', 'No public RSS or Atom feed was found.', 404);

  const rawEntries = channel
    ? list(channel.item as unknown | unknown[] | undefined)
    : list(atom?.entry as unknown | unknown[] | undefined);
  const entries = rawEntries
    .map((entry) => normalizedEntry(entry, base))
    .filter((entry): entry is PublicFeedEntry => entry !== null)
    .slice(0, limit);
  if (!entries.length) throw new ExtractionError('not_found', 'The public feed contains no usable items.', 404);

  const image = object(root.image);
  const icon = publicFeedUrl(root.icon, base) ?? publicFeedUrl(root.logo, base);
  return {
    title: feedPlainText(root.title) || null,
    description: feedPlainText(root.description) || feedPlainText(root.subtitle),
    url: alternateLink(root.link, base) ?? publicFeedUrl(root.link, base),
    generator: feedPlainText(root.generator),
    language: feedText(root.language) || feedText(root['xml:lang']) || null,
    updatedAt: isoDate(root.lastBuildDate) ?? isoDate(root.updated),
    imageUrl: publicFeedUrl(image?.url, base) ?? icon,
    entries,
  };
}
