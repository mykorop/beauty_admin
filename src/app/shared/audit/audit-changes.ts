import type { AuditAppointment, AuditEntry, AuditFieldChange } from '../../core/api/audit.client';
import type { I18nService } from '../../i18n/i18n.service';
import { formatPercent } from '../percent';
import { NEW_SERVICE_CURRENCY } from '../service-catalog/service-catalog-patch';
import { serviceCategoryLabel } from '../service-category';
import { shownName } from '../shown-name';
import { specializationLabel } from '../specialization';
import { formatVenueDateTime } from '../venue-date';
import { weekdayName } from '../weekday';
import {
  formatCalendarDate,
  formatPeriod,
  TIME_OFF_TYPE_KEYS,
  timeOffTypeKey,
} from '../working-schedule/time-off';

/**
 * The changed fields of one Журнал дій entry as `AuditEntryDetails` words them: what each is
 * called, its old value and its new one, written as the rest of the panel writes them; and what a
 * bulk action touched. A field or a value the panel has no words for yet stays as it was logged.
 */

/** What a line is of, piece by piece: a piece with a `link` names a profile and leads to its card. */
export type AuditLabel = { text: string; link?: string[] }[];

/** One changed field, worded; `field` is the path it was logged by. */
export type AuditChangeLine = { field: string; label: AuditLabel; before: string; after: string };

/** One thing a bulk action touched, worded. */
export type AuditAffectedLine = { key: string; label: AuditLabel };

/** What a line is worded from, besides the change itself. */
type Reading = {
  i18n: I18nService;
  entry: Pick<AuditEntry, 'action' | 'targetType' | 'changes' | 'serviceNames' | 'appointments'>;
  /** The clock its moments are dated on: the venue's on a card, the platform's in the Журнал дій. */
  timeZone: string;
};

type Side = 'before' | 'after';

export function auditChangeLinesOf(
  i18n: I18nService,
  entry: Reading['entry'],
  timeZone: string,
): AuditChangeLine[] {
  const reading: Reading = { i18n, entry, timeZone };
  const appointmentLabel = appointmentLabelsOf(reading);
  return startBeforeEnd(shownChanges(entry.changes)).map((change) => ({
    field: change.field,
    label: changeLabel(reading, change.field, appointmentLabel),
    before: valueText(reading, change, 'before'),
    after: valueText(reading, change, 'after'),
  }));
}

/** What a bulk action touched, a Запис called as in the changes of the same entry. */
export function auditAffectedLinesOf(
  i18n: I18nService,
  entry: Reading['entry'] & Pick<AuditEntry, 'affected'>,
  timeZone: string,
): AuditAffectedLine[] {
  const appointmentLabel = appointmentLabelsOf({ i18n, entry, timeZone });
  return (entry.affected ?? []).map(({ type, id }) => ({
    key: `${type}:${id}`,
    label:
      type === 'appointment'
        ? appointmentLabel(id)
        : [{ text: `${worded(i18n, 'audit.targetType', type)} ${id}` }],
  }));
}

/**
 * The changes worth a line. A new proposal of a Комісія moves up to five fields of the one before
 * it, and two of them say who proposes: the platform's stands as the Салон's, marked `viaAdmin`. So
 * they make one line, and the id of the proposal makes none: when it was proposed always moves too.
 */
function shownChanges(changes: readonly AuditFieldChange[]): AuditFieldChange[] {
  const proposedBy = changes.find(({ field }) => field === PROPOSED_BY_FIELD);
  const viaAdmin = changes.find(({ field }) => field === VIA_ADMIN_FIELD);
  // Without `proposedBy` only the mark moved: the Салон's side stands on both.
  const proposer = (side: Side): unknown =>
    proposerOf(proposedBy ? proposedBy[side] : 'salon', viaAdmin?.[side]);
  return changes.flatMap((change) => {
    if (change.field === 'commissionProposal.proposalId') {
      return [];
    }
    if (change !== proposedBy && change !== viaAdmin) {
      return [change];
    }
    return change === (proposedBy ?? viaAdmin)
      ? [{ field: PROPOSED_BY_FIELD, before: proposer('before'), after: proposer('after') }]
      : [];
  });
}

/** The start of a moved Запис above its end: they come sorted by the name of the field. */
function startBeforeEnd(changes: AuditFieldChange[]): AuditFieldChange[] {
  const ordered = changes.flatMap((change) => {
    const [, appointmentId, part] = APPOINTMENT_FIELD.exec(change.field) ?? [];
    const start = part === 'endTime' && startChangeOf(changes, appointmentId);
    return start ? [start, change] : [change];
  });
  // A start put above its end comes again in its own place.
  return [...new Set(ordered)];
}

