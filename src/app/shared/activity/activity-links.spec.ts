import type { ActivityEntry } from '../../core/api/activity.client';
import {
  actorCardLink,
  auditRowLink,
  auditTargetLink,
  pathIdsOf,
  placeCardLink,
  recipientCardLink,
} from './activity-links';

describe('actorCardLink', () => {
  it('leads to the card of a Клієнт, a Власник (his Основний салон) and a Майстер', () => {
    expect(actorCardLink({ id: 'c-1', role: 'client', name: null })).toEqual(['/clients', 'c-1']);
    expect(actorCardLink({ id: 'o-1', role: 'salon', name: null })).toEqual(['/salons', 'o-1']);
    expect(actorCardLink({ id: 'm-1', role: 'master', name: null })).toEqual(['/independent-masters', 'm-1']);
  });

  it('leads nowhere for whoever has no card: an Адміністратор, the Адміністратор платформи, a role it does not know', () => {
    expect(actorCardLink({ id: 'a-1', role: 'salon_admin', name: 'Olena' })).toBeNull();
    expect(actorCardLink({ id: 'admin-sub', role: 'admin', name: null })).toBeNull();
    expect(actorCardLink({ id: 'x-1', role: 'someone-new', name: null })).toBeNull();
  });

  it('leads to the card of the profile the account has now, whatever its token said — until a registration ends, «client»', () => {
    const linkOf = (profile: string) =>
      actorCardLink({ id: 'u-1', role: 'client', name: null, profile });

    expect(linkOf('master')).toEqual(['/independent-masters', 'u-1']);
    expect(linkOf('salon')).toEqual(['/salons', 'u-1']);
    // A Видалений Клієнт keeps his profile, though it names nobody.
    expect(linkOf('client')).toEqual(['/clients', 'u-1']);
    expect(linkOf('salon_admin')).toBeNull();
    expect(linkOf('someone-new')).toBeNull();
  });

  it('leads nowhere for an account without a profile — a registration never finished', () => {
    expect(actorCardLink({ id: 'u-1', role: 'client', name: null, profile: null })).toBeNull();
  });
});

describe('recipientCardLink', () => {
  it('leads to the card of the account told, by the role it was addressed to', () => {
    expect(recipientCardLink({ id: 'o-1', role: 'salon' }, null)).toEqual(['/salons', 'o-1']);
    expect(recipientCardLink({ id: 'c-1', role: 'client' }, null)).toEqual(['/clients', 'c-1']);
  });

  it('leads nowhere for a role its sender did not know, or one with no card', () => {
    expect(recipientCardLink({ id: 'u-1', role: null }, null)).toBeNull();
    expect(recipientCardLink({ id: 'a-1', role: 'salon_admin' }, null)).toBeNull();
  });

  it('leads to the card of whoever acted, when it was he who was told, or nowhere where he has none', () => {
    const linkOf = (profile: string | null) =>
      recipientCardLink(
        { id: 'u-1', role: 'client' },
        { id: 'u-1', role: 'client', name: null, profile },
      );

    expect(linkOf('master')).toEqual(['/independent-masters', 'u-1']);
    expect(linkOf('salon')).toEqual(['/salons', 'u-1']);
    expect(linkOf('salon_admin')).toBeNull();
    expect(linkOf(null)).toBeNull();
    // His profile says it even where the sender did not know his role.
    expect(
      recipientCardLink(
        { id: 'u-1', role: null },
        { id: 'u-1', role: 'client', name: null, profile: 'master' },
      ),
    ).toEqual(['/independent-masters', 'u-1']);
  });

  it('goes by the role it was addressed to for another account, or while the actor’s profile is not known', () => {
    const recipient = { id: 'o-1', role: 'salon' };

    expect(
      recipientCardLink(recipient, { id: 'c-1', role: 'client', name: null, profile: null }),
    ).toEqual(['/salons', 'o-1']);
    expect(recipientCardLink(recipient, { id: 'o-1', role: 'client', name: null })).toEqual([
      '/salons',
      'o-1',
    ]);
  });
});

describe('placeCardLink', () => {
  it('leads to the card of a Салон or of a Майстер', () => {
    expect(placeCardLink({ type: 'salon', id: 's-1', name: null })).toEqual(['/salons', 's-1']);
    expect(placeCardLink({ type: 'master', id: 'm-1', name: 'Nina' })).toEqual(['/independent-masters', 'm-1']);
  });
});

