import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ApiError, NETWORK_ERROR_CODE } from '../../core/api/api-error';
import { AppointmentsClient } from '../../core/api/appointments.client';
import type { CardScope } from '../profile-card/card-scope';
import { type UpcomingCount, upcomingCount, upcomingInDialog } from './upcoming-count';

describe('upcomingCount', () => {
  let upcoming: UpcomingCount;
  /** The reads sent, each answered by the test. */
  let reads: Subject<{ count: number }>[];

  const answer = (read: number, count: number) => {
    reads[read].next({ count });
    reads[read].complete();
  };
  const fail = (read: number) =>
    reads[read].error(new ApiError(NETWORK_ERROR_CODE, 'Network error', 0));
  const state = ({ known, last, failed, reading } = upcoming) => ({
    known: known(),
    last: last(),
    failed: failed(),
    reading: reading(),
  });

  beforeEach(() => {
    reads = [];
    const client = jasmine.createSpyObj<AppointmentsClient>('AppointmentsClient', [
      'upcomingCount',
    ]);
    client.upcomingCount.and.callFake(() => {
      const read = new Subject<{ count: number }>();
      reads.push(read);
      return read;
    });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AppointmentsClient, useValue: client },
      ],
    });
    const scope = signal({ base: '/admin/salons/s1' } as unknown as CardScope);
    upcoming = TestBed.runInInjectionContext(() => upcomingCount(scope));
  });

  it('asks for nothing until it is read', () => {
    expect(reads).toHaveSize(0);
    expect(state()).toEqual({ known: null, last: null, failed: false, reading: false });
  });

  it('knows the number once it has come, also when it is 0', () => {
    upcoming.read();
    expect(state()).toEqual({ known: null, last: null, failed: false, reading: true });

    answer(0, 0);
    expect(state()).toEqual({ known: 0, last: 0, failed: false, reading: false });
  });

  it('does not know the number while it is read again, and keeps the last one apart', () => {
    upcoming.read();
    answer(0, 2);

    upcoming.read();
    expect(state()).toEqual({ known: null, last: 2, failed: false, reading: true });

    answer(1, 3);
    expect(state()).toEqual({ known: 3, last: 3, failed: false, reading: false });
  });

  it('forgets the last number when it could not be read, and can be asked again', () => {
    upcoming.read();
    answer(0, 2);
    upcoming.read();
    fail(1);
    expect(state()).toEqual({ known: null, last: null, failed: true, reading: false });

    upcoming.read();
    expect(state()).toEqual({ known: null, last: null, failed: true, reading: true });

    answer(2, 3);
    expect(state()).toEqual({ known: 3, last: 3, failed: false, reading: false });
  });

  it('takes the later of two reads, whichever answers first', () => {
    upcoming.read();
    upcoming.read();

    answer(0, 2);
    expect(state()).toEqual({ known: null, last: null, failed: false, reading: true });

    answer(1, 3);
    expect(state()).toEqual({ known: 3, last: 3, failed: false, reading: false });
  });

  it('is not read again where nobody has asked for it', () => {
    upcoming.readAgain();

    expect(reads).toHaveSize(0);
  });

  const readBefore: [string, () => void][] = [
    ['has come', () => answer(0, 3)],
    ['is on its way', () => undefined],
    ['could not be read', () => fail(0)],
  ];
  for (const [what, end] of readBefore) {
    it(`is read again once it ${what}`, () => {
      upcoming.read();
      end();

      upcoming.readAgain();
      expect(reads).toHaveSize(2);

      answer(1, 2);
      expect(state()).toEqual({ known: 2, last: 2, failed: false, reading: false });
    });
  }

  it('takes what a масове скасування has left over a read sent before it', () => {
    upcoming.read();
    upcoming.bulkCancelled(30);
    expect(state()).toEqual({ known: 30, last: 30, failed: false, reading: false });

    answer(0, 230);
    expect(state()).toEqual({ known: 30, last: 30, failed: false, reading: false });
  });

  it('is read again after a масове скасування whose answer was lost', () => {
    upcoming.read();
    answer(0, 5);

    upcoming.bulkCancelled(null);
    expect(state()).toEqual({ known: null, last: 5, failed: false, reading: true });

    answer(1, 1);
    expect(state()).toEqual({ known: 1, last: 1, failed: false, reading: false });
  });

  it('tells every масове скасування to whoever lists the Записи, and nothing else', () => {
    const told = upcoming.bulkCancels();
    upcoming.read();
    answer(0, 5);
    upcoming.readAgain();
    answer(1, 5);
    expect(upcoming.bulkCancels()).toBe(told);

    upcoming.bulkCancelled(1);
    expect(upcoming.bulkCancels()).toBe(told + 1);

    upcoming.bulkCancelled(null);
    expect(upcoming.bulkCancels()).toBe(told + 2);
  });

  describe('in a dialog', () => {
    const open = signal(false);
    let stated: UpcomingCount;

    beforeEach(() => {
      open.set(false);
      stated = upcomingInDialog(upcoming, open);
      // Drawn from the start, as the text of a closed dialog is.
      state(stated);
      stated.read();
      open.set(true);
    });

    it('is the number itself while the dialog is open', () => {
      expect(state(stated)).toEqual({ known: null, last: null, failed: false, reading: true });

      answer(0, 3);
      expect(state(stated)).toEqual({ known: 3, last: 3, failed: false, reading: false });

      upcoming.bulkCancelled(1);
      expect(state(stated)).toEqual({ known: 1, last: 1, failed: false, reading: false });
    });

    it('stays as it was stated once the dialog closes, whatever becomes of the number', () => {
      answer(0, 3);
      const confirmed = state(stated);

      upcoming.bulkCancelled(1);
      open.set(false);
      expect(state(stated)).toEqual(confirmed);

      upcoming.read();
      expect(state(stated)).toEqual(confirmed);
      answer(1, 5);
      expect(state(stated)).toEqual(confirmed);
      expect(upcoming.known()).toBe(5);
    });

    it('stays unknown once the dialog closes, for the reason it was unknown', () => {
      fail(0);
      const confirmed = state(stated);
      expect(confirmed).toEqual({ known: null, last: null, failed: true, reading: false });

      open.set(false);
      upcoming.read();
      expect(state(stated)).toEqual(confirmed);
    });

    it('is the number itself again at the next opening', () => {
      answer(0, 3);
      state(stated);
      open.set(false);
      state(stated);

      stated.read();
      open.set(true);
      expect(state(stated)).toEqual({ known: null, last: 3, failed: false, reading: true });
      answer(1, 5);
      expect(state(stated)).toEqual({ known: 5, last: 5, failed: false, reading: false });
    });
  });
});
