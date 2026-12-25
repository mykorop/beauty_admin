import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { of } from 'rxjs';
import { reasonAction } from './reason-action';

describe('reasonAction', () => {
  /** An action that owes a reason only for what it takes away. */
  const action = () =>
    TestBed.runInInjectionContext(() =>
      reasonAction<'take' | 'give'>({
        run: () => of(null),
        reasonRequired: (subject) => subject === 'take',
      }),
    );

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: MessageService, useValue: jasmine.createSpyObj('MessageService', ['add']) },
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
});
