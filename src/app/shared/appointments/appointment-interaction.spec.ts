import { ElementRef, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ApiError, NETWORK_ERROR_CODE } from '../../core/api/api-error';
import {
  type AppointmentDetails,
  AppointmentsClient,
  type VenueAppointment,
} from '../../core/api/appointments.client';
import { LOADED_CARD } from '../profile-card/loaded-card';
import type { SentAction } from '../sent-action';
import {
  AppointmentInteraction,
  type AppointmentOrder,
  provideAppointmentInteraction,
} from './appointment-interaction';

const details = (
  appointmentId: string,
  overrides: Partial<AppointmentDetails> = {},
): AppointmentDetails => ({
  appointmentId,
  startTime: '2026-09-25T06:00:00Z',
  endTime: '2026-09-25T06:45:00Z',
  status: 'BOOKED',
  clientName: 'Maria Client',
  masterId: 'm2',
  masterName: 'Ion Popa',
  salonId: 's1',
  serviceNames: ['Стрижка'],
  totalPrice: 350,
  currency: 'MDL',
  isManual: false,
  timezone: 'Europe/Chisinau',
  clientId: 'c1',
  clientPhone: '+37360000001',
  salonName: 'Beauty Lab',
  venueStatus: 'active',
  services: [{ serviceId: 'svc1', name: 'Стрижка', durationMinutes: 45, price: 350 }],
  totalDurationMinutes: 45,
  notes: null,
  updatedAt: '2026-09-20T10:00:00.000Z',
  ...overrides,
});

/** The Запис as the business has changed it meanwhile, in everything a row says of it. */
const CHANGED: Partial<AppointmentDetails> = {
  startTime: '2026-09-26T08:00:00Z',
  endTime: '2026-09-26T09:00:00Z',
  clientName: 'Maria Rusu',
  masterId: 'm3',
  masterName: 'Ana Rusu',
  services: [{ serviceId: 'svc2', name: 'Фарбування', durationMinutes: 60, price: 500 }],
  totalPrice: 500,
  updatedAt: '2026-09-21T10:00:00.000Z',
};
const CHANGED_ROW = {
  startTime: '2026-09-26T08:00:00Z',
  endTime: '2026-09-26T09:00:00Z',
  clientName: 'Maria Rusu',
  masterId: 'm3',
  masterName: 'Ana Rusu',
  serviceNames: ['Фарбування'],
  totalPrice: 500,
};

/** An answer the test gives when it is time for it. */
const give = <T>(answer: Subject<T>, value: T): void => {
  answer.next(value);
  answer.complete();
};

