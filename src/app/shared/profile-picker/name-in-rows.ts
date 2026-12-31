import { linkedSignal, type Signal } from '@angular/core';

/**
 * What a list narrowed to the chosen profile calls it: the first name among those its rows say, or
 * `''` while none has said one. A picker that does not offer the profile takes its name from here.
 * The name stays while other rows of the same profile are read, and when there are none, so the
 * field does not flicker with the list.
 */
export function nameInRows(
  chosen: () => string | null,
  names: () => readonly string[] | undefined,
): Signal<string> {
  return linkedSignal<{ id: string | null; name: string }, string>({
    source: () => {
      const id = chosen();
      return { id, name: (id && names()?.find((name) => name.trim())?.trim()) || '' };
    },
    computation: ({ id, name }, previous) =>
      name || (previous?.source.id === id ? previous.value : ''),
  }).asReadonly();
}
