import { matchesSearch } from './text-search';

/** Those of `values` the query finds, in their order. */
const found = (query: string, values: readonly string[]): string[] =>
  values.filter((value) => matchesSearch(value, query));

describe('a search over names', () => {
  const NAMES = [
    'Дарина Орлеанська',
    'Роман Пʼятко',
    'Олена Ștefănescu-Ковальчук',
    'QA Frumusețe Ștefănel',
    'Андрій Їжак',
    'Андрии Іжак',
    'Артём Ёлкин',
    'Ana Rusu',
    'Andrei Rusu',
    'Chișinău',
  ];

  for (const [query, names] of [
    ['  ОРЛЕАНСЬКА ', ['Дарина Орлеанська']],
    // The apostrophe of the keyboard, of the panel's own texts and of a careful writer.
    ["П'ятко", ['Роман Пʼятко']],
    ['П’ятко', ['Роман Пʼятко']],
    ['Пʼятко', ['Роман Пʼятко']],
    ['Орлеанська Дарина', ['Дарина Орлеанська']],
    ['Дарина  Орлеанська', ['Дарина Орлеанська']],
    ['Ковальчук Олена', ['Олена Ștefănescu-Ковальчук']],
    ['an ru', ['Ana Rusu', 'Andrei Rusu']],
    ['Stefanescu', ['Олена Ștefănescu-Ковальчук']],
    ['frumusete stefanel', ['QA Frumusețe Ștefănel']],
    // The old letter with a cedilla, and the same name in decomposed Unicode.
    ['\u015ete', ['Олена Ștefănescu-Ковальчук', 'QA Frumusețe Ștefănel']],
    ['Ștefănel'.normalize('NFD'), ['QA Frumusețe Ștefănel']],
    ['chisinau', ['Chișinău']],
    ['Артем', ['Артём Ёлкин']],
    ['елкин', ['Артём Ёлкин']],
    // й and ї are letters of their own, not и and і with a mark over them.
    ['Андрий', []],
    ['Андрій', ['Андрій Їжак']],
    ['Іжак', ['Андрии Іжак']],
    ['Їжак'.normalize('NFD'), ['Андрій Їжак']],
  ] as const) {
    it(`finds by «${query}»: ${names.join(', ') || 'nobody'}`, () => {
      expect(found(query, NAMES)).toEqual([...names]);
    });
  }

  it('finds everything by nothing typed', () => {
    expect(found('  ', NAMES)).toEqual(NAMES);
  });

  it('asks every word for a word of its own', () => {
    expect(found('ana ana', ['Ana Rusu', 'Ana Anastasia'])).toEqual(['Ana Anastasia']);
    expect(found('a an', ['Ana Rusu', 'Ana Albu', 'Albu Ana'])).toEqual(['Ana Albu', 'Albu Ana']);
    expect(found('Rusu Petru', NAMES)).toEqual([]);
  });

  it('finds a letter that has no mark to drop by its plain one, as the selects always did', () => {
    expect(found('strom', ['Strøm'])).toEqual(['Strøm']);
    expect(found('kirim', ['Kırım'])).toEqual(['Kırım']);
    expect(found('lodz', ['Łódź'])).toEqual(['Łódź']);
    expect(found('duric', ['Đurić', 'Ðurić'])).toEqual(['Đurić', 'Ðurić']);
  });
});

describe('a search over phones', () => {
  const PHONES = ['+37360024008', '+37360024019', '+37379000600', '+380671234567', '+40721234567'];

  for (const [query, phones] of [
    ['+37360024008', ['+37360024008']],
    ['37360024008', ['+37360024008']],
    ['60024008', ['+37360024008']],
    ['+373 600 24 008', ['+37360024008']],
    ['(373) 60-024', ['+37360024008', '+37360024019']],
    // The way a number is dialled at home, in Moldova, Ukraine and Romania.
    ['060024008', ['+37360024008']],
    ['0600 24 008', ['+37360024008']],
    ['0 60 02 40 19', ['+37360024019']],
    ['(0600) 24-008', ['+37360024008']],
    ['0671234567', ['+380671234567']],
    ['0721 234 567', ['+40721234567']],
    // And from abroad.
    ['0037360024008', ['+37360024008']],
    ['00 40 721 234 567', ['+40721234567']],
    // The zero of the number at home, left after the country's code.
    ['+373 060024008', ['+37360024008']],
    ['+373 (0)600-24-008', ['+37360024008']],
    ['00373 0600 24 008', ['+37360024008']],
    ['+380 067 123 45 67', ['+380671234567']],
    ['+40 0721 234 567', ['+40721234567']],
    // Here the zero in brackets is the last digit of the country's code.
    ['+38 (0)67 123 45 67', ['+380671234567']],
    ['+4 (0)721 234 567', ['+40721234567']],
    // Other signs between the digits: dots, slashes, a long dash, a space that does not break.
    ['+373.600.24.008', ['+37360024008']],
    ['0600/24/008', ['+37360024008']],
    ['600–24–008', ['+37360024008']],
    ['600\u00a024\u00a0008', ['+37360024008']],
    // A number still being typed. The last one has the same digits elsewhere, and is found as ever.
    ['0600', ['+37360024008', '+37360024019', '+37379000600']],
    ['06', ['+37360024008', '+37360024019', '+37379000600', '+380671234567']],
    // The zero is read only at the start of a number: these digits stand inside one.
    ['0024008', ['+37360024008']],
    ['01234567', []],
    // The last digits of a number, not a country's code: «0037…» and «400…» would list a country.
    ['0037', []],
    ['4007', []],
    ['+', PHONES],
    ['0', PHONES],
    ['Ana 060024008', []],
  ] as const) {
    it(`finds by «${query}»: ${phones.join(', ') || 'none'}`, () => {
      expect(found(query, PHONES)).toEqual([...phones]);
    });
  }

  it('leaves out a zero in brackets in a number of any country', () => {
    expect(found('+44 (0)20 7946 0958', ['+442079460958'])).toEqual(['+442079460958']);
    expect(found('0044 (0)20 7946 0958', ['+442079460958'])).toEqual(['+442079460958']);
  });

  it('finds a number stored with spaces or with its zero', () => {
    expect(found('060024008', ['+373 600 24 008', '+373 (0) 600 24 008', '060024008'])).toEqual([
      '+373 600 24 008',
      '+373 (0) 600 24 008',
      '060024008',
    ]);
  });

  it('reads as a phone only what is one: digits are not gathered over a name or an email', () => {
    const OTHERS = ['Студія 60 на 24/008', '24/7', 'Salon 24 60', 'ana600@24-008.md'];

    expect(found('60024008', OTHERS)).toEqual([]);
    expect(found('247', OTHERS)).toEqual([]);
    expect(found('60 24', OTHERS)).toEqual([]);
    expect(found('24', OTHERS)).toEqual(OTHERS);
    expect(found('24/7', OTHERS)).toEqual(['24/7']);
  });
});
