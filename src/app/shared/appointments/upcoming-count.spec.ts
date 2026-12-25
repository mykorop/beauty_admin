import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ApiError, NETWORK_ERROR_CODE } from '../../core/api/api-error';
import { AppointmentsClient } from '../../core/api/appointments.client';
import type { CardScope } from '../profile-card/card-scope';
import { type UpcomingCount, upcomingCount } from './upcoming-count';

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
  const state = () => ({
    known: upcoming.known(),
    last: upcoming.last(),
    failed: upcoming.failed(),
    reading: upcoming.reading(),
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

  it('takes the number an action has left over a read sent before it', () => {
    upcoming.read();
    upcoming.set(30);
    expect(state()).toEqual({ known: 30, last: 30, failed: false, reading: false });

    answer(0, 230);
    expect(state()).toEqual({ known: 30, last: 30, failed: false, reading: false });
  });
});
