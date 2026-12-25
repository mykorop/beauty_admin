import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { AuditEntry, AuditFieldChange } from '../../core/api/audit.client';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../../i18n/i18n.service';
import { PLATFORM_TIME_ZONE } from '../platform-clock';
import { auditChangeLinesOf } from './audit-changes';

describe('auditChangeLinesOf', () => {
  let i18n: I18nService;

  type Entry = Pick<AuditEntry, 'action' | 'targetType' | 'serviceNames'>;
  const CLIENT_BLOCK: Entry = { action: 'client.block', targetType: 'client' };
  const SALON_UPDATE: Entry = { action: 'salon.profile.update', targetType: 'salon' };
  const ROSTER_UPDATE: Entry = { action: 'salon.master.update', targetType: 'master' };

  /** The lines as «label | before | after». */
  const read = (entry: Entry, changes: AuditFieldChange[], timeZone = PLATFORM_TIME_ZONE) =>
    auditChangeLinesOf(i18n, { ...entry, changes }, timeZone).map(
      ({ label, before, after }) => `${label} | ${before} | ${after}`,
    );
  /** One field that was not there, with its new value. */
  const added = (entry: Entry, field: string, after: unknown, timeZone?: string) =>
    read(entry, [{ field, before: null, after }], timeZone);

  beforeEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    i18n = TestBed.inject(I18nService);
  });
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  describe('moments', () => {
    it('dates a Блокування in the panel’s format and the zone it is given', () => {
      const at = '2026-12-23T22:20:32.515Z';

      expect(added(CLIENT_BLOCK, 'blockedAt', at)).toEqual([
        'Заблокований | — | 24 груд. 2026 р., 00:20',
      ]);
      expect(added(CLIENT_BLOCK, 'blockedAt', at, 'Europe/London')).toEqual([
        'Заблокований | — | 23 груд. 2026 р., 22:20',
      ]);
    });

    it('dates a moved Запис and a hidden відгук the same way', () => {
      expect(
        read({ action: 'appointment.reschedule', targetType: 'salon' }, [
          {
            field: 'appointments.a1.endTime',
            before: '2026-12-31T11:45:00.000Z',
            after: '2027-01-02T09:45:00.000Z',
          },
          {
            field: 'appointments.a1.startTime',
            before: '2026-12-31T11:00:00.000Z',
            after: '2027-01-02T09:00:00.000Z',
          },
        ]),
      ).toEqual([
        'Запис a1 · Кінець | 31 груд. 2026 р., 13:45 | 2 січ. 2027 р., 11:45',
        'Запис a1 · Початок | 31 груд. 2026 р., 13:00 | 2 січ. 2027 р., 11:00',
      ]);
      expect(
        read({ action: 'review.unhide', targetType: 'master' }, [
          { field: 'reviews.r1.hiddenAt', before: '2026-12-31T11:00:00.000Z', after: null },
        ]),
      ).toEqual(['Відгук r1 · Приховано о | 31 груд. 2026 р., 13:00 | —']);
    });

    it('leaves a value that is no moment as it was stored', () => {
      expect(added(CLIENT_BLOCK, 'blockedAt', 'yesterday')).toEqual([
        'Заблокований | — | yesterday',
      ]);
    });
  });

  it('reads an old name of spaces only as a missing one', () => {
    expect(read(SALON_UPDATE, [{ field: 'name', before: '   ', after: 'Beauty Lab' }])).toEqual([
      'Назва | — | Beauty Lab',
    ]);
  });

  describe('states and codes', () => {
    for (const [language, line] of [
      ['uk', 'Статус лінку | Активний | Співпрацю завершено'],
      ['ru', 'Статус линка | Активен | Сотрудничество завершено'],
      ['ro', 'Starea legăturii | Activ | Colaborare încheiată'],
    ]) {
      it(`words a removal from the Список майстрів in ${language}`, () => {
        i18n.setLanguage(language);

        expect(
          read({ action: 'salon.master.remove', targetType: 'master' }, [
            { field: 'status', before: 'ACTIVE', after: 'INACTIVE' },
          ]),
        ).toEqual([line]);
      });
    }

    it('shows a state of the link the panel does not know as it is', () => {
      expect(
        added({ action: 'salon.master.remove', targetType: 'master' }, 'status', 'FROZEN'),
      ).toEqual(['Статус лінку | — | FROZEN']);
    });

    for (const [language, line] of [
      ['uk', 'Точність координат | точна адреса | центр населеного пункту'],
      ['ru', 'Точность координат | точный адрес | центр населённого пункта'],
      ['ro', 'Precizia coordonatelor | adresa exactă | centrul localității'],
    ]) {
      it(`words how exact the coordinates are in ${language}`, () => {
        i18n.setLanguage(language);

        for (const entry of [
          SALON_UPDATE,
          { action: 'master.profile.update', targetType: 'master' } as const,
        ]) {
          expect(
            read(entry, [{ field: 'locationAccuracy', before: 'address', after: 'locality' }]),
          ).toEqual([line]);
        }
      });
    }

    it('words the unit of a price, and keeps one it does not know', () => {
      const entry: Entry = { action: 'salon.service.update', targetType: 'salon' };

      expect(
        read(entry, [
          { field: 'services.svc1.priceUnit', before: 'PER_SERVICE', after: 'PER_HOUR' },
        ]),
      ).toEqual(['Послуга · Одиниця ціни | за послугу | за годину']);
      expect(added(entry, 'services.svc1.priceUnit', 'PER_VISIT')).toEqual([
        'Послуга · Одиниця ціни | — | PER_VISIT',
      ]);
    });
  });

  describe('numbers', () => {
    it('gives the buffer, the booking horizon and the Комісія their units, in one piece', () => {
      expect(
        read(SALON_UPDATE, [
          { field: 'bookingForwardDays', before: 365, after: 0 },
          { field: 'bufferMinutes', before: null, after: 15 },
        ]),
      ).toEqual([
        'Горизонт бронювання | 365\u00a0дн. | 0\u00a0дн.',
        'Буфер між Записами | — | 15\u00a0хв',
      ]);
      expect(
        read(ROSTER_UPDATE, [{ field: 'commissionPercent', before: 100, after: 35.555 }]),
      ).toEqual(['Комісія | 100% | 35,555%']);
    });

    it('gives a changed price the currency of its own side, else the one a new послуга has', () => {
      const entry: Entry = { action: 'master.service.update', targetType: 'master' };

      expect(read(entry, [{ field: 'services.svc1.price', before: 200, after: 220 }])).toEqual([
        'Послуга · Ціна | 200\u00a0MDL | 220\u00a0MDL',
      ]);
      expect(
        read(entry, [
          { field: 'services.svc1.currency', before: 'EUR', after: 'MDL' },
          { field: 'services.svc1.price', before: 20, after: 400 },
          { field: 'services.svc2.price', before: 100, after: null },
        ]),
      ).toEqual([
        'Послуга · Валюта | EUR | MDL',
        'Послуга · Ціна | 20\u00a0EUR | 400\u00a0MDL',
        'Послуга · Ціна | 100\u00a0MDL | —',
      ]);
    });
  });

  describe('a proposed Комісія', () => {
    const proposal = (overrides: Record<string, unknown> = {}) => ({
      percent: 35.5,
      proposalId: 'p1',
      proposedAt: '2026-12-23T22:56:11.620Z',
      proposedBy: 'salon',
      viaAdmin: true,
      ...overrides,
    });
    const id = { field: 'commissionProposal.proposalId', before: 'p1', after: 'p2' };
    const at = {
      field: 'commissionProposal.proposedAt',
      before: '2026-12-23T22:56:11.620Z',
      after: '2026-12-23T22:57:46.700Z',
    };
    const AT_LINE = 'Запропоновано | 24 груд. 2026 р., 00:56 | 24 груд. 2026 р., 00:57';

    it('reads a first one, and one withdrawn, as its figure and who proposed it', () => {
      expect(added(ROSTER_UPDATE, 'commissionProposal', proposal())).toEqual([
        'Запропонована Комісія | — | 35,5% (Адміністрація)',
      ]);
      expect(
        read(ROSTER_UPDATE, [
          { field: 'commissionProposal', before: proposal({ percent: 40 }), after: null },
        ]),
      ).toEqual(['Запропонована Комісія | 40% (Адміністрація) | —']);
    });

    it('tells the Салон’s own and the Майстер’s from the platform’s', () => {
      expect(added(ROSTER_UPDATE, 'commissionProposal', proposal({ viaAdmin: undefined }))).toEqual(
        ['Запропонована Комісія | — | 35,5% (Салон)'],
      );
      expect(
        added(
          ROSTER_UPDATE,
          'commissionProposal',
          proposal({ proposedBy: 'master', viaAdmin: undefined }),
        ),
      ).toEqual(['Запропонована Комісія | — | 35,5% (Майстер)']);
    });

    it('reads another figure without the id of the proposal', () => {
      expect(
        read(ROSTER_UPDATE, [
          { field: 'commissionProposal.percent', before: 35.5, after: 40 },
          id,
          at,
        ]),
      ).toEqual(['Запропонована Комісія | 35,5% | 40%', AT_LINE]);
    });

    it('still says when the same figure was proposed again', () => {
      expect(read(ROSTER_UPDATE, [id, at])).toEqual([AT_LINE]);
    });

    it('says in one line who proposes instead of whom', () => {
      const viaAdmin = { field: 'commissionProposal.viaAdmin', before: null, after: true };

      expect(
        read(ROSTER_UPDATE, [
          id,
          at,
          { field: 'commissionProposal.proposedBy', before: 'master', after: 'salon' },
          viaAdmin,
          { field: 'specialization', before: 'barber', after: 'cosmetologist' },
        ]),
      ).toEqual([
        AT_LINE,
        'Хто пропонує | Майстер | Адміністрація',
        'Спеціалізація | Барбер | Косметолог',
      ]);
      // The platform's instead of the Салон's own: both stand as the Салон's, so only the mark moved.
      expect(read(ROSTER_UPDATE, [id, at, viaAdmin])).toEqual([
        AT_LINE,
        'Хто пропонує | Салон | Адміністрація',
      ]);
    });

    for (const [language, lines] of [
      [
        'ru',
        [
          'Предложенная Комиссия | — | 35,5\u00a0% (Администрация)',
          'Кто предлагает | Мастер | Администрация',
        ],
      ],
      [
        'ro',
        [
          'Comision propus | — | 35,5\u00a0% (Administrația)',
          'Cine propune | Maestru | Administrația',
        ],
      ],
    ] as const) {
      it(`speaks ${language}`, () => {
        i18n.setLanguage(language);

        expect(
          read(ROSTER_UPDATE, [
            { field: 'commissionProposal', before: null, after: proposal() },
            { field: 'commissionProposal.proposedBy', before: 'master', after: 'salon' },
            { field: 'commissionProposal.viaAdmin', before: null, after: true },
          ]),
        ).toEqual([...lines]);
      });
    }
  });

  describe('which послуга was changed', () => {
    const PRICE: AuditFieldChange = { field: 'services.svc1.price', before: 200, after: 220 };
    const SWITCH: AuditFieldChange = {
      field: 'services.svc2.isActive',
      before: true,
      after: false,
    };
    const UPDATE: Entry = { action: 'salon.service.update', targetType: 'salon' };

    for (const [language, line] of [
      ['uk', 'Послуга «Beard trim» · Ціна'],
      ['ru', 'Услуга «Beard trim» · Цена'],
      ['ro', 'Serviciul „Beard trim” · Preț'],
    ]) {
      it(`is said by its name in ${language}`, () => {
        i18n.setLanguage(language);

        expect(read({ ...UPDATE, serviceNames: { svc1: 'Beard trim' } }, [PRICE])).toEqual([
          `${line} | 200\u00a0MDL | 220\u00a0MDL`,
        ]);
      });
    }

    it('is said on each line of an entry that changed several', () => {
      const serviceNames = { svc1: ' Beard trim ', svc2: 'Haircut' };

      expect(read({ ...UPDATE, serviceNames }, [PRICE, SWITCH])).toEqual([
        'Послуга «Beard trim» · Ціна | 200\u00a0MDL | 220\u00a0MDL',
        'Послуга «Haircut» · Активність | так | ні',
      ]);
    });

    it('is said of a whole one too, a removed Копія майстра', () => {
      const before = { name: 'Beard', durationMinutes: 20, price: 250, currency: 'MDL' };

      expect(
        read(
          {
            action: 'salon.master.service.remove',
            targetType: 'master',
            serviceNames: { svc1: 'Beard trim' },
          },
          [{ field: 'services.svc1', before, after: null }],
        ),
      ).toEqual(['Послуга «Beard trim» | Beard · 20\u00a0хв · 250\u00a0MDL | —']);
    });

    it('is told by its id where nothing names it', () => {
      const answers: Record<string, string>[] = [{}, { svc2: 'Haircut' }, { svc1: '  ' }];
      for (const serviceNames of answers) {
        expect(read({ ...UPDATE, serviceNames }, [PRICE]))
          .withContext(JSON.stringify(serviceNames))
          .toEqual(['Послуга svc1 · Ціна | 200\u00a0MDL | 220\u00a0MDL']);
      }
    });

    it('is not told where the answer has no names at all, as an older backend’s', () => {
      expect(read(UPDATE, [PRICE])).toEqual(['Послуга · Ціна | 200\u00a0MDL | 220\u00a0MDL']);
    });
  });

  describe('a whole послуга', () => {
    const service = (overrides: Record<string, unknown> = {}) => ({
      name: 'Beard trim',
      description: '',
      category: 'beard_and_mustache',
      durationMinutes: 20,
      price: 250,
      currency: 'MDL',
      priceUnit: '',
      isActive: true,
      ...overrides,
    });
    const ADD: Entry = { action: 'salon.service.create', targetType: 'salon' };

    it('stays one line while it is on and has no description', () => {
      expect(added(ADD, 'services.svc1', service())).toEqual([
        'Послуга | — | Beard trim · Барберинг · 20\u00a0хв · 250\u00a0MDL',
      ]);
    });

    it('says that it was off and priced by the hour, its description under the rest', () => {
      expect(
        added(
          ADD,
          'services.svc1',
          service({ isActive: false, priceUnit: 'PER_HOUR', description: 'Hot towel\nand oil' }),
        ),
      ).toEqual([
        'Послуга | — | Beard trim · Барберинг · 20\u00a0хв · 250\u00a0MDL /\u00a0год · Деактивована\nHot towel\nand oil',
      ]);
    });

    it('says the same of a removed Копія, which has no category of its own', () => {
      expect(
        read({ action: 'salon.master.service.remove', targetType: 'master' }, [
          {
            field: 'services.svc1',
            before: service({
              category: undefined,
              description: undefined,
              isActive: false,
              priceUnit: 'PER_HOUR',
            }),
            after: null,
          },
        ]),
      ).toEqual(['Послуга | Beard trim · 20\u00a0хв · 250\u00a0MDL /\u00a0год · Деактивована | —']);
    });
  });

  it('names the skipped days of a Відсутність after its hours', () => {
    const field = 'timeOff.0b0e7c4e-1111-4222-8333-444455556666';
    const timeOff = {
      type: 'CUSTOM_HOURS',
      fromDate: '2027-01-18',
      toDate: '2027-01-24',
      slots: [{ start: '11:00', end: '13:00' }],
      reason: 'QA тиждень',
    };
    const text = (skipped: string) =>
      `Особливі години · 18 січ. 2027 р. – 24 січ. 2027 р. · 11:00 – 13:00${skipped} · QA тиждень`;
    const FILED: Entry = { action: 'master.time-off.create', targetType: 'master' };
    const REMOVED: Entry = { action: 'master.time-off.remove', targetType: 'master' };

    expect(added(FILED, field, { ...timeOff, skippedDates: ['2027-01-23'] })).toEqual([
      `Відсутність | — | ${text(' · крім: 23 січ. 2027 р.')}`,
    ]);
    expect(
      read(REMOVED, [
        {
          field,
          before: { ...timeOff, skippedDates: ['2027-01-20', '2027-01-23'] },
          after: null,
        },
      ]),
    ).toEqual([`Відсутність | ${text(' · крім: 20 січ. 2027 р., 23 січ. 2027 р.')} | —`]);
    expect(added(FILED, field, timeOff)).toEqual([`Відсутність | — | ${text('')}`]);
    // One a newer Відсутність took a day from: whole on both sides, told apart by that day.
    expect(
      read(FILED, [
        { field, before: timeOff, after: { ...timeOff, skippedDates: ['2027-01-23'] } },
      ]),
    ).toEqual([`Відсутність | ${text('')} | ${text(' · крім: 23 січ. 2027 р.')}`]);
  });

  it('names beside a new Відсутність each one it replaced: what it was, and what is left of it', () => {
    const dayOff = { type: 'DAY_OFF', fromDate: '2027-01-15', toDate: '2027-01-16', slots: [] };
    const vacation = { type: 'DAY_OFF', fromDate: '2027-01-10', toDate: '2027-01-15', slots: [] };
    const hours = {
      type: 'CUSTOM_HOURS',
      fromDate: '2027-01-16',
      toDate: '2027-01-16',
      slots: [{ start: '06:00', end: '09:00' }],
      reason: 'Training',
    };

    expect(
      read({ action: 'salon.master.time-off.create', targetType: 'master' }, [
        {
          field: 'timeOff.a',
          before: vacation,
          after: { ...vacation, skippedDates: ['2027-01-15'] },
        },
        { field: 'timeOff.b', before: null, after: dayOff },
        { field: 'timeOff.c', before: hours, after: null },
      ]),
    ).toEqual([
      'Відсутність | Відпустка · 10 січ. 2027 р. – 15 січ. 2027 р. | Відпустка · 10 січ. 2027 р. – 15 січ. 2027 р. · крім: 15 січ. 2027 р.',
      'Відсутність | — | Відпустка · 15 січ. 2027 р. – 16 січ. 2027 р.',
      'Відсутність | Особливі години · 16 січ. 2027 р. · 06:00 – 09:00 · Training | —',
    ]);
  });

  it('names a Заблокований проміжок of several days by its own name, not as a Відпустка', () => {
    const blocked = {
      type: 'BLOCKED',
      fromDate: '2027-01-18',
      toDate: '2027-01-19',
      slots: [],
      reason: 'Training',
    };

    expect(
      read({ action: 'master.time-off.remove', targetType: 'master' }, [
        { field: 'timeOff.0b0e7c4e-1111-4222-8333-444455556666', before: blocked, after: null },
      ]),
    ).toEqual([
      'Відсутність | Заблокований проміжок · 18 січ. 2027 р. – 19 січ. 2027 р. · Training | —',
    ]);
  });

  it('names a deleted certificate by its title and the address its file had', () => {
    const field = 'media.certificate';
    const entry: Entry = { action: 'salon.certificate.remove', targetType: 'salon' };
    const removed = (title: string, fileUrl: string) =>
      read(entry, [{ field, before: { certificateId: 'c1', title, fileUrl }, after: null }]);

    expect(removed('Colour basics', 'https://files.test/c1.pdf')).toEqual([
      'Вміст профілю · Сертифікат | Colour basics\nhttps://files.test/c1.pdf | —',
    ]);
    expect(removed('Colour basics', '')).toEqual([
      'Вміст профілю · Сертифікат | Colour basics | —',
    ]);
    // Neither a title nor a scan: the id is all that is left of it.
    expect(removed('', '')).toEqual(['Вміст профілю · Сертифікат | c1 | —']);
  });

  describe('a day of a week', () => {
    const change: AuditFieldChange = {
      field: 'hours.4.slots',
      before: [],
      after: [{ start: '09:00', end: '18:00' }],
    };

    it('is of the Години роботи only when a Салон’s were changed', () => {
      expect(read({ action: 'salon.hours.update', targetType: 'salon' }, [change])).toEqual([
        'Години роботи · четвер · вікна | — | 09:00 – 18:00',
      ]);
    });

    for (const action of [
      'salon.master.hours.update',
      'salon.master.schedule-pattern.update',
      'master.hours.update',
      'master.schedule-pattern.update',
    ]) {
      it(`is of the Тижневі години after ${action}`, () => {
        expect(read({ action, targetType: 'master' }, [change])).toEqual([
          'Тижневі години · четвер · вікна | — | 09:00 – 18:00',
        ]);
      });
    }
  });
});
