import type { HttpContext } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { catchError, defaultIfEmpty, EMPTY, map, type Observable, tap, throwError } from 'rxjs';
import { ApiError, EDIT_CONFLICT_CODE, PROFILE_NOT_BLOCKED_CODE } from '../../core/api/api-error';
import { type BlockDirection, ProfileClient } from '../../core/api/profile.client';
import { readAnewOn } from '../read-anew';
import type { SentAction } from '../sent-action';
import { type CardFailure, cardFailure, CardLifetime } from './card-lifetime';
import type {
  ActionEnd,
  CardAdapter,
  CardHeader,
  Loaded,
  OvertakenAction,
  Versioned,
} from './profile-card.model';

type Shown = Loaded<Versioned, unknown>;

/**
 * The openings of one profile card, whatever its kind, and what each of them has read. Provided by
 * `ProfileCard` next to its `CardLifetime`, so it lives as long as the card does.
 *
 * Every id the card is handed opens it anew: nothing asked for before can land on the new opening,
 * and what it keeps — the profile, the refusal — starts over. The profile is written here and
 * nowhere else: by the read of the opening, by the answer to each change sent through here, which
 * becomes the card before the sender hears of it, and by a read in the background once the panel
 * knows that the profile has moved (`refresh`). The changes are cold, and each belongs to the opening
 * it was made for: an answer that comes after it still reaches the sender, and never the card.
 */
@Injectable()
export class CardStore {
  private readonly lifetime = inject(CardLifetime);
  private readonly profiles = inject(ProfileClient);

  private adapter: CardAdapter<unknown, Versioned, unknown> | null = null;
  private readonly openings = signal(0);
  private readonly revisions = signal(0);
  private readonly current = this.lifetime.state<Shown | null>(null);
  private readonly failed = this.lifetime.state<CardFailure | null>(null);
  /** The read in the background, one at a time. */
  private readonly background = this.lifetime.nested();

  /** `null` until the opening has read its profile. */
  readonly loaded = this.current.asReadonly();
  /** Why the opening has nothing to show. */
  readonly failure = this.failed.asReadonly();
  /** Which opening this is: another number for each, never one again. */
  readonly opening = this.openings.asReadonly();
  /** `LoadedCard.revision`. It goes on from one opening to the next, but nothing late raises it. */
  readonly revision = this.revisions.asReadonly();

  /**
   * Opens the card on the profile `ids` name, as `adapter` reads it — anew: nothing asked for
   * before can land on it.
   */
  open(adapter: CardAdapter<unknown, Versioned, unknown>, ids: unknown): void {
    this.adapter = adapter;
    this.openings.update((openings) => openings + 1);
    this.lifetime.renew();
    this.lifetime.run(adapter.read(ids), {
      next: (loaded) => this.current.set(loaded),
      error: (error) => this.failed.set(cardFailure(error)),
    });
  }

  /**
   * Lays a Блокування, or lifts the one the card shows — the way the dialog asked, whatever state the
   * card has taken in since it opened. If the card shows none by then, no lifting is sent, for it
   * could end one laid since, unseen: it is refused as admin-api would refuse it. Answers with the
   * header the answer makes.
   */
  block(direction: BlockDirection, reason: string, context?: HttpContext): Observable<CardHeader> {
    const shown = this.current();
    const adapter = this.adapter;
    if (!shown || !adapter) {
      return EMPTY;
    }
    const scope = adapter.scope(shown);
    const blockedAt = adapter.header(shown).blocked?.at;
    let request: Observable<Versioned>;
    if (direction === 'block') {
      request = this.profiles.block(scope, reason, context);
    } else if (blockedAt) {
      request = this.profiles.unblock(scope, { reason, blockedAt }, context);
    } else {
      request = throwError(
        () => new ApiError(PROFILE_NOT_BLOCKED_CODE, 'The card shows no Блокування to lift', 409),
      );
    }
    return this.accept(request).pipe(map((profile) => adapter.header({ ...shown, profile })));
  }

