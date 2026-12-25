import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EMPTY, type Observable, of, Subject } from 'rxjs';
import { ApiError, EDIT_CONFLICT_CODE } from '../../core/api/api-error';
import { ProfileClient, type ProfileReadOptions } from '../../core/api/profile.client';
import type { SentAction } from '../sent-action';
import { CardLifetime } from './card-lifetime';
import type { CardScope } from './card-scope';
import { CardStore } from './card-store';
import type {
  ActionEnd,
  CardAdapter,
  CardHeader,
  Loaded,
  OvertakenAction,
  Versioned,
} from './profile-card.model';

type Place = Versioned & { name: string };

const OPENED: Place = { name: 'Beauty Lab', updatedAt: 'opened' };
const THEIRS: Place = { name: 'Hair Lab', updatedAt: 'theirs' };
const NEWER: Place = { name: 'Hair Lab & Spa', updatedAt: 'newer' };

describe('CardStore, reading the profile again in the background', () => {
  let store: CardStore;
  /** The reads after the one the card opened with, each answered by the test. */
  let reads: { answer: Subject<Versioned>; options?: ProfileReadOptions }[];
  /** The changes sent, likewise. */
  let changes: Subject<Versioned>[];
  let client: jasmine.SpyObj<ProfileClient>;

  const adapter = {
    read: () => of({ profile: OPENED, context: null }),
    reload: (_loaded: Loaded<Versioned, unknown>, options?: ProfileReadOptions) => {
      const answer = new Subject<Versioned>();
      reads.push({ answer, options });
      return answer;
    },
    header: ({ profile }: Loaded<Versioned, unknown>) => {
      const { blockedAt } = profile as { blockedAt?: string };
      return { blocked: blockedAt ? { at: blockedAt, reason: null } : null } as CardHeader;
    },
    scope: () =>
      ({ capabilities: { profileEdit: '/admin/salons/s1/profile' } }) as unknown as CardScope,
  } satisfies CardAdapter<unknown, Versioned, unknown>;

  const sent = () => {
    const answer = new Subject<Versioned>();
    changes.push(answer);
    return answer;
  };
  const shown = () => store.loaded()?.profile;
  const land = (answer: Subject<Versioned>, profile: Versioned) => {
    answer.next(profile);
    answer.complete();
  };
  const conflict = () => new ApiError(EDIT_CONFLICT_CODE, 'Conflict', 409);

  beforeEach(() => {
    reads = [];
    changes = [];
    client = jasmine.createSpyObj<ProfileClient>('ProfileClient', ['update', 'block', 'unblock']);
    client.update.and.callFake(sent as never);
    client.block.and.callFake(sent as never);
    client.unblock.and.callFake(sent as never);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        CardLifetime,
        CardStore,
        { provide: ProfileClient, useValue: client },
      ],
    });
    store = TestBed.inject(CardStore);
    store.open(adapter, 's1');
  });

  it('takes in what the read brings, and says that nobody waits for it', () => {
    store.refresh();
    expect(shown()).toEqual(OPENED);

    land(reads[0].answer, THEIRS);

    expect(shown()).toEqual(THEIRS);
    expect(reads.map(({ options }) => options)).toEqual([{ inBackground: true }]);
  });

  it('reads after a save refused with EDIT_CONFLICT, and the refusal does not wait for the read', () => {
    let refusal: unknown;
    store.update({ patch: { name: 'Nails' } }).subscribe({ error: (error) => (refusal = error) });
    expect(reads).toHaveSize(0);

    changes[0].error(conflict());

    expect((refusal as ApiError).code).toBe(EDIT_CONFLICT_CODE);
    expect(shown()).toEqual(OPENED);
    land(reads[0].answer, THEIRS);
    expect(shown()).toEqual(THEIRS);
  });

  it('reads nothing after a save of an earlier opening is refused with EDIT_CONFLICT', () => {
    let refused = false;
    store.update({ patch: { name: 'Nails' } }).subscribe({ error: () => (refused = true) });
    store.open(adapter, 's2');

    changes[0].error(conflict());

    expect(refused).withContext('whoever sent it still hears of it').toBeTrue();
    expect(reads).toHaveSize(0);
  });

  it('reads nothing after any other refusal of a save', () => {
    store.update({ patch: { name: 'Nails' } }).subscribe({ error: () => undefined });

    changes[0].error(new ApiError('VALIDATION_ERROR', 'Invalid', 422));

    expect(reads).toHaveSize(0);
  });

  const outlasting: [string, () => Observable<unknown>][] = [
    ['a Блокування', () => store.block('block', 'Spam')],
    ['a save', () => store.update({ patch: { name: 'Nails' } })],
    ['a part of the profile', () => store.change(sent(), (_profile, answer) => answer)],
  ];
  for (const [change, send] of outlasting) {
    it(`does not take ${change} in once it has opened anew, on the same profile too`, () => {
      let answered = false;
      send().subscribe(() => (answered = true));
      store.open(adapter, 's1');

      land(changes[0], NEWER);

      expect(answered).withContext('whoever sent it still hears of it').toBeTrue();
      expect(shown()).toEqual(OPENED);
    });
  }

  it('changes nothing when the read fails', () => {
    store.refresh();

    reads[0].answer.error(new ApiError('INTERNAL_SERVER_ERROR', 'Down', 500));

    expect(shown()).toEqual(OPENED);
    expect(store.failure()).toBeNull();
  });

  const overtakenBy: [string, () => void][] = [
    [
      'a save',
      () => {
        store.update({ patch: { name: 'Hair Lab & Spa' } }).subscribe();
        land(changes[0], NEWER);
      },
    ],
    [
      '«Перезавантажити»',
      () => {
        store.reload().subscribe();
        land(reads[1].answer, NEWER);
      },
    ],
    [
      'a Блокування',
      () => {
        store.block('block', 'Fraud').subscribe();
        land(changes[0], NEWER);
      },
    ],
    [
      'any other change',
      () => {
        store.change(of(NEWER), (_profile, answer) => answer).subscribe();
      },
    ],
  ];
  for (const [what, overtake] of overtakenBy) {
    it(`drops a read that lands after ${what} has become the card`, () => {
      store.refresh();
      overtake();
      expect(shown()).toEqual(NEWER);

      land(reads[0].answer, THEIRS);

      expect(shown()).toEqual(NEWER);
    });
  }

  it('lets the last of two reads be the card, whichever lands first', () => {
    store.refresh();
    store.refresh();

    land(reads[0].answer, THEIRS);
    expect(shown()).toEqual(OPENED);
    land(reads[1].answer, NEWER);

    expect(shown()).toEqual(NEWER);
  });

  it('drops the read of an earlier opening', () => {
    store.refresh();
    store.open(adapter, 's1');

    land(reads[0].answer, THEIRS);

    expect(shown()).toEqual(OPENED);
  });

  describe('tells whoever lists what has happened to the profile', () => {
    /** Whether the revision has grown since the last look at it. */
    let grown: () => boolean;

    beforeEach(() => {
      let seen = store.revision();
      grown = () => {
        const before = seen;
        seen = store.revision();
        return seen > before;
      };
    });

    for (const [what, become] of overtakenBy) {
      it(`of ${what}, once it has become the card`, () => {
        store.refresh();
        grown();

        become();

        expect(grown()).toBeTrue();
      });
    }

    it('of an action that says so by a refresh, without waiting for the read', () => {
      store.refresh();
      expect(grown()).toBeTrue();

      land(reads[0].answer, THEIRS);
      expect(grown()).withContext('it was told already').toBeFalse();
    });

    it('of nothing before the answer, nor after a refusal', () => {
      store.block('block', 'Spam').subscribe({ error: () => undefined });
      expect(grown()).toBeFalse();

      changes[0].error(new ApiError('INTERNAL_SERVER_ERROR', 'Down', 500));
      expect(grown()).toBeFalse();
    });

    it('once of a lifting that is not sent, for the card shows no Блокування, but has it read', () => {
      const opened = store.revision();
      const told = jasmine.createSpyObj<SentAction>('SentAction', ['refuse']);
      store
        .attempt(store.block('unblock', 'Sorted out'), told, {
          codes: ['PROFILE_NOT_BLOCKED'],
          overtaken: () => 'refusal',
        })
        .subscribe();
      expect(store.revision()).withContext('not before the read has ended').toBe(opened);

      land(reads[0].answer, THEIRS);

      expect(store.revision()).toBe(opened + 1);
    });

    it('of nothing that an earlier opening has sent', () => {
      store.block('block', 'Spam').subscribe();
      store.open(adapter, 's1');
      grown();

      land(changes[0], NEWER);

      expect(grown()).toBeFalse();
    });
  });

  const blocked = (blockedAt: string) => ({ updatedAt: 'opened', blockedAt });

  it('sends a Блокування as one, also when the card shows by then that another stands', () => {
    store.refresh();
    land(reads[0].answer, blocked('09:00'));

    store.block('block', 'Fraud').subscribe();

    expect(client.block).toHaveBeenCalledOnceWith(jasmine.anything(), 'Fraud', undefined);
    expect(client.unblock).not.toHaveBeenCalled();
  });

  it('does not send a lifting once the card shows none to lift, and refuses it as admin-api would', () => {
    let refusal: unknown;
    store.block('unblock', 'Sorted out').subscribe({ error: (error) => (refusal = error) });

    expect((refusal as ApiError).code).toBe('PROFILE_NOT_BLOCKED');
    expect(client.unblock).not.toHaveBeenCalled();
    expect(client.block).not.toHaveBeenCalled();
  });

  it('names the Блокування to lift as the card shows it at the press', () => {
    store.open({ ...adapter, read: () => of({ profile: blocked('09:00'), context: null }) }, 's1');
    store.block('unblock', 'Sorted out').subscribe();
    store.refresh();
    land(reads[0].answer, blocked('10:30'));
    store.block('unblock', 'Sorted out').subscribe();

    expect(client.unblock.calls.allArgs().map(([, lifting]) => lifting)).toEqual([
      { reason: 'Sorted out', blockedAt: '09:00' },
      { reason: 'Sorted out', blockedAt: '10:30' },
    ]);
  });
});

