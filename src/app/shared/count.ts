/**
 * Writes a count in the panel's language: «1 539» in uk and ru, «1.539» in ro. The space is U+00A0,
 * so no line ends inside a number. For a text, write a count that can reach a thousand before it is
 * passed: `t` prints a parameter as it comes.
 */
export function countFormat(locale: string): (count: number) => string {
  const format = new Intl.NumberFormat(locale);
  return (count) => format.format(count);
}
