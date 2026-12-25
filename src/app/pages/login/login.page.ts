import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, NavigationEnd, NavigationSkipped, Router } from '@angular/router';
import { Button } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { Message } from 'primeng/message';
import { filter, fromEvent, merge } from 'rxjs';
import { AuthFailure, type AuthFailureReason } from '../../core/auth/auth-failure';
import { AuthService } from '../../core/auth/auth.service';
import { PageOpener } from '../../core/navigation/page-opener';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { FieldError } from '../../shared/field-error';
import { LanguageSwitcher } from '../../shared/language-switcher';
import { focusFirstMarked } from '../../shared/marked-field';
import { safeReturnUrl } from './return-url';

const TOTP_LENGTH = 6;

/** The failures that leave the TOTP challenge open: the next code needs no password. */
const CHALLENGE_STAYS_OPEN: readonly AuthFailureReason[] = ['totpInvalid', 'totpUsed', 'offline'];

/** The code in a text, without the spaces, dashes or further digits it was copied with. */
function totpDigits(text: string): string {
  return text.replace(/\D/g, '').slice(0, TOTP_LENGTH);
}

/** Why the login screen was opened by the app itself rather than by the user. */
type RedirectReason = 'notAdmin' | 'sessionExpired' | 'sessionExpiredUndone';

