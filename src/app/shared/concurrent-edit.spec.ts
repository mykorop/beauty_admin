import {
  createEnvironmentInjector,
  EnvironmentInjector,
  provideZonelessChangeDetection,
  signal,
  type WritableSignal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup, Validators } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { ApiError, EDIT_CONFLICT_CODE } from '../core/api/api-error';
import { UNSAID_REFUSAL } from '../core/api/admin-api.interceptor';
import { UnsavedChanges } from '../core/navigation/unsaved-changes';
import { type ConcurrentEdit, concurrentEdit } from './concurrent-edit';
import { isMarked } from './marked-field';

type Place = { name: string; bufferMinutes: number; rating: number; updatedAt: string };
type Typed = { name: string; bufferMinutes: number | null };
type Patch = Partial<Pick<Place, 'name' | 'bufferMinutes'>>;

const OPENED: Place = { name: 'Beauty Lab', bufferMinutes: 10, rating: 4.8, updatedAt: 'opened' };

const changesOf = (place: Place, { name, bufferMinutes }: Typed): Patch => ({
  ...(name.trim() === place.name ? {} : { name: name.trim() }),
  ...((bufferMinutes ?? place.bufferMinutes) === place.bufferMinutes
    ? {}
    : { bufferMinutes: bufferMinutes ?? undefined }),
});

/** Types into a field as an administrator does: a value set by the form itself is not typed. */
const type = <T>(control: FormControl<T>, value: T): void => {
  control.markAsDirty();
  control.setValue(value);
};

describe('concurrentEdit, over a value the form would refuse', () => {
  const LONG = 'A name stored before there was a limit';
  let current: WritableSignal<Place | null>;
  let form: FormGroup<{ name: FormControl<string>; bufferMinutes: FormControl<number | null> }>;
  let edit: ConcurrentEdit<Patch>;
  let sent: { changes: Patch | null; reason?: string }[];

  const open = (place: Place | null): void => {
    current = signal(place);
    sent = [];
    form = new FormGroup({
      name: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(20)],
      }),
      bufferMinutes: new FormControl<number | null>(null, [Validators.required]),
    });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: MessageService, useValue: jasmine.createSpyObj('MessageService', ['add']) },
      ],
    });
    edit = TestBed.runInInjectionContext(() =>
      concurrentEdit<Place, Typed, Patch>({
        form,
        current,
        changes: changesOf,
        save: (changes, reason) => {
          sent.push({ changes, reason });
          return of(OPENED);
        },
        reload: () => of(OPENED),
        fill: () => undefined,
        saved: () => undefined,
      }),
    );
    form.reset({ name: place?.name ?? '', bufferMinutes: place?.bufferMinutes ?? null });
  };

  it('saves another field over a stored one nobody touched, and does not send that one', () => {
    open({ ...OPENED, name: LONG });
    expect(form.invalid).toBeTrue();

    type(form.controls.bufferMinutes, 25);

    expect(edit.canSave()).toBeTrue();
    edit.save();
    expect(sent).toEqual([{ changes: { bufferMinutes: 25 }, reason: undefined }]);
  });

  it('is held back once that one is typed over with another wrong value, until it is right', () => {
    open({ ...OPENED, name: LONG });
    type(form.controls.bufferMinutes, 25);

    type(form.controls.name, `${LONG}!`);
    expect(edit.canSave()).toBeFalse();
    type(form.controls.name, '');
    expect(edit.canSave()).toBeFalse();
    edit.save();
    expect(sent).toEqual([]);

    type(form.controls.name, 'Hair Lab');
    expect(edit.canSave()).toBeTrue();
  });

  it('is held back by a reason longer than the Журнал takes', () => {
    open(OPENED);
    type(form.controls.bufferMinutes, 25);

    type(edit.reason, 'a'.repeat(501));
    expect(edit.reasonMarked()).toBeTrue();
    expect(edit.canSave()).toBeFalse();

    type(edit.reason, ` ${'a'.repeat(500)} `);
    expect(edit.reasonMarked()).toBeFalse();
    edit.save();
    expect(sent).toEqual([{ changes: { bufferMinutes: 25 }, reason: 'a'.repeat(500) }]);
  });

  it('opens for a new record once anything is typed, and a press marks what is missing instead of sending', () => {
    open(null);
    expect(edit.canSave()).toBeFalse();

    type(form.controls.bufferMinutes, 25);
    expect(edit.canSave()).toBeTrue();
    edit.save();

    expect(sent).toEqual([]);
    expect(isMarked(form.controls.name)).toBeTrue();
    expect(edit.canSave()).toBeTrue();

    type(form.controls.name, 'Hair Lab');
    edit.save();
    expect(sent).toEqual([{ changes: null, reason: undefined }]);
  });
});

