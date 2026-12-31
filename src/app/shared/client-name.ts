import type { AppointmentDetails } from '../core/api/appointments.client';
import type { I18nService } from '../i18n/i18n.service';
import { shownName } from './shown-name';

/**
 * The name of a Клієнт as the panel shows it. A Видалений has none left: admin-api answers Ukrainian
 * words in its place, and the panel says its own instead, in the language it speaks. Whether he is
 * one is told by the `status` of a profile and the `clientDeleted` of a відгук, never by the name.
 */
export const clientName = (i18n: I18nService, name: string, deleted: boolean): string =>
  deleted ? i18n.t('client.deletedName') : name;

/**
 * The name of the Клієнт of a Запис. A Запис keeps the one it was made with, also after he has deleted
 * his account: it is the venue's record of a visit. Only where it holds none is a Видалений worded.
 */
export const appointmentClientName = (
  i18n: I18nService,
  { clientName: name, clientStatus }: Pick<AppointmentDetails, 'clientName' | 'clientStatus'>,
): string => shownName(name, clientStatus === 'deleted' ? clientName(i18n, name, true) : undefined);
