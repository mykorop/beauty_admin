import {
  Component,
  createEnvironmentInjector,
  EnvironmentInjector,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MessageService } from 'primeng/api';
import { Observable } from 'rxjs';
import {
  REFUSAL_ABOUT,
  type RefusalWords,
  UNSAID_REFUSAL,
} from '../core/api/admin-api.interceptor';
import { ApiError } from '../core/api/api-error';
import { AuthService } from '../core/auth/auth.service';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../i18n/i18n.service';
import { LOADED_CARD } from './profile-card/loaded-card';
import { RequestScope } from './request-scope';
import { type SentSave, sentSaves } from './sent-save';

@Component({ template: `<input [readOnly]="busy()" />` })
class SavedForm {
  readonly busy = signal(false);
  private readonly send = sentSaves(new RequestScope());

  save(request: Observable<void>): void {
    this.busy.set(true);
    this.send().run(request, {});
  }
}

describe('sentSaves', () => {
  const name = signal('');
  let messages: jasmine.SpyObj<MessageService>;
  let tab: EnvironmentInjector;
  let card: RequestScope;
  let press: () => SentSave;

  const refusal = (code: string) => new ApiError(code, 'no', 409);
  const wordsOf = (save: SentSave, code: string): RefusalWords | null =>
    save.context().get(UNSAID_REFUSAL)(refusal(code));
  const nameOf = (save: SentSave): string | null => save.context().get(REFUSAL_ABOUT)();

  beforeEach(() => {
    name.set('Beauty Lab');
    messages = jasmine.createSpyObj<MessageService>('MessageService', ['add']);
    const auth = jasmine.createSpyObj<AuthService>('AuthService', ['thisSession']);
    auth.thisSession.and.returnValue(() => true);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: AuthService, useValue: auth },
        { provide: MessageService, useValue: messages },
        { provide: LOADED_CARD, useValue: { subject: name } },
      ],
    });
    card = TestBed.runInInjectionContext(() => new RequestScope());
    tab = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    press = tab.runInContext(() =>
      sentSaves(card.nested(), ({ code }) => (code === 'NOT_FOUND' ? 'Копію прибрано.' : null)),
    );
  });

  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  it('leaves the words, and the name, to the form while it stands', () => {
    const save = press();

    expect(wordsOf(save, 'EDIT_CONFLICT')).toBeNull();
    expect(wordsOf(save, 'NOT_FOUND')).toBeNull();
    expect(nameOf(save)).toBeNull();
    save.tell({ key: 'salon.edit.saved' });
    expect(messages.add).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ summary: 'Зміни збережено.', detail: undefined }),
    );
  });

  for (const [what, leave] of [
    ['its tab alone is left', () => tab.destroy()],
    ['the card opens anew', () => card.renew()],
  ] as const) {
    it(`names the profile of the press, and says why nothing was saved, once ${what}`, () => {
      const save = press();
      name.set('Nail Studio');
      leave();

      const title = 'Зміни не збережено.';
      expect(wordsOf(save, 'NOT_FOUND')).toEqual({ title, reason: 'Копію прибрано.' });
      expect(wordsOf(save, 'TIME_OFF_HAS_APPOINTMENTS')).toEqual({
        title,
        reason: 'У цьому періоді вже є активні Записи.',
      });
      expect(nameOf(save)).toBe('Beauty Lab');
      save.tell({ key: 'salon.edit.saved' });
      expect(messages.add).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({ summary: 'Зміни збережено.', detail: 'Beauty Lab' }),
      );
    });
  }

  it('has the form drawn as busy before anything is sent, not from the next redraw on', async () => {
    const form = TestBed.createComponent(SavedForm);
    await form.whenStable();
    const field = (form.nativeElement as HTMLElement).querySelector('input')!;
    expect(field.readOnly).toBeFalse();

    let heldWhenSent = false;
    form.componentInstance.save(
      new Observable(() => {
        heldWhenSent = field.readOnly;
      }),
    );

    expect(heldWhenSent).toBeTrue();
  });

  it('tells a refusal the form was left with before it could word it', () => {
    const save = press();
    tab.destroy();

    save.refuse(refusal('EDIT_CONFLICT'));

    expect(messages.add).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({
        severity: 'error',
        summary: 'Зміни не збережено.',
        detail: 'Beauty Lab\nДані тим часом змінив хтось інший.',
      }),
    );
  });

  for (const [language, title, reason] of [
    ['uk', 'Зміни не збережено.', 'Дані тим часом змінив хтось інший.'],
    ['ru', 'Изменения не сохранены.', 'Данные тем временем изменил кто-то другой.'],
    [
      'ro',
      'Modificările nu au fost salvate.',
      'Între timp, datele au fost modificate de altcineva.',
    ],
  ] as const) {
    it(`speaks of no form after a conflict, in ${language}`, () => {
      const save = press();
      tab.destroy();

      TestBed.inject(I18nService).setLanguage(language);

      expect(wordsOf(save, 'EDIT_CONFLICT')).toEqual({ title, reason });
    });
  }
});
