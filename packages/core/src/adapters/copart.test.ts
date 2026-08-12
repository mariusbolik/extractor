import { describe, expect, it, vi } from 'vitest';
import { extractCopartLot, extractCopartLotFromHtml } from './copart';
import { toPublicExtractionResult } from '../types';

const lot = {
  dynamicLotDetails: { buyTodayFlag: 'Y', buyTodayBid: 3200, saleStatus: 'MINIMUM_BID' },
  lotNumberStr: '52547036',
  ln: 52547036,
  mkn: 'BMW',
  lmg: '3 SERIES',
  lm: '320',
  lcy: 2014,
  fv: 'WBA3C3G50EN******',
  orr: 121584,
  ord: 'ACTUAL',
  egn: '2.0L 4',
  ld: '2014 BMW 320 I XDRIVE',
  cuc: 'USD',
  ad: 1786629600000,
  ianaTimeZone: 'America/New_York',
  td: 'CERT OF TITLE-REBUILT VEHICLE',
  tgd: 'CLEAN TITLE',
  dd: 'MECHANICAL',
  sdd: 'NORMAL WEAR',
  tims: 'https://cs.copart.com/v1/example_thb.jpg',
  locCountry: 'USA',
  locCity: 'CANDIA',
  locState: 'NH',
  tmtp: 'AUTOMATIC',
  bstl: 'SEDAN 4DR',
  clr: 'GRAY',
  ft: 'GAS',
  hk: 'YES',
  drv: 'ALL WHEEL DRIVE',
  vehTypDesc: 'AUTOMOBILE',
};

function fixture(value: unknown = lot): string {
  return `<html><body><script>window.lotDetails = { cachedSolrLotDetailsStr: ${JSON.stringify(JSON.stringify(value))} };</script></body></html>`;
}

describe('Copart lot page state', () => {
  it('uses only the exact numeric lot transport after the high-cost limit', async () => {
    const fetchCopartLot = vi.fn(async () => ({ data: { lotDetails: lot } }));
    const allowBrowser = vi.fn(async () => true);
    const result = await extractCopartLot(
      new URL('https://www.copart.com/lot/52547036/example'),
      { fetchCopartLot, allowBrowser },
    );

    expect(fetchCopartLot).toHaveBeenCalledWith('52547036');
    expect(allowBrowser).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ type: 'product', id: '52547036' });
  });

  it('normalizes an exact lot as a schema-v1 product', () => {
    const url = new URL('https://www.copart.com/lot/52547036/clean-title-2014-bmw-320-i-xdrive-nh-candia');
    const result = extractCopartLotFromHtml(fixture(), url);

    expect(result).toMatchObject({
      type: 'product',
      source: 'web',
      id: '52547036',
      title: '2014 BMW 320 I XDRIVE',
      method: 'copart-embedded-json',
      attributes: {
        brand: 'BMW',
        seller: 'Copart',
        sku: '52547036',
        price: 320_000,
        currency: 'USD',
        priceDisplay: '3200.00 USD',
        availability: 'Buy It Now',
      },
    });
    expect(result?.content).toContain('121,584 miles (ACTUAL)');
    expect(result?.content).toContain('CLEAN TITLE');
    expect(result?.content).toContain('MECHANICAL');
    expect(result?.media).toEqual([{ type: 'image', url: lot.tims, alt: lot.ld }]);
    expect(toPublicExtractionResult(result!)).not.toHaveProperty('method');
  });

  it('rejects other hosts, routes, and mismatched embedded lot numbers', () => {
    expect(extractCopartLotFromHtml(fixture(), new URL('https://example.com/lot/52547036'))).toBeNull();
    expect(extractCopartLotFromHtml(fixture(), new URL('https://www.copart.com/search'))).toBeNull();
    expect(extractCopartLotFromHtml(fixture({ ...lot, lotNumberStr: '99999999', ln: 99999999 }), new URL('https://www.copart.com/lot/52547036/example'))).toBeNull();
  });

  it('fails closed on malformed or oversized embedded state', () => {
    const url = new URL('https://www.copart.com/lot/52547036/example');
    expect(extractCopartLotFromHtml('<script>cachedSolrLotDetailsStr: "not json"</script>', url)).toBeNull();
    expect(extractCopartLotFromHtml(`<script>cachedSolrLotDetailsStr: "${'x'.repeat(500_001)}"</script>`, url)).toBeNull();
  });
});
