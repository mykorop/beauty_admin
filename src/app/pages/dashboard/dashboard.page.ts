import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Button } from 'primeng/button';
import type { Subscription } from 'rxjs';
import { StatsClient, type BasicStats } from '../../core/api/stats.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { announceLoads } from '../../shared/announcer';
import { formatBuiltAt } from '../../shared/built-at';
import { countFormat } from '../../shared/count';
import { ShownDashboard } from '../../shared/profile-table/shown-dashboard';
import { dashboardGroups } from './dashboard-tiles';
import { DetailedStatsSection } from './detailed-stats.section';

/**
 * «Базові показники» — the screen the Адміністратор платформи lands on after signing in: the size
 * of the platform in four groups of four figures, and every figure a way into the list behind it.
 *
 * The backend tallies them by the rules of the three tables, but their route has its own copy of the
 * listings, and «Оновити» rebuilds only that copy. So `ShownDashboard` is told how old the figures
 * on the screen are, and a list opened after them is rebuilt when it is older. What the tiles mean
 * and where they lead is `dashboard-tiles.ts`, which has the spec. Below them sits the Детальна
 * статистика (`detailed-stats.section.ts`), which is computed only on demand.
 */
@Component({
  selector: 'app-dashboard-page',
  imports: [Button, DetailedStatsSection, NgTemplateOutlet, RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.page.html',
  host: { class: 'dashboard' },
})
export class DashboardPage {
  private readonly client = inject(StatsClient);
  private readonly i18n = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly shownDashboard = inject(ShownDashboard);

  private readonly stats = signal<BasicStats | null>(null);
  protected readonly loading = signal(false);
  protected readonly failed = signal(false);

  protected readonly groups = computed(() => {
    const stats = this.stats();
    return stats ? dashboardGroups(stats) : [];
  });

  /** Writes the figure of a tile as the figures of the Детальна статистика below are written. */
  protected readonly formatCount = computed(() => countFormat(this.i18n.locale()));

  protected readonly builtAt = computed(() => formatBuiltAt(this.stats()?.builtAt, this.i18n.locale()));

  private loadSubscription: Subscription | undefined;

  constructor() {
    announceLoads(() => {
      if (this.loading()) {
        return null;
      }
      if (this.failed()) {
        // A refused «Оновити» leaves the figures that were there, and its toast tells it.
        return this.stats() ? null : 'dashboard.failed';
      }
      return this.stats() && 'announce.loaded';
    });
    this.load(false);
  }

  protected refresh(): void {
    this.load(true);
  }

  private load(refresh: boolean): void {
    this.loading.set(true);
    this.failed.set(false);
    // A refresh outruns whatever load is still in flight; the older answer must not land after it.
    this.loadSubscription?.unsubscribe();
    this.loadSubscription = this.client
      .basic({ refresh })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (stats) => {
          this.stats.set(stats);
          this.shownDashboard.record(stats.builtAt);
          this.loading.set(false);
        },
        // The interceptor has already worded the refusal as a toast; figures already shown stay.
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }
}
