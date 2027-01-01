import { Component, provideZonelessChangeDetection } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { I18nService, LANGUAGE_STORAGE_KEY } from '../i18n/i18n.service';
import { NumberField, readNumber, writeLimit, writeNumber } from './number-field';

describe('readNumber', () => {
  const cases: [typed: string, whole: number | null, decimal: number | null][] = [
    ['0', 0, 0],
    ['500', 500, 500],
    ['0500', 500, 500],
    // A comma or a point: the decimal sign of a percentage, and never one of a price.
    ['7,5', null, 7.5],
    ['7.5', null, 7.5],
    ['0,5', null, 0.5],
    ['35,5', null, 35.5],
    ['37,5', null, 37.5],
    ['150,50', null, 150.5],
    ['150.50', null, 150.5],
    ['150,00', null, 150],
    ['1,500', null, 1.5],
    ['1.500', null, 1.5],
    ['1,000', null, 1],
    ['1.000', null, 1],
    ['2.000', null, 2],
    ['10.000', null, 10],
    ['1,2', null, 1.2],
    // Two signs are no number, in whichever order.
    ['1.000,50', null, null],
    ['1,000.50', null, null],
    ['1.000.000', null, null],
    ['7,5,5', null, null],
    ['7..5', null, null],
    // A sign without digits on both sides is a number half typed.
    ['7,', null, null],
    [',5', null, null],
    // Thousands set apart by a space of any width.
    ['1 500', 1500, null],
    ['1\u00a0500', 1500, null],
    ['1\u202f500', 1500, null],
    ['1\u2009500', 1500, null],
    ['12 345 678', 12345678, null],
    // A space elsewhere stands between two numbers, not inside one.
    ['150 50', null, null],
    ['1 5', null, null],
    ['1500 000', null, null],
    ['1  500', null, null],
    // Two cells of a spreadsheet, pasted together.
    ['150\t500', null, null],
    // What a paste brings around the number.
    [' 500 ', 500, 500],
    ['\u00a07,5\t', null, 7.5],
    ['500 MDL', null, null],
    // A price as it is copied from a table of the panel.
    ['500\u00a0MDL', null, null],
    ['7,5%', null, null],
    ['1’500', null, null],
    // What a browser's own number field takes for a number.
    ['1e3', null, null],
    ['-5', null, null],
    ['+5', null, null],
    ['Infinity', null, null],
    ['0x10', null, null],
    ['abc', null, null],
    ['٣', null, null],
    ['', null, null],
    [' ', null, null],
    // The last one a number still holds exactly; the next would be saved as another.
    ['9007199254740991', 9007199254740991, 9007199254740991],
    ['9007199254740993', null, null],
  ];

  for (const [typed, whole, decimal] of cases) {
    it(`takes «${typed}» for ${whole} as a whole number and for ${decimal} as a decimal`, () => {
      expect(readNumber(typed, 'whole')).toBe(whole);
      expect(readNumber(typed, 'decimal')).toBe(decimal);
    });
  }
});

describe('writeLimit', () => {
  it('sets the thousands apart by a space that no line ends at, and is read back', () => {
    for (const [limit, written] of [
      [0, '0'],
      [720, '720'],
      [1000, '1\u00a0000'],
      [10_000_000, '10\u00a0000\u00a0000'],
    ] as const) {
      expect(writeLimit(limit)).toBe(written);
      expect(readNumber(written, 'whole')).toBe(limit);
    }
  });
});

describe('writeNumber', () => {
  it('writes the decimal sign of the language', () => {
    expect(writeNumber(35.5, 'uk-UA')).toBe('35,5');
    expect(writeNumber(35.5, 'ru-RU')).toBe('35,5');
    expect(writeNumber(35.5, 'ro-RO')).toBe('35,5');
    expect(writeNumber(35.5, 'en-US')).toBe('35.5');
  });

  it('sets no thousands apart: in ro that would be the point nobody may type', () => {
    for (const locale of ['uk-UA', 'ru-RU', 'ro-RO', 'en-US']) {
      expect(writeNumber(1000, locale)).withContext(locale).toBe('1000');
      expect(writeNumber(1234567, locale)).withContext(locale).toBe('1234567');
    }
  });

  it('writes what is read back as the same number', () => {
    for (const locale of ['uk-UA', 'ru-RU', 'ro-RO', 'en-US']) {
      for (const stored of [0, 0.1, 7.5, 12.345, 33.33, 33.333333333333336, 99.99, 100]) {
        expect(readNumber(writeNumber(stored, locale), 'decimal'))
          .withContext(`${stored} in ${locale}`)
          .toBe(stored);
      }
    }
  });
});

@Component({
  imports: [ReactiveFormsModule, NumberField],
  template: `
    <input appNumberField="whole" [formControl]="price" />
    <input appNumberField="decimal" [formControl]="percent" />
  `,
})
class NumberForm {
  readonly price = new FormControl<number | null>(500);
  readonly percent = new FormControl<number | null>(35.5);
}