describe('concurrentEdit, refused by the backend', () => {
  let form: FormGroup<{ name: FormControl<string>; bufferMinutes: FormControl<number | null> }>;
  let edit: ConcurrentEdit<Patch, Typed>;
  let sent: (Patch | null)[];
  let refusal: ApiError | null;

  const open = (place: Place | null): void => {
    sent = [];
    form = new FormGroup({
      name: new FormControl('', { nonNullable: true, validators: Validators.required }),
      bufferMinutes: new FormControl<number | null>(null),
    });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: MessageService, useValue: jasmine.createSpyObj('MessageService', ['add']) },
      ],
    });
    edit = TestBed.runInInjectionContext(() =>
      concurrentEdit<Place, Typed, Patch>({
        form,
        current: signal(place),
        changes: changesOf,
        save: (changes) => {
          sent.push(changes);
          return refusal ? throwError(() => refusal) : of(OPENED);
        },
        reload: () => of(OPENED),
        fill: () => undefined,
        saved: () => undefined,
      }),
    );
    form.reset({ name: place?.name ?? '', bufferMinutes: place?.bufferMinutes ?? null });
  };

  beforeEach(() => {
    refusal = new ApiError('VALIDATION_ERROR', 'Validation failed', 422, {
      body: { name: ['Links are not allowed in a name'] },
    });
  });

  it('marks the field that `details.body` names, keeps what was typed and is held back', () => {
    open(OPENED);
    expect(edit.refusal('name')).toBeNull();
    type(form.controls.name, 'lab.md');
    expect(edit.canSave()).toBeTrue();

    edit.save();

    expect(edit.refusal('name')).toBe('field.error.noLinks');
    expect(edit.refusal('bufferMinutes')).toBeNull();
    expect(form.getRawValue()).toEqual({ name: 'lab.md', bufferMinutes: 10 });
    expect(edit.canSave()).toBeFalse();
    expect(edit.conflict()).toBeFalse();
    expect(edit.busy()).toBeFalse();
  });

  it('marks a field that was not typed into, and opens once another one changes', () => {
    open(OPENED);
    type(form.controls.bufferMinutes, 25);
    edit.save();
    expect(edit.refusal('name')).toBe('field.error.noLinks');
    expect(edit.canSave()).toBeFalse();

    refusal = null;
    type(form.controls.bufferMinutes, 30);

    expect(edit.refusal('name')).toBeNull();
    expect(edit.canSave()).toBeTrue();
    edit.save();
    expect(sent).toEqual([{ bufferMinutes: 25 }, { bufferMinutes: 30 }]);
  });

  it('stays open when the refusal names no field of the form', () => {
    refusal = new ApiError('VALIDATION_ERROR', 'Validation failed', 422, {
      body: { _root: ['at least one profile field is required'] },
    });
    open(OPENED);
    type(form.controls.bufferMinutes, 25);

    edit.save();

    expect(isMarked(form)).toBeFalse();
    expect(edit.canSave()).toBeTrue();
  });

  it('sends a new record again only once something in it has changed', () => {
    open(null);
    type(form.controls.name, 'lab.md');
    edit.save();
    expect(edit.refusal('name')).toBe('field.error.noLinks');

    edit.save();
    expect(sent.length).toBe(1);

    type(form.controls.name, 'Lab');
    edit.save();
    expect(sent.length).toBe(2);
  });
});

