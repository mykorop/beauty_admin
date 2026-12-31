/**
 * The whole label of the chosen option, or nothing: the tooltip of a select whose field is narrower
 * than some of its labels and cuts them.
 */
export const chosenLabel = <T>(
  options: readonly { value: T; label: string }[],
  chosen: T | null,
): string => options.find((option) => option.value === chosen)?.label ?? '';
