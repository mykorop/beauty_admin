import {
  createEnvironmentInjector,
  EnvironmentInjector,
  provideZonelessChangeDetection,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { Subject } from 'rxjs';
import { REFUSAL_ABOUT } from '../core/api/admin-api.interceptor';
import { AuthService } from '../core/auth/auth.service';
import { RequestScope } from './request-scope';
import { type SentAction, sentActions } from './sent-action';

describe('sentActions', () => {
  let sessionLasts: boolean;
  let messages: jasmine.SpyObj<MessageService>;
  let page: EnvironmentInjector;
  let card: RequestScope;
  let list: RequestScope;
  let send: (about: string | null) => SentAction;
  /** What the page heard of the answer. */
  let heard: string[];
  let answer: Subject<string>;

  const run = (action: SentAction): void =>
    action.run(answer, {
      next: (value) => heard.push(`next ${value}`),
      late: (value) => heard.push(`late ${value}`),
      error: () => heard.push('error'),
      done: () => heard.push('done'),
    });
  const land = (value = 'blocked'): void => {
    answer.next(value);
    answer.complete();
  };
  const nameOf = (action: SentAction): string | null => action.context().get(REFUSAL_ABOUT)();
  const told = () =>
    messages.add.calls
      .allArgs()
      .map(([{ severity, summary, detail }]) => [severity, summary, detail]);

  beforeEach(() => {
    sessionLasts = true;
    heard = [];
    answer = new Subject();
    messages = jasmine.createSpyObj<MessageService>('MessageService', ['add']);
    const auth = jasmine.createSpyObj<AuthService>('AuthService', ['thisSession']);
    auth.thisSession.and.returnValue(() => sessionLasts);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: auth },
        { provide: MessageService, useValue: messages },
      ],
    });
    page = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    page.runInContext(() => {
      card = new RequestScope();
      list = card.nested();
      send = sentActions(list);
    });
  });

  it('answers the page that asked, and names nobody there', () => {
    const action = send('Beauty Lab');
    run(action);

    expect(nameOf(action)).toBeNull();
    action.tell({ key: 'block.done' });
    land();

    expect(heard).toEqual(['next blocked', 'done']);
    expect(told()).toEqual([['success', 'Профіль заблоковано.', undefined]]);
  });

  for (const [way, leave] of [
    ['the list is shown anew', () => list.renew()],
    ['the card around it opens anew', () => card.renew()],
    ['the page has gone', () => page.destroy()],
  ] as const) {
    it(`goes on to its end once ${way}, and is only told, with the name`, () => {
      const action = send(' Beauty Lab ');
      run(action);
      leave();

      expect(answer.observed).toBeTrue();
      land();

      expect(heard).toEqual(['late blocked']);
      expect(nameOf(action)).toBe('Beauty Lab');
      action.tell({ key: 'block.done' });
      action.refuse('SALON_DELETED');
      expect(told()).toEqual([
        ['success', 'Профіль заблоковано.', 'Beauty Lab'],
        ['error', 'Помилка', 'Beauty Lab\nСалон видалено — змінювати його не можна.'],
      ]);
    });
  }

  it('leaves a refusal to the interceptor once the page is left', () => {
    run(send('Beauty Lab'));
    list.renew();

    answer.error(new Error('refused'));

    expect(heard).toEqual([]);
  });

  it('ends the wait of the page that asked on a refusal', () => {
    run(send('Beauty Lab'));

    answer.error(new Error('refused'));

    expect(heard).toEqual(['error', 'done']);
  });

  for (const nobody of [null, '', '  ']) {
    it(`names nobody where there is no name: ${JSON.stringify(nobody)}`, () => {
      const action = send(nobody);
      list.renew();

      expect(nameOf(action)).toBeNull();
    });
  }

  for (const [where, leave] of [
    ['on the page', () => undefined],
    ['after it was left', () => list.renew()],
  ] as const) {
    it(`says nothing once the session has ended, ${where}`, () => {
      const action = send('Beauty Lab');
      run(action);
      leave();

      sessionLasts = false;
      land();
      action.tell({ key: 'block.done' });
      action.refuse('SALON_DELETED');

      expect(heard).toEqual([]);
      expect(told()).toEqual([]);
    });
  }

  it('gives each request a context of its own', () => {
    const action = send('Beauty Lab');

    expect(action.context()).not.toBe(action.context());
  });
});
