import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import type { TableRun } from '../core/api/table-run.model';
import { runProgress, TABLE_RUN_POLL_MS, TableRunFollower } from './table-run';

const run = (overrides: Partial<TableRun> = {}): TableRun => ({
  runId: 'run-1',
  status: 'running',
  startedAt: '2026-09-23T09:00:00.000Z',
  finishedAt: null,
  scannedItems: 0,
  estimatedItems: null,
  errorCode: null,
  ...overrides,
});

describe('runProgress', () => {
  it('is the share of the estimated table read so far', () => {
    expect(runProgress(run({ scannedItems: 1250, estimatedItems: 5000 }))).toBe(25);
  });

  it('never claims to be done while the run is still reading', () => {
    // The estimate lags the table by hours, so the count can run past it.
    expect(runProgress(run({ scannedItems: 6000, estimatedItems: 5000 }))).toBe(99);
  });

  it('has no share without an estimate', () => {
    expect(runProgress(run({ scannedItems: 1250, estimatedItems: null }))).toBeNull();
    expect(runProgress(run({ scannedItems: 0, estimatedItems: 0 }))).toBeNull();
  });
});

describe('TableRunFollower', () => {
  type State = { run: TableRun | null; result: string | null };

  /** Every read of the state so far, in order; a spec answers or refuses each itself. */
  let reads: Subject<State>[];
  let starts: Subject<TableRun>[];
  let runs: TableRunFollower<State>;

  const answer = (state: State) => {
    const read = reads.at(-1)!;
    read.next(state);
    read.complete();
  };
  const refuse = () => reads.at(-1)!.error(new Error('Network error'));

  const reading: State = { run: run({ scannedItems: 400 }), result: 'before' };
  const ended: State = { run: run({ status: 'succeeded' }), result: 'after' };

  beforeEach(() => {
    jasmine.clock().install();
    reads = [];
    starts = [];
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    runs = TestBed.runInInjectionContext(
      () =>
        new TableRunFollower<State>({
          read: () => {
            const read = new Subject<State>();
            reads.push(read);
            return read;
          },
          start: () => {
            const start = new Subject<TableRun>();
            starts.push(start);
            return start;
          },
        }),
    );
  });

  afterEach(() => jasmine.clock().uninstall());

  it('is loading until its first read is answered or refused, and again after the next load', () => {
    // Before the first load too: the screen is drawn without an answer already.
    expect(runs.loading()).toBeTrue();
    runs.load();
    expect(runs.loading()).toBeTrue();
    refuse();
    expect(runs.loading()).toBeFalse();

    // A check has a message of its own on screen.
    runs.checkAgain();
    jasmine.clock().tick(0);
    expect(runs.loading()).toBeFalse();

    runs.load();
    expect(runs.loading()).toBeTrue();
    answer({ run: null, result: null });
    expect(runs.loading()).toBeFalse();
  });

  it('is loaded once a read has brought what there is, and not by a run that is followed', () => {
    runs.load();
    expect(runs.loaded()).toBeFalse();
    refuse();
    expect(runs.loaded()).toBeFalse();

    // Started over nothing read: there is a run to follow, and still nothing to show.
    runs.start();
    starts.at(-1)!.next(run());
    expect(runs.loaded()).toBeFalse();
    jasmine.clock().tick(TABLE_RUN_POLL_MS);
    answer(ended);
    expect(runs.loaded()).toBeFalse();

    runs.load();
    refuse();
    runs.checkAgain();
    jasmine.clock().tick(0);
    answer(ended);
    expect(runs.loaded()).toBeTrue();
  });

  /** A run found under way on landing, whose first poll is refused. */
  const failPoll = () => {
    runs.load();
    answer(reading);
    jasmine.clock().tick(TABLE_RUN_POLL_MS);
    refuse();
  };

  it('stops polling on the first refusal, the state it last read still there', () => {
    failPoll();
    jasmine.clock().tick(5 * TABLE_RUN_POLL_MS);

    expect(reads.length).toBe(2);
    expect(runs.followFailed()).toBeTrue();
    expect(runs.checking()).toBeFalse();
    expect(runs.state()).toEqual(reading);
  });

  it('checks again at once, and shows what a run that ended meanwhile has left', () => {
    failPoll();

    runs.checkAgain();
    jasmine.clock().tick(0);

    // The question is out: the message, its action and the last result wait for the answer.
    expect(reads.length).toBe(3);
    expect(runs.checking()).toBeTrue();
    expect(runs.followFailed()).toBeTrue();
    expect(runs.busy()).toBeTrue();
    expect(runs.state()).toEqual(reading);

    answer(ended);
    jasmine.clock().tick(5 * TABLE_RUN_POLL_MS);

    expect(runs.state()).toEqual(ended);
    expect(runs.followFailed()).toBeFalse();
    expect(runs.checking()).toBeFalse();
    expect(runs.busy()).toBeFalse();
    expect(reads.length).toBe(3);
    expect(starts.length).toBe(0);
  });

  it('checks again and goes on polling a run that still reads', () => {
    failPoll();

    runs.checkAgain();
    jasmine.clock().tick(0);
    answer({ ...reading, run: run({ scannedItems: 900 }) });

    expect(runs.followFailed()).toBeFalse();
    expect(runs.checking()).toBeFalse();
    expect(runs.busy()).toBeTrue();
    expect(runs.run()?.scannedItems).toBe(900);

    jasmine.clock().tick(TABLE_RUN_POLL_MS);
    expect(reads.length).toBe(4);
    answer(ended);

    expect(runs.state()).toEqual(ended);
    expect(starts.length).toBe(0);
  });

  it('leaves everything where it was when the check is refused too', () => {
    failPoll();

    runs.checkAgain();
    jasmine.clock().tick(0);
    refuse();
    jasmine.clock().tick(5 * TABLE_RUN_POLL_MS);

    expect(runs.followFailed()).toBeTrue();
    expect(runs.loadFailed()).toBeFalse();
    expect(runs.checking()).toBeFalse();
    expect(runs.state()).toEqual(reading);
    expect(reads.length).toBe(3);
  });

  it('asks once, however often it is pressed while the answer is on its way', () => {
    failPoll();

    runs.checkAgain();
    jasmine.clock().tick(0);
    runs.checkAgain();
    jasmine.clock().tick(0);

    expect(reads.length).toBe(3);
  });

  it('checks again after a first load that failed, and finds the result stored before', () => {
    runs.load();
    refuse();
    expect(runs.loadFailed()).toBeTrue();

    runs.checkAgain();
    jasmine.clock().tick(0);
    expect(runs.loadFailed()).toBeTrue();
    expect(runs.checking()).toBeTrue();
    // Nothing is known of a run yet: starting one has to wait for the answer.
    expect(runs.busy()).toBeTrue();
    refuse();
    expect(runs.loadFailed()).toBeTrue();
    expect(runs.followFailed()).toBeFalse();

    runs.checkAgain();
    jasmine.clock().tick(0);
    answer(ended);
    jasmine.clock().tick(5 * TABLE_RUN_POLL_MS);

    expect(runs.loadFailed()).toBeFalse();
    expect(runs.busy()).toBeFalse();
    expect(runs.state()).toEqual(ended);
    expect(reads.length).toBe(3);
    expect(starts.length).toBe(0);
  });

  it('drops the message of the failed poll once a start is answered', () => {
    failPoll();

    runs.start();
    expect(runs.followFailed()).toBeTrue();
    starts[0].next(run({ runId: 'run-2' }));

    expect(runs.followFailed()).toBeFalse();
    expect(runs.state()).toEqual({ ...reading, run: run({ runId: 'run-2' }) });
  });

  it('has news of a success only once a run it followed has ended well', () => {
    runs.load();
    answer(reading);
    expect(runs.justSucceeded()).toBeFalse();

    jasmine.clock().tick(TABLE_RUN_POLL_MS);
    answer(ended);
    expect(runs.justSucceeded()).toBeTrue();

    // The next run takes the news of the last one back, and a failure is no success.
    runs.start();
    starts[0].next(run({ runId: 'run-2' }));
    expect(runs.justSucceeded()).toBeFalse();
    jasmine.clock().tick(TABLE_RUN_POLL_MS);
    answer({ run: run({ runId: 'run-2', status: 'failed' }), result: 'after' });
    expect(runs.justSucceeded()).toBeFalse();
  });

  it('has the news too when a check after a failed poll finds that the run has succeeded', () => {
    failPoll();

    runs.checkAgain();
    jasmine.clock().tick(0);
    answer(ended);

    expect(runs.justSucceeded()).toBeTrue();
  });

  it('has no news of a run that had ended before the screen first read it', () => {
    runs.load();
    answer(ended);
    expect(runs.justSucceeded()).toBeFalse();

    // Nor when the first read failed and a check found it.
    runs.load();
    refuse();
    runs.checkAgain();
    jasmine.clock().tick(0);
    answer(ended);
    expect(runs.justSucceeded()).toBeFalse();
  });

  it('drops the news of one day with the next load', () => {
    runs.load();
    answer(reading);
    jasmine.clock().tick(TABLE_RUN_POLL_MS);
    answer(ended);

    runs.load();
    expect(runs.justSucceeded()).toBeFalse();
    answer({ run: run({ runId: 'run-2', status: 'succeeded' }), result: 'another day' });
    expect(runs.justSucceeded()).toBeFalse();
  });
});