/** The change that moved the start of a Запис; `undefined` in an entry that did not move it. */
const startChangeOf = (
  changes: readonly AuditFieldChange[],
  appointmentId: string,
): AuditFieldChange | undefined =>
  changes.find(({ field }) => field === `appointments.${appointmentId}.startTime`);

/** What a change is of; a Запис is told by `appointmentLabel`, everything else by its field alone. */
function changeLabel(
  reading: Reading,
  field: string,
  appointmentLabel: (appointmentId: string) => AuditLabel,
): AuditLabel {
  // `appointments.<appointmentId>.<field>` — a Запис one of the panel's actions moved.
  const appointment = APPOINTMENT_FIELD.exec(field);
  if (!appointment) {
    return [{ text: fieldLabel(reading, field) }];
  }
  const [, appointmentId, part] = appointment;
  return [
    ...appointmentLabel(appointmentId),
    { text: ` · ${worded(reading.i18n, 'appointments.field', part)}` },
  ];
}

/**
 * What each Запис of an entry is called: by its day, hour and Клієнт, or by its id where nothing
 * names it. A масове скасування writes one line per Запис and they must not read alike, so those the
 * name does not tell apart have the id as well.
 */
function appointmentLabelsOf(reading: Reading): (appointmentId: string) => AuditLabel {
  const kind = reading.i18n.t('appointments.auditField');
  const named = Object.entries(reading.entry.appointments ?? {}).flatMap(([id, appointment]) => {
    const label = appointmentName(reading, id, appointment);
    return label ? [{ id, label, text: label.map(({ text }) => text).join('') }] : [];
  });
  const readAlike = new Map<string, number>();
  for (const { text } of named) {
    readAlike.set(text, (readAlike.get(text) ?? 0) + 1);
  }
  const labels = new Map(
    named.map(({ id, label, text }) => [
      id,
      readAlike.get(text) === 1 ? label : [...label, { text: ` · ${id}` }],
    ]),
  );
  return (id) => labels.get(id) ?? [{ text: `${kind} ${id}` }];
}

/**
 * «Запис 31 груд. 2026 р., 13:00, Роман Пʼятко», and in an entry of a Салон its Майстер, who may be
 * all that differs in two Записи of one hour; `null` without an hour. The names are the Запис's own,
 * as its lists have them, and only a registered Клієнт has a card to lead to.
 */
function appointmentName(
  { i18n, entry, timeZone }: Reading,
  appointmentId: string,
  { startTime, timezone: ownZone, clientId, clientName, masterName }: AuditAppointment,
): AuditLabel | null {
  // The Запис may have been moved again since: an entry that moved it tells the hour it moved it to.
  const movedTo = startChangeOf(entry.changes, appointmentId)?.after;
  const start = typeof movedTo === 'string' ? movedTo : startTime;
  if (Number.isNaN(Date.parse(start))) {
    return null;
  }
  // On the Запис's own clock. The moments beside it are on the screen's, so where the two read
  // differently the label says whose hour it is.
  const own = formatVenueDateTime(start, i18n.locale(), ownZone);
  const onScreen = formatVenueDateTime(start, i18n.locale(), timeZone);
  const when = own === onScreen ? own : `${own} (${ownZone})`;
  const client = shownName(clientName);
  const hasCard = clientId && shownName(clientName, '');
  return [
    { text: `${i18n.t('appointments.auditField')} ${when}, ` },
    hasCard ? { text: client, link: ['/clients', clientId] } : { text: client },
    ...(entry.targetType === 'salon'
      ? [{ text: ` · ${i18n.t('appointments.details.master')}: ${shownName(masterName)}` }]
      : []),
  ];
}