describe('concurrentEdit, over what is typed and not saved', () => {
  let current: WritableSignal<Place | null>;
  let form: FormGroup<{ name: FormControl<string>; bufferMinutes: FormControl<number | null> }>;
  let edit: ConcurrentEdit<Patch>;
  /** The answers to a save and to a reload, given by the test. */
  let saving: Subject<Place>;
  let reloading: Subject<Place>;

  const fill = (place: Place | null) =>
    form.reset({ name: place?.name ?? '', bufferMinutes: place?.bufferMinutes ?? null });
  const unsaved = () => TestBed.inject(UnsavedChanges).typed();

  const open = (place: Place | null): void => {
    current = signal(place);
    saving = new Subject();
    reloading = new Subject();
    form = new FormGroup({
      name: new FormControl('', { nonNullable: true }),
      bufferMinutes: new FormControl<number | null>(null),
    });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: MessageService, useValue: jasmine.createSpyObj('MessageService', ['add']) },
      ],
    });
    edit = TestBed.runInInjectionContext(() =>
      concurrentEdit<Place, Typed, Patch>({
        form,
        current,
        changes: changesOf,
        save: () => saving as Observable<Place>,
        reload: () => reloading,
        fill,
        saved: () => undefined,
      }),
    );
    fill(place);
  };

  it('holds nothing as it opens, and nothing for a value typed over and put back', () => {
    open(OPENED);
    expect(unsaved()).toBeFalse();

    type(form.controls.name, 'Hair Lab');
    expect(unsaved()).toBeTrue();

    type(form.controls.name, OPENED.name);
    expect(form.dirty).toBeTrue();
    expect(unsaved()).toBeFalse();
  });

  it('holds nothing for the reason alone', () => {
    open(OPENED);
    type(edit.reason, 'Agreed with the owner');
    expect(unsaved()).toBeFalse();
  });

  it('holds what a new record has over the empty form', () => {
    open(null);
    expect(unsaved()).toBeFalse();
    type(edit.reason, 'Agreed with the owner');
    expect(unsaved()).toBeFalse();

    type(form.controls.bufferMinutes, 25);
    expect(unsaved()).toBeTrue();

    type(form.controls.bufferMinutes, null);
    expect(unsaved()).toBeFalse();
  });

  it('holds a field left empty or typed wrong, which is no change to send', () => {
    open(OPENED);
    form.controls.bufferMinutes.addValidators(Validators.required);

    type(form.controls.bufferMinutes, null);
    expect(edit.changes()).toEqual({});
    expect(unsaved()).toBeTrue();

    type(form.controls.bufferMinutes, OPENED.bufferMinutes);
    expect(unsaved()).toBeFalse();
  });

  it('holds a text that is no number, which the form reads as an empty field', () => {
    open(null);
    let text = '';
    form.controls.bufferMinutes.addValidators(() => (text ? { number: true } : null));

    text = '7,5';
    type(form.controls.bufferMinutes, null);
    expect(unsaved()).toBeTrue();

    text = '';
    type(form.controls.bufferMinutes, null);
    expect(unsaved()).toBeFalse();
  });

  it('holds nothing while a save is on its way, and what was typed again once it is refused', () => {
    open(OPENED);
    type(form.controls.bufferMinutes, 25);

    edit.save();
    expect(edit.busy()).toBeTrue();
    expect(unsaved()).toBeFalse();

    saving.error(new ApiError(EDIT_CONFLICT_CODE, 'Conflict', 409));
    expect(unsaved()).toBeTrue();

    edit.reload();
    expect(unsaved()).toBeFalse();
    const fresh = { ...OPENED, name: 'Hair Lab', updatedAt: 'fresh' };
    current.set(fresh);
    reloading.next(fresh);
    reloading.complete();
    expect(edit.busy()).toBeFalse();
    expect(unsaved()).toBeFalse();
  });

  it('holds nothing for what somebody else has changed under the form', () => {
    open(OPENED);
    current.set({ ...OPENED, name: 'Hair Lab', updatedAt: 'theirs' });

    expect(edit.conflict()).toBeTrue();
    expect(unsaved()).toBeFalse();

    type(form.controls.bufferMinutes, 25);
    expect(unsaved()).toBeTrue();
  });
});