describe('NumberField', () => {
  let fixture: ComponentFixture<NumberForm>;
  let price: HTMLInputElement;
  let percent: HTMLInputElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(NumberForm);
    await fixture.whenStable();
    [price, percent] = Array.from<HTMLInputElement>(
      fixture.nativeElement.querySelectorAll('input'),
    );
  });

  afterEach(() => localStorage.removeItem(LANGUAGE_STORAGE_KEY));

  /** Key by key, as a person does. */
  const type = (field: HTMLInputElement, text: string) => {
    field.value = '';
    for (const key of text) {
      field.value += key;
      field.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: key }));
    }
  };

  /** The whole text at once. */
  const paste = (field: HTMLInputElement, text: string) => {
    field.value = text;
    field.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste' }));
  };

  it('is a text input with the keyboard of its kind', () => {
    expect([price.type, price.inputMode]).toEqual(['text', 'numeric']);
    expect([percent.type, percent.inputMode]).toEqual(['text', 'decimal']);
  });

  it('opens on what is stored, untouched and valid', () => {
    const { price: whole, percent: decimal } = fixture.componentInstance;

    expect([price.value, percent.value]).toEqual(['500', '35,5']);
    expect([whole.value, decimal.value]).toEqual([500, 35.5]);
    expect([whole.pristine, decimal.pristine, whole.valid, decimal.valid]).not.toContain(false);
  });

  it('opens with the decimal sign of the panel’s language', () => {
    for (const language of ['uk', 'ru', 'ro']) {
      TestBed.inject(I18nService).setLanguage(language);
      fixture.componentInstance.percent.reset(35.5);
      expect(percent.value).withContext(language).toBe('35,5');
    }
  });

  for (const [how, enter] of [
    ['typed', type],
    ['pasted', paste],
  ] as const) {
    it(`hands over a number that was ${how}`, () => {
      enter(price, '1 500');
      enter(percent, '7,5');

      const { price: whole, percent: decimal } = fixture.componentInstance;
      expect([whole.value, decimal.value]).toEqual([1500, 7.5]);
      expect([whole.valid, decimal.valid, whole.dirty, decimal.dirty]).not.toContain(false);
      expect([price.value, percent.value]).toEqual(['1 500', '7,5']);
    });

    it(`refuses what is no number when it was ${how}, and leaves it in the field`, () => {
      const whole = fixture.componentInstance.price;
      for (const text of ['1.000', '1,000', '150,50', '150 50', '1e3', '-5', 'abc', '500 MDL']) {
        enter(price, text);
        expect(whole.value).withContext(text).toBeNull();
        expect(whole.errors).withContext(text).toEqual({ number: true });
        expect(price.value).toBe(text);
      }

      const decimal = fixture.componentInstance.percent;
      for (const text of ['1.000,5', '7,5,5', '1 500', '1e1', '-5', 'abc', '7,5%']) {
        enter(percent, text);
        expect(decimal.value).withContext(text).toBeNull();
        expect(decimal.errors).withContext(text).toEqual({ number: true });
        expect(percent.value).toBe(text);
      }
    });
  }

  it('is the stored number again once that is typed back', () => {
    const { percent: decimal } = fixture.componentInstance;

    type(percent, '35,x');
    type(percent, '35.5');

    expect(decimal.value).toBe(35.5);
    expect(decimal.valid).toBeTrue();
  });

  it('leaves an empty field to the form: no number, and no mistake', () => {
    const { price: whole } = fixture.componentInstance;

    for (const text of ['', ' ']) {
      paste(price, text);
      expect(whole.value).toBeNull();
      expect(whole.errors).toBeNull();
    }
  });

  it('drops a mistake when the form writes a number, also the one it held before', () => {
    const { price: whole } = fixture.componentInstance;

    for (const next of [700, null]) {
      type(price, '1.000');
      expect(whole.valid).toBeFalse();

      whole.reset(next);

      expect(price.value).toBe(next === null ? '' : '700');
      expect(whole.errors).toBeNull();
    }
  });

  it('refuses a stored price that is not whole instead of rounding it', () => {
    const { price: whole } = fixture.componentInstance;

    whole.reset(99.5);

    expect(price.value).toBe('99,5');
    expect(whole.value).toBe(99.5);
    expect(whole.errors).toEqual({ number: true });
  });

  it('says when it was left, and follows a control that is disabled', () => {
    const { price: whole } = fixture.componentInstance;

    price.dispatchEvent(new Event('blur'));
    expect(whole.touched).toBeTrue();

    whole.disable();
    expect(price.disabled).toBeTrue();
    whole.enable();
    expect(price.disabled).toBeFalse();
  });
});
