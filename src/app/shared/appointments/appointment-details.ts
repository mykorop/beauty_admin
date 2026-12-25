import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Tag } from 'primeng/tag';
import { APPOINTMENT_STATUS_SEVERITY, type AppointmentDetails } from '../../core/api/appointments.client';
import { I18nService } from '../../i18n/i18n.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { SCROLL_TO } from '../kept-scroll';
import { clientCardLink, masterCardLink, profileCardLink } from '../profile-card-link';
import { shownName } from '../shown-name';
import { formatVenueDateTime } from '../venue-date';
import { AppointmentActions } from './appointment-actions';
import { appointmentStatusLabel, formatPrice } from './appointment-wording';

/**
 * One Запис in full, under the row it was opened from — everything a disputed booking is read for:
 * Клієнт, Майстер, Салон, послуги з цінами, час у поясі закладу, статус, нотатки and whether the
 * business added it by hand.
 *
 * The clock is the Запис's own: the one both sides agreed on when it was made, which is not always
 * the venue's today (a Салон may have moved zones since).
 *
 * The Клієнт, the Майстер and the Салон are named with a link to their cards. A walk-in has none, and
 * neither has a venue that is gone, nor a Майстер in it: those names are only read.
 *
 * The actions the administrator may take over it sit at the foot of the same panel — reading a
 * disputed Запис and deciding what to do about it is one act, not two screens.
 */
@Component({
  selector: 'app-appointment-details',
  // Comes on the screen together with its row, clear of the headings of the table (`followedMove`).
  host: { class: 'appointment-details-panel scroll-mt-40 scroll-mb-6' },
  imports: [AppointmentActions, NgTemplateOutlet, RouterLink, Tag, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #named let-profile>
      @if (profile.link; as link) {
        <a class="hover:underline" [routerLink]="link" [info]="scrollTo.top">{{ profile.name }}</a>
      } @else {
        {{ profile.name }}
      }
    </ng-template>
    @if (view(); as view) {
      <div class="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
        <div>
          <p class="text-xs text-muted">{{ 'appointments.details.client' | t }}</p>
          <p class="font-medium" data-testid="appointment-details-client">
            <ng-container *ngTemplateOutlet="named; context: { $implicit: view.client }" />
          </p>
          <p class="text-muted" data-testid="appointment-details-phone">{{ view.clientPhone }}</p>
          @if (!view.details.clientId) {
            <p class="text-xs text-muted" data-testid="appointment-details-walk-in">
              {{ 'appointments.details.walkIn' | t }}
            </p>
          }
        </div>
        <div>
          <p class="text-xs text-muted">{{ 'appointments.details.when' | t }}</p>
          <p class="font-medium" data-testid="appointment-details-when">{{ view.start }} – {{ view.end }}</p>
          <p class="text-muted">
            {{ 'services.value.minutes' | t: { count: view.details.totalDurationMinutes } }} ·
            {{ view.timezone }}
          </p>
        </div>
        <div>
          <p class="text-xs text-muted">{{ 'appointments.details.master' | t }}</p>
          <p class="font-medium" data-testid="appointment-details-master">
            <ng-container *ngTemplateOutlet="named; context: { $implicit: view.master }" />
          </p>
        </div>
        <div>
          <p class="text-xs text-muted">{{ 'appointments.details.salon' | t }}</p>
          <p class="font-medium" data-testid="appointment-details-salon">
            @if (view.salon; as salon) {
              <ng-container *ngTemplateOutlet="named; context: { $implicit: salon }" />
            } @else {
              {{ 'appointments.details.independent' | t }}
            }
          </p>
        </div>
        <div class="sm:col-span-2">
          <p class="mb-1 text-xs text-muted">{{ 'appointments.details.services' | t }}</p>
          <table class="w-full max-w-xl text-left">
            <tbody>
              @for (service of view.services; track service.serviceId) {
                <tr class="border-b border-divider last:border-0" data-testid="appointment-details-service">
                  <td class="py-1">{{ service.name }}</td>
                  <td class="py-1 text-muted">
                    {{ 'services.value.minutes' | t: { count: service.durationMinutes } }}
                  </td>
                  <td class="py-1 text-right">
                    {{ service.price }}&nbsp;{{ view.details.currency }}
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td class="py-1 text-muted" data-testid="appointment-details-no-services">—</td>
                </tr>
              }
              <tr>
                <td class="py-1 font-medium">{{ 'appointments.details.total' | t }}</td>
                <td></td>
                <td class="py-1 text-right font-medium" data-testid="appointment-details-total">
                  {{ view.total }}&nbsp;{{ view.details.currency }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <p class="text-xs text-muted">{{ 'appointments.details.status' | t }}</p>
          <p-tag data-testid="appointment-details-status" [severity]="view.statusSeverity" [value]="view.status" />
          @if (view.details.isManual) {
            <p-tag class="ml-2" severity="warn" data-testid="appointment-details-manual" [value]="'appointments.manual' | t" />
          }
        </div>
        <div class="sm:col-span-2">
          <p class="text-xs text-muted">{{ 'appointments.details.notes' | t }}</p>
          <p class="whitespace-pre-line" data-testid="appointment-details-notes">
            {{ view.details.notes || ('appointments.details.noNotes' | t) }}
          </p>
        </div>
      </div>

      <app-appointment-actions [details]="view.details" />
    }
  `,
})
export class AppointmentDetailsPanel {
  readonly details = input.required<AppointmentDetails>();

  private readonly i18n = inject(I18nService);

  /** The details stand deep in a list, and the card they lead to may be the one it is on. */
  protected readonly scrollTo = SCROLL_TO;

  protected readonly view = computed(() => {
    const details = this.details();
    const locale = this.i18n.locale();
    const money = new Intl.NumberFormat(locale);
    const at = (iso: string) => formatVenueDateTime(iso, locale, details.timezone);
    const { clientId, masterId, salonId } = details;
    // Without a state the venue has no profile left, so neither its card nor one inside it opens.
    const unlessGone = (link: string[]) => (details.venueStatus ? link : null);
    return {
      details,
      client: {
        name: shownName(details.clientName),
        link: clientId ? clientCardLink(clientId) : null,
      },
      clientPhone: details.clientPhone || '—',
      master: {
        name: shownName(details.masterName),
        link: unlessGone(masterCardLink(masterId, salonId)),
      },
      // By the id, not the name: a Салон without a name, or one that is gone, is still a Салон.
      salon: salonId
        ? { name: shownName(details.salonName), link: unlessGone(profileCardLink('salon', salonId)) }
        : null,
      timezone: details.timezone,
      start: at(details.startTime),
      end: at(details.endTime),
      services: details.services.map((service) => ({
        ...service,
        name: shownName(service.name),
        price: formatPrice(money, service.price),
      })),
      total: formatPrice(money, details.totalPrice),
      status: appointmentStatusLabel(this.i18n, details.status),
      statusSeverity: APPOINTMENT_STATUS_SEVERITY[details.status] ?? 'secondary',
    };
  });
}
