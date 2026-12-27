import { describe, expect, it } from 'vitest';
import { Check } from './check';
import { parsePlaces } from './places';

const FIELDS = ['name', 'region', 'country', 'lat_deg', 'lon_deg', 'population', 'country_code'];
const parse = (value: unknown): ReturnType<typeof parsePlaces> => parsePlaces(value, new Check('places.json'));
const file = (rows: unknown[]): unknown => ({ fields: FIELDS, rows });

describe('places.json', () => {
  it('reads every row in order', () => {
    expect(parse(file([['Tokyo', 'Tokyo', 'Japan', 35.687, 139.7495, 35676000, 'JP'], ['Hargeysa', '', 'Somaliland', 9.56, 44.065, 0, '']]))).toEqual([
      { name: 'Tokyo', region: 'Tokyo', country: 'Japan', lat_deg: 35.687, lon_deg: 139.7495, population: 35676000, countryCode: 'JP' },
      { name: 'Hargeysa', region: '', country: 'Somaliland', lat_deg: 9.56, lon_deg: 44.065, population: 0, countryCode: '' },
    ]);
  });

  it('refuses other fields or another order', () => {
    expect(() => parse({ fields: ['name', 'country', 'region', 'lat_deg', 'lon_deg', 'population', 'country_code'], rows: [] })).toThrow('places.json: fields should be');
    expect(() => parse({ fields: FIELDS.slice(0, 6), rows: [] })).toThrow('fields should be');
  });

  it('refuses a row of the wrong length', () => {
    expect(() => parse(file([['Tokyo', 'Tokyo', 'Japan', 35.687, 139.7495, 1]]))).toThrow('rows[0] should have 7 items but has 6');
  });

  it('refuses a latitude or longitude out of range, or not a number', () => {
    expect(() => parse(file([['X', '', 'Y', 90.5, 0, 1, 'YY']]))).toThrow('rows[0][3] is 90.5, not a latitude');
    expect(() => parse(file([['X', '', 'Y', 0, -181, 1, 'YY']]))).toThrow('rows[0][4] is -181, not a longitude');
    expect(() => parse(file([['X', '', 'Y', '0', 0, 1, 'YY']]))).toThrow('rows[0][3] should be a number');
  });

  it('refuses an empty name, a name that is not a text, a bad population and a bad country code', () => {
    expect(() => parse(file([[' ', '', 'Y', 0, 0, 1, 'YY']]))).toThrow('rows[0][0] is an empty name');
    expect(() => parse(file([[7, '', 'Y', 0, 0, 1, 'YY']]))).toThrow('rows[0][0] should be a text');
    expect(() => parse(file([['X', '', 'Y', 0, 0, 1.5, 'YY']]))).toThrow('rows[0][5] should be a whole number');
    expect(() => parse(file([['X', '', 'Y', 0, 0, -1, 'YY']]))).toThrow('rows[0][5] should not be negative');
    for (const code of ['yy', 'YYY', '-99']) expect(() => parse(file([['X', '', 'Y', 0, 0, 1, code]]))).toThrow(`rows[0][6] is "${code}", not two capital letters or empty`);
    expect(() => parse(file([['X', null, 'Y', 0, 0, 1, 'YY']]))).toThrow('rows[0][1] should be a text');
  });

  it('refuses a file without places', () => {
    expect(() => parse(file([]))).toThrow('rows is empty');
    expect(() => parse({ fields: FIELDS })).toThrow('rows is missing');
  });
});