describe('pathIdsOf', () => {
  const entry = (
    pathParams: Record<string, string>,
    place: { salonId?: string; masterId?: string } = {},
    status = 200,
    names: Partial<Pick<ActivityEntry, 'place' | 'master'>> = {},
  ) => ({
    pathParams,
    salonId: place.salonId ?? null,
    masterId: place.masterId ?? null,
    status,
    place: null,
    ...names,
  });

  it('names a Салон, a Майстер and a Клієнт of the address, each leading to its card', () => {
    expect(
      pathIdsOf(
        entry(
          { salonId: 's-1', masterId: 'm-1', clientId: 'c-1' },
          { salonId: 's-1', masterId: 'm-1' },
        ),
      ),
    ).toEqual([
      { param: 'salonId', kind: 'salon', id: 's-1', name: null, link: ['/salons', 's-1'] },
      {
        param: 'masterId',
        kind: 'master',
        id: 'm-1',
        name: null,
        link: ['/salons', 's-1', 'masters', 'm-1'],
      },
      { param: 'clientId', kind: 'client', id: 'c-1', name: null, link: ['/clients', 'c-1'] },
    ]);
  });

  it('names a Майстер and his Салон as the entry does, and nobody else of the address', () => {
    const named = pathIdsOf(
      entry(
        { salonId: 's-1', masterId: 'm-1', serviceId: 'svc-1' },
        { salonId: 's-1', masterId: 'm-1' },
        200,
        {
          place: { type: 'salon', id: 's-1', name: 'Beauty Lab' },
          master: { id: 'm-1', name: 'Ion Popa' },
        },
      ),
    );

    expect(named.map(({ id, name }) => [id, name])).toEqual([
      ['s-1', 'Beauty Lab'],
      ['m-1', 'Ion Popa'],
      ['svc-1', null],
    ]);
  });

  it('names a Незалежний майстер by his Місце, which he is himself', () => {
    const [master] = pathIdsOf(
      entry({ masterId: 'm-1' }, { masterId: 'm-1' }, 200, {
        place: { type: 'master', id: 'm-1', name: 'Nina Lupu' },
        master: null,
      }),
    );

    expect(master.name).toBe('Nina Lupu');
  });

  it('tells a Власник-майстер from his Основний салон, whose id is his', () => {
    const named = pathIdsOf(
      entry({ salonId: 'o-1', masterId: 'o-1' }, { salonId: 'o-1', masterId: 'o-1' }, 200, {
        place: { type: 'salon', id: 'o-1', name: 'Beauty Lab' },
        master: { id: 'o-1', name: 'Ana Rusu' },
      }),
    );

    expect(named.map(({ kind, name }) => [kind, name])).toEqual([
      ['salon', 'Beauty Lab'],
      ['master', 'Ana Rusu'],
    ]);
  });

  it('names nobody by the name of another: an id the entry has no name for, or whose name is not known', () => {
    const nameOf = (names: Partial<Pick<ActivityEntry, 'place' | 'master'>>) =>
      pathIdsOf(entry({ masterId: 'o-1' }, { salonId: 'o-1', masterId: 'o-1' }, 200, names))[0]
        .name;
    const place = { type: 'salon' as const, id: 'o-1', name: 'Beauty Lab' };

    expect(nameOf({ place, master: { id: 'm-2', name: 'Ion Popa' } })).toBeNull();
    expect(nameOf({ place, master: { id: 'o-1', name: null } })).toBeNull();
    // An admin-api that does not serve `master` yet.
    expect(nameOf({ place })).toBeNull();
  });

  it('leads a Власник-майстер, who has no other card, to the one inside the Салон — his Основний салон or an added one', () => {
    const linkIn = (salonId: string) =>
      pathIdsOf(entry({ masterId: 'o-1' }, { salonId, masterId: 'o-1' }))[0].link;

    expect(linkIn('o-1')).toEqual(['/salons', 'o-1', 'masters', 'o-1']);
    expect(linkIn('added-1')).toEqual(['/salons', 'added-1', 'masters', 'o-1']);
  });

  it('leads a Майстер to his own card without a Салон, or when the entry was refused with 404 — he may not be of that Салон', () => {
    const linkOf = (salonId: string | undefined, status: number) =>
      pathIdsOf(entry({ masterId: 'm-1' }, { salonId, masterId: 'm-1' }, status))[0].link;

    expect(linkOf(undefined, 200)).toEqual(['/independent-masters', 'm-1']);
    expect(linkOf('s-1', 404)).toEqual(['/independent-masters', 'm-1']);
    // Another refusal does not say so.
    expect(linkOf('s-1', 409)).toEqual(['/salons', 's-1', 'masters', 'm-1']);
  });

  it('leads a service to the catalogue of the Місце it belongs to', () => {
    expect(pathIdsOf(entry({ serviceId: 'svc-1' }, { salonId: 's-1' }))).toEqual([
      {
        param: 'serviceId',
        kind: 'service',
        id: 'svc-1',
        name: null,
        link: ['/salons', 's-1', 'services'],
      },
    ]);
    expect(
      pathIdsOf(
        entry({ masterId: 'm-1', serviceId: 'svc-1' }, { salonId: 's-1', masterId: 'm-1' }),
      )[1],
    ).toEqual({
      param: 'serviceId',
      kind: 'service',
      id: 'svc-1',
      name: null,
      link: ['/salons', 's-1', 'masters', 'm-1', 'services'],
    });
    expect(pathIdsOf(entry({ serviceId: 'svc-1' }, { masterId: 'm-1' }))).toEqual([
      {
        param: 'serviceId',
        kind: 'service',
        id: 'svc-1',
        name: null,
        link: ['/independent-masters', 'm-1', 'services'],
      },
    ]);
  });

  it('names a Запис, and a service of no known Місце, without leading anywhere — the panel has no screen for them', () => {
    expect(pathIdsOf(entry({ appointmentId: 'appt-1', serviceId: 'svc-1' }))).toEqual([
      { param: 'appointmentId', kind: 'appointment', id: 'appt-1', name: null, link: null },
      { param: 'serviceId', kind: 'service', id: 'svc-1', name: null, link: null },
    ]);
  });

  it('keeps an id it does not know as it is, by the name the address gave it', () => {
    expect(pathIdsOf(entry({ notificationId: 'n-1', type: 'avatar' }))).toEqual([
      { param: 'notificationId', kind: null, id: 'n-1', name: null, link: null },
      { param: 'type', kind: null, id: 'avatar', name: null, link: null },
    ]);
  });

  it('names nothing for an address without ids', () => {
    expect(pathIdsOf(entry({}))).toEqual([]);
  });
});

