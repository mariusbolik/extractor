import { escapeMarkdown } from '../markdown';
import { ExtractionError } from '../errors';
import type { ExtractionDependencies, ExtractionResult } from '../types';
import { copartLotNumber } from '../url';

type UnknownRecord = Record<string, unknown>;

const MAX_EMBEDDED_LOT_BYTES = 500_000;

function record(value: unknown): UnknownRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).replace(/\s+/g, ' ').trim()
    : '';
}

function number(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseEmbeddedLot(html: string): UnknownRecord | null {
  const marker = 'cachedSolrLotDetailsStr:';
  const markerIndex = html.indexOf(marker);
  if (markerIndex < 0) return null;

  const source = html.slice(markerIndex + marker.length, markerIndex + marker.length + MAX_EMBEDDED_LOT_BYTES);
  const quoted = source.match(/^\s*("(?:\\.|[^"\\])*")/s)?.[1];
  if (!quoted) return null;

  try {
    const encoded = JSON.parse(quoted);
    return typeof encoded === 'string' ? record(JSON.parse(encoded)) : null;
  } catch {
    return null;
  }
}

function money(amount: number, currency: string): { price: number; currency: string; priceDisplay: string } | null {
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  const digits = ['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'].includes(currency) ? 0 : 2;
  const price = Math.round(amount * (10 ** digits));
  return Number.isSafeInteger(price)
    ? { price, currency, priceDisplay: `${amount.toFixed(digits)} ${currency}` }
    : null;
}

function saleDate(value: unknown): string | null {
  const timestamp = number(value);
  if (timestamp === null) return null;
  const date = new Date(timestamp);
  return Number.isNaN(date.valueOf()) ? null : date.toISOString();
}

/** Parse the bounded public lot state embedded in an exact Copart lot page. */
export function extractCopartLotFromHtml(html: string, pageUrl: URL): ExtractionResult | null {
  const lotNumber = copartLotNumber(pageUrl);
  if (!lotNumber) return null;
  const lot = parseEmbeddedLot(html);
  return lot ? normalizeCopartLot(lot, pageUrl, lotNumber) : null;
}

function normalizeCopartLot(lot: UnknownRecord, pageUrl: URL, lotNumber: string): ExtractionResult | null {
  if (text(lot.lotNumberStr ?? lot.ln) !== lotNumber) return null;

  const title = text(lot.ld) || [text(lot.lcy), text(lot.mkn), text(lot.lm)].filter(Boolean).join(' ');
  if (!title) return null;

  const brand = text(lot.mkn);
  const currency = text(lot.cuc).toUpperCase();
  const buyNowAmount = text(record(lot.dynamicLotDetails)?.buyTodayFlag) === 'Y'
    ? number(record(lot.dynamicLotDetails)?.buyTodayBid ?? lot.bnp)
    : number(lot.bnp);
  const price = buyNowAmount === null ? null : money(buyNowAmount, currency);
  const auctionDate = saleDate(lot.ad);
  const odometer = number(lot.orr);
  const odometerStatus = text(lot.ord);
  const location = [text(lot.locCity), text(lot.locState), text(lot.locCountry)].filter(Boolean).join(', ')
    || text(lot.yn);
  const titleStatus = text(lot.tgd);
  const titleDocument = text(lot.td);
  const primaryDamage = text(lot.dd);
  const secondaryDamage = text(lot.sdd ?? lot.sddr);
  const imageUrl = text(lot.tims);
  const media = /^https?:\/\//i.test(imageUrl)
    ? [{ type: 'image' as const, url: imageUrl, alt: title }]
    : [];

  const details = [
    ['Lot number', lotNumber],
    ['Year', text(lot.lcy)],
    ['Make', brand],
    ['Model', text(lot.lm)],
    ['Series', text(lot.lmg)],
    ['VIN', text(lot.fv)],
    ['Odometer', odometer === null ? '' : `${odometer.toLocaleString('en-US')} miles${odometerStatus ? ` (${odometerStatus})` : ''}`],
    ['Engine', text(lot.egn)],
    ['Transmission', text(lot.tmtp ?? lot.tsmn)],
    ['Drive', text(lot.drv)],
    ['Fuel', text(lot.ft)],
    ['Body style', text(lot.bstl)],
    ['Color', text(lot.clr)],
    ['Keys', text(lot.hk)],
    ['Primary damage', primaryDamage],
    ['Secondary damage', secondaryDamage],
    ['Title status', [titleStatus, titleDocument].filter(Boolean).join(' — ')],
    ['Location', location],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));
  const sale = [
    ['Sale status', text(record(lot.dynamicLotDetails)?.saleStatus ?? lot.ess)],
    ['Sale date', auctionDate ?? ''],
    ['Time zone', text(lot.ianaTimeZone ?? lot.tz)],
    ['Buy it now', price?.priceDisplay ?? ''],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));
  const features = details.slice(1).map(([label, value]) => `${label}: ${value}`);
  const content = [
    `# ${escapeMarkdown(title)}`,
    `Lot number: ${escapeMarkdown(lotNumber)}`,
    `## Vehicle details\n\n${details.map(([label, value]) => `- **${escapeMarkdown(label)}:** ${escapeMarkdown(value)}`).join('\n')}`,
    sale.length ? `## Sale\n\n${sale.map(([label, value]) => `- **${escapeMarkdown(label)}:** ${escapeMarkdown(value)}`).join('\n')}` : '',
    media[0] ? `![${escapeMarkdown(title)}](${media[0].url})` : '',
    `[View lot](${pageUrl})`,
  ].filter(Boolean).join('\n\n');

  return {
    type: 'product',
    source: 'web',
    id: lotNumber,
    url: pageUrl.toString(),
    title,
    author: brand || null,
    publishedAt: null,
    content,
    media,
    attributes: {
      productType: 'physical',
      ...(brand ? { brand } : {}),
      seller: 'Copart',
      category: text(lot.vehTypDesc) || 'Vehicle',
      sku: lotNumber,
      ...(price ?? {}),
      ...(text(record(lot.dynamicLotDetails)?.buyTodayFlag) === 'Y' ? { availability: 'Buy It Now' } : {}),
      features,
    },
    method: 'copart-embedded-json',
  };
}

/** Extract one exact public Copart lot through its bounded lot-data representation. */
export async function extractCopartLot(
  pageUrl: URL,
  dependencies: ExtractionDependencies,
): Promise<ExtractionResult> {
  const lotNumber = copartLotNumber(pageUrl);
  if (!lotNumber) throw new ExtractionError('invalid_url', 'A valid Copart lot URL is required.', 400);
  if (!dependencies.fetchCopartLot) {
    throw new ExtractionError('extraction_failed', 'Copart lot extraction is unavailable.', 422);
  }
  if (dependencies.allowBrowser && !(await dependencies.allowBrowser())) {
    throw new ExtractionError('rate_limited', 'High-cost extraction rate limit exceeded.', 429, 60);
  }

  const payload = record(await dependencies.fetchCopartLot(lotNumber));
  const lot = record(record(payload?.data)?.lotDetails ?? payload?.lotDetails ?? payload);
  if (!lot) throw new ExtractionError('extraction_failed', 'The Copart lot did not expose usable public data.', 422);
  const result = normalizeCopartLot(lot, pageUrl, lotNumber);
  if (!result) throw new ExtractionError('not_found', 'The Copart lot was not found.', 404);
  return result;
}
