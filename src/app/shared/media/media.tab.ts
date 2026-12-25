import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ButtonDirective } from 'primeng/button';
import { catchError, map, type Observable, Subject, throwError } from 'rxjs';
import { ApiError } from '../../core/api/api-error';
import { type Certificate, MediaClient, type ProfileMedia } from '../../core/api/media.client';
import { I18nService, type TranslationParams } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import type { TranslationKey } from '../../i18n/translations';
import { announceLoads } from '../announcer';
import { LoadFailed, retriedOn } from '../load-failed';
import { reasonAction } from '../reason-dialog/reason-action';
import { ReasonDialog } from '../reason-dialog/reason-dialog';
import { listLevel } from '../profile-card/card-lifetime';
import { LOADED_CARD } from '../profile-card/loaded-card';
import type { SentAction } from '../sent-action';
import { formatVenueDate } from '../venue-date';

/** What a confirmation is about, how it words itself, and how to tell that its target is gone. */
type MediaAsk = {
  titleKey: TranslationKey;
  messageKey: TranslationKey;
  /** What the texts name: the number of a photo, the title of a certificate. */
  params?: TranslationParams;
  /** The photo or avatar about to be destroyed, with its caption; a certificate has none here. */
  picture?: { url: string; captionKey: TranslationKey };
  destroy: (reason: string, sent: SentAction) => Observable<ProfileMedia>;
  /** Whether `media` still holds what is to be destroyed. */
  heldBy: (media: ProfileMedia) => boolean;
  /** How it is told that it was gone before the removal. */
  goneKey: TranslationKey;
  /** Without it the profile has another `updatedAt`: a photo, unlike the others, is on its row. */
  movesProfile?: true;
};

/** The content after a removal, or as read anew when its target was gone before it. */
type RemovalOutcome = { media: ProfileMedia; alreadyGone: boolean };

const certificateName = (certificate: Certificate): string =>
  certificate.title || certificate.certificateId;

/**
 * A day of a certificate as its owner typed it. It is stored as midnight UTC and is no moment, so
 * it is read in UTC: the clock of a venue west of Greenwich would give the day before.
 */
const certificateDay = (iso: string | null, locale: string): string =>
  formatVenueDate(iso, locale, 'UTC');

/**
 * «Фото й сертифікати» of a Салон or of a Незалежний майстер: the gallery, the avatar and the
 * certificates with the files behind them.
 *
 * Every action here is **irreversible** — the file is destroyed in Cloudinary, not unlinked — and
 * the tab says so before anything is clicked, not only inside the confirmation. There is no way to
 * add anything: uploading in the owner's place is deliberately impossible, and the backend has no
 * endpoint for it either.
 *
 * Whose content it is is the card's scope. A Видалений профіль is read-only here, as it is on every
 * other tab of its card: its content is readable and no longer anyone's to change, and a button
 * that only ever earns an error toast is worse than no button. The answer to every destroy is the
 * whole tab, so it redraws from what the backend says rather than from what the click hoped.
 */
@Component({
  selector: 'app-media',
  imports: [ButtonDirective, LoadFailed, ReasonDialog, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'moderation-page' },
  templateUrl: './media.tab.html',
})
export class MediaTab {
  private readonly client = inject(MediaClient);
  private readonly i18n = inject(I18nService);
  private readonly card = inject(LOADED_CARD);
  private readonly scope = this.card.scope;
  private readonly tabIsOpen = listLevel().thisOpening();

  protected readonly writable = computed(() => this.scope().writable);
  /** Only a profile with an avatar of its own has one to destroy: an always-refusing button is worse. */
  protected readonly avatarWritable = computed(
    () => this.writable() && this.scope().capabilities.avatar,
  );

  protected readonly media = signal<ProfileMedia | null>(null);
  protected readonly failed = signal(false);
  protected readonly retries = new Subject<void>();
  protected readonly unavailableImages = signal<ReadonlySet<string>>(new Set());

