import {
  buildCatalogServicePatch,
  EMPTY_CATALOG_SERVICE_FORM_VALUE,
  leavesCopiesBehind,
  toCatalogServiceFields,
  toCatalogServiceFormValue,
} from './service-catalog-patch';
import type { CatalogService } from './service-catalog.model';

const SERVICE: CatalogService = {
  serviceId: 'svc1',
  name: 'Haircut',
  description: 'Wash and cut',
  category: 'haircut',
  durationMinutes: 30,
  price: 500,
  currency: 'MDL',
  priceUnit: '',
  isActive: true,
  masterCopyCount: 2,
  createdAt: '2026-03-01T09:00:00.000Z',
  updatedAt: '2026-06-01T00:00:00.000Z',
};

describe('buildCatalogServicePatch', () => {
  it('is empty for an untouched form', () => {
    expect(buildCatalogServicePatch(SERVICE, toCatalogServiceFormValue(SERVICE))).toEqual({});
  });

  it('carries only what changed, with the name trimmed', () => {
    const value = { ...toCatalogServiceFormValue(SERVICE), name: '  Classic haircut ', price: 600 };

    expect(buildCatalogServicePatch(SERVICE, value)).toEqual({ name: 'Classic haircut', price: 600 });
  });

  it('is empty for an untouched form of a service stored with outer spaces', () => {
    const stored = { ...SERVICE, name: 'Haircut ', description: 'Wash and cut\n' };

    expect(buildCatalogServicePatch(stored, toCatalogServiceFormValue(stored))).toEqual({});
  });

  it('treats an emptied number as untouched — the form refuses to save it anyway', () => {
    const value = { ...toCatalogServiceFormValue(SERVICE), durationMinutes: null };

    expect(buildCatalogServicePatch(SERVICE, value)).toEqual({});
  });

  it('lets the description be cleared', () => {
    const value = { ...toCatalogServiceFormValue(SERVICE), description: '' };

    expect(buildCatalogServicePatch(SERVICE, value)).toEqual({ description: '' });
  });
});

describe('leavesCopiesBehind', () => {
  it('is true for a changed price or duration — the Копії майстрів will not follow', () => {
    expect(leavesCopiesBehind(SERVICE, { price: 600 })).toBeTrue();
    expect(leavesCopiesBehind(SERVICE, { durationMinutes: 40 })).toBeTrue();
    expect(leavesCopiesBehind({ ...SERVICE, masterCopyCount: 1 }, { price: 600 })).toBeTrue();
  });

  it('is false for anything else', () => {
    expect(
      leavesCopiesBehind(SERVICE, { name: 'New', category: 'styling', isActive: false }),
    ).toBeFalse();
    expect(leavesCopiesBehind(SERVICE, {})).toBeFalse();
  });

  it('is false while no Майстер has a Копія of the service', () => {
    expect(leavesCopiesBehind({ ...SERVICE, masterCopyCount: 0 }, { price: 600 })).toBeFalse();
  });

  it('is false in the Каталог of a Незалежний майстер, whose services carry no count', () => {
    const { masterCopyCount: _masterCopyCount, ...own } = SERVICE;

    expect(leavesCopiesBehind(own, { price: 600, durationMinutes: 40 })).toBeFalse();
  });
});

describe('toCatalogServiceFields', () => {
  it('turns a filled new-service form into the body of the POST', () => {
    const value = {
      ...EMPTY_CATALOG_SERVICE_FORM_VALUE,
      name: ' Beard trim ',
      category: 'beard_and_mustache',
      durationMinutes: 20,
      price: 250,
    };

    expect(toCatalogServiceFields(value)).toEqual({
      name: 'Beard trim',
      description: '',
      category: 'beard_and_mustache',
      durationMinutes: 20,
      price: 250,
      currency: 'MDL',
      isActive: true,
    });
  });

  it('is null while a required number is empty', () => {
    expect(toCatalogServiceFields({ ...EMPTY_CATALOG_SERVICE_FORM_VALUE, name: 'X', category: 'haircut' })).toBeNull();
  });
});
