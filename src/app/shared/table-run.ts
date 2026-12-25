import { computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { exhaustMap, type Observable, type Subscription, takeWhile, timer } from 'rxjs';
import type { TableRun } from '../core/api/table-run.model';

/** How often a screen asks the backend how a run over the whole table is getting on. */
export const TABLE_RUN_POLL_MS = 2000;

/**
 * How far a run over the whole table has got, as a percentage of it — or `null` when there is no
 * estimate to take it of, and the screen shows the count alone. DynamoDB refreshes its estimate
 * every few hours, so the count can outrun it: a run still reading is at most 99%, never «done».
 */
export function runProgress(run: TableRun): number | null {
  if (!run.estimatedItems) {
    return null;
  }
  return Math.min(99, Math.floor((run.scannedItems / run.estimatedItems) * 100));
}

/** What the backend answers about a run: the latest run, beside whatever result its kind keeps. */
export type TableRunState = { run: TableRun | null };

/**
 * A run of work the backend does over the whole table, followed from the screen that asked for it
 * — the Детальна статистика on the dashboard, the gathering of a day's Записи on «Записи». Both are
 * followed the same way, so the way lives here once: read the latest state, start a run (the
 * backend hands back the one already under way instead of starting a second), and poll while it
 * reads — waiting out a slow answer rather than cancelling it, and stopping on the first refusal
 * instead of toasting one every two seconds. After a refusal the run may still be reading or may
 * have ended: `checkAgain` reads its state and starts nothing, while a start would read the whole
 * table once more if it had ended.
 *
 * What the state holds beside the run, and how the screen words it, stay the screen's own.
 *
 * Made in a component's field initializer: it takes the component's `DestroyRef`, so nothing it
 * starts outlives the screen.
 */
export class TableRunFollower<State extends TableRunState> {
  readonly state = signal<State | null>(null);
  /** The last read of the state was refused; the interceptor has already worded why. */
  private readonly readFailed = signal(false);
  /** The first answer is still out: nothing is known of a run yet, so none is started. */
  readonly loading = computed(() => this.state() === null && !this.readFailed());
  /** The state could not be read at all. */
  readonly loadFailed = computed(() => this.readFailed() && this.state() === null);
  /** Polling stopped on a refusal; `state` is what was read before it. */
  readonly followFailed = computed(() => this.readFailed() && this.state() !== null);
  private readonly starting = signal(false);
  /** Polling is under way, or `checkAgain` waits for its answer. */
  private readonly following = signal(false);

  readonly run = computed(() => this.state()?.run ?? null);
  readonly running = computed(() => this.run()?.status === 'running');
  /** A run was seen reading since the last `load`. */
  private readonly seenRunning = signal(false);
  /** A run followed here has succeeded: news, unlike a success the first read already found. */
  readonly justSucceeded = computed(() => this.seenRunning() && this.run()?.status === 'succeeded');
  /**
   * A read has brought what there is. Not once a run was seen reading: from then on the news is the
   * run's own, and `TableRunProgress` tells it.
   */
  readonly loaded = computed(() => this.state() !== null && !this.seenRunning());
  /** The button waits: a start is on its way, or the state is being polled or checked again. */
  readonly busy = computed(() => this.starting() || this.following());
  /** `checkAgain` is on its way; until it is answered, the failure it was asked over stands. */
  readonly checking = computed(() => this.following() && this.readFailed());
  readonly progress = computed(() => {
    const run = this.run();
    return run && this.running() ? runProgress(run) : null;
  });

  private readonly destroyRef = inject(DestroyRef);
  private loadSubscription: Subscription | undefined;
  private followSubscription: Subscription | undefined;
  /**
   * Bumped by every `load`: an answer to a start made before it belongs to a question the screen
   * no longer asks — another day, say — and is dropped.
   */
  private generation = 0;

  constructor(
    private readonly backend: {
      read: () => Observable<State>;
      start: () => Observable<TableRun>;
    },
  ) {}

  /** Reads the latest state from scratch, dropping whatever was read or followed before. */
  load(): void {
    this.generation += 1;
    this.loadSubscription?.unsubscribe();
    this.stopFollowing();
    this.state.set(null);
    this.seenRunning.set(false);
    this.readFailed.set(false);
    this.loadSubscription = this.backend
      .read()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (state) => {
          this.setState(state);
          if (state.run?.status === 'running') {
            this.follow();
          }
        },
        error: () => this.readFailed.set(true),
      });
  }

  /** Starts a run — or joins the one under way, which is what the backend answers with — and follows it. */
  start(): void {
    const generation = this.generation;
    this.starting.set(true);
    this.backend
      .start()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (run) => {
          this.starting.set(false);
          if (generation !== this.generation) {
            return;
          }
          this.readFailed.set(false);
          // The last result stays on screen while the new run reads.
          this.setState({ ...(this.state() as State), run });
          this.follow();
        },
        error: () => this.starting.set(false),
      });
  }

  /**
   * Reads the state again after a read that failed, and follows the run on if it still reads.
   * Starts nothing. What is on screen stays until the answer, and stays if this one fails too.
   */
  checkAgain(): void {
    if (!this.following()) {
      this.follow(0);
    }
  }

  private follow(firstReadIn = TABLE_RUN_POLL_MS): void {
    this.stopFollowing();
    this.following.set(true);
    this.followSubscription = timer(firstReadIn, TABLE_RUN_POLL_MS)
      .pipe(
        // A slow answer is waited for rather than cancelled by the next tick.
        exhaustMap(() => this.backend.read()),
        takeWhile((state) => state.run?.status === 'running', true),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (state) => {
          this.readFailed.set(false);
          this.setState(state);
        },
        // One toast, not one every two seconds: polling stops, and `checkAgain` resumes it.
        error: () => {
          this.following.set(false);
          this.readFailed.set(true);
        },
        complete: () => this.following.set(false),
      });
  }

  private setState(state: State): void {
    this.state.set(state);
    if (state.run?.status === 'running') {
      this.seenRunning.set(true);
    }
  }

  private stopFollowing(): void {
    this.followSubscription?.unsubscribe();
    this.following.set(false);
  }
}