@Component({
  selector: 'app-login-page',
  imports: [
    ReactiveFormsModule,
    Button,
    InputText,
    Message,
    TranslatePipe,
    LanguageSwitcher,
    FieldError,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './login.page.html',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  private readonly pages = inject(PageOpener);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  /** The field the step waits for: the password on one step, the code on the other. */
  private readonly awaitedField = viewChild<ElementRef<HTMLInputElement>>('awaitedField');

  protected readonly totpLength = TOTP_LENGTH;
  protected readonly codeBoxes = Array.from({ length: TOTP_LENGTH }, (_, index) => index);
  protected readonly step = signal<'password' | 'totp'>('password');
  protected readonly busy = signal(false);
  protected readonly passwordShown = signal(false);
  private readonly failure = signal<AuthFailure | null>(null);
  /** The code just sent signed nobody in, and the step waits for another one. */
  protected readonly codeAskedAgain = computed(() => {
    const failure = this.failure();
    return (
      this.step() === 'totp' && failure !== null && CHALLENGE_STAYS_OPEN.includes(failure.reason)
    );
  });

  /** The reason tells of an earlier session, so the first attempt to sign in takes it away. */
  private readonly redirectReason = signal(this.reasonInAddress());

  /** A failure of the current attempt outranks the reason the screen was opened with. */
  protected readonly errorMessage = computed<string | null>(() => {
    const failure = this.failure();
    if (failure?.reason === 'offline') {
      return this.i18n.t('error.NETWORK_ERROR');
    }
    if (failure) {
      return this.i18n.t(`login.error.${failure.reason}`, { step: failure.step });
    }
    return this.redirectReason() === 'notAdmin' ? this.i18n.t('login.error.notAdmin') : null;
  });

  protected readonly infoMessage = computed<string | null>(() => {
    switch (this.failure() ? null : this.redirectReason()) {
      case 'sessionExpired':
        return this.i18n.t('login.sessionExpired');
      case 'sessionExpiredUndone':
        return this.i18n.t('login.sessionExpiredUndone');
      default:
        return null;
    }
  });

  protected readonly passwordForm = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  protected readonly totpForm = new FormGroup({
    code: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(`\\d{${TOTP_LENGTH}}`)],
    }),
  });

  constructor() {
    merge(fromEvent(document, 'visibilitychange'), fromEvent(window, 'focus'))
      .pipe(
        filter(() => document.visibilityState === 'visible'),
        takeUntilDestroyed(),
      )
      .subscribe(() => void this.giveWayToLiveSession());

    // The app can send somebody here while the page is open: the router keeps the page, and skips
    // the navigation when the address is the same. Back and Forward only return to an old address.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd || event instanceof NavigationSkipped),
        filter(() => this.router.currentNavigation()?.trigger === 'imperative'),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.startOverWithReason());
  }

  /**
   * Marked, with its text under it: once the field was left or the form was sent. Not by `isMarked`,
   * which counts from the first letter: every address is wrong until it is typed to its end.
   */
  protected invalid(field: keyof typeof this.passwordForm.controls): boolean {
    const control = this.passwordForm.controls[field];
    return control.touched && control.invalid;
  }

  /** Of a form that is not ready it says what is wrong, and leaves Cognito and any session alone. */
  protected async submitPassword(form: HTMLElement): Promise<void> {
    if (this.busy()) {
      return;
    }
    if (this.passwordForm.invalid) {
      this.passwordForm.markAllAsTouched();
      // Once the marks are drawn: that is what the first one is found by.
      afterNextRender(() => focusFirstMarked(form), { injector: this.injector });
      return;
    }

    const { email, password } = this.passwordForm.getRawValue();
    await this.attempt(async () => {
      await this.auth.signInWithPassword(email.trim(), password);
      // Whatever brings the password step back, it opens masked.
      this.passwordShown.set(false);
      this.openStep('totp');
    });
  }

  protected async submitTotp(): Promise<void> {
    if (this.totpForm.invalid || this.busy()) {
      return;
    }

    await this.attempt(async () => {
      await this.auth.confirmTotp(this.totpForm.controls.code.value);
      await this.openPanel();
      // Still here: something led back to the form before the panel opened. The code is used up, and
      // sending it again would read as a sign-in that failed.
      if (!this.destroyRef.destroyed && this.step() === 'totp') {
        this.backToPassword();
      }
    });
  }

  /**
   * Enter right after the sixth digit: the browser would ask «Підтвердити», which is enabled only
   * once the page has rendered that digit, and a disabled button swallows the key.
   */
  protected sendWithEnter(event: Event): void {
    event.preventDefault();
    void this.submitTotp();
  }

  protected backToPassword(): void {
    this.failure.set(null);
    this.totpForm.reset();
    this.askPasswordAgain();
  }

  /**
   * Drops what is not a digit and leaves the caret between the same digits. An accent still being
   * composed waits for its end: a value set under it cuts the form off from what is typed next.
   */
  protected keepDigits(event: Event): void {
    if (event instanceof InputEvent && event.isComposing) {
      return;
    }

    const field = event.target as HTMLInputElement;
    const digits = totpDigits(field.value);
    if (digits !== field.value) {
      const caret = totpDigits(field.value.slice(0, field.selectionStart ?? undefined)).length;
      this.totpForm.controls.code.setValue(digits);
      field.setSelectionRange(caret, caret);
    }
  }

  /** The browser would cut the text to six characters first, and the spaces among them count. */
  protected pasteCode(event: ClipboardEvent): void {
    event.preventDefault();
    const digits = totpDigits(event.clipboardData?.getData('text') ?? '');
    if (digits) {
      this.totpForm.controls.code.setValue(digits);
    }
  }

  /**
   * To the browser the gap after a digit is a part of the digit, so it puts the caret before the
   * digit wherever its box is clicked. A click past the middle of the box means after the digit.
   */
  protected caretPastClickedDigit(event: MouseEvent, boxes: HTMLElement): void {
    const field = event.target as HTMLInputElement;
    const caret = field.selectionStart ?? 0;
    const box = boxes.children[caret]?.getBoundingClientRect();
    if (box && caret === field.selectionEnd && event.clientX >= box.left + box.width / 2) {
      field.setSelectionRange(caret + 1, caret + 1);
    }
  }

  /**
   * Somebody comes back to this tab, and meanwhile an administrator may have signed in in another
   * one: that session opens the panel here too, because sending the form would end it. The form is
   * busy from the first moment, so that it is not sent while the session is looked for; and one
   * that is busy already stays, for an attempt can hold a session that is about to be refused.
   */
  private async giveWayToLiveSession(): Promise<void> {
    if (this.busy()) {
      return;
    }

    this.busy.set(true);
    try {
      if (await this.auth.hasAdminSession()) {
        this.failure.set(null);
        await this.openPanel();
      }
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * The panel takes the place of the form in the history: Back does not lead to a form again. If its
   * files do not come, this never ends and the form stays busy until a full load takes it away: a
   * code cannot be sent twice, and a password would end the session that is there.
   */
  private async openPanel(): Promise<void> {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    await this.pages.open(safeReturnUrl(returnUrl));
  }

  private reasonInAddress(): RedirectReason | null {
    return this.route.snapshot.queryParamMap.get('reason') as RedirectReason | null;
  }

  /**
   * A reason that comes while the page is open is news: the session that was to open the panel has
   * just ended. Whatever step the form was on, the next session starts from the password.
   *
   * Only that an action was not done is of the session that led here before: it can be refused
   * after its page was left. It takes the place of the words for that session, if they still stand.
   */
  private startOverWithReason(): void {
    const reason = this.reasonInAddress();
    if (reason === 'sessionExpiredUndone') {
      this.redirectReason.update((standing) => standing && reason);
      return;
    }
    this.redirectReason.set(reason);
    if (reason) {
      this.failure.set(null);
      if (this.step() === 'totp') {
        this.backToPassword();
      }
    }
  }

  /** Shows the step, also one already on screen, with the focus in the field it waits for. */
  private openStep(step: 'password' | 'totp'): void {
    this.step.set(step);
    afterNextRender(() => this.awaitedField()?.nativeElement.focus(), { injector: this.injector });
  }

  private askPasswordAgain(): void {
    this.passwordForm.controls.password.reset();
    this.openStep('password');
  }

  private async attempt(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.failure.set(null);
    this.redirectReason.set(null);
    try {
      await action();
    } catch (error) {
      const failure = error instanceof AuthFailure ? error : new AuthFailure('generic');
      this.failure.set(failure);
      this.totpForm.reset();
      if (this.codeAskedAgain()) {
        this.openStep('totp');
      } else if (this.step() === 'totp') {
        // The challenge (or the session) has ended, so the only way forward is the password again.
        this.askPasswordAgain();
      }
    } finally {
      this.busy.set(false);
    }
  }
}