describe('concurrentEdit, when the record is replaced under the open form', () => {
  let place: WritableSignal<Place>;
  let form: FormGroup<{ name: FormControl<string>; bufferMinutes: FormControl<number | null> }>;
  let edit: ConcurrentEdit<Patch>;
  /** Every save: the changes, and the `updatedAt` they went under. */
  let sent: (Patch & { updatedAt: string })[];
  /** What a reload answers with. */
  let stored: Place;
  let refused: boolean;

  beforeEach(() => {
    place = signal(OPENED);
    sent = [];
    refused = false;
    form = new FormGroup({
      name: new FormControl('', { nonNullable: true }),
      bufferMinutes: new FormControl<number | null>(null),
    });
    const fill = ({ name, bufferMinutes }: Place) => form.reset({ name, bufferMinutes });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: MessageService, useValue: jasmine.createSpyObj('MessageService', ['add']) },
      ],
    });
    edit = TestBed.runInInjectionContext(() =>
      concurrentEdit<Place, Typed, Patch>({
        form,
        current: place,
        changes: changesOf,
        save: (patch) => {
          sent.push({ updatedAt: place().updatedAt, ...patch });
          return refused
            ? throwError(() => new ApiError(EDIT_CONFLICT_CODE, 'Conflict', 409))
            : of(place());
        },
        reload: () => {
          place.set(stored);
          return of(stored);
        },
        fill,
        saved: () => undefined,
      }),
    );
    // As the forms do it: filled only after the edit has been made.
    fill(OPENED);
  });

  it('goes on under the fresh `updatedAt` while no field of the form has moved', () => {
    form.controls.bufferMinutes.setValue(25);

    place.set({ ...OPENED, rating: 1.5, updatedAt: 'blocked' });

    expect(edit.conflict()).toBeFalse();
    edit.save();
    expect(sent).toEqual([{ updatedAt: 'blocked', bufferMinutes: 25 }]);
  });

  it('has nothing to save after it while nothing is typed', () => {
    place.set({ ...OPENED, rating: 1.5, updatedAt: 'blocked' });

    expect(edit.conflict()).toBeFalse();
    expect(edit.canSave()).toBeFalse();
  });

  const theirs: [string, Partial<Place>][] = [
    ['a field nobody touched here', { name: 'Hair Lab' }],
    ['the field typed over here', { bufferMinutes: 15 }],
    ['that field, to the very value typed here', { bufferMinutes: 25 }],
  ];
  for (const [what, change] of theirs) {
    it(`is a conflict, and saves nothing, once somebody else has changed ${what}`, () => {
      form.controls.bufferMinutes.setValue(25);

      place.set({ ...OPENED, ...change, updatedAt: 'blocked' });

      expect(edit.conflict()).toBeTrue();
      form.controls.bufferMinutes.setValue(30);
      expect(edit.canSave()).toBeFalse();
      edit.save();
      expect(sent).toEqual([]);
    });
  }

  it('compares with what the form was filled with, not with the record before', () => {
    place.set({ ...OPENED, name: 'Hair Lab', updatedAt: 'blocked' });
    expect(edit.conflict()).toBeTrue();

    place.set({ ...OPENED, name: 'Hair Lab', updatedAt: 'lifted' });

    expect(edit.conflict()).toBeTrue();
    expect(edit.canSave()).toBeFalse();
  });

  it('starts over from what the reload has filled in', () => {
    form.controls.bufferMinutes.setValue(25);
    stored = { ...OPENED, name: 'Hair Lab', updatedAt: 'fresh' };
    place.set({ ...stored, updatedAt: 'blocked' });

    edit.reload();

    expect(edit.conflict()).toBeFalse();
    expect(edit.canSave()).toBeFalse();
    form.controls.bufferMinutes.setValue(25);
    place.set({ ...stored, updatedAt: 'lifted' });
    edit.save();
    expect(sent).toEqual([{ updatedAt: 'lifted', bufferMinutes: 25 }]);
  });

  it('leaves a refused save a conflict until the reload', () => {
    form.controls.bufferMinutes.setValue(25);
    refused = true;
    edit.save();
    expect(edit.conflict()).toBeTrue();

    place.set({ ...OPENED, updatedAt: 'blocked' });

    expect(edit.conflict()).toBeTrue();
    expect(edit.canSave()).toBeFalse();
  });
});