describe('AppointmentInteraction', () => {
  let interaction: AppointmentInteraction;
  /** The reads of a Запис on its opening, and those of it anew, each answered by the test. */
  let openings: { appointmentId: string; answer: Subject<AppointmentDetails> }[];
  let readsAnew: { appointmentId: string; answer: Subject<AppointmentDetails> }[];
  let sent: jasmine.SpyObj<SentAction>;
  let action: Subject<AppointmentDetails>;
  /** Has the number of future Записи on the card read again. */
  let recount: jasmine.Spy;
  /** What came back to whoever sent the action. */
  let heard: string[];

  const act = (): void => {
    action = new Subject();
    interaction.act('a1', action, sent).subscribe({
      next: ({ status }) => heard.push(status),
      error: ({ code }: ApiError) => heard.push(code),
    });
  };
  const refuse = (code: string): void => action.error(new ApiError(code, code, 409));
  const row = (appointmentId: string) =>
    interaction.rows()?.find((shown) => shown.appointmentId === appointmentId);
  const worded = () => sent.refuse.calls.allArgs().flat();

  const begin = (order: AppointmentOrder): void => {
    openings = [];
    readsAnew = [];
    heard = [];
    recount = jasmine.createSpy('readAgain');
    sent = jasmine.createSpyObj<SentAction>('SentAction', ['context', 'run', 'tell', 'refuse']);
    const client = jasmine.createSpyObj<AppointmentsClient>('AppointmentsClient', [
      'details',
      'readAnew',
    ]);
    const readInto = (reads: typeof openings) => (appointmentId: string) => {
      const answer = new Subject<AppointmentDetails>();
      reads.push({ appointmentId, answer });
      return answer;
    };
    client.details.and.callFake(readInto(openings));
    client.readAnew.and.callFake(readInto(readsAnew));
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AppointmentsClient, useValue: client },
        { provide: ElementRef, useValue: new ElementRef(document.createElement('div')) },
        { provide: LOADED_CARD, useValue: { upcoming: { readAgain: recount } } },
        provideAppointmentInteraction(order),
      ],
    });
    interaction = TestBed.inject(AppointmentInteraction);
    interaction.show([details('a1'), details('a2')]);
    interaction.toggle('a1');
    give(openings[0].answer, details('a1'));
  };

  beforeEach(() => begin('soonestFirst'));

  it('corrects the row by the details it is opened with', () => {
    interaction.toggle('a2');
    give(openings[1].answer, details('a2', CHANGED));

    expect(row('a2')).toEqual(jasmine.objectContaining(CHANGED_ROW));
    expect(interaction.opened()?.details).toEqual(details('a2', CHANGED));
    expect(row('a1')).toEqual(details('a1'));
  });

  describe('in a list that spans venues', () => {
    const MOVED = { ...CHANGED, timezone: 'Asia/Tbilisi' };
    const venueRow = (overrides: Partial<VenueAppointment>): VenueAppointment => ({
      ...details('a1'),
      venueName: 'Ion Popa',
      timezone: 'Europe/Chisinau',
      ...overrides,
    });

    it('moves the row of a Незалежний майстер to the venue and the clock of the one who has it now', () => {
      interaction.show([venueRow({ salonId: null })]);
      interaction.toggle('a1');
      give(openings[1].answer, details('a1', { ...MOVED, salonId: null, salonName: null }));

      expect(row('a1')).toEqual(
        jasmine.objectContaining({
          ...CHANGED_ROW,
          venueName: 'Ana Rusu',
          timezone: 'Asia/Tbilisi',
        }),
      );
    });

    it('keeps the name a Салон was recorded under, also when nothing is left to name it', () => {
      interaction.show([venueRow({ venueName: 'Beauty Lab' })]);
      interaction.toggle('a1');
      give(openings[1].answer, details('a1', { ...MOVED, salonName: null, venueStatus: null }));

      expect(row('a1')).toEqual(
        jasmine.objectContaining({
          ...CHANGED_ROW,
          venueName: 'Beauty Lab',
          timezone: 'Asia/Tbilisi',
        }),
      );
    });
  });

  describe('tells what it takes in', () => {
    let told: AppointmentDetails[];

    beforeEach(() => {
      told = [];
      interaction.takenIn.subscribe((details) => told.push(details));
    });

    it('from an opening, an answered action and the read after a refusal, in that order', () => {
      interaction.toggle('a2');
      give(openings[1].answer, details('a2', CHANGED));
      act();
      give(action, details('a1', { status: 'NO_SHOW' }));
      act();
      refuse('EDIT_CONFLICT');
      give(readsAnew[0].answer, details('a1', CHANGED));

      expect(told).toEqual([
        details('a2', CHANGED),
        details('a1', { status: 'NO_SHOW' }),
        details('a1', CHANGED),
      ]);
    });

    it('and nothing of an answer that comes once another list is shown', () => {
      act();
      interaction.show([details('a1')]);
      give(action, details('a1', { status: 'NO_SHOW' }));

      expect(heard).toEqual(['NO_SHOW']);
      expect(told).toEqual([]);
    });
  });

  for (const code of [
    'EDIT_CONFLICT',
    'APPOINTMENT_ALREADY_CANCELLED',
    'APPOINTMENT_NOT_CANCELLABLE',
    'APPOINTMENT_STATUS_TRANSITION_NOT_ALLOWED',
    'APPOINTMENT_NOT_RESCHEDULABLE',
    'SALON_DELETED',
    'MASTER_DELETED',
    'NOT_FOUND',
  ]) {
    it(`reads the Запис once after ${code}, and gives the refusal back when it is shown`, () => {
      act();
      refuse(code);
      expect(readsAnew.map(({ appointmentId }) => appointmentId)).toEqual(['a1']);
      expect(heard).toEqual([]);

      give(readsAnew[0].answer, details('a1', CHANGED));

      expect(row('a1')).toEqual(jasmine.objectContaining(CHANGED_ROW));
      expect(interaction.opened()?.details).toEqual(details('a1', CHANGED));
      expect(heard).toEqual([code]);
      expect(readsAnew).toHaveSize(1);
    });
  }

  for (const code of [
    'SLOT_UNAVAILABLE',
    'OUTSIDE_WORKING_HOURS',
    'APPOINTMENT_IN_THE_PAST',
    'APPOINTMENT_UNCHANGED',
    'BAD_REQUEST',
    'FORBIDDEN',
    'INTERNAL_SERVER_ERROR',
    NETWORK_ERROR_CODE,
  ]) {
    it(`reads nothing after ${code}, which says nothing of the Запис`, () => {
      act();
      refuse(code);

      expect(heard).toEqual([code]);
      expect(readsAnew).toEqual([]);
      expect(worded()).toEqual([]);
    });
  }

  describe('words EDIT_CONFLICT once the Запис has been read', () => {
    beforeEach(() => {
      act();
      refuse('EDIT_CONFLICT');
      expect(worded()).toEqual([]);
    });

    it('as shown now', () => {
      give(readsAnew[0].answer, details('a1', CHANGED));

      expect(worded()).toEqual(['APPOINTMENT_CHANGED']);
    });

    it('as before when the read has failed, and leaves everything as it was', () => {
      readsAnew[0].answer.error(new ApiError(NETWORK_ERROR_CODE, 'Network error', 0));

      expect(worded()).toEqual(['EDIT_CONFLICT']);
      expect(heard).toEqual(['EDIT_CONFLICT']);
      expect(row('a1')).toEqual(details('a1'));
      expect(interaction.opened()?.details).toEqual(details('a1'));
    });

    it('as before when another list is shown by then, which the read does not touch', () => {
      interaction.show([details('a1')]);
      give(readsAnew[0].answer, details('a1', CHANGED));

      expect(worded()).toEqual(['EDIT_CONFLICT']);
      expect(row('a1')).toEqual(details('a1'));
      expect(interaction.opened()).toBeNull();
    });
  });

  describe('has the card count its future Записи again', () => {
    it('once an action has its answer, also when its list has gone by then', () => {
      act();
      expect(recount).not.toHaveBeenCalled();

      interaction.show(null);
      give(action, details('a1', { status: 'CANCELLED' }));

      expect(recount).toHaveBeenCalledTimes(1);
    });

    it('once after a refusal that says the Запис is no longer as shown', () => {
      act();
      refuse('EDIT_CONFLICT');
      give(readsAnew[0].answer, details('a1', CHANGED));

      expect(recount).toHaveBeenCalledTimes(1);
    });

    it('after nothing else: a refusal of another kind, a Запис opened or closed, another list', () => {
      act();
      refuse('SLOT_UNAVAILABLE');
      interaction.toggle('a2');
      give(openings[1].answer, details('a2'));
      interaction.toggle('a2');
      interaction.show([details('a1')]);

      expect(recount).not.toHaveBeenCalled();
    });
  });

  it('leaves the other refusals to the interceptor, which has worded them', () => {
    act();
    refuse('APPOINTMENT_ALREADY_CANCELLED');
    give(readsAnew[0].answer, details('a1', { status: 'CANCELLED' }));

    expect(row('a1')?.status).toBe('CANCELLED');
    expect(worded()).toEqual([]);
  });

  it('says of a Запис that is gone what its failed opening would', () => {
    act();
    refuse('NOT_FOUND');
    readsAnew[0].answer.error(new ApiError('NOT_FOUND', 'Not found', 404));

    expect(interaction.opened()).toEqual({
      appointmentId: 'a1',
      details: null,
      failure: 'notFound',
    });
    expect(heard).toEqual(['NOT_FOUND']);
  });

  for (const { ends, answer, opened } of [
    {
      ends: 'read',
      answer: (read: Subject<AppointmentDetails>) => give(read, details('a1', CHANGED)),
      opened: CHANGED_ROW,
    },
    {
      ends: 'gone',
      answer: (read: Subject<AppointmentDetails>) =>
        read.error(new ApiError('NOT_FOUND', 'Not found', 404)),
      opened: {},
    },
  ]) {
    it(`${ends} once another Запис is open, it changes only its own row`, () => {
      act();
      refuse('EDIT_CONFLICT');
      interaction.toggle('a2');
      give(openings[1].answer, details('a2'));

      answer(readsAnew[0].answer);

      expect(row('a1')).toEqual(jasmine.objectContaining({ ...details('a1'), ...opened }));
      expect(row('a2')).toEqual(details('a2'));
      expect(interaction.opened()?.details).toEqual(details('a2'));
    });
  }

  it('changes the row of a Запис folded since, and does not open it', () => {
    act();
    refuse('EDIT_CONFLICT');
    interaction.toggle('a1');
    give(readsAnew[0].answer, details('a1', CHANGED));

    expect(row('a1')).toEqual(jasmine.objectContaining(CHANGED_ROW));
    expect(interaction.opened()).toBeNull();
  });

  it('reads nothing for a list that has gone before the refusal, and words it all the same', () => {
    act();
    interaction.show([details('a1')]);
    refuse('EDIT_CONFLICT');

    expect(readsAnew).toEqual([]);
    expect(worded()).toEqual(['EDIT_CONFLICT']);
    expect(heard).toEqual(['EDIT_CONFLICT']);
  });

  describe('read again', () => {
    const OTHERS = [details('a0', { startTime: '2026-09-25T05:00:00Z' }), details('a2')];
    const shown = () => interaction.rows()?.map(({ appointmentId }) => appointmentId);

    it('keeps the Запис open as it is shown, among the rows as they are now, and reads it once more', () => {
      interaction.refresh([OTHERS[0], details('a1', { status: 'NO_SHOW' }), OTHERS[1]]);

      expect(shown()).toEqual(['a0', 'a1', 'a2']);
      expect(row('a1')?.status).toBe('NO_SHOW');
      expect(interaction.opened()?.details).toEqual(details('a1'));
      expect(openings).toHaveSize(1);
      expect(readsAnew.map(({ appointmentId }) => appointmentId)).toEqual(['a1']);

      give(readsAnew[0].answer, details('a1', CHANGED));

      expect(row('a1')).toEqual(jasmine.objectContaining(CHANGED_ROW));
      expect(interaction.opened()?.details).toEqual(details('a1', CHANGED));
    });

    it('leaves the open Запис as it is shown when that read has failed, and says nothing', () => {
      interaction.refresh([details('a1'), details('a2')]);
      readsAnew[0].answer.error(new ApiError('NOT_FOUND', 'Not found', 404));

      expect(interaction.opened()).toEqual({
        appointmentId: 'a1',
        details: details('a1'),
        failure: null,
      });
      expect(worded()).toEqual([]);
    });

    it('closes a Запис that is in it no more, and reads nothing', () => {
      interaction.refresh(OTHERS);

      expect(interaction.opened()).toBeNull();
      expect(readsAnew).toEqual([]);
    });

    it('waits for the first read of the details, and sends no other beside it', () => {
      interaction.toggle('a2');
      interaction.refresh([details('a2')]);
      expect(interaction.opened()).toEqual({ appointmentId: 'a2', details: null, failure: null });
      expect(readsAnew).toEqual([]);

      give(openings[1].answer, details('a2', CHANGED));

      expect(interaction.opened()?.details).toEqual(details('a2', CHANGED));
      expect(row('a2')).toEqual(jasmine.objectContaining(CHANGED_ROW));
    });

    it('leaves a Запис that could not be read as it stands, with its way to read it again', () => {
      interaction.toggle('a2');
      openings[1].answer.error(new ApiError(NETWORK_ERROR_CODE, 'Network error', 0));
      interaction.refresh([details('a2')]);

      expect(interaction.opened()).toEqual({
        appointmentId: 'a2',
        details: null,
        failure: 'failed',
      });
      expect(readsAnew).toEqual([]);
    });

    it('reads nothing while no Запис is open', () => {
      interaction.toggle('a1');
      interaction.refresh([details('a1')]);

      expect(readsAnew).toEqual([]);
    });

    it('takes in the answer of an action sent before, which drops the read sent meanwhile', () => {
      act();
      interaction.refresh([details('a1'), details('a2')]);
      give(action, details('a1', { status: 'CANCELLED' }));
      give(readsAnew[0].answer, details('a1'));

      expect(heard).toEqual(['CANCELLED']);
      expect(row('a1')?.status).toBe('CANCELLED');
      expect(interaction.opened()?.details?.status).toBe('CANCELLED');
    });

    for (const updatedAt of [details('a1').updatedAt, null]) {
      it(`leaves out a read that answers with the Запис as it was before the last action, updated ${updatedAt}`, () => {
        const cancelled = details('a1', { ...CHANGED, status: 'CANCELLED' });
        act();
        give(action, cancelled);
        interaction.refresh([cancelled, details('a2')]);
        give(readsAnew[0].answer, details('a1', { updatedAt }));

        expect(row('a1')?.status).toBe('CANCELLED');
        expect(interaction.opened()?.details).toEqual(cancelled);
      });
    }

    it('drops the read of the open Запис once another is opened, or it is read again itself', () => {
      interaction.refresh([details('a1'), details('a2')]);
      interaction.refresh([details('a1'), details('a2')]);
      give(readsAnew[0].answer, details('a1', { notes: 'the first read' }));
      expect(interaction.opened()?.details).toEqual(details('a1'));

      interaction.toggle('a2');
      give(readsAnew[1].answer, details('a1', CHANGED));

      expect(row('a1')).toEqual(details('a1'));
      expect(interaction.opened()).toEqual({ appointmentId: 'a2', details: null, failure: null });
    });

    it('does not say that a changed Запис is shown when it is in the list no more', () => {
      act();
      interaction.refresh(OTHERS);
      refuse('EDIT_CONFLICT');
      give(readsAnew[0].answer, details('a1', CHANGED));

      expect(worded()).toEqual(['EDIT_CONFLICT']);
      expect(shown()).toEqual(['a0', 'a2']);
      expect(interaction.opened()).toBeNull();
    });
  });

  /** A Запис by its day of September, so that the order of a list reads as the days in it. */
  const on = (day: number, overrides: Partial<AppointmentDetails> = {}): AppointmentDetails =>
    details(`from${day}`, { startTime: `2026-09-${day}T06:00:00Z`, ...overrides });
  const shownIds = () => interaction.rows()?.map(({ appointmentId }) => appointmentId);
  /** Takes in the answer of an action over the Запис that stood on `day`. */
  const answered = (day: number, overrides: Partial<AppointmentDetails>): void => {
    action = new Subject();
    interaction.act(`from${day}`, action, sent).subscribe();
    give(action, on(day, overrides));
  };
  const at = (day: number) => ({ startTime: `2026-09-${day}T06:00:00Z` });

  describe('puts a moved Запис where its new time belongs, soonest first', () => {
    beforeEach(() => interaction.show([on(21), on(23, { status: 'CANCELLED' }), on(25), on(27)]));

    for (const { to, order } of [
      { to: 26, order: ['from23', 'from25', 'from21', 'from27'] },
      { to: 25, order: ['from23', 'from25', 'from21', 'from27'] },
      { to: 30, order: ['from23', 'from25', 'from27', 'from21'] },
      { to: 22, order: ['from21', 'from23', 'from25', 'from27'] },
    ]) {
      it(`later: to the ${to}th`, () => {
        answered(21, at(to));

        expect(shownIds()).toEqual(order);
        expect(row('from21')?.startTime).toBe(at(to).startTime);
      });
    }

    it('earlier, and before the first one shown', () => {
      answered(27, at(24));
      expect(shownIds()).toEqual(['from21', 'from23', 'from27', 'from25']);

      answered(25, at(20));
      expect(shownIds()).toEqual(['from25', 'from21', 'from23', 'from27']);
    });

    it('keeps it open', () => {
      interaction.toggle('from21');
      give(openings[1].answer, on(21));
      answered(21, at(30));

      expect(interaction.opened()?.details).toEqual(on(21, at(30)));
    });

    it('also when another has moved it, closed by now or not', () => {
      interaction.toggle('from21');
      give(openings[1].answer, on(21, { ...at(26), status: 'COMPLETED' }));

      expect(shownIds()).toEqual(['from23', 'from25', 'from21', 'from27']);
    });

    for (const status of ['CANCELLED', 'COMPLETED', 'NO_SHOW'] as const) {
      it(`leaves one closed as ${status} where it is`, () => {
        answered(25, { status });

        expect(shownIds()).toEqual(['from21', 'from23', 'from25', 'from27']);
        expect(row('from25')?.status).toBe(status);
      });
    }
  });

  describe('puts a moved Запис where its new time belongs, newest first', () => {
    beforeEach(() => {
      TestBed.resetTestingModule();
      begin('newestFirst');
      // The cancelled one stands by the moment it was cancelled, the 19th, and the last likewise.
      interaction.show([
        on(29),
        on(27),
        on(25),
        on(28, { status: 'CANCELLED' }),
        on(18),
        on(17, { status: 'COMPLETED' }),
      ]);
    });

    for (const { day, to, order } of [
      { day: 29, to: 26, order: ['from27', 'from29', 'from25', 'from28', 'from18', 'from17'] },
      { day: 29, to: 25, order: ['from27', 'from25', 'from29', 'from28', 'from18', 'from17'] },
      { day: 29, to: 20, order: ['from27', 'from25', 'from29', 'from28', 'from18', 'from17'] },
      { day: 25, to: 30, order: ['from25', 'from29', 'from27', 'from28', 'from18', 'from17'] },
      { day: 18, to: 28, order: ['from29', 'from18', 'from27', 'from25', 'from28', 'from17'] },
    ]) {
      it(`from the ${day}th to the ${to}th`, () => {
        answered(day, at(to));

        expect(shownIds()).toEqual(order);
      });
    }

    it('leaves a closed one where it is, and goes by the open ones round it', () => {
      answered(27, { status: 'CANCELLED' });
      expect(shownIds()).toEqual(['from29', 'from27', 'from25', 'from28', 'from18', 'from17']);

      answered(29, at(24));
      expect(shownIds()).toEqual(['from27', 'from25', 'from29', 'from28', 'from18', 'from17']);
    });

    it('leaves one that another has moved and closed where it is: its start says nothing there', () => {
      interaction.toggle('from27');
      give(openings[1].answer, on(27, { ...at(30), status: 'CANCELLED' }));

      expect(shownIds()).toEqual(['from29', 'from27', 'from25', 'from28', 'from18', 'from17']);
      expect(row('from27')?.startTime).toBe(at(30).startTime);
    });

    it('shows once a Запис that an older page brings again', () => {
      interaction.show([on(29), on(27), on(25)]);
      answered(27, { status: 'CANCELLED' });
      interaction.append([on(23), on(27, { status: 'CANCELLED' }), on(21)]);

      expect(shownIds()).toEqual(['from29', 'from27', 'from25', 'from23', 'from21']);
    });

    it('puts a moved one below the rows of the older pages that start later, and never back up', () => {
      interaction.show([on(29), on(28), on(27), on(25)]);
      answered(29, at(20));
      answered(27, { status: 'CANCELLED' });
      answered(28, at(23));
      answered(25, { status: 'CANCELLED' });
      expect(shownIds()).toEqual(['from27', 'from25', 'from28', 'from29']);

      interaction.append([on(24), on(28, at(23)), on(22)]);
      expect(shownIds()).toEqual(['from27', 'from25', 'from24', 'from28', 'from22', 'from29']);

      interaction.append([on(29, at(20)), on(19), on(18, { status: 'COMPLETED' })]);
      expect(shownIds()).toEqual([
        'from27',
        'from25',
        'from24',
        'from28',
        'from22',
        'from29',
        'from19',
        'from18',
      ]);
    });
  });
});
