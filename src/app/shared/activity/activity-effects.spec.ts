import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ActivityEffect } from '../../core/api/activity.client';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../../i18n/i18n.service';
import { effectLinesOf } from './activity-effects';

describe('effectLinesOf', () => {
  let i18n: I18nService;
  const AT = '2026-09-21T10:00:00.000Z';
  const linesOf = (...effects: ActivityEffect[]) =>
    effectLinesOf(i18n, { effects, createdAt: AT, actor: null });

  beforeEach(() => {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    i18n = TestBed.inject(I18nService);
  });
  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  it('words a push that went: its channel, the account told — its role, its card — and the result', () => {
    expect(linesOf({ kind: 'push', recipient: { id: 'o-1', role: 'salon' }, result: 'sent' })).toEqual([
      {
        kind: 'delivery',
        channel: 'Push',
        recipient: { id: 'o-1', role: 'Власник салону', link: ['/salons', 'o-1'] },
        result: 'Надіслано',
        severity: 'success',
        code: null,
      },
    ]);
  });

  it('leads a code sent to whoever acted, while he registered, to the card of his profile, under the role it was addressed to', () => {
    const [line] = effectLinesOf(i18n, {
      effects: [{ kind: 'sms', recipient: { id: 'm-1', role: 'client' }, result: 'sent' }],
      createdAt: AT,
      actor: { id: 'm-1', role: 'client', name: 'Nina Lupu', profile: 'master' },
    });

    expect(line).toEqual(
      jasmine.objectContaining({
        recipient: { id: 'm-1', role: 'Клієнт', link: ['/independent-masters', 'm-1'] },
      }),
    );
  });

  it('tells a token FCM no longer knows from a delivery that failed, each with its code', () => {
    const [invalid, failed] = linesOf(
      { kind: 'push', recipient: { id: 'c-1', role: 'client' }, result: 'invalid-token', code: 'UNREGISTERED' },
      { kind: 'sms', recipient: null, result: 'failed', code: 'rate-limited' },
    );

    expect(invalid).toEqual(
      jasmine.objectContaining({
        result: 'Недійсний токен',
        severity: 'warn',
        code: { text: 'UNREGISTERED', worded: false },
      }),
    );
    expect(failed).toEqual(
      jasmine.objectContaining({
        channel: 'SMS',
        recipient: null,
        result: 'Не надіслано',
        severity: 'danger',
        code: { text: 'rate-limited', worded: false },
      }),
    );
  });

  for (const [language, result, code] of [
    ['uk', 'Пропущено', 'акаунт видалено'],
    ['ru', 'Пропущено', 'аккаунт удалён'],
    ['ro', 'Omis', 'cont șters'],
  ]) {
    it(`words a push not sent to a deleted account, and why, in ${language}`, () => {
      i18n.setLanguage(language);

      expect(
        linesOf({
          kind: 'push',
          recipient: { id: 'c-1', role: 'client' },
          result: 'skipped',
          code: 'recipient-deleted',
        }),
      ).toEqual([
        jasmine.objectContaining({
          result,
          severity: 'secondary',
          code: { text: code, worded: true },
        }),
      ]);
    });
  }

  it('shows an account of a role its sender did not know without a card, and what the panel does not word as it came', () => {
    expect(
      linesOf({
        kind: 'fax',
        recipient: { id: 'u-1', role: null },
        result: 'queued',
        code: 'line-busy',
      } as unknown as ActivityEffect),
    ).toEqual([
      {
        kind: 'delivery',
        channel: 'fax',
        recipient: { id: 'u-1', role: null, link: null },
        result: 'queued',
        severity: 'secondary',
        code: { text: 'line-busy', worded: false },
      },
    ]);
  });

  it('words a Журнал дій row by its action and target, leading to the «Історія» of its card', () => {
    expect(
      linesOf({
        kind: 'audit',
        auditId: 'a-1',
        target: { type: 'salon', id: 's-1', name: 'Beauty Lab' },
        salonId: 's-1',
        action: 'salon.block',
      }),
    ).toEqual([
      {
        kind: 'audit',
        channel: 'Журнал дій',
        action: 'Блокування Салону',
        target: 'Салон',
        targetId: 's-1',
        named: { name: 'Beauty Lab', link: ['/salons', 's-1'] },
        link: {
          to: 'history',
          path: ['/salons', 's-1', 'history'],
          queryParams: { entry: 'a-1' },
        },
        linkLabel: 'Відкрити «Історію»',
      },
    ]);
  });

  it('names whom a row is about only where admin-api does: not without a name, nor from one that does not serve it yet', () => {
    const lineFor = (target: { type: string; id: string; name?: string | null }) =>
      linesOf({
        kind: 'audit',
        auditId: 'a-1',
        target,
        salonId: 's-1',
        action: 'salon.master.update',
      })[0];

    expect(lineFor({ type: 'master', id: 'm-1', name: 'Ion Popa' })).toEqual(
      jasmine.objectContaining({
        targetId: 'm-1',
        named: { name: 'Ion Popa', link: ['/salons', 's-1', 'masters', 'm-1'] },
      }),
    );
    expect(lineFor({ type: 'master', id: 'm-1', name: null })).toEqual(
      jasmine.objectContaining({ targetId: 'm-1', named: null }),
    );
    expect(lineFor({ type: 'master', id: 'm-1' })).toEqual(
      jasmine.objectContaining({ targetId: 'm-1', named: null }),
    );
  });

  it('leads a row about the platform’s settings, which have no card, to the Журнал дій, and says so', () => {
    const [line] = linesOf({
      kind: 'audit',
      auditId: 'a-2',
      target: { type: 'platform', id: 'settings' },
      salonId: null,
      action: 'platform.ukrainian_phones.update',
    });

    expect(line).toEqual(jasmine.objectContaining({ linkLabel: 'Відкрити в Журналі дій' }));
  });

  it('words nothing for an entry from before effects were kept', () => {
    expect(effectLinesOf(i18n, { createdAt: AT, actor: null })).toEqual([]);
  });
});