  /**
   * Видалення вмісту: the file the dialog is open on is destroyed, and the tab redraws from the
   * answer. No retry can destroy a file that is gone already — removed by its owner or by another
   * administrator — so after `NOT_FOUND` the content is read anew, and taken in as the answer once
   * it shows that the target is gone. Any other refusal — an owner who reordered the gallery in
   * between, a Видалений profile — leaves the dialog open with the reason as typed.
   *
   * With a photo gone, by this removal or before it, the card reads the profile again, or the next
   * save of «Профіль» would go under the old `updatedAt` and be refused.
   */
  protected readonly removal = reasonAction({
    run: (reason, ask: MediaAsk, sent) =>
      ask.destroy(reason, sent).pipe(
        map((media): RemovalOutcome => ({ media, alreadyGone: false })),
        catchError((error: unknown) =>
          error instanceof ApiError && error.code === 'NOT_FOUND'
            ? this.checkGone(ask, error, sent)
            : throwError(() => error),
        ),
      ),
    about: () => this.card.subject(),
    accept: ({ media }, { movesProfile }) => {
      this.media.set(media);
      if (movesProfile) {
        this.card.refresh();
      }
    },
    toast: ({ alreadyGone }, { goneKey }) => {
      if (alreadyGone) {
        return { key: goneKey, warn: true };
      }
      // While the tab is open, the removal is seen on it.
      return this.tabIsOpen() ? null : 'media.removed';
    },
  });

  protected readonly certificates = computed(() => {
    const locale = this.i18n.locale();
    const certificates = this.media()?.certificates;
    return (
      certificates?.map((certificate) => ({
        certificate,
        name: certificateName(certificate),
        removeLabel: this.removeLabel(certificate, certificates),
        dates: this.i18n.t(
          certificate.expiresAt ? 'media.certificate.period' : 'media.certificate.issued',
          {
            issued: certificateDay(certificate.issuedAt, locale),
            expires: certificateDay(certificate.expiresAt, locale),
          },
        ),
      })) ?? null
    );
  });

  constructor() {
    announceLoads(() => this.media() && 'announce.loaded');
    this.client
      .read(this.scope())
      .pipe(retriedOn(this.retries, this.failed), takeUntilDestroyed())
      .subscribe((media) => this.media.set(media));
  }

  /**
   * Reads the content anew, to see that the target `refusal` did not find is gone. If the read
   * fails or still holds it, the refusal stands, and is worded here: the interceptor has left it
   * unsaid.
   */
  private checkGone(
    ask: MediaAsk,
    refusal: ApiError,
    sent: SentAction,
  ): Observable<RemovalOutcome> {
    return this.client.readAnew(this.scope(), sent.context()).pipe(
      map((media): RemovalOutcome => {
        if (ask.heldBy(media)) {
          throw refusal;
        }
        return { media, alreadyGone: true };
      }),
      catchError(() => {
        sent.refuse(refusal.code);
        return throwError(() => refusal);
      }),
    );
  }

  /** An owner may give several certificates one title; those are told apart by a number. */
  private removeLabel(certificate: Certificate, all: Certificate[]): string {
    const name = certificateName(certificate);
    const namesakes = all.filter((other) => certificateName(other) === name);
    return namesakes.length > 1
      ? this.i18n.t('media.certificate.deleteNumbered', {
          name,
          number: namesakes.indexOf(certificate) + 1,
          total: namesakes.length,
        })
      : this.i18n.t('media.certificate.delete', { name });
  }

  protected imageUnavailable(url: string): void {
    this.unavailableImages.update((urls) => new Set([...urls, url]));
  }

  /** `place` is where the photo stands in the gallery as shown, counted from 1. */
  protected askPhoto(imageUrl: string, place: { number: number; total: number }): void {
    this.removal.ask({
      titleKey: 'media.photo.title',
      messageKey: 'media.photo.message',
      params: place,
      picture: { url: imageUrl, captionKey: 'media.photo.number' },
      destroy: (reason, sent) =>
        this.client.deleteImage(this.scope(), imageUrl, reason, sent.context()),
      heldBy: ({ images }) => images.includes(imageUrl),
      goneKey: 'media.photo.gone',
      movesProfile: true,
    });
  }

  protected askAvatar(avatarUrl: string): void {
    this.removal.ask({
      titleKey: 'media.avatar.title',
      messageKey: 'media.avatar.message',
      picture: { url: avatarUrl, captionKey: 'media.avatar' },
      destroy: (reason, sent) => this.client.deleteAvatar(this.scope(), reason, sent.context()),
      // By its address: the owner may have put another one in its place.
      heldBy: (media) => media.avatarUrl === avatarUrl,
      goneKey: 'media.avatar.gone',
    });
  }

  protected askCertificate(certificate: Certificate): void {
    this.removal.ask({
      titleKey: 'media.certificate.title',
      messageKey: certificate.fileUrl
        ? 'media.certificate.message'
        : 'media.certificate.message.noScan',
      params: { name: certificateName(certificate) },
      destroy: (reason, sent) =>
        this.client.deleteCertificate(
          this.scope(),
          certificate.certificateId,
          reason,
          sent.context(),
        ),
      heldBy: ({ certificates }) =>
        certificates.some(({ certificateId }) => certificateId === certificate.certificateId),
      goneKey: 'media.certificate.gone',
    });
  }
}
