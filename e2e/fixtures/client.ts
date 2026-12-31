import { apiOk } from './api-mock';

/** One Клієнт, as in a row of the list, for a spec that needs somebody's data on the screen. */
export const MARIA = {
  clientId: 'c1',
  name: 'Maria Rusu',
  email: 'maria@bookme.md',
  phone: '+37360000001',
  status: 'active',
  createdAt: '2026-01-10T22:30:00.000Z',
};

/** The list with nobody else in it, and the card. */
export const MARIA_ROUTES = {
  'GET /admin/clients': apiOk({ builtAt: '2026-09-20T10:00:00.000Z', items: [MARIA] }),
  'GET /admin/clients/c1': apiOk({
    ...MARIA,
    firstName: 'Maria',
    lastName: 'Rusu',
    avatarUrl: '',
    language: 'uk',
    deletedAt: null,
    blockedAt: null,
    blockedReason: null,
    updatedAt: null,
  }),
};