describe('CardStore, an action that somebody else may have taken first', () => {
  type State = Versioned & { status: 'active' | 'blocked' | 'deleted' };
  const ACTIVE: State = { status: 'active', updatedAt: 'opened' };
  const BLOCKED: State = { status: 'blocked', updatedAt: 'theirs' };
  const DELETED: State = { status: 'deleted', updatedAt: 'theirs' };
  const REFUSED = 'PROFILE_ALREADY_BLOCKED';

  let store: CardStore;
  let sent: jasmine.SpyObj<SentAction>;
  /** The reads after the one the card opened with, each answered by the test. */
  let reads: { answer: Subject<Versioned>; options?: ProfileReadOptions }[];
  let request: Subject<string>;
  /** What the sender hears, and what the card shows at that moment. */
  let heard: unknown[];

  const adapter = {
    read: () => of({ profile: ACTIVE, context: null }),
    reload: (_loaded: Loaded<Versioned, unknown>, options?: ProfileReadOptions) => {
      const answer = new Subject<Versioned>();
      reads.push({ answer, options });
      return answer;
    },
    header: ({ profile }: Loaded<Versioned, unknown>) => {
      const { status } = profile as State;
      return {
        active: status === 'active',
        deleted: status === 'deleted' ? {} : null,
      } as CardHeader;
    },
    scope: () => ({}) as CardScope,
  } satisfies CardAdapter<unknown, Versioned, unknown>;

  /** A Блокування: nothing is left for it to do on a Заблокований profile, nor on a Видалений one. */
  const blocking: OvertakenAction<Versioned> = {
    codes: [REFUSED, 'SALON_DELETED'],
    overtaken: ({ header }) => {
      if (header.deleted) {
        return 'refusal';
      }
      return header.active ? null : { key: 'block.done', warn: true };
    },
  };
  const attempt = (action = blocking): void => {
    const status = () => (store.loaded()?.profile as State).status;
    store.attempt(request, sent, action).subscribe({
      next: (end: ActionEnd<string>) => heard.push(end, status()),
      error: (error: ApiError) => heard.push(error.code, status()),
    });
  };
  const refuse = (code = REFUSED): void => request.error(new ApiError(code, 'Refused', 409));
  const land = (profile: Versioned): void => {
    reads[0].answer.next(profile);
    reads[0].answer.complete();
  };

  beforeEach(() => {
    reads = [];
    heard = [];
    request = new Subject();
    sent = jasmine.createSpyObj<SentAction>('SentAction', ['context', 'run', 'tell', 'refuse']);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        CardLifetime,
        CardStore,
        { provide: ProfileClient, useValue: {} },
      ],
    });
    store = TestBed.inject(CardStore);
    store.open(adapter, 's1');
  });

  it('answers a success as it came, and reads nothing', () => {
    attempt();
    request.next('done');

    expect(heard).toEqual([{ overtaken: false, answer: 'done' }, 'active']);
    expect(reads).toHaveSize(0);
  });

  it('is told to whoever lists what has happened to the profile, by its answer and by the read after a refusal', () => {
    const opened = store.revision();
    attempt();
    expect(store.revision()).toBe(opened);
    request.next('done');
    const done = store.revision();
    expect(done).toBeGreaterThan(opened);

    request = new Subject();
    attempt();
    refuse();
    expect(store.revision()).withContext('not before the read has ended').toBe(done);
    land(BLOCKED);
    expect(store.revision()).toBeGreaterThan(done);
  });

  it('is told also when its answer was lost, for it may be done, but not when it was refused', () => {
    const opened = store.revision();
    attempt();
    refuse('VALIDATION_ERROR');
    expect(store.revision()).toBe(opened);

    request = new Subject();
    attempt();
    request.error(new ApiError('NETWORK_ERROR', 'Down', 0, undefined, true));
    expect(store.revision()).toBeGreaterThan(opened);
  });

  it('is not told to the next opening of the card', () => {
    attempt();
    store.open(adapter, 's1');
    const opened = store.revision();

    request.next('done');

    expect(store.revision()).toBe(opened);
  });

  it('ends once the profile read again is past it, and is the card by then', () => {
    attempt();
    refuse();
    expect(heard).withContext('not before the read has ended').toEqual([]);
    expect(reads.map(({ options }) => options)).toEqual([{ inBackground: true }]);

    land(BLOCKED);

    expect(heard).toEqual([
      { overtaken: true, toast: { key: 'block.done', warn: true } },
      'blocked',
    ]);
    expect(sent.refuse).not.toHaveBeenCalled();
  });

  it('ends in the words of the refusal where they say what has happened', () => {
    attempt();
    refuse('SALON_DELETED');
    land(DELETED);

    expect(heard).toEqual([{ overtaken: true, toast: null }, 'deleted']);
    expect(sent.refuse).toHaveBeenCalledOnceWith('SALON_DELETED');
  });

  const unsettled: [string, () => void][] = [
    ['the read fails', () => reads[0].answer.error(new ApiError('NETWORK_ERROR', 'Down', 0))],
    ['the read answers nothing', () => reads[0].answer.complete()],
    ['the profile is still what it was meant for', () => land({ ...ACTIVE, updatedAt: 'theirs' })],
  ];
  for (const [why, end] of unsettled) {
    it(`stays refused, in today’s words, when ${why}`, () => {
      attempt();
      refuse();
      end();

      expect(heard).toEqual([REFUSED, 'active']);
      expect(sent.refuse).toHaveBeenCalledOnceWith(REFUSED);
    });
  }

  it('stays refused, in other words, where the profile read again calls for them', () => {
    const changed: OvertakenAction<Versioned> = {
      ...blocking,
      overtaken: () => ({ refusedAs: 'BLOCKED_ANEW' }),
    };
    const opened = store.revision();
    attempt(changed);
    refuse();
    land({ ...ACTIVE, updatedAt: 'theirs' });

    expect(heard).toEqual([REFUSED, 'active']);
    expect(sent.refuse).toHaveBeenCalledOnceWith('BLOCKED_ANEW');
    expect(store.revision()).withContext('told once').toBe(opened + 1);
  });

  it('shows the profile it has read, also when the refusal stands', () => {
    attempt();
    refuse();
    land({ ...ACTIVE, updatedAt: 'theirs' });

    expect(store.loaded()?.profile.updatedAt).toBe('theirs');
  });

  it('reads nothing after a refusal that says nothing of the profile, and leaves it to the interceptor', () => {
    attempt();
    refuse('VALIDATION_ERROR');

    expect(heard).toEqual(['VALIDATION_ERROR', 'active']);
    expect(reads).toHaveSize(0);
    expect(sent.refuse).not.toHaveBeenCalled();
  });

  it('reads nothing once the card has been left, and the refusal is told', () => {
    attempt();
    store.open(adapter, 's1');
    refuse();

    expect(heard).toEqual([REFUSED, 'active']);
    expect(reads).toHaveSize(0);
    expect(sent.refuse).toHaveBeenCalledOnceWith(REFUSED);
  });

  it('is told by what the read brings when the card is left meanwhile, and does not land on the next', () => {
    attempt();
    refuse();
    store.open(adapter, 's1');
    land(BLOCKED);

    expect(heard).toEqual([
      { overtaken: true, toast: { key: 'block.done', warn: true } },
      'active',
    ]);
  });

  it('is not sent from a card that shows no profile', () => {
    store.open({ ...adapter, read: () => EMPTY }, 's1');
    attempt();

    expect(request.observed).toBeFalse();
  });
});