  /**
   * Saves an edit of the Профіль under the `updatedAt` the card shows, where the kind has one. When
   * somebody else has saved since, the sender hears of it at once, and the card, unless it has opened
   * anew, reads what stands now behind the form.
   */
  update(change: { patch: object; reason?: string }, context?: HttpContext): Observable<Versioned> {
    const shown = this.current();
    const path = shown && this.adapter?.scope(shown).capabilities.profileEdit;
    if (!shown || !path) {
      return EMPTY;
    }
    const lasts = this.lifetime.thisOpening();
    return this.accept(
      this.profiles.update<Versioned>(
        path,
        { updatedAt: shown.profile.updatedAt, ...change },
        context,
      ),
    ).pipe(
      tap({
        error: (error: unknown) => {
          if (lasts() && error instanceof ApiError && error.code === EDIT_CONFLICT_CODE) {
            this.refresh();
          }
        },
      }),
    );
  }

  /** Reads the profile again. */
  reload(): Observable<Versioned> {
    const shown = this.current();
    const reload = shown && this.adapter?.reload(shown);
    return reload ? this.accept(reload) : EMPTY;
  }

  /**
   * Reads the profile again in the background: the panel knows that it has moved, and the card
   * would go on under old values and an old `updatedAt`. Sent for the opening of the card, so a tab
   * left at once does not drop it. Nobody waits for it: a failure changes nothing and is not told.
   * Any other answer that becomes the card meanwhile is the newer one, and drops it; so does a later
   * read of this kind. What moved the profile has already happened, so the revision grows at once.
   */
  refresh(): void {
    const shown = this.current();
    const read = shown && this.adapter?.reload(shown, { inBackground: true });
    if (read) {
      this.revise();
      this.background.renew();
      this.background.run(read, { next: (profile) => this.show(() => profile) });
    }
  }

  /** Any other change of the profile: `request`'s answer, folded into the profile, becomes the card. */
  change<T>(
    request: Observable<T>,
    fold: (profile: Versioned, answer: T) => Versioned,
  ): Observable<T> {
    const lasts = this.lifetime.thisOpening();
    return request.pipe(
      tap((answer) => {
        if (lasts()) {
          this.background.renew();
          this.show((profile) => fold(profile, answer));
          this.revise();
        }
      }),
    );
  }

  /**
   * An action that somebody else may have taken first, or closed the profile to. After a refusal
   * that says so (`codes`) the profile is read again and becomes the card, before the sender hears
   * how the action has ended: `overtaken` once nothing is left for it to do. While the profile still
   * is what the action was meant for, or could not be read, the refusal stands, and is worded here,
   * for its request has left it unsaid. Once the card has been left nothing is read any more.
   */
  attempt<T>(
    request: Observable<T>,
    sent: SentAction,
    { codes, overtaken }: OvertakenAction<Versioned>,
  ): Observable<ActionEnd<T>> {
    const shown = this.current();
    const adapter = this.adapter;
    if (!shown || !adapter) {
      return EMPTY;
    }
    const lasts = this.lifetime.thisOpening();
    const readAnew = (refusal: ApiError): Observable<ActionEnd<T>> =>
      (lasts() ? this.accept(adapter.reload(shown, { inBackground: true })) : EMPTY).pipe(
        catchError(() => EMPTY),
        map((profile) => overtaken({ profile, header: adapter.header({ ...shown, profile }) })),
        defaultIfEmpty(null),
        map((told) => {
          if (!told || (told !== 'refusal' && 'refusedAs' in told)) {
            sent.refuse(told?.refusedAs ?? refusal.code);
            throw refusal;
          }
          if (told === 'refusal') {
            sent.refuse(refusal.code);
            return { overtaken: true, toast: null };
          }
          return { overtaken: true, toast: told };
        }),
      );

    return request.pipe(
      // Not every action answers with the profile, and one whose answer was lost may be done.
      tap({
        next: () => lasts() && this.revise(),
        error: (error: unknown) =>
          error instanceof ApiError && error.mayBeDone && lasts() && this.revise(),
      }),
      map((answer): ActionEnd<T> => ({ overtaken: false, answer })),
      readAnewOn(codes, readAnew),
    );
  }

  /** The answer becomes the card — header and every tab — before the sender hears of it. */
  private accept(request: Observable<Versioned>): Observable<Versioned> {
    return this.change(request, (_profile, answer) => answer);
  }

  private revise(): void {
    this.revisions.update((revisions) => revisions + 1);
  }

  private show(next: (profile: Versioned) => Versioned): void {
    this.current.update((shown) => shown && { ...shown, profile: next(shown.profile) });
  }
}