/** A field is named as its card's own tab names it; anything else keeps its raw path. */
function fieldLabel({ i18n, entry }: Reading, field: string): string {
  const day = HOURS_FIELD.exec(field);
  if (day) {
    const [, dayOfWeek, part] = day;
    return [
      // The same `hours.<day>` path names a Салон's Години роботи, which one action writes, and a
      // Майстер's Тижневі години, which a Ротація moves too.
      i18n.t(entry.action === 'salon.hours.update' ? 'salon.field.hours' : 'schedule.week.title'),
      weekdayName(i18n.locale(), Number(dayOfWeek)),
      ...(part ? [i18n.optional(`salon.field.hours.${part}`) ?? part] : []),
    ].join(' · ');
  }
  // `reviews.<reviewId>.<field>` — a відгук the panel hid or returned. The id stays in the
  // label: it is the only thing that tells two rows apart.
  const review = REVIEW_FIELD.exec(field);
  if (review) {
    const [, reviewId, part] = review;
    return [
      `${i18n.t('reviews.auditField')} ${reviewId}`,
      i18n.optional(`reviews.field.${part}`) ?? part,
    ].join(' · ');
  }
  // `media.<kind>` — an asset the panel destroyed. The value beside it holds the URL the file used
  // to live at, which is the only record of it left.
  const media = MEDIA_FIELD.exec(field);
  if (media) {
    return [i18n.t('media.auditField'), i18n.optional(`media.field.${media[1]}`) ?? media[1]].join(
      ' · ',
    );
  }
  const service = SERVICE_FIELD.exec(field);
  if (service) {
    const [, serviceId, part] = service;
    return [
      serviceLabel(i18n, entry, serviceId),
      ...(part ? [i18n.optional(`services.field.${part}`) ?? part] : []),
    ].join(' · ');
  }
  // `timeOff.<groupId>`: the id names nothing a reader knows — the value beside it has the period.
  if (TIME_OFF_FIELD.test(field)) {
    return i18n.t('master.field.timeOff');
  }
  const key = `${entry.targetType}.field.${FIELD_LABEL_ALIASES[field] ?? field}`;
  return i18n.optional(key) ?? field;
}

/**
 * The послуга a change is of: by its name, and by its id where nothing names it, as a Запис and a
 * відгук are. An entry without `serviceNames`, an older backend's, keeps «Послуга» alone.
 */
function serviceLabel(
  i18n: I18nService,
  { serviceNames }: Reading['entry'],
  serviceId: string,
): string {
  const kind = i18n.t('services.auditField');
  if (!serviceNames) {
    return kind;
  }
  const name = shownName(serviceNames[serviceId], '');
  return name ? i18n.t('services.auditFieldNamed', { name }) : `${kind} ${serviceId}`;
}

function valueText(
  { i18n, entry, timeZone }: Reading,
  change: AuditFieldChange,
  side: Side,
): string {
  const { field, [side]: value } = change;
  // An emptied list — the windows of a day that closed — reads as nothing, like an emptied field or
  // a name of spaces only.
  if (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '') ||
    (Array.isArray(value) && value.length === 0)
  ) {
    return '—';
  }
  if (typeof value === 'boolean') {
    return i18n.t(value ? 'audit.value.yes' : 'audit.value.no');
  }
  if (MOMENT_FIELD.test(field) && typeof value === 'string') {
    return Number.isNaN(Date.parse(value))
      ? value
      : formatVenueDateTime(value, i18n.locale(), timeZone);
  }
  if (field === 'specialization' && typeof value === 'string') {
    return specializationLabel(i18n, value);
  }
  if (field === 'locationAccuracy') {
    return worded(i18n, 'audit.value.locationAccuracy', value);
  }
  // Only a Майстер салону has a `status` that an action moves: that of his link to the Салон.
  if (field === 'status' && entry.targetType === 'master') {
    return worded(i18n, 'roster.status', value);
  }
  if (field === PROPOSED_BY_FIELD) {
    return worded(i18n, 'audit.value.proposedBy', value);
  }
  // The states of a Запис are wording the panel already owns; the log must not be the one screen
  // that prints them raw.
  if (field.startsWith('appointments.') && field.endsWith('.status') && typeof value === 'string') {
    return worded(i18n, 'appointments.status', value);
  }
  const servicePart = SERVICE_FIELD.exec(field)?.[2];
  if (servicePart === 'category' && typeof value === 'string') {
    return serviceCategoryLabel(i18n, value);
  }
  if (servicePart === 'priceUnit') {
    return worded(i18n, 'services.value.priceUnit', value);
  }
  if (typeof value === 'number') {
    return servicePart === 'price'
      ? priceText(value, currencyOf(entry.changes, field, side))
      : numberText(i18n, value, field);
  }
  if (isService(value)) {
    const price = priceText(value.price, value.currency);
    const facts = [
      shownName(value.name),
      ...(value.category === undefined ? [] : [serviceCategoryLabel(i18n, value.category)]),
      i18n.t('services.value.minutes', { count: value.durationMinutes }),
      value.priceUnit === 'PER_HOUR' ? `${price} ${i18n.t('services.value.perHour')}` : price,
      ...(value.isActive === false ? [i18n.t('services.active.no')] : []),
    ].join(' · ');
    return value.description ? `${facts}\n${value.description}` : facts;
  }
  if (isCommissionProposal(value)) {
    const proposer = proposerOf(value.proposedBy, value.viaAdmin);
    return `${formatPercent(i18n.locale(), value.percent)} (${worded(i18n, 'audit.value.proposedBy', proposer)})`;
  }
  if (isCertificate(value)) {
    // One without a title or a scan leaves its id as the only trace of it.
    return [value.title, value.fileUrl].filter(Boolean).join('\n') || value.certificateId;
  }
  if (field === 'schedulePattern.anchorDate' && typeof value === 'string') {
    return formatCalendarDate(value, i18n.locale());
  }
  if (field === 'schedulePattern.workingOffsets' && isCycleDays(value)) {
    return cycleDays(value);
  }
  if (isRotation(value)) {
    return i18n.t('rotation.summary', {
      length: value.cycleLength,
      days: cycleDays(value.workingOffsets),
      date: formatCalendarDate(value.anchorDate, i18n.locale()),
    });
  }
  if (isTimeOff(value)) {
    return [
      i18n.t(timeOffTypeKey(value)),
      formatPeriod(value.fromDate, value.toDate, i18n.locale()),
      ...(value.slots?.length ? [slotsText(value.slots)] : []),
      ...(value.skippedDates?.length
        ? [
            i18n.t('timeOff.skipped', {
              dates: value.skippedDates
                .map((date) => formatCalendarDate(date, i18n.locale()))
                .join(', '),
            }),
          ]
        : []),
      ...(value.reason ? [value.reason] : []),
    ].join(' · ');
  }
  if (isHoursDay(value)) {
    return value.isOpen && value.slots.length > 0 ? slotsText(value.slots) : i18n.t('hours.closed');
  }
  if (isSlots(value)) {
    return slotsText(value);
  }
  return typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
}

