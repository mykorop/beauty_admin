import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, Subject } from 'rxjs';
import { I18nService } from '../../i18n/i18n.service';
import { type PickerList, pickerList } from './picker-list';
import type { PickableProfile } from './profile-options';

describe('pickerList', () => {
  const ANA = { id: 'm1', name: 'Ana Rusu' };
  const ION = { id: 'm2', name: 'Ion Popa' };
  const LOADING = 'Завантаження…';
  const FAILED = 'Список не завантажився. Закрийте його й відкрийте ще раз.';

  /** Every request sent so far: whose list it reads, and the answer the spec gives. */
  let asked: { of: string; answer: Subject<PickableProfile[]> }[];
  const salon = signal<string | null>('s1');
  let list: PickerList;

  const said = () => ({ profiles: list.profiles(), note: list.note() });
  const askedOf = () => asked.map(({ of }) => of);
  const answer = (profiles: PickableProfile[], call = asked.length - 1) => {
    asked[call].answer.next(profiles);
    asked[call].answer.complete();
  };
  const refuse = () => asked.at(-1)!.answer.error(new Error('Network error'));
  const choose = (salonId: string | null) => {
    salon.set(salonId);
    TestBed.tick();
  };

  beforeEach(() => {
    asked = [];
    salon.set('s1');
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    TestBed.inject(I18nService).setLanguage('uk');
    list = TestBed.runInInjectionContext(() =>
      pickerList(() => {
        const of = salon();
        // Cold, like a request: sent anew for each subscriber.
        return of === null
          ? null
          : new Observable((subscriber) => {
              const answer = new Subject<PickableProfile[]>();
              asked.push({ of, answer });
              return answer.subscribe(subscriber);
            });
      }),
    );
    TestBed.tick();
  });

  it('has no profiles until the first answer, and nothing to say after it', () => {
    expect(said()).toEqual({ profiles: null, note: LOADING });

    answer([ANA]);
    expect(said()).toEqual({ profiles: [ANA], note: '' });
  });

  it('tells a list that did not load from an empty one', () => {
    refuse();
    expect(said()).toEqual({ profiles: [], note: FAILED });

    choose('s2');
    answer([]);
    expect(said()).toEqual({ profiles: [], note: '' });
  });

  it('words what it says in the language the panel speaks now', () => {
    refuse();
    TestBed.inject(I18nService).setLanguage('ro');
    expect(list.note()).toBe('Lista nu s-a încărcat. Închideți-o și deschideți-o din nou.');
    TestBed.inject(I18nService).setLanguage('uk');
  });

  it('is read again each time it is opened, until it loads', () => {
    refuse();

    list.opened();
    expect(said()).toEqual({ profiles: [], note: LOADING });
    refuse();
    expect(said()).toEqual({ profiles: [], note: FAILED });

    list.opened();
    answer([ANA]);
    expect(said()).toEqual({ profiles: [ANA], note: '' });

    list.opened();
    expect(askedOf()).toEqual(['s1', 's1', 's1']);
  });

  it('is not asked for twice when it is opened anew while it is read', () => {
    list.opened();
    expect(askedOf()).toEqual(['s1']);

    refuse();
    list.opened();
    list.opened();
    expect(askedOf()).toEqual(['s1', 's1']);
  });

  it('starts over with another Салон, and a late answer for the one before changes nothing', () => {
    refuse();
    list.opened();

    choose('s2');
    expect(said()).toEqual({ profiles: null, note: LOADING });
    answer([ANA], 1);
    expect(said()).toEqual({ profiles: null, note: LOADING });

    refuse();
    list.opened();
    answer([ION]);
    expect(said()).toEqual({ profiles: [ION], note: '' });
    expect(askedOf()).toEqual(['s1', 's1', 's2', 's2']);
  });

  it('asks nothing while there is no list to read', () => {
    choose(null);
    list.opened();
    expect(said()).toEqual({ profiles: null, note: LOADING });
    expect(askedOf()).toEqual(['s1']);
  });
});
