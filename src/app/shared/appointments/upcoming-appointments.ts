import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  EnvironmentInjector,
  inject,
  input,
  untracked,
  viewChild,
} from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import { Message } from 'primeng/message';
import { tap } from 'rxjs';
import { ApiError, PROFILE_NOT_BLOCKED_CODE } from '../../core/api/api-error';
import { AppointmentsClient } from '../../core/api/appointments.client';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { actionLevel } from '../profile-card/card-lifetime';
import { LOADED_CARD } from '../profile-card/loaded-card';
import { reasonAction } from '../reason-dialog/reason-action';
import { ReasonDialog } from '../reason-dialog/reason-dialog';
import { type UpcomingCount, upcomingInDialog } from './upcoming-count';
import { UpcomingUnknown } from './upcoming-unknown';

/**
 * Whether a run was refused before it began, by admin-api itself. Anything else, no answer or a
 * break on the way, says nothing of how many Записи are left.
 */
const refusedOutright = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status > 0 &&
  error.status < 500 &&
  !error.code.startsWith('HTTP_');

/**
 * «N майбутніх Записів» — the warning a Видалений or Заблокований profile carries, and the one
 * action that answers it: cancel them all, with one reason.
 *
 * It exists because neither state cancels anything. Nobody runs a Видалений profile any more, so its
 * Клієнти would find closed doors. The Записи of a Заблокований one stand, and it may still receive
 * its Клієнти, who were told nothing of the Блокування: the banner says that instead. Either way the
 * number is impossible to miss and the decision a separate, deliberate press, never a side effect of
 * blocking.
 *
 * The number (`UpcomingCount`) is read when the profile turns out to be Видалений or Заблокований,
 * and again each time the dialog opens: the run takes everything ahead at that moment, whatever
 * number was shown, and cannot be undone. So it cannot be confirmed before the number is known, nor
 * when there is nothing left. The banner keeps its number meanwhile, and with it the button the
 * focus goes back to.
 *
 * The answer to a run is authoritative about what is left (`remaining` — the Записи the backend
 * refused plus whatever its cap left behind), so the count is taken from it rather than re-read.
 * A run that leaves something behind says so and invites another press: the action is idempotent.
 * A run whose answer is lost may have cancelled them all, so then the number is read again. Either
 * way the Записи listed on an open tab are read again too (`UpcomingCount.bulkCancels`). One
 * refused because the Блокування has been lifted meanwhile ends with the banner: the Записи of an
 * active profile are not cancelled all at once.
 *
 * Whose Записи these are is the card's scope — the warning and the масове скасування read the same
 * for a Салон and for a Незалежний майстер. The run belongs to the opening of the card it was asked
 * on (`actionLevel`).
 */