describe('concurrentEdit, when the record has been removed meanwhile', () => {
  let gone: Place[];
  let toasts: jasmine.Spy;
  let form: FormGroup<{ name: FormControl<string>; bufferMinutes: FormControl<number | null> }>;

  const open = (save: () => Observable<Place>): ConcurrentEdit<Patch> => {
    gone = [];
    toasts = jasmine.createSpy('add');
    form = new FormGroup({
      name: new FormControl('', { nonNullable: true }),
      bufferMinutes: new FormControl<number | null>(null),
    });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: MessageService, useValue: { add: toasts } },
      ],
    });
    const edit = TestBed.runInInjectionContext(() =>
      concurrentEdit<Place, Typed, Patch>({
        form,
        current: signal(OPENED),
        changes: changesOf,
        save,
        reload: () => of(null),
        fill: () => undefined,
        saved: () => undefined,
        gone: (place) => gone.push(place),
      }),
    );
    form.reset({ name: OPENED.name, bufferMinutes: OPENED.bufferMinutes });
    type(form.controls.bufferMinutes, 25);
    return edit;
  };

  it('hands over the record a save did not find, and leaves the words to whoever asked', () => {
    const edit = open(() => throwError(() => new ApiError('NOT_FOUND', 'Not found', 404)));

    edit.save();

    expect(gone).toEqual([OPENED]);
    expect(edit.busy()).toBeFalse();
    expect(edit.conflict()).toBeFalse();
    expect(toasts).not.toHaveBeenCalled();
  });

  it('hands over the record a reload did not find, and leaves the words to whoever asked', () => {
    const edit = open(() => throwError(() => new ApiError(EDIT_CONFLICT_CODE, 'Conflict', 409)));
    edit.save();
    expect(edit.conflict()).toBeTrue();

    edit.reload();

    expect(gone).toEqual([OPENED]);
    expect(edit.busy()).toBeFalse();
    expect(toasts).not.toHaveBeenCalled();
  });
});

describe('concurrentEdit, left while a save is on its way', () => {
  const SAVED: Place = { ...OPENED, bufferMinutes: 25, updatedAt: 'saved' };
  let place: EnvironmentInjector;
  let answer: Subject<Place>;
  let words: (code: string) => { title: string; reason: string } | null;
  let toasts: jasmine.Spy;
  let saved: Place[];

  /** Types and saves; what the save goes with is kept for the test. */
  const save = (): ConcurrentEdit<Patch> => {
    const form = new FormGroup({
      name: new FormControl('', { nonNullable: true }),
      bufferMinutes: new FormControl<number | null>(null),
    });
    const edit = place.runInContext(() =>
      concurrentEdit<Place, Typed, Patch>({
        form,
        current: signal(OPENED),
        changes: changesOf,
        save: (_changes, _reason, context) => {
          words = (code) => context.get(UNSAID_REFUSAL)(new ApiError(code, 'no', 409));
          return answer;
        },
        reload: () => of(OPENED),
        fill: () => undefined,
        saved: (value) => saved.push(value),
        toast: ({ bufferMinutes }, typed, changes) => ({
          key: 'salon.edit.saved',
          warn: bufferMinutes !== typed.bufferMinutes || changes?.bufferMinutes !== bufferMinutes,
        }),
        gone: () => fail('nobody is there to close the form'),
        reasonOnceLeft: ({ code }) => (code === 'NOT_FOUND' ? 'Його вже прибрано.' : null),
      }),
    );
    form.reset({ name: OPENED.name, bufferMinutes: OPENED.bufferMinutes });
    type(form.controls.bufferMinutes, 25);
    edit.save();
    return edit;
  };

  beforeEach(() => {
    answer = new Subject();
    saved = [];
    toasts = jasmine.createSpy('add');
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: MessageService, useValue: { add: toasts } },
      ],
    });
    place = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
  });

  it('is told as the form tells it, and hands nothing over', () => {
    save();
    place.destroy();
    expect(answer.observed).withContext('it goes on to its end').toBeTrue();

    answer.next(SAVED);
    answer.complete();

    expect(toasts.calls.allArgs().map(([{ severity, summary }]) => [severity, summary])).toEqual([
      ['success', 'Зміни збережено.'],
    ]);
    expect(saved).toEqual([]);
  });

  it('has words for the refusals the form would have said', () => {
    save();
    expect(words('EDIT_CONFLICT')).toBeNull();
    expect(words('NOT_FOUND')).toBeNull();

    place.destroy();

    const title = 'Зміни не збережено.';
    expect(words('EDIT_CONFLICT')).toEqual({ title, reason: 'Дані тим часом змінив хтось інший.' });
    expect(words('NOT_FOUND')).toEqual({ title, reason: 'Його вже прибрано.' });
    answer.error(new ApiError('NOT_FOUND', 'Not found', 404));
    expect(toasts).not.toHaveBeenCalled();
  });
});