describe('auditRowLink', () => {
  const audit = (target: { type: string; id: string }, salonId: string | null, action: string) => ({
    kind: 'audit' as const,
    auditId: 'audit-1',
    target,
    salonId,
    action,
  });
  /** 00:30 on 22 September in Chișinău — still the 21st in UTC. */
  const AT = '2026-09-21T21:30:00.000Z';

  it('leads to the row in the «Історія» of the card it is about: a Салон, a Незалежний майстер, a Клієнт', () => {
    expect(auditRowLink(audit({ type: 'salon', id: 's-1' }, 's-1', 'salon.profile.update'), AT)).toEqual({
      to: 'history',
      path: ['/salons', 's-1', 'history'],
      queryParams: { entry: 'audit-1' },
    });
    expect(auditRowLink(audit({ type: 'master', id: 'm-1' }, null, 'master.block'), AT)).toEqual({
      to: 'history',
      path: ['/independent-masters', 'm-1', 'history'],
      queryParams: { entry: 'audit-1' },
    });
    expect(auditRowLink(audit({ type: 'client', id: 'c-1' }, null, 'client.block'), AT)).toEqual({
      to: 'history',
      path: ['/clients', 'c-1', 'history'],
      queryParams: { entry: 'audit-1' },
    });
  });

  it('leads to the row in the «Історія» of a Майстер салону, on his card inside the Салон he was changed in', () => {
    expect(
      auditRowLink(audit({ type: 'master', id: 'm-1' }, 's-1', 'salon.master.update'), AT),
    ).toEqual({
      to: 'history',
      path: ['/salons', 's-1', 'masters', 'm-1', 'history'],
      queryParams: { entry: 'audit-1' },
    });
  });

  it('leads to the row in the Журнал дій for the platform’s settings, which have no card — by its day on the platform’s clock, target and action', () => {
    expect(
      auditRowLink(
        audit({ type: 'platform', id: 'settings' }, null, 'platform.ukrainian_phones.update'),
        AT,
      ),
    ).toEqual({
      to: 'audit-log',
      path: ['/audit-log'],
      // The row is written as the request is served: by the next day at the latest.
      queryParams: {
        from: '2026-09-22',
        to: '2026-09-23',
        targetType: 'platform',
        action: 'platform.ukrainian_phones.update',
        entry: 'audit-1',
      },
    });
  });
});

describe('auditTargetLink', () => {
  const linkOf = (type: string, id: string, salonId: string | null) =>
    auditTargetLink({
      kind: 'audit',
      auditId: 'audit-1',
      target: { type, id },
      salonId,
      action: 'any',
    });

  it('leads to the card of whom an action was about — a Майстер салону to his card inside the Салон', () => {
    expect(linkOf('salon', 's-1', 's-1')).toEqual(['/salons', 's-1']);
    expect(linkOf('master', 'm-1', 's-1')).toEqual(['/salons', 's-1', 'masters', 'm-1']);
    expect(linkOf('master', 'm-1', null)).toEqual(['/independent-masters', 'm-1']);
    expect(linkOf('client', 'c-1', null)).toEqual(['/clients', 'c-1']);
  });

  it('leads nowhere for the platform’s settings, which have no card', () => {
    expect(linkOf('platform', 'settings', null)).toBeNull();
  });
});
