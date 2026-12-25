import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { type Feed, feed, type FeedPage } from './feed';

const EVENING = '2026-12-16T18:00:00.000Z';
const NOON = '2026-12-16T10:00:00.000Z';

describe('feed, back to which moment it has been searched', () => {
  /** Every page asked for so far, in order; a spec answers or refuses each itself. */
  let reads: Subject<FeedPage<string>>[];
  const query = signal('failed');
  let log: Feed<string>;

  const answer = (page: FeedPage<string>, read = reads.at(-1)!): void => {
    read.next(page);
    read.complete();
  };

  beforeEach(() => {
    reads = [];
    query.set('failed');
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    log = TestBed.runInInjectionContext(() =>
      feed<string, string>({
        query,
        read: () => {
          const read = new Subject<FeedPage<string>>();
          reads.push(read);
          return read;
        },
      }),
    );
    TestBed.tick();
  });

  it('is what the last page says, a page without rows too, and nothing once nothing is left', () => {
    expect(log.searchedTo()).toBeNull();

    answer({ items: [], nextCursor: 'next-1', searchedTo: EVENING });
    expect(log.searchedTo()).toBe(EVENING);

    log.loadMore();
    expect(log.searchedTo()).toBe(EVENING);
    answer({ items: [], nextCursor: 'next-2', searchedTo: NOON });
    expect(log.searchedTo()).toBe(NOON);

    log.loadMore();
    answer({ items: ['a1'], nextCursor: null, searchedTo: null });
    expect(log.searchedTo()).toBeNull();
  });

  it('is nothing after a page that does not say it', () => {
    answer({ items: [], nextCursor: 'next-1', searchedTo: EVENING });
    log.loadMore();
    answer({ items: [], nextCursor: 'next-2' });

    expect(log.searchedTo()).toBeNull();
    expect(log.hasMore()).toBeTrue();
  });

  it('goes with its list when the question changes, and a page of the old one does not bring it', () => {
    answer({ items: [], nextCursor: 'next-1', searchedTo: EVENING });
    log.loadMore();
    const late = reads.at(-1)!;

    query.set('rejected');
    TestBed.tick();
    expect(log.searchedTo()).toBeNull();

    answer({ items: [], nextCursor: 'late', searchedTo: NOON }, late);
    expect(log.searchedTo()).toBeNull();
  });

  it('stays under «Оновити» until its first page has come, and when that is refused', () => {
    answer({ items: [], nextCursor: 'next-1', searchedTo: NOON });

    log.reload();
    expect(log.searchedTo()).toBe(NOON);
    reads.at(-1)!.error(new Error('Network error'));
    expect(log.searchedTo()).toBe(NOON);

    log.reload();
    answer({ items: [], nextCursor: 'next-1', searchedTo: EVENING });
    expect(log.searchedTo()).toBe(EVENING);
  });
});
