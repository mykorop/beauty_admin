import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { of, Subject } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { RequestScope } from '../request-scope';
import { reasonAction, type ReasonActionSource } from './reason-action';

describe('reasonAction', () => {
  let messages: jasmine.SpyObj<MessageService>;

  /** An action that owes a reason only for what it takes away. */
  const action = () =>
    TestBed.runInInjectionContext(() =>
      reasonAction<'take' | 'give'>({
        run: () => of(null),
        about: () => null,
        reasonRequired: (subject) => subject === 'take',
      }),
    );

  beforeEach(() => {
    messages = jasmine.createSpyObj<MessageService>('MessageService', ['add']);
    const auth = jasmine.createSpyObj<AuthService>('AuthService', ['thisSession']);
    auth.thisSession.and.returnValue(() => true);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: auth },
        { provide: MessageService, useValue: messages },
      ],
    });
  });

  it('keeps whether a reason was owed once its dialog closes', () => {
    const { ask, confirm, dismiss, open, reasonRequired } = action();

    ask('give');
    expect(reasonRequired()).toBeFalse();
    confirm('');
    expect(open()).toBeFalse();
    expect(reasonRequired()).toBeFalse();

    ask('take');
    expect(reasonRequired()).toBeTrue();
    dismiss();
    expect(reasonRequired()).toBeTrue();
  });

  describe('answered once its page has opened anew', () => {
    let page: RequestScope;
    let answer: Subject<string>;
    /** The profile the page shows. */
    let shown: string;
    let accepted: string[];

    const actionWith = (source: Partial<ReasonActionSource<void, string>>) =>
      TestBed.runInInjectionContext(() => {
        page = new RequestScope();
        return reasonAction<void, string>({
          scope: page,
          run: () => answer,
          about: () => shown,
          accept: (value) => accepted.push(value),
          ...source,
        });
      });
    const told = () =>
      messages.add.calls.allArgs().map(([{ summary, detail }]) => [summary, detail]);

    beforeEach(() => {
      answer = new Subject();
      shown = 'Beauty Lab';
      accepted = [];
    });

    it('is told with the name it was confirmed under, and leaves the next opening alone', () => {
      const { ask, confirm, open, busy } = actionWith({ toast: 'block.done' });
      ask();
      confirm('Spam');
      page.renew();
      shown = 'Hair Hub';
      ask();

      answer.next('blocked');
      answer.complete();

      expect(told()).toEqual([['Профіль заблоковано.', 'Beauty Lab']]);
      expect(accepted).toEqual([]);
      expect(open()).toBeTrue();
      expect(busy()).toBeFalse();
    });
  });
});
