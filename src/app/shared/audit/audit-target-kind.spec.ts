import { auditSalonOf } from './audit-target-kind';

describe('auditSalonOf', () => {
  it('names the Салон and leads to its card', () => {
    expect(auditSalonOf({ salonId: 's1', salonName: ' Beauty Lab ' })).toEqual({
      name: 'Beauty Lab',
      link: ['/salons', 's1'],
    });
  });

  it('shows the id of a Салон nothing names', () => {
    for (const salonName of [null, '', '  ']) {
      expect(auditSalonOf({ salonId: 's1', salonName })?.name)
        .withContext(JSON.stringify(salonName))
        .toBe('s1');
    }
  });

  it('is silent where the answer carries no name, as an older backend’s', () => {
    expect(auditSalonOf({ salonId: 's1' })).toBeNull();
    expect(auditSalonOf({ salonId: null })).toBeNull();
  });
});
