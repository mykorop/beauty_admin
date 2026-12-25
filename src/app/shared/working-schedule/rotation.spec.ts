import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../../i18n/i18n.service';
import { buildRotation, toRotationForm } from './rotation';
import { formatCalendarDate } from './time-off';

describe('Ротація form', () => {
  it('opens a master without a Ротація on «2 через 2» counted from today', () => {
    expect(toRotationForm(null, '2026-10-01')).toEqual({
      anchorDate: '2026-10-01',
      cycleLength: 4,
      working: [true, true, false, false],
    });
  });

  it('opens a stored Ротація as it is', () => {
    const stored = { anchorDate: '2026-09-15', cycleLength: 3, workingOffsets: [0, 2] };

    expect(toRotationForm(stored, '2026-10-01')).toEqual({
      anchorDate: '2026-09-15',
      cycleLength: 3,
      working: [true, false, true],
    });
  });

  it('builds the working days of the cycle, ignoring marks beyond its length', () => {
    expect(
      buildRotation({
        anchorDate: '2026-10-01',
        cycleLength: 3,
        working: [true, false, true, true],
      }),
    ).toEqual({ anchorDate: '2026-10-01', cycleLength: 3, workingOffsets: [0, 2] });
  });

  it('round-trips a stored Ротація', () => {
    const stored = { anchorDate: '2026-09-15', cycleLength: 5, workingOffsets: [0, 1, 2] };

    expect(buildRotation(toRotationForm(stored, '2026-10-01'))).toEqual(stored);
  });

  // The domain's own rules: a cycle of 2–14 days with a day worked and a day off.
  const valid = { anchorDate: '2026-10-01', cycleLength: 4, working: [true, true, false, false] };
  [
    ['no date', { ...valid, anchorDate: '' }],
    ['a cycle of one day', { ...valid, cycleLength: 1 }],
    ['a cycle over a fortnight', { ...valid, cycleLength: 15 }],
    ['a fractional cycle', { ...valid, cycleLength: 2.5 }],
    ['a length that is no number yet', { ...valid, cycleLength: null }],
    ['no working day', { ...valid, working: [false, false, false, false] }],
    ['every day worked', { ...valid, working: [true, true, true, true] }],
  ].forEach(([label, value]) => {
    it(`builds nothing from ${label as string}`, () => {
      expect(buildRotation(value as typeof valid)).toBeNull();
    });
  });
});

describe('Ротація sentence', () => {
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  // The date brings its own full stop in uk and ru («р.», «г.»), and none in ro.
  (
    [
      ['uk', 'Цикл 4 дн., робочі дні циклу: 1, 2. Відлік від 27 груд. 2026 р.'],
      ['ru', 'Цикл 4 дн., рабочие дни цикла: 1, 2. Отсчёт от 27 дек. 2026 г.'],
      ['ro', 'Ciclu de 4 zile, zile lucrătoare ale ciclului: 1, 2. Numărat de la 27 dec. 2026.'],
    ] as const
  ).forEach(([language, sentence]) => {
    it(`ends with one full stop in ${language}`, () => {
      TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
      const i18n = TestBed.inject(I18nService);
      i18n.setLanguage(language);

      const worded = i18n.t('rotation.summary', {
        length: 4,
        days: '1, 2',
        date: formatCalendarDate('2026-12-27', i18n.locale()),
      });

      // `Intl` may join the year and its «р.» with a no-break space.
      expect(worded.replace(/\s/g, ' ')).toBe(sentence);
    });
  });
});
