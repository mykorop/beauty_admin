import { type Observable, of, Subject, throwError } from 'rxjs';
import { ShownDashboard } from './shown-dashboard';

type List = { builtAt: string };

const listOf = (time: string): List => ({ builtAt: `2026-12-23T${time}:00.000Z` });

describe('a list opened after the dashboard', () => {
  let dashboard: ShownDashboard;
  /** What the list was asked for, in order: `true` is a rebuild. */
  let asked: boolean[];

  beforeEach(() => {
    dashboard = new ShownDashboard();
    asked = [];
  });

  /** Opens a list the backend holds as `kept` and hands over as `rebuilt` when told to rebuild it. */
  const open = (kept: Observable<List>, rebuilt: Observable<List>): List[] => {
    const shown: List[] = [];
    dashboard
      .rebuiltIfOlder(({ refresh }) => {
        asked.push(refresh);
        return refresh ? rebuilt : kept;
      })
      .subscribe((list) => shown.push(list));
    return shown;
  };

  it('is rebuilt when it is older, and only the rebuilt one is shown', () => {
    dashboard.record(listOf('10:25').builtAt);
    const rebuilt = new Subject<List>();

    const shown = open(of(listOf('10:24')), rebuilt);
    expect(shown).toEqual([]);

    rebuilt.next(listOf('10:26'));
    expect(shown).toEqual([listOf('10:26')]);
    expect(asked).toEqual([false, true]);
  });

  it('is asked for once when it is as old as the dashboard, or newer', () => {
    dashboard.record(listOf('10:25').builtAt);

    expect(open(of(listOf('10:25')), of(listOf('10:30')))).toEqual([listOf('10:25')]);
    expect(open(of(listOf('10:26')), of(listOf('10:30')))).toEqual([listOf('10:26')]);
    expect(asked).toEqual([false, false]);
  });

  it('is asked for once when no dashboard was shown', () => {
    expect(open(of(listOf('10:24')), of(listOf('10:30')))).toEqual([listOf('10:24')]);
    expect(asked).toEqual([false]);
  });

  it('is measured by the dashboard shown last', () => {
    dashboard.record(listOf('10:25').builtAt);
    dashboard.record(listOf('10:21').builtAt);

    open(of(listOf('10:24')), of(listOf('10:30')));
    expect(asked).toEqual([false]);

    dashboard.record(listOf('10:27').builtAt);
    open(of(listOf('10:24')), of(listOf('10:30')));
    expect(asked).toEqual([false, false, true]);
  });

  it('is shown as it came when the rebuilt one is older too', () => {
    dashboard.record(listOf('10:25').builtAt);

    expect(open(of(listOf('10:20')), of(listOf('10:24')))).toEqual([listOf('10:24')]);
    expect(asked).toEqual([false, true]);
  });

  it('is the older one when the rebuild is refused', () => {
    dashboard.record(listOf('10:25').builtAt);

    const refused = throwError(() => new Error('refused'));
    expect(open(of(listOf('10:24')), refused)).toEqual([listOf('10:24')]);
    expect(asked).toEqual([false, true]);
  });

  it('is not asked for again when the first request is refused', () => {
    dashboard.record(listOf('10:25').builtAt);
    const refusal = new Error('refused');
    let told: unknown;

    dashboard
      .rebuiltIfOlder(({ refresh }) => {
        asked.push(refresh);
        return throwError(() => refusal);
      })
      .subscribe({ error: (error: unknown) => (told = error) });

    expect(told).toBe(refusal);
    expect(asked).toEqual([false]);
  });
});
