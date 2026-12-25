import { expect, type Locator } from '@playwright/test';

/**
 * A PrimeNG select as an administrator uses it. A page that still grows under an open list closes
 * it again, and a click on one of its options is then lost without an error, so each step here is
 * tried until it took.
 */

const STEP = { timeout: 2_000 };
const ALL = { timeout: 30_000 };

/** The options alone: what an empty list says instead of them has the same role. */
export const optionsOf = (select: Locator): Locator => select.locator('.p-select-option');
export const searchOf = (select: Locator): Locator => select.locator('.p-select-filter');

/** Opens the list and leaves it open. */
export async function openSelect(select: Locator): Promise<void> {
  await expect(async () => {
    if (!(await select.getByRole('listbox').isVisible())) {
      await select.locator('.p-select-dropdown').click(STEP);
    }
    await expect(optionsOf(select).first()).toBeVisible(STEP);
  }).toPass(ALL);
}

/**
 * Chooses the option of exactly this name, found by `typed` where the list has a search. The closed
 * field then holds the whole name; `shown` is the line of it on screen, when only a screen reader
 * gets the rest.
 */
export async function choose(
  select: Locator,
  name: string,
  typed?: string,
  shown?: string,
): Promise<void> {
  const field = select.getByRole('combobox');
  await expect(async () => {
    await openSelect(select);
    if (typed !== undefined) {
      await searchOf(select).fill(typed, STEP);
    }
    await select.getByRole('option', { name, exact: true }).click(STEP);
    // First: until its template is there, the field shows the whole name for a moment.
    if (shown !== undefined) {
      await expect(field.getByText(shown, { exact: true })).toBeVisible(STEP);
    }
    await expect(field).toHaveText(name, STEP);
  }).toPass(ALL);
  await expect(select.getByRole('listbox')).toBeHidden();
}

/** What a screen reader calls the options shown, in their order. */
export const optionNames = (select: Locator): Promise<string[]> =>
  optionsOf(select).evaluateAll((options) =>
    options.map((option) => option.getAttribute('aria-label') ?? ''),
  );

/**
 * These and no others, in this order. An array given to `toContainText` allows others between them,
 * so on its own it passes before a search has narrowed anything.
 */
export async function expectOnly(items: Locator, texts: readonly string[]): Promise<void> {
  await expect(items).toHaveCount(texts.length);
  await expect(items).toContainText([...texts]);
}

export const heightOf = async (locator: Locator): Promise<number> =>
  (await locator.boundingBox())!.height;

/** A field may cut the chosen value; a pointer over it tells the whole. */
export async function expectWholeOnHover(select: Locator, value: string): Promise<void> {
  const tooltip = select.page().getByRole('tooltip');
  await select.getByRole('combobox').hover();
  await expect(tooltip).toHaveText(value);
  await select.page().getByTestId('section-title').hover();
  await expect(tooltip).toHaveCount(0);
}

/**
 * A filter of a journal takes one line, whatever is chosen in it: neither its longest value nor its
 * shortest moves what stands below the filters.
 */
export async function expectSteadyFilter(select: Locator, filters: Locator): Promise<void> {
  const height = await heightOf(select);
  const width = select.page().viewportSize()!.width;
  const untouched = await heightOf(filters);
  await openSelect(select);
  const names = (await optionNames(select)).sort((a, b) => a.length - b.length);
  await select.page().keyboard.press('Escape');

  await choose(select, names[0]);
  const chosen = await heightOf(filters);
  // On a phone the button that resets the filters, there once one is set, takes a row of its own.
  if (width >= 1024) {
    expect(chosen).toBe(untouched);
  }

  const longest = names.at(-1)!;
  await choose(select, longest);
  expect(await heightOf(filters)).toBe(chosen);
  expect(await heightOf(select)).toBe(height);
  await expectWholeOnHover(select, longest);
}