@Component({
  selector: 'app-upcoming-appointments',
  imports: [ButtonDirective, Message, ReasonDialog, TranslatePipe, UpcomingUnknown],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (showWarning()) {
      <p-message
        class="mb-4 block"
        severity="warn"
        icon="pi pi-calendar-times"
        data-testid="card-upcoming-banner"
      >
        <span class="flex flex-wrap items-center gap-3">
          @if (upcoming().failed()) {
            <app-upcoming-unknown [upcoming]="upcoming()" />
          } @else {
            <span data-testid="card-upcoming-count">{{
              warningKey() | t: { count: upcoming().last() }
            }}</span>
          }
          @if (offered()) {
            <button
              #cancelButton
              pButton
              type="button"
              size="small"
              severity="danger"
              data-testid="upcoming-cancel-open"
              [outlined]="true"
              [label]="'upcoming.cancelAll' | t"
              [disabled]="cancelAll.busy()"
              (click)="ask()"
            ></button>
          }
        </span>
      </p-message>
    }
    <app-reason-dialog
      titleKey="upcoming.title"
      confirmLabelKey="upcoming.confirm"
      [confirmable]="!!upcoming().known()"
      [busy]="cancelAll.busy()"
      [visible]="cancelAll.open()"
      (visibleChange)="$event || cancelAll.dismiss()"
      (confirmed)="cancelAll.confirm($event)"
    >
      <!-- What the run would do comes after the dialog has opened on the field below it, so it is
      announced: by a region of the dialog's own, as in the dialog of a Блокування. -->
      <div role="status">
        @let count = stated().known();
        @if (count === null) {
          <app-upcoming-unknown [upcoming]="stated()" />
        } @else if (count === 0) {
          {{ 'upcoming.none' | t }}
        } @else {
          {{ messageKey() | t: { name: subject().trim(), count } }}
        }
      </div>
    </app-reason-dialog>
  `,
})
export class UpcomingAppointments {
  private readonly client = inject(AppointmentsClient);
  private readonly card = inject(LOADED_CARD);
  private readonly document = inject(DOCUMENT);
  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');

  /** The profile's own name as it is stored: a Видалений Незалежний майстер has none left. */
  readonly subject = input.required<string>();
  /** The profile is Видалений or Заблокований, so the number is a warning and gets a banner. */
  readonly warn = input(false);
  /** It is Видалений, whether or not it was Заблокований before that. */
  readonly deleted = input(false);
  /** How many Записи are still ahead: one number with the Блокування dialog. */
  readonly upcoming = input.required<UpcomingCount>();

  /** The масове скасування itself: every Запис ahead, with one reason. */
  protected readonly cancelAll = reasonAction({
    scope: actionLevel(),
    about: () => this.card.subject(),
    run: (reason, _subject, sent) =>
      this.card.attempt(
        this.client.cancelUpcoming(this.card.scope(), reason, sent.context()).pipe(
          tap({
            error: (error: unknown) => {
              if (!refusedOutright(error)) {
                this.upcoming().bulkCancelled(null);
              }
            },
          }),
        ),
        sent,
        {
          codes: [PROFILE_NOT_BLOCKED_CODE],
          overtaken: ({ header }) =>
            header.active ? { key: 'upcoming.notBlocked', warn: true } : null,
        },
      ),
    accept: (end) => {
      if (!end.overtaken) {
        this.upcoming().bulkCancelled(end.answer.remaining);
      }
    },
    toast: (end) => {
      if (end.overtaken) {
        return end.toast;
      }
      const { cancelled, remaining } = end.answer;
      return remaining > 0
        ? { key: 'upcoming.partial', params: { cancelled, remaining }, warn: true }
        : { key: cancelled > 0 ? 'upcoming.done' : 'upcoming.none', params: { cancelled } };
    },
  });

  /** The number as the dialog states it, also while it fades out; the banner has the number itself. */
  protected readonly stated = computed(() =>
    upcomingInDialog(this.upcoming(), this.cancelAll.open),
  );

  /** None ahead is nothing to warn about; a number that could not be read may be any. */
  protected readonly showWarning = computed(
    () => this.warn() && (this.upcoming().failed() || (this.upcoming().last() ?? 0) > 0),
  );

  protected readonly warningKey = computed<TranslationKey>(() =>
    this.deleted() ? 'upcoming.warning' : 'upcoming.warning.blocked',
  );

  protected readonly messageKey = computed<TranslationKey>(() =>
    this.subject().trim() ? 'upcoming.message' : 'upcoming.message.unnamed',
  );

  /**
   * The button of the масове скасування is in the banner. Without a number there is nothing to
   * decide on; behind its own dialog the button stays all the same, because the focus goes back to
   * it, and the number may have come by then.
   */
  protected readonly offered = computed(
    () => this.showWarning() && (!this.upcoming().failed() || this.cancelAll.open()),
  );

  constructor() {
    // Also when a read of the card brings somebody else's Блокування, not only after an own one.
    effect(() => {
      if (this.warn()) {
        untracked(() => this.upcoming().read());
      }
    });
    // The count of a dialog closed meanwhile may take the button away with the focus back on it. As
    // an effect of the environment this runs before the page is drawn, while the button is there.
    const buttonGoes = effect(
      () => {
        if (!this.offered()) {
          untracked(() => this.leaveButton());
        }
      },
      { injector: inject(EnvironmentInjector) },
    );
    inject(DestroyRef).onDestroy(() => buttonGoes.destroy());
  }

  private leaveButton(): void {
    const button = this.cancelButton()?.nativeElement;
    if (button && button === this.document.activeElement) {
      button.closest('main')?.focus({ preventScroll: true });
    }
  }

  protected ask(): void {
    this.upcoming().read();
    this.cancelAll.ask();
  }
}
