import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { ApiError, NETWORK_ERROR_CODE } from '../../core/api/api-error';
import {
  type AppointmentDetails,
  AppointmentsClient,
  type VenueAppointment,
} from '../../core/api/appointments.client';
import type { SentAction } from '../sent-action';
import { AppointmentInteraction } from './appointment-interaction';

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
  /** The reads of a Запис on its opening, and those after a refusal, each answered by the test. */
  let openings: { appointmentId: string; answer: Subject<AppointmentDetails> }[];
  let readsAnew: { appointmentId: string; answer: Subject<AppointmentDetails> }[];
  let sent: jasmine.SpyObj<SentAction>;
  let action: Subject<AppointmentDetails>;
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

  beforeEach(() => {
    openings = [];
    readsAnew = [];
    heard = [];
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
        AppointmentInteraction,
      ],
    });
    interaction = TestBed.inject(AppointmentInteraction);
    interaction.show([details('a1'), details('a2')]);
    interaction.toggle('a1');
    give(openings[0].answer, details('a1'));
  });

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
});
