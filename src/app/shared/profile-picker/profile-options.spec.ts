import { type PickableProfile, profileOptions, withChosen } from './profile-options';

const person = (id: string, overrides: Partial<PickableProfile> = {}): PickableProfile => ({
  id,
  name: id,
  email: `${id}@bookme.md`,
  phone: '+37360000000',
  status: 'active',
  ...overrides,
});

const optionsOf = (profiles: PickableProfile[], chosen: string | null = null, locale = 'uk') =>
  profileOptions(profiles, { chosen, locale, stateLabel: (status) => `[${status}]` });

const labels = (...args: Parameters<typeof optionsOf>): string[] =>
  optionsOf(...args).map((option) => option.label);

describe('the options of a profile picker', () => {
  it('leaves out Видалені, except the chosen one', () => {
    const profiles = [
      person('ana'),
      person('gone', { status: 'deleted' }),
      person('left', { status: 'deleted' }),
      person('zoe', { status: 'blocked' }),
    ];

    expect(optionsOf(profiles).map((option) => option.value)).toEqual(['ana', 'zoe']);
    expect(optionsOf(profiles, 'gone').map((option) => option.value)).toEqual([
      'ana',
      'gone',
      'zoe',
    ]);
  });

  it('puts them in name order as the locale has it, namesakes by their contacts', () => {
    const named = (id: string, name: string, email: string) => person(id, { name, email });
    const profiles = [
      named('1', 'Zoe', 'z@bookme.md'),
      named('2', 'ștefan', 's@bookme.md'),
      named('3', 'Ion Popa', 'b@bookme.md'),
      named('4', 'Ion Popa', 'a@bookme.md'),
      named('5', 'Ana', 'a@bookme.md'),
      named('6', 'Tudor', 't@bookme.md'),
    ];

    expect(optionsOf(profiles, null, 'ro').map((option) => option.value)).toEqual([
      '5',
      '4',
      '3',
      '2',
      '6',
      '1',
    ]);
  });

  it('says under the name what tells namesakes apart, and the whole of it in one label', () => {
    const [salon] = optionsOf([
      person('s1', { name: 'Beauty Lab', city: 'Chișinău', email: 'lab@bookme.md' }),
    ]);

    expect(salon.title).toBe('Beauty Lab');
    expect(salon.details).toBe('Chișinău · lab@bookme.md · +37360000000');
    expect(salon.label).toBe('Beauty Lab · Chișinău · lab@bookme.md · +37360000000');
  });

  it('puts the state of a Заблокований and of a chosen Видалений first, and names no other', () => {
    const profiles = [
      person('active', { phone: '' }),
      person('blocked', { status: 'blocked', phone: '' }),
      person('deleted', { status: 'deleted', phone: '' }),
    ];

    expect(labels(profiles, 'deleted')).toEqual([
      'active · active@bookme.md',
      'blocked · [blocked] · blocked@bookme.md',
      'deleted · [deleted] · deleted@bookme.md',
    ]);
  });

  it('calls a profile without a name by its email or phone, and by its id only when it has neither', () => {
    expect(
      labels([person('a1', { name: '   ', city: 'Bălți', email: 'blank@bookme.md' })]),
    ).toEqual(['blank@bookme.md · Bălți · +37360000000']);
    expect(labels([person('a2', { name: '', email: ' ' })])).toEqual(['+37360000000']);
    // The deletion of an account takes all three.
    const erased = person('a3', { name: '', email: '', phone: '', status: 'deleted' });
    expect(labels([erased], 'a3')).toEqual(['a3 · [deleted]']);
  });

  it('calls a chosen Видалений by the words given for one, also in the search and the order', () => {
    const profiles = [
      person('gone', { name: 'Видалений клієнт', email: '', phone: '', status: 'deleted' }),
      person('zoe', { name: 'Zoe', status: 'blocked' }),
      person('ana', { name: 'Ana' }),
    ];
    const options = profileOptions(profiles, {
      chosen: 'gone',
      locale: 'ro',
      stateLabel: (status) => `[${status}]`,
      deletedName: 'Client șters',
    });

    expect(options.map(({ title }) => title)).toEqual(['Ana', 'Client șters', 'Zoe']);
    expect(options[1]).toEqual(
      jasmine.objectContaining({ name: 'Client șters', label: 'Client șters · [deleted]' }),
    );
  });

  it('offers a whole Ростер by name, whose Майстри come without a state', () => {
    expect(
      optionsOf([
        { id: 'm2', name: 'Ion Popa' },
        { id: 'm1', name: 'Ana Rusu' },
      ]),
    ).toEqual([
      jasmine.objectContaining({ value: 'm1', label: 'Ana Rusu', details: '' }),
      jasmine.objectContaining({ value: 'm2', label: 'Ion Popa', details: '' }),
    ]);
  });
});

describe('the chosen one a list does not hold', () => {
  const roster = [person('m2'), person('m1')];

  it('stands after the others, under the name given', () => {
    expect(withChosen(roster, 'm-gone', 'Olga Left')).toEqual([
      ...roster,
      { id: 'm-gone', name: 'Olga Left' },
    ]);
    // The list of a read that failed is empty.
    expect(withChosen([], 'm2', '[unknown]')).toEqual([{ id: 'm2', name: '[unknown]' }]);
  });

  it('adds nobody when the list holds the chosen one, or none is chosen', () => {
    expect(withChosen(roster, 'm1', '[unknown]')).toEqual(roster);
    expect(withChosen(roster, null, '[unknown]')).toEqual(roster);
  });

  it('adds nobody while there is nothing to call the chosen one', () => {
    expect(withChosen([], 'm1', '')).toEqual([]);
  });
});
