import { expect, type Locator, type Page } from '@playwright/test';
import { switchLanguage } from './app.fixture';

/** Monday first, as the rows of the week form stand. */
const WEEK_FORM = [
  {
    language: 'Русский',
    days: ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'],
    open: 'Открыто',
    closed: 'Закрыто',
    from: 'Открытие',
    to: 'Закрытие',
  },
  {
    language: 'Română',
    days: ['luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă', 'duminică'],
    open: 'Deschis',
    closed: 'Închis',
    from: 'Deschidere',
    to: 'Închidere',
  },
  {
    language: 'Українська',
    days: ['понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота', 'неділя'],
    open: 'Відкрито',
    closed: 'Зачинено',
    from: 'Відкриття',
    to: 'Закриття',
  },
];

/**
 * The week form is open: in every language each checkbox and each time field is found by its day.
 * Leaves the panel in Ukrainian.
 */
export async function expectFieldsNameTheirDay(page: Page): Promise<void> {
  const form = page.getByTestId('hours-form');
  for (const { language, days, open, closed, from, to } of WEEK_FORM) {
    await switchLanguage(page, language);
    for (const [index, day] of days.entries()) {
      const row = form.getByTestId('hours-edit-day').nth(index);
      const toggle = row.getByTestId('hours-open');
      const isOpen = await toggle.isChecked();
      await expect(toggle).toHaveAccessibleName(`${day}, ${isOpen ? open : closed}`);
      for (const [label, testId] of [
        [from, 'hours-start'],
        [to, 'hours-end'],
      ]) {
        const field = form.getByLabel(`${day}, ${label}`, { exact: true });
        await expect(field).toHaveCount(isOpen ? 1 : 0);
        await expect(field.and(row.getByTestId(testId))).toHaveCount(isOpen ? 1 : 0);
      }
    }
  }
}

/** What saving makes of a day stored with several windows, once it has been changed. */
const splitDayWarnings = (windows: string) => ({
  Русский: `После сохранения вместо ${windows} будет одно окно.`,
  Română: `După salvare, în loc de ${windows} va fi un singur interval.`,
  Українська: `Після збереження замість ${windows} буде одне вікно.`,
});

/**
 * The week form is open and nobody has touched `day`, stored with several `windows`. Its closing
 * time is changed, then typed back, so the day looks as it was opened: all the same the form says
 * in every language that saving leaves one window, under the day and in the description of its
 * fields. Closed, the day has no window to speak of. Leaves it changed and open, and the panel in
 * Ukrainian.
 */
export async function expectSplitDayWarned(
  page: Page,
  day: Locator,
  windows: string,
): Promise<void> {
  const note = day.getByTestId('hours-split');
  const toggle = day.getByTestId('hours-open');
  const end = day.getByTestId('hours-end');
  const warnings = splitDayWarnings(windows);
  await expect(note).toContainText(`(${windows}). Вони збережуться`);
  await expect(note).not.toHaveClass(/text-warning/);

  const stored = await end.inputValue();
  await end.fill('17:30');
  await expect(note).toHaveText(warnings.Українська);
  await end.fill(stored);
  for (const [language, warning] of Object.entries(warnings)) {
    await switchLanguage(page, language);
    await expect(note).toHaveText(warning);
    await expect(note).toHaveClass(/text-warning/);
    for (const field of [toggle, day.getByTestId('hours-start'), end]) {
      // The Години роботи of the Салон may come first.
      await expect(field).toHaveAccessibleDescription(new RegExp(`${warning}$`));
    }
  }

  await toggle.uncheck();
  await expect(note).toHaveCount(0);
  await toggle.check();
  await expect(note).toHaveText(warnings.Українська);
  await expect(end).toHaveValue(stored);
}

/** What stands under the times of особливі години, and describes them after any error. */
export const TIME_OFF_WINDOW_HINT: Record<string, string> = {
  Русский:
    'Это окно, которое остаётся рабочим, а не время отсутствия. Особые часы действуют только в дни, когда Мастер работает по недельным часам.',
  Română:
    'Acesta este intervalul care rămâne lucrător, nu timpul absenței. Orele speciale se aplică doar în zilele în care Maestrul lucrează conform orelor săptămânale.',
  Українська:
    'Це вікно, що лишається робочим, а не час відсутності. Особливі години подаються лише на дні, коли Майстер працює за тижнем.',
};

const TIME_OFF_FORM = [
  {
    language: 'Русский',
    type: 'Тип',
    from: 'Часы, в которые Мастер работает: начало',
    to: 'Часы, в которые Мастер работает: конец',
    reason: {
      independent: 'Причина Отсутствия — её видит Мастер (необязательно)',
      inSalon: 'Причина Отсутствия — её видят Мастер и Салон (необязательно)',
    },
  },
  {
    language: 'Română',
    type: 'Tip',
    from: 'Orele în care Maestrul lucrează: început',
    to: 'Orele în care Maestrul lucrează: sfârșit',
    reason: {
      independent: 'Motivul Absenței — îl vede Maestrul (opțional)',
      inSalon: 'Motivul Absenței — îl văd Maestrul și Salonul (opțional)',
    },
  },
  {
    language: 'Українська',
    type: 'Тип',
    from: 'Години, які Майстер працює: початок',
    to: 'Години, які Майстер працює: кінець',
    reason: {
      independent: 'Причина Відсутності — її бачить Майстер (необов’язково)',
      inSalon: 'Причина Відсутності — її бачать Майстер і Салон (необов’язково)',
    },
  },
];

/**
 * The form of a Відсутність is open on особливі години with nothing wrong in it: in every language
 * its two times say whose hours they are, its types are one group and its reason says who sees it:
 * for a Майстер салону the Салон too. Leaves the panel in Ukrainian.
 */
export async function expectTimeOffFieldsNamed(
  page: Page,
  masterKind: 'independent' | 'inSalon',
): Promise<void> {
  const form = page.getByTestId('time-off-form');
  for (const { language, type, from, to, reason } of TIME_OFF_FORM) {
    await switchLanguage(page, language);
    await expect(
      form.getByRole('radiogroup', { name: type, exact: true }).getByRole('radio'),
    ).toHaveCount(2);
    for (const [name, testId] of [
      [from, 'time-off-start'],
      [to, 'time-off-end'],
    ]) {
      const field = form.getByTestId(testId);
      await expect(field).toHaveAccessibleName(name);
      await expect(field).toHaveAccessibleDescription(TIME_OFF_WINDOW_HINT[language]);
    }
    await expect(form.getByTestId('time-off-reason')).toHaveAccessibleName(reason[masterKind]);
  }
}
