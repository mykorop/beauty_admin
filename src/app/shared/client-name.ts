import type { I18nService } from '../i18n/i18n.service';

/**
 * The name of a Клієнт as the panel shows it. A Видалений has none left: admin-api answers Ukrainian
 * words in its place, and the panel says its own instead, in the language it speaks. Whether he is
 * one is told by the `status` of a profile and the `clientDeleted` of a відгук, never by the name.
 */
export const clientName = (i18n: I18nService, name: string, deleted: boolean): string =>
  deleted ? i18n.t('client.deletedName') : name;
