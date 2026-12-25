import type { HttpContext } from '@angular/common/http';
import type { Signal, Type } from '@angular/core';
import type { Routes } from '@angular/router';
import type { Observable } from 'rxjs';
import type { BlockDirection, ProfileReadOptions } from '../../core/api/profile.client';
import type { TranslationParams } from '../../i18n/i18n.service';
import type { TranslationKey } from '../../i18n/translations';
import type { UpcomingCount } from '../appointments/upcoming-count';
import type { DoneToast } from '../done-toast';
import type { SentAction } from '../sent-action';
import type { CardScope } from './card-scope';

/** A profile edited under the `updatedAt` it was read with — every kind of them has one. */
export type Versioned = { updatedAt: string | null };

/** What one opening of a card has read: the profile, and what it sits inside (`null` for nothing). */
export type Loaded<P, C> = { profile: P; context: C };

/** How a state tag is coloured — PrimeNG's own severities. */
export type TagSeverity = 'success' | 'secondary' | 'info' | 'warn' | 'danger';

/**
 * The card a profile sits inside, as the header names it: the Салон of a Майстер салону — a link,
 * for it is a card of its own — or the one a Незалежний майстер has since left.
 *
 * `presentCard` is set on the card of a Майстер who has left the Салон, and leads to the one he has
 * today; `null` while he is on its Ростер.
 */
export type CardContext =
  | { kind: 'salon'; salonId: string; name: string; presentCard: string[] | null }
  | { kind: 'formerSalon'; name: string; leftAt: string | null };

/**
 * What the dialog of each direction of a Блокування adds about this one profile to the text of its
 * kind (`BlockMessages`); `null` where there is nothing to add.
 */
export type BlockNotes = Record<
  BlockDirection,
  { key: TranslationKey; params: TranslationParams } | null
>;

/** Everything the card draws above its tabs, as one kind of profile describes itself. */
export type CardHeader = {
  title: string;
  /** What the dialogs call the profile. */
  subject: string;
  /** The state tag. */
  tag: { labelKey: TranslationKey; severity: TagSeverity };
  /** Nothing about it is a warning: the future Записи it still has are no concern of the banner. */
  active: boolean;
  /** A Власник-майстер: always on the Ростер, never removable from it. */
  owner: boolean;
  context: CardContext | null;
  /**
   * Read-only for good: the profile is Видалений — or, for a Майстер салону, his Салон is.
   * `bannerKey` words the banner where the kind's own copy would be untrue of this profile.
   */
  deleted: { at: string | null; bannerKey?: TranslationKey } | null;
  blocked: { at: string | null; reason: string | null } | null;
  /** Only a Салон has any: a Блокування of the Основний reaches its Власник in his other Салони. */
  blockNotes?: BlockNotes;
};

/**
 * One kind of profile, as its card reads and describes it — all a new kind of card has to write.
 * A root service, and stateless: which profile is open, and what came back, is the card's own.
 *
 * Declared with methods, so that a kind's own adapter stands in for any other's.
 */
export interface CardAdapter<I, P extends Versioned, C> {
  /**
   * Reads what `ids` name: the profile and what it sits inside, together — both land, or the card
   * fails. A read may answer nothing and send the reader to where the profile really is.
   */
  read(ids: I): Observable<Loaded<P, C>>;
  /**
   * Reads the profile alone again — what its owner saved meanwhile, after an edit conflict. A read
   * in the background (`CardStore.refresh`) answers nothing where this one would send the reader to
   * another card.
   */
  reload(loaded: Loaded<P, C>, options?: ProfileReadOptions): Observable<P>;
  header(loaded: Loaded<P, C>): CardHeader;
  scope(loaded: Loaded<P, C>): CardScope;
}

/** A tab of a card: its address under the card, its label, and the screen behind it. */
export type CardTab = {
  path: string;
  labelKey: TranslationKey;
  load: () => Promise<Type<unknown>>;
};

/**
 * What the dialog of a Блокування, and of its lifting, says will happen: who can no longer do what,
 * what stays, and who reads the reason.
 */
export type BlockMessages = Record<BlockDirection, TranslationKey>;

/**
 * One kind of profile card: its adapter, its tabs, the way back and the words that are its own. The
 * card itself — header, banners, Блокування, «не знайдено» — is the same for every kind.
 */
