import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import type { BlockDirection } from '../../core/api/profile.client';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import type { BlockMessages } from '../profile-card/profile-card.model';
import type { ReasonAction } from '../reason-dialog/reason-action';
import { ReasonDialog } from '../reason-dialog/reason-dialog';

/**
 * The Блокування control of a profile card: one button, and the «дія з причиною» dialog behind it.
 *
 * It sits in the card's header rather than on a tab because Блокування is about the whole profile,
 * not about what any one tab shows — and because the banner it answers is right beside it. The
 * component performs nothing: the card's `action` does, and it closes the dialog on success only, so
 * a refusal leaves the reason exactly as it was typed.
 *
 * What the dialog says will happen is the card's to give (`messages`): a Блокування takes different
 * things from a Салон, a Незалежний майстер and a Клієнт, and different people read its reason. The
 * button, the title and the confirmation are the same for all three.
 */
/**
 * The three keys of each direction, spelled out rather than assembled from a prefix: a built key
 * would need an assertion into `TranslationKey`, and that is exactly the check the key-parity test
 * rests on — a renamed or mistyped key has to fail the compiler, not the screen.
 */
type BlockCopy = Record<'open' | 'title' | 'confirm', TranslationKey>;

const COPY: Record<BlockDirection, BlockCopy> = {
  block: {
    open: 'block.open',
    title: 'block.title',
    confirm: 'block.confirm',
  },
  unblock: {
    open: 'unblock.open',
    title: 'unblock.title',
    confirm: 'unblock.confirm',
  },
};

@Component({
  selector: 'app-block-action',
  imports: [ButtonDirective, ReasonDialog, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      pButton
      type="button"
      size="small"
      icon="pi pi-ban"
      data-testid="block-open"
      [outlined]="true"
      [severity]="blocked() ? 'secondary' : 'danger'"
      [label]="openLabelKey() | t"
      (click)="action().ask(offered())"
    ></button>
    <app-reason-dialog
      [titleKey]="titleKey()"
      [confirmLabelKey]="confirmLabelKey()"
      [confirmSeverity]="asked() === 'unblock' ? 'primary' : 'danger'"
      [busy]="action().busy()"
      [visible]="action().open()"
      (visibleChange)="$event || action().dismiss()"
      (confirmed)="action().confirm($event)"
    >
      {{ messageKey() | t: { name: subject() } }}
      <!-- In place before the number comes: a region that comes with its text is often not read. Not
      the Announcer's, which is outside this aria-modal dialog, where some browsers hide it. -->
      <div role="status">
        @if (upcomingStated()) {
          <span class="mt-2 block font-medium text-warning" data-testid="block-upcoming">
            {{ 'block.upcoming' | t: { count: upcomingCount() } }}
          </span>
        }
      </div>
      @if (upcomingStated()) {
        <button
          pButton
          type="button"
          size="small"
          severity="danger"
          class="mt-2"
          data-testid="block-upcoming-cancel"
          [outlined]="true"
          [label]="'block.upcomingCancel' | t"
          [disabled]="action().busy()"
          (click)="cancelUpcoming.emit()"
        ></button>
      }
    </app-reason-dialog>
  `,
})
export class BlockAction {
  /** The profile carries a Блокування right now, so the action on offer is lifting it. */
  readonly blocked = input.required<boolean>();
  /** The profile's own name, as the dialog names it. */
  readonly subject = input.required<string>();
  /** What the dialog says will happen, in either direction. */
  readonly messages = input.required<BlockMessages>();
  /**
   * The card's Блокування, or its lifting: the direction is what its dialog was opened on. The
   * profile may change behind an open dialog, and must not turn the decision round.
   */
  readonly action = input.required<ReasonAction<BlockDirection>>();

  /**
   * How many Записи the profile still has ahead of it, or `null` while it is unknown.
   *
   * Блокування itself cancels nothing — that is the rule, not an omission — so the dialog says so
   * with the number in hand, and the масове скасування stays a separate, deliberate press
   * afterwards. Stated only when there is something to state, and only when blocking: lifting a
   * Блокування puts those Записи back in a profile that can be reached again.
   */
  readonly upcomingCount = input<number | null>(null);

  /**
   * The administrator took the offer: leave Блокування alone and go to the масове скасування.
   *
   * Deliberately an offer and not a checkbox on this dialog. Блокування cancelling nothing is a
   * rule of the domain, and the two decisions are owed separate confirmations with separate
   * reasons — so this one closes this dialog and opens that one rather than bundling them.
   */
  readonly cancelUpcoming = output<void>();

  protected readonly offered = computed<BlockDirection>(() =>
    this.blocked() ? 'unblock' : 'block',
  );
  /**
   * Which way the dialog asks — kept once it closes, so its words do not flip to the other direction
   * as it fades out on the answer.
   */
  protected readonly asked = linkedSignal<BlockDirection | null, BlockDirection>({
    source: () => this.action().asked(),
    computation: (asked, last) => asked ?? last?.value ?? 'block',
  });

  protected readonly upcomingStated = computed(
    () => this.asked() === 'block' && (this.upcomingCount() ?? 0) > 0,
  );

  protected readonly openLabelKey = computed(() => COPY[this.offered()].open);
  protected readonly titleKey = computed(() => COPY[this.asked()].title);
  protected readonly messageKey = computed(() => this.messages()[this.asked()]);
  protected readonly confirmLabelKey = computed(() => COPY[this.asked()].confirm);
}
