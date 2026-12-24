/**
 * How the panel finds a person, a place or an option by what an administrator types, usually out of
 * a support request: the search box of the Салони, Незалежні майстри and Клієнти lists asks here, and so does
 * the filter of every `p-select` (registered in `app.config.ts`). One rule, so that a name one
 * screen finds is found on the next.
 */

/** Latin letters that Unicode does not take apart into a plain letter and a mark. */
const UNMARKED: Readonly<Record<string, string>> = {
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  đ: 'd',
  ð: 'd',
  ı: 'i',
  ł: 'l',
};

/**
 * The text without what people write differently: letter case, the marks of Latin letters (ș, ş and
 * s are one), ё for е, the kind of apostrophe, the number of spaces.
 *
 * Marks come off Latin letters alone: й and ї are letters of their own, so «Андрий» is not «Андрій».
 */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[æœøđðıł]/g, (letter) => UNMARKED[letter])
    .replace(/ё/g, 'е')
    .replace(/[’‘ʼʹ′´`＇]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * What the query finds, asked of one value at a time: a name, an email, a phone, a label. An empty
 * query finds all. A query of digits is looked for in a phone however either is written, and in any
 * other value only as typed, so that it never gathers digits from all over a name.
 */
export function searchMatcher(query: string): (value: string | null | undefined) => boolean {
  const needle = foldText(query);
  if (needle === '') {
    return () => true;
  }
  const matchesOtherwise = PHONE_SIGNS.test(needle) ? phoneMatcher(needle) : wordsMatcher(needle);
  return (value) => {
    const text = foldText(value ?? '');
    return text.includes(needle) || matchesOtherwise(text);
  };
}

/** The same for a single question, in the shape of a PrimeNG filter. */
export const matchesSearch = (value: string | null | undefined, query: string): boolean =>
  searchMatcher(query)(value);

const wordsOf = (text: string): string[] => text.split(/[\s-]+/).filter(Boolean);

/** «Орлеанська Дарина» for «Дарина Орлеанська»: each word typed starts a word of its own. */
function wordsMatcher(needle: string): (text: string) => boolean {
  // The longest first: «an ana» must not spend «Ana» on «an» and leave «ana» with nothing.
  const typed = wordsOf(needle).sort((a, b) => b.length - a.length);
  if (typed.length < 2) {
    return () => false;
  }
  return (text) => {
    const left = wordsOf(text);
    return typed.every((start) => {
      const at = left.findIndex((word) => word.startsWith(start));
      if (at >= 0) {
        left.splice(at, 1);
      }
      return at >= 0;
    });
  };
}

/** Nothing but digits and what people put between them. */
const PHONE_SIGNS = /^[\d\s+()./\p{Pd}]+$/u;

const digitsOf = (text: string): string => text.replace(/\D/g, '');

function phoneMatcher(needle: string): (text: string) => boolean {
  const typed = digitsOf(needle);
  if (typed === '') {
    return () => false;
  }
  // «+44 (0)20…» shows the zero to leave out, but in «+38 (0)67…» it belongs to the country's code,
  // so the number is looked for both ways.
  const starts = [needle, needle.replace(/\(\s*0\s*\)/g, '')].flatMap((written) =>
    internationalForms(digitsOf(written)),
  );
  return (text) => {
    const digits = PHONE_SIGNS.test(text) ? digitsOf(text) : '';
    // «24/7» is a name: a value short of six digits is found only as it is typed.
    return (
      digits.length >= 6 &&
      (digits.includes(typed) || starts.some((start) => digits.startsWith(start)))
    );
  };
}

/** Where the platform's people have their numbers: Moldova, Ukraine, Romania. */
const COUNTRY_CODES = ['373', '380', '40'] as const;

/**
 * How a number starts in full, by the digits typed: without the «00» of a call abroad, and without
 * the zero of a call at home, whether that opens the number or was left after the country's code.
 */
function internationalForms(typed: string): string[] {
  if (/^0[1-9]/.test(typed)) {
    return COUNTRY_CODES.map((code) => code + typed.slice(1));
  }
  // The last four digits of a number are a usual thing to look for: «0037» or «4007» among them
  // would list a whole country.
  if (typed.length < 5) {
    return [];
  }
  const number = typed.replace(/^00/, '');
  const code = COUNTRY_CODES.find((country) => number.startsWith(`${country}0`));
  return [code ? code + number.slice(code.length + 1) : number];
}
