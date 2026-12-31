import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
} from '@angular/core';
import { ButtonDirective } from 'primeng/button';
import type { CommissionProposal } from '../../core/api/salon-masters.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { moveFocus } from '../../shared/edit-focus';
import { formatPercent } from '../../shared/percent';
import { cardDates } from '../../shared/profile-card/loaded-card';
import type { CommissionWithdrawal } from './commission-withdrawal';

/**
 * A new Комісія that waits for an answer, in one line: who asks for it, how much and since when, and
 * who has to answer. One proposed from the panel has the button that takes it back. The same on the
 * card of a Майстер салону and in the form that may replace it.
 */
@Component({
  selector: 'app-commission-proposal',
  imports: [ButtonDirective, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-wrap items-center gap-x-3 gap-y-2 text-sm' },
  template: `
    <span [id]="textId()">{{ text() }}</span>
    @if (withdrawal().offered()) {
      <button
        pButton
        type="button"
        size="small"
        severity="secondary"
        data-testid="commission-withdraw"
        [outlined]="true"
        [label]="'salonMaster.commission.withdraw' | t"
        [attr.aria-describedby]="textId()"
        [disabled]="held()"
        [loading]="withdrawal().busy()"
        (click)="withdrawal().withdraw()"
      ></button>
    }
  `,
})
export class CommissionProposalLine {
  private readonly i18n = inject(I18nService);
  private readonly dates = cardDates();
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly proposal = input.required<CommissionProposal>();
  readonly withdrawal = input.required<CommissionWithdrawal>();
  /** The `id` of the text, without the button. */
  readonly textId = input.required<string>();
  /** Gets the focus when the button goes from under it (`handOverFocus`): something that stays. */
  readonly focusAfter = input.required<HTMLElement>();
  /** The form around it is being saved or reloaded. */
  readonly held = input(false);

  protected readonly text = computed(() => {
    const { percent, proposedBy, viaAdmin, proposedAt } = this.proposal();
    return this.i18n.t(`salonMaster.commission.waiting.${viaAdmin ? 'admin' : proposedBy}`, {
      percent: formatPercent(this.i18n.locale(), percent),
      date: this.dates.day(proposedAt),
    });
  });

  /**
   * Hands the focus on from the button that is about to go, often with the whole line. For the
   * component that draws the line: an effect of it runs before its template is updated, while the
   * button is still there, and one of the line itself would not run any more.
   */
  handOverFocus(): void {
    if (this.host.contains(this.document.activeElement)) {
      const target = this.focusAfter();
      target.tabIndex = -1;
      moveFocus(target, { preventScroll: true });
    }
  }
}