/** A state or a code in the words under `prefix`; one the panel does not word yet, as it came. */
const worded = (i18n: I18nService, prefix: string, code: unknown): string =>
  i18n.optional(`${prefix}.${code}`) ?? String(code);

/** A number with the unit its card gives it; one the card shows bare, as it is. */
function numberText(i18n: I18nService, value: number, field: string): string {
  switch (field) {
    case 'bufferMinutes':
      return i18n.t('salon.value.minutes', { count: value });
    case 'bookingForwardDays':
      return i18n.t('salon.value.days', { count: value });
    case 'commissionPercent':
    case 'commissionProposal.percent':
      return formatPercent(i18n.locale(), value);
    default:
      return String(value);
  }
}

// Joined by U+00A0, so that the number and its unit never part at the end of a line.
const priceText = (price: number, currency: string): string => `${price}\u00a0${currency}`;

/**
 * What a changed price is counted in, on its own side. The entry names the currency only when that
 * moved as well; otherwise it is the one every послуга is made in.
 */
function currencyOf(changes: readonly AuditFieldChange[], priceField: string, side: Side): string {
  const currencyField = priceField.replace(/\.price$/, '.currency');
  const currency = changes.find(({ field }) => field === currencyField)?.[side];
  return typeof currency === 'string' && currency ? currency : NEW_SERVICE_CURRENCY;
}

/** The moments an action stamps or moves. */
const MOMENT_FIELD =
  /^(?:blockedAt|commissionProposal\.proposedAt|appointments\.[^.]+\.(?:startTime|endTime)|reviews\.[^.]+\.hiddenAt)$/;

/** Which side of the link proposed the Комісія, and whether the platform did it for the Салон. */
const PROPOSED_BY_FIELD = 'commissionProposal.proposedBy';
const VIA_ADMIN_FIELD = 'commissionProposal.viaAdmin';

const proposerOf = (proposedBy: unknown, viaAdmin: unknown): unknown =>
  viaAdmin === true ? 'admin' : proposedBy;

/** `hours.<dayOfWeek>` or `hours.<dayOfWeek>.<isOpen|slots>` — a day of a week of Години роботи. */
const HOURS_FIELD = /^hours\.([0-6])(?:\.(\w+))?$/;

/**
 * `services.<serviceId>` (one added or removed) or `services.<serviceId>.<field>` — the Каталог
 * послуг of a salon, or the Копії of a master.
 */
const SERVICE_FIELD = /^services\.([^.]+)(?:\.(\w+))?$/;

/** `appointments.<appointmentId>.<field>` — one Запис moved by an action of the panel. */
const APPOINTMENT_FIELD = /^appointments\.([^.]+)\.(\w+)$/;

/** `media.<image|avatar|certificate>` — one asset the panel destroyed. */
const MEDIA_FIELD = /^media\.(\w+)$/;

