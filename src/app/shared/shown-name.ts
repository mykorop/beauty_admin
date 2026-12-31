import { Pipe, type PipeTransform } from '@angular/core';

/**
 * A name as the panel shows it, without the spaces around it, or `fallback` where there is none. One
 * of spaces only is none: shown as it is stored, it leaves an empty cell and a link that can be
 * neither seen nor read out.
 */
export const shownName = (name: string | null | undefined, fallback = '—'): string =>
  name?.trim() || fallback;

/** Several names in one line, each as `shownName` has it; «—» when there are none. */
export const shownNames = (names: readonly string[]): string =>
  names.map((name) => shownName(name)).join(', ') || '—';

/** `shownName` in a template: `{{ salon.name | shownName }}`. */
@Pipe({ name: 'shownName' })
export class ShownNamePipe implements PipeTransform {
  transform(name: string | null | undefined, fallback?: string): string {
    return shownName(name, fallback);
  }
}
