import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import type { BlockDirection } from '../../core/api/profile.client';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { type UpcomingCount, upcomingInDialog } from '../appointments/upcoming-count';
import { UpcomingUnknown } from '../appointments/upcoming-unknown';
import type { BlockMessages, BlockNotes } from '../profile-card/profile-card.model';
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
  imports: [ButtonDirective, ReasonDialog, TranslatePipe, UpcomingUnknown],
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
      (click)="ask()"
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
      @if (note(); as note) {
        <span class="mt-2 block font-medium text-warning" data-testid="block-note">
          {{ note.key | t: note.params }}
        </span>
      }
      <!-- In place before the number comes: a region that comes with its text is often not read. Not
      the Announcer's, which is outside this aria-modal dialog, where some browsers hide it. -->
      <div role="status">
        @if (asked() === 'block' && stated(); as stated) {
          @let count = stated.known();
          @if (count === null) {
            <app-upcoming-unknown class="mt-2" [upcoming]="stated" />
          } @else if (count > 0) {
            <span class="mt-2 block font-medium text-warning" data-testid="block-upcoming">
              {{ 'block.upcoming' | t: { count } }}
            </span>
          }
        }
      </div>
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
  /** What it adds about this one profile, in either direction; most have nothing of their own. */
  readonly notes = input<BlockNotes>();
  /**
   * The card's Блокування, or its lifting: the direction is what its dialog was opened on. The
   * profile may change behind an open dialog, and must not turn the decision round.
   */
  readonly action = input.required<ReasonAction<BlockDirection>>();

  /**
   * How many Записи the profile still has ahead of it, read at each opening of the dialog that
   * blocks; `null` for a Клієнт, whose dialog states no number.
   *
   * Блокування itself cancels nothing — that is the rule, not an omission — so the dialog says so
   * with the number in hand, and the масове скасування stays a separate, deliberate press
   * afterwards. Nothing is said of none, and nothing when lifting: that puts those Записи back in a
   * profile that can be reached again. A number that is not known is no «none», so the dialog says
   * that, and the Блокування does not wait for it.
   *
   * That press is on the banner of the card, never in this dialog: the Записи of a profile that is
   * still active are not to be cancelled all at once, and admin-api refuses it.
   */
  readonly upcoming = input<UpcomingCount | null>(null);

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

  /**
   * The note of that way. It follows the card while the dialog is open and is kept once it closes,
   * so that the answer neither adds nor takes away a sentence as the dialog fades out.
   */
  protected readonly note = linkedSignal<
    { open: boolean; now: BlockNotes[BlockDirection] },
    BlockNotes[BlockDirection]
  >({
    source: () => ({ open: this.action().open(), now: this.notes()?.[this.asked()] ?? null }),
    computation: ({ open, now }, before) => (open || !before ? now : before.value),
  });

  /** The number as the dialog states it: a Блокування has it read again as the dialog fades out. */
  protected readonly stated = computed(() => {
    const upcoming = this.upcoming();
    return upcoming && upcomingInDialog(upcoming, () => this.action().open());
  });

  protected readonly openLabelKey = computed(() => COPY[this.offered()].open);
  protected readonly titleKey = computed(() => COPY[this.asked()].title);
  protected readonly messageKey = computed(() => this.messages()[this.asked()]);
  protected readonly confirmLabelKey = computed(() => COPY[this.asked()].confirm);

  protected ask(): void {
    const direction = this.offered();
    if (direction === 'block') {
      this.upcoming()?.read();
    }
    this.action().ask(direction);
  }
}