/** `reviews.<reviewId>.<field>` — one відгук hidden or returned by the panel. */
const REVIEW_FIELD = /^reviews\.([^.]+)\.(\w+)$/;

/** `timeOff.<groupId>` — one Відсутність, filed or removed whole. */
const TIME_OFF_FIELD = /^timeOff\.[^.]+$/;

type Slot = { start: string; end: string };

const slotsText = (slots: Slot[]): string =>
  slots.map((slot) => `${slot.start} – ${slot.end}`).join('\n');

const isCycleDays = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length > 0 && value.every((offset) => typeof offset === 'number');

/** Positions of a cycle as its editor numbers them: from 1. */
const cycleDays = (offsets: number[]): string => offsets.map((offset) => offset + 1).join(', ');

type Rotation = { anchorDate: string; cycleLength: number; workingOffsets: number[] };

/** A whole Ротація as one value — the «after» of one set, the «before» of one removed. */
const isRotation = (value: unknown): value is Rotation => {
  const rotation = value as Partial<Rotation> | null;
  return (
    typeof rotation === 'object' &&
    rotation !== null &&
    typeof rotation.anchorDate === 'string' &&
    typeof rotation.cycleLength === 'number' &&
    isCycleDays(rotation.workingOffsets)
  );
};

type TimeOff = {
  type: keyof typeof TIME_OFF_TYPE_KEYS;
  fromDate: string;
  toDate: string;
  slots?: Slot[];
  reason?: string;
  /** Dates of the period it does not cover: worked anyway, or lost to a newer Відсутність. */
  skippedDates?: string[];
  /** A `DAY_OFF` the business app filed as a Відпустка; absent from rows written before it. */
  isVacation?: boolean;
};

/** A whole Відсутність as one value — the «after» of one filed, the «before» of one removed. */
const isTimeOff = (value: unknown): value is TimeOff => {
  const timeOff = value as Partial<TimeOff> | null;
  return (
    typeof timeOff === 'object' &&
    timeOff !== null &&
    typeof timeOff.type === 'string' &&
    timeOff.type in TIME_OFF_TYPE_KEYS &&
    typeof timeOff.fromDate === 'string' &&
    typeof timeOff.toDate === 'string'
  );
};

const isSlots = (value: unknown): value is Slot[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every(
    (slot: Partial<Slot> | null) => typeof slot?.start === 'string' && typeof slot.end === 'string',
  );

/** A Копія майстра is logged without the Каталог's category. */
type Service = {
  name: string;
  category?: string;
  description?: string;
  durationMinutes: number;
  price: number;
  currency: string;
  priceUnit?: string;
  isActive?: boolean;
};

/** A whole послуга as one value — the «after» of an added one, the «before» of a removed Копія. */
const isService = (value: unknown): value is Service => {
  const service = value as Partial<Service> | null;
  return (
    typeof service === 'object' &&
    service !== null &&
    typeof service.name === 'string' &&
    (service.category === undefined || typeof service.category === 'string') &&
    typeof service.durationMinutes === 'number' &&
    typeof service.price === 'number' &&
    typeof service.currency === 'string'
  );
};

type CommissionProposal = { percent: number; proposedBy: string; viaAdmin?: boolean };

/** A whole proposed Комісія — the «after» of the first one, the «before» of one withdrawn. */
const isCommissionProposal = (value: unknown): value is CommissionProposal => {
  const proposal = value as Partial<CommissionProposal> | null;
  return (
    typeof proposal === 'object' &&
    proposal !== null &&
    typeof proposal.percent === 'number' &&
    typeof proposal.proposedBy === 'string'
  );
};

type Certificate = { certificateId: string; title: string; fileUrl: string };

/** A deleted certificate: its record went with the scan, so the entry holds what was left of it. */
const isCertificate = (value: unknown): value is Certificate => {
  const certificate = value as Partial<Certificate> | null;
  return (
    typeof certificate === 'object' &&
    certificate !== null &&
    typeof certificate.certificateId === 'string' &&
    typeof certificate.title === 'string' &&
    typeof certificate.fileUrl === 'string'
  );
};

const isHoursDay = (value: unknown): value is { isOpen: boolean; slots: Slot[] } =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { isOpen?: unknown }).isOpen === 'boolean' &&
  Array.isArray((value as { slots?: unknown }).slots);

/** Row attributes whose label on the card lives under another name. */
const FIELD_LABEL_ALIASES: Record<string, string> = {
  bufferMinutes: 'buffer',
  bookingForwardDays: 'bookingHorizon',
  // A figure that replaced another is still the Комісія proposed.
  'commissionProposal.percent': 'commissionProposal',
};