export type ProfileCardKind<I, P extends Versioned, C> = {
  adapter: Type<CardAdapter<I, P, C>>;
  /** In the order of the strip; the first is where the card opens. */
  tabs: readonly CardTab[];
  back: {
    /**
     * Where the way back leads — the list, or the Ростер of the Салон in the address. Told by the
     * ids alone: it is offered before the profile is read, and when there is none.
     */
    link(ids: I): string;
    labelKey: TranslationKey;
  };
  copy: {
    notFound: TranslationKey;
    /** The Видалений banner, with the moment it happened — and without it, for rows that lack one. */
    deletedBanner: TranslationKey;
    deletedBannerNoDate: TranslationKey;
    /** `null` for a kind that is never blocked. */
    blockedBanner: TranslationKey | null;
    /** `null` where `blockedBanner` is. */
    blockMessages: BlockMessages | null;
    /** How «Історія» says nothing happened yet, where the kind words it its own way. */
    historyEmpty?: TranslationKey;
  };
};

/** The routes of a card, built from its tabs: each under its own address. */
export function cardRoutes(tabs: readonly CardTab[]): Routes {
  return [
    { path: '', pathMatch: 'full', redirectTo: tabs[0].path },
    ...tabs.map(({ path, load }) => ({ path, loadComponent: load })),
    // A mistyped tab stays on the card instead of falling through to the app's wildcard.
    { path: '**', redirectTo: tabs[0].path },
  ];
}

/** How an action that somebody else may have taken first tells that by the profile (`attempt`). */
export type OvertakenAction<P> = {
  /** The refusals that say so. The request of the action leaves them unsaid (`SILENT_ERROR_CODES`). */
  codes: readonly string[];
  /**
   * Whether the profile, read again after one of them, leaves the action nothing to do, and how that
   * is told: in words of its own, or in those of the refusal. `null` while it still is what the
   * action was meant for; `refusedAs` where that is so, but the profile calls for other words than
   * the refusal's: those of `error.<refusedAs>`.
   */
  overtaken: (fresh: {
    profile: P;
    header: CardHeader;
  }) => DoneToast | 'refusal' | { refusedAs: string } | null;
};

/** How such an action has ended: with its answer, or overtaken; `toast` is `null` once it is told. */
export type ActionEnd<T> =
  { overtaken: false; answer: T } | { overtaken: true; toast: DoneToast | null };

/**
 * The profile a card has loaded, as its tabs are given it (`loadedCard`). There is no profile to
 * miss: a tab exists only inside a loaded card, and a new opening builds every tab anew.
 *
 * Nothing outside writes the profile. Every change of it is a request made here whose answer
 * becomes the card — header and every tab — before the sender hears of it. The requests are cold, and
 * the card binds each to the opening it was made in: an answer that lands after the card has moved on
 * leaves it alone, whichever profile it is about. The sender still hears of it: an action and a save
 * go on to their end (`sentActions`). Only `refresh` sends at once.
 */
export type LoadedCard<P, C> = {
  readonly profile: Signal<P>;
  /** What the profile sits inside: the Салон of a Майстер салону; `null` for every other kind. */
  readonly context: Signal<C>;
  readonly scope: Signal<CardScope>;
  /** What the dialogs call the profile (`CardHeader`), and the toasts once its card has been left. */
  readonly subject: Signal<string>;
  /**
   * Grows whenever the card learns that something has happened to the profile: with each answer that
   * becomes the card, each `refresh`, and each action through `attempt` that is done or may be. By it
   * the open «Історія» is read anew. What a tab saves past the card, as a послуга, does not raise it.
   */
  readonly revision: Signal<number>;
  /**
   * How many Записи the profile still has ahead of it, as the header states it. An action over one
   * of them has it read again; a масове скасування has the open list of them read again.
   */
  readonly upcoming: UpcomingCount;
  /**
   * Saves an edit of the Профіль under the `updatedAt` the card shows: if the owner saved since,
   * the backend refuses with `EDIT_CONFLICT` instead of overwriting that save.
   */
  update(change: { patch: Partial<P>; reason?: string }, context?: HttpContext): Observable<P>;
  /** Reads the profile again — what was saved meanwhile, after an edit conflict. */
  reload(): Observable<P>;
  /**
   * Says that an action has moved the profile and has not answered with it: the card reads it again
   * in the background, also when the tab that says so is left at once.
   */
  refresh(): void;
  /**
   * Any other change of the profile: the answer to `request`, folded into it, becomes the card. An
   * answer that is only a part of the profile is followed by a `refresh`.
   */
  change<T>(request: Observable<T>, fold: (profile: P, answer: T) => P): Observable<T>;
  /**
   * An action whose refusal may say that the profile has changed, so the same request cannot succeed:
   * the card then reads the profile again and shows it as it is now. The action ends as `overtaken` if
   * that leaves it nothing to do, and closes its dialog like a success. Otherwise it is refused, in
   * the words of the refusal or `refusedAs`: also when the read fails, and when the card was left
   * before it.
   */
  attempt<T>(
    request: Observable<T>,
    sent: SentAction,
    action: OvertakenAction<P>,
  ): Observable<ActionEnd<T>>;
};
