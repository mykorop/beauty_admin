import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { AuditEntry } from '../../core/api/audit.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { ScrollRegion } from '../scroll-region';
import { auditAffectedLinesOf, auditChangeLinesOf } from './audit-changes';

/**
 * What one Журнал дій entry did: the old and new value of every changed field — in full, PII
 * included — the reason, and for a bulk action everything it touched. Shared by the «Історія» tab
 * of a card and the «Журнал дій» screen, so the two cannot word the same row differently.
 */
@Component({
  selector: 'app-audit-entry-details',
  imports: [NgTemplateOutlet, RouterLink, ScrollRegion, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'audit-entry-details' },
  template: `
    <ng-template #labelled let-label>
      @for (piece of label; track $index) {
        @if (piece.link; as link) {
          <a
            class="font-medium text-accent hover:underline"
            data-testid="history-client"
            [routerLink]="link"
            >{{ piece.text }}</a
          >
        } @else {
          <span>{{ piece.text }}</span>
        }
      }
    </ng-template>
    @if (changes().length > 0) {
      <div class="audit-changes-scroll" [appScrollRegion]="'auditLog.details' | t">
        <table class="audit-changes w-full table-fixed text-left">
          <thead class="text-xs text-muted">
            <tr>
              <th class="w-1/4 py-1 font-normal">{{ 'history.field' | t }}</th>
              <th class="py-1 font-normal">{{ 'history.before' | t }}</th>
              <th class="py-1 font-normal">{{ 'history.after' | t }}</th>
            </tr>
          </thead>
          <tbody>
            @for (change of changes(); track change.field) {
              <tr class="border-t border-divider align-top" data-testid="history-change">
                <td class="py-1 pr-3">
                  <ng-container
                    *ngTemplateOutlet="labelled; context: { $implicit: change.label }"
                  />
                </td>
                <td class="py-1 pr-3 break-words whitespace-pre-line text-muted">
                  {{ change.before }}
                </td>
                <td class="py-1 break-words whitespace-pre-line">{{ change.after }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
    @if (entry().reason; as reason) {
      <p class="mt-2 whitespace-pre-line text-muted" data-testid="history-reason">{{
        'history.reason' | t: { reason }
      }}</p>
    }
    @if (affected().length > 0) {
      <div class="mt-2" data-testid="history-affected">
        <p class="text-muted">{{ 'history.affected' | t: { count: affected().length } }}</p>
        <ul class="mt-1 list-inside list-disc">
          @for (entity of affected(); track entity.key) {
            <li data-testid="history-affected-entity">
              <ng-container *ngTemplateOutlet="labelled; context: { $implicit: entity.label }" />
            </li>
          }
        </ul>
      </div>
    }
  `,
})
export class AuditEntryDetails {
  private readonly i18n = inject(I18nService);

  readonly entry = input.required<AuditEntry>();
  /** The clock of the screen the entry stands on: its own time is dated on it too. */
  readonly timezone = input.required<string>();
  protected readonly changes = computed(() =>
    auditChangeLinesOf(this.i18n, this.entry(), this.timezone()),
  );
  protected readonly affected = computed(() =>
    auditAffectedLinesOf(this.i18n, this.entry(), this.timezone()),
  );
}
