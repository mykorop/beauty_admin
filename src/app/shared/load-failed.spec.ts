import { signal } from '@angular/core';
import { defer, type Observable, of, Subject, throwError } from 'rxjs';
import { retriedOn } from './load-failed';

describe('retriedOn', () => {
  let answers: Observable<string>[];
  let asked: number;
  let shown: string[];
  const failed = signal(false);
  const retries = new Subject<void>();

  /** A read that gets the next of `answers` each time it is sent. */
  const read = defer(() => answers[asked++]);
  const refused = throwError(() => new Error('refused'));

  beforeEach(() => {
    answers = [];
    asked = 0;
    shown = [];
    failed.set(false);
  });

  const load = () =>
    read.pipe(retriedOn(retries, failed)).subscribe((answer) => shown.push(answer));

  it('says that the read was refused, and sends it again only when asked', () => {
    answers = [refused, refused, of('rows')];

    load();
    expect(failed()).toBeTrue();
    expect(asked).toBe(1);

    retries.next();
    expect(failed()).toBeTrue();
    expect(asked).toBe(2);

    retries.next();
    expect(failed()).toBeFalse();
    expect(shown).toEqual(['rows']);
  });

  it('shows no failure while it reads again, and sends nothing for another press meanwhile', () => {
    const slow = new Subject<string>();
    answers = [refused, slow];
    load();

    retries.next();
    retries.next();
    expect(failed()).toBeFalse();
    expect(asked).toBe(2);

    slow.next('rows');
    expect(shown).toEqual(['rows']);
  });

  it('hears of no press once whoever asked has gone', () => {
    answers = [refused, of('rows')];
    const loading = load();

    loading.unsubscribe();
    retries.next();

    expect(asked).toBe(1);
    expect(shown).toEqual([]);
  });
});
