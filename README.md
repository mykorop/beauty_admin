# beauty_admin

Desktop web admin panel for the BookMe Platform Administrator. Angular 20 (standalone, zoneless,
signals + RxJS), Tailwind 4, PrimeNG, Amplify Auth against the existing Cognito pool. Talks only to
`admin-api` (`bookme-backend/services/admin-api`).

Domain vocabulary: `CONTEXT.md`. Decisions: `docs/adr/`. Specs and tickets: `.scratch/`.

## Commands

```bash
npm start                # dev environment, http://localhost:4200 (allowed by admin-api CORS)
npm run start:staging
npm run build            # development build
npm run build:staging / build:prod   # + source maps to Sentry when SENTRY_AUTH_TOKEN is set; no .map left
npm run typecheck        # app, unit specs and e2e
npm run test:ci          # Karma, headless
npm run e2e              # Playwright; starts `ng serve` in `e2e` on :4300 and `e2e-sentry` on :4301 itself
```

## Hosting

The panel runs on Hetzner Webhosting (konsoleH product «BOOKME HOSTING», server
`www33.your-server.de`), since 2026-12-04:

| Build | URL | Folder on the server |
| --- | --- | --- |
| `npm run build:prod` | https://admin.bookme.md | `public_html/admin` |
| `npm run build` (development) | https://admin-dev.bookme.md | `public_html/admin-dev` |

No host serves a staging build. How to upload over SFTP, in which order, and what to check
afterwards: `.claude/skills/hetzner-deploy/SKILL.md`. Every upload to admin.bookme.md raises the
panel's version first: `AGENTS.md`, «Version».

Upload the contents of `dist/beauty-admin/browser/` to the subdomain's document root,
including the hidden `.htaccess` file. Angular's existing `public/` asset configuration
copies `public/.htaccess` into every build. It serves `index.html` for client-side routes
such as `/login` and `/dashboard`, so direct links and browser reloads work. It also redirects
http to https, compresses responses and sets caching: content-named scripts, styles and media
for a year, everything else revalidated. The website's `.htaccess` one folder up does not
reach the panel's folders, so the panel needs all of this in its own file.

Build it with `npm run build:prod` (or `build:staging`), not a bare `ng build`: the npm script is
what takes the source maps out of `dist` again (see Sentry).

Apache must enable `mod_rewrite` and allow these rules through `AllowOverride FileInfo` (or
`AllowOverride All`); compression and caching apply where `mod_deflate` and `mod_headers` are on. If nginx serves the app without Apache,
configure the equivalent `try_files $uri $uri/ /index.html;` fallback in nginx instead.

Search engines are kept out twice: `<meta name="robots" content="noindex, nofollow">` in
`src/index.html`, and the same in an `X-Robots-Tag` header from `.htaccess` (`mod_headers`). Do not
add a `robots.txt` that disallows the panel: a crawler that may not open a page never sees its
`noindex`.

## Environments

`src/environments/environment*.ts`, swapped by `fileReplacements` per build configuration
(`development`, `staging`, `production`, `e2e`, and `e2e-sentry` for the one Sentry spec). `dev`
and `staging` share one Cognito pool and one table on the backend, and the header indicator says
so. `adminApiUrl` is the HTTP API
endpoint of `admin-api` for that stage (`serverless info --stage <stage>`); it changes only if the
API is removed and redeployed. The prod `admin-api` allows no `localhost` origin, so a production
build works only from `https://admin.bookme.md`.

Every call to `admin-api` names the panel in `X-BookMe-Client: admin/<version> (web)`, the version
being `version` in `package.json`; the Журнал активності keeps it with each entry, so raise it when
a build is hosted to tell that build's requests from an older one's.

## Sentry

Errors of the panel go to its own Sentry project, in the organisation the backend and the mobile
apps report to, so a trace runs from the panel into `admin-api`. The set-up is
`src/app/core/monitoring/sentry.ts`; `main.ts`, `app.config.ts` and `AuthService` call into it.

- **DSN** — `sentry.dsn` in each `environment*.ts`. A DSN only lets a browser send events, so it is
  committed, not kept secret. dev, staging and prod point at the `admin` project of `bookme-sy`.
  Empty leaves Sentry off: no SDK set-up, no events, no trace headers. The `e2e` build keeps it
  empty; `e2e-sentry` points it at a made-up ingest that `e2e/sentry.spec.ts` answers itself.
- **Environment** — the build's stage (`dev`, `staging`, `prod`), as on the backend and in the apps.
- **What is reported** — whatever Angular's error handler sees, and every request that got no answer
  (offline, connection refused or timed out, or not sent because the token could not be renewed:
  status 0) or a 5xx, API Gateway's own 503/504 time-out included. A 4xx is the backend refusing on
  purpose and is not reported.
- **Who** — `user.id` is the admin's Cognito `sub`, read from the ID token once an admin session is
  found, also one whose token Cognito could not be asked to renew; signing out, by hand or by an
  expired session, clears it. No email or name of his is sent.
- **What is left out** — addresses are sent without their query and fragment, where a search keeps
  a phone, a name or an email. Elements clicked are sent without the text of their labels
  (`aria-label`, `title`, `alt`), and what is written to the console only as text.
  `src/app/core/monitoring/sentry-scrub.ts` does this to every event, transaction and span, and
  `e2e/sentry.spec.ts` reads the request bodies that leave.
- **Traces** — `sentry-trace` and `baggage` go only to `adminApiUrl`, whose CORS allows them.
- **Links** — `sentry.orgUrl` in each `environment*.ts` is the organisation's address
  (`https://<org>.sentry.io`), independent of the DSN. With it, a Журнал активності entry's details
  lead to «Траса в Sentry» (the issues of its `traceId`) and «Подія в Sentry» (its `sentryEventId`),
  and a card's «Активність» to «Помилки в Sentry» (the issues of the account's `user.id`; on a
  Салон's card, «Помилки Власника в Sentry»). Each is a search of Sentry's issues across every
  project over 90 days, opened in a new tab: no API token, whoever opens it signs in to Sentry.
  dev, staging and prod name `https://bookme-sy.sentry.io`. Empty leaves out the links. The `e2e`
  build names a made-up organisation; `e2e-sentry` names none.

Source maps of `build:staging` and `build:prod` are hidden: the bundles do not reference them.
`scripts/sentry-sourcemaps.mjs` runs after either build. With `SENTRY_AUTH_TOKEN` set it injects
Sentry debug ids into the bundles and uploads the maps; it then deletes every `.map` from `dist`, so
none is hosted. Without the token the build ends as before, minus the maps. A failed upload fails
the build. Set these in the shell that builds, or in the gitignored `.env` at the root (the shell
wins); never in a tracked file:

| Variable            | Needed                                    | Meaning                                                   |
| ------------------- | ----------------------------------------- | --------------------------------------------------------- |
| `SENTRY_AUTH_TOKEN` | to upload                                 | Sentry auth token allowed to upload source maps — an organisation token is |
| `SENTRY_ORG`        | with a user token                         | organisation slug; an organisation token already carries it |
| `SENTRY_PROJECT`    | to upload                                 | slug of the panel's project: `admin`                     |
| `SENTRY_URL`        | only if the token does not name a region  | e.g. `https://de.sentry.io` for the EU region             |

## Layout

```
src/app/core/auth/   Cognito sign-in (password → TOTP → role check) and sign-out, guard, session expiry,
                     and the watch that takes the other tabs along
src/app/core/api/    the one interceptor for /admin/* (token, envelope, error codes) + typed clients
src/app/core/navigation/  a page whose file does not load: the message, and the full load instead,
                     also of a page whose session has gone; what is typed and not saved, and the
                     question before it is lost
src/app/core/monitoring/  Sentry: options, error handler, failed-request reporting, admin id, scrubbing
src/app/i18n/        translation service, `t` pipe, uk / ru / ro dictionaries (key parity is tested)
                     and PrimeNG's own strings and the title of the browser tab worded from them
src/app/shell/       sidebar + header; `nav-sections.ts` drives both the menu and the routes; the
                     question itself
src/app/pages/       screens
e2e/                 Playwright specs; `fixtures/` mock Cognito, admin-api and Sentry at the network level
scripts/             post-build step: source maps to Sentry, then out of `dist`
```

## Conventions

- A new backend `error.code` gets an `error.<CODE>` entry in all three dictionaries, and its line in
  the list of `translations.spec.ts`, which asks for those entries; without an entry the code itself
  is shown. A caller that words a code itself passes it in `SILENT_ERROR_CODES`; a read nobody waits
  for, or one whose caller words any failure, passes `'all'` there. An answer without the envelope,
  from API Gateway itself, gets the code `HTTP_<status>` if the browser may read it (CORS; otherwise
  `NETWORK_ERROR`) and it is not a 401: every 5xx of those reads as `INTERNAL_SERVER_ERROR`, but for
  the writes of the next point, and a 429 has its own entry.
- A write that was sent and never answered (status 0, or a 503 or 504 of API Gateway) may be stored all
  the same: its toast says so (`error.MAY_BE_DONE`), and its `ApiError` has `mayBeDone` beside the usual
  code. A POST that changes nothing, as one that starts a count, passes `CHANGES_NOTHING` and fails like
  a read. A screen that would add a second record on a repeat goes by `mayBeDone`: the form of a new
  послуга sends every try under one `serviceId`, and its «Скасувати» reads the Каталог again.
- An action that moves the profile's `updatedAt`, or a value its card shows, and does not answer with
  the whole profile (a deleted photo, a hidden review, a Майстер taken off the Ростер) calls
  `refresh()` of the loaded card (`src/app/shared/profile-card/`), which reads the profile again in
  the background. Without it the next save of «Профіль» goes under the old `updatedAt` and is refused.
- What is done in the header of a card is read into the tab open under it by a signal of the loaded
  card. «Історія» goes by `revision`, which grows with every answer that becomes the card, every
  `refresh()`, and every action through `attempt` that is done or may be. «Записи» of a Салон or a
  Незалежний майстер go only by `upcoming.bulkCancels`, a Масове скасування: a new list closes the
  open Запис, so an action over one Запис does not raise it. Such an action calls
  `upcoming.readAgain()` instead, and the number of future Записи in the header follows.
- An action that no repeat can save, because its record is no longer as shown (changed, closed,
  gone, already done), has that record read anew, once, through `readAnewOn`
  (`src/app/shared/read-anew.ts`), as those over a Запис, a Відгук and a photo do. It stays busy
  until the read has ended, and nothing is sent again by itself: a person sees the change first. A
  code whose words depend on the read is left silent and worded after it by `sent.refuse`. An action
  over a profile goes through `attempt` (below), and an edit form waits for «Перезавантажити» instead.
- An action sent through `reasonAction`, or by itself through `sentActions`
  (`src/app/shared/sent-action.ts`), goes on to its end when its page is left: the outcome is told
  wherever the administrator is by then, with the name of whom it was about, and changes nothing on
  the page shown. For a refusal to be named too, its request takes `sent.context()`. Nothing of it
  outlives the session (`AuthService.thisSession`): after «Вийти» it is neither sent nor told. What is
  sent with `RequestScope.run` alone is cancelled with its page.
- A save of a form, and what a tab changes at once, goes through `sentSaves`
  (`src/app/shared/sent-save.ts`), as `concurrentEdit` does: the same rule, under a level of the tab
  (`listLevel`), so that the outcome is named as soon as the form is gone, be it with the card or with
  its tab only. A code in `SILENT_ERROR_CODES` is then worded by the interceptor (`UNSAID_REFUSAL`):
  «Зміни не збережено.», the name, and the reason. A conflict has a reason of its own; any other code
  says `error.<CODE>`, unless the form gives `reasonOnceLeft`. The request must take `sent.context()`,
  or such a refusal is told to nobody. An action of the card itself, as a Блокування or the withdrawal
  of a Комісія, stays with `sentActions(actionLevel())`: its other tabs still say whose card it is.
- An action over a profile that somebody else may have taken first (a Блокування, its lifting, the
  Масове скасування, a removal from the Ростер) goes through `attempt` of the loaded card. Its client
  leaves the refusals that say so unsaid. After one of them the card reads the profile again and shows
  it; `overtaken` tells by that profile whether anything is left to do. If not, the dialog closes and
  the toast says why; otherwise the refusal is worded and the dialog stays, with the reason as typed.
  A lifting names the Блокування it lifts by the `blockedAt` the card shows: if a newer one stands
  (`BLOCK_CHANGED`), the card shows its reason, and the next press lifts that one.
- U+00A0 joins a number to its currency or short unit («400 MDL», «45 хв», «/ год»), so that no line
  ends between the two: `\u00a0` in a dictionary or in TypeScript, `&nbsp;` in a template.
  `translations.spec.ts` fails a text with an ordinary space between a parameter and its unit. In e2e
  look for it with a regular expression: a string in `toHaveText` takes it for an ordinary space.
  A Комісія is written by `formatPercent` (`src/app/shared/percent.ts`), never as a bare number before
  «%»: the decimal sign, and whether a space comes before «%», are the language's.
- A `p-select` is named by `[ariaLabel]`, with the key of its `<label>` or, without one, of its
  placeholder: what it draws is no input, so a `<label for>` does not reach it, and unnamed it is
  called by its value. With `[filter]` it also takes `[ariaFilterLabel]`: `list.search` with the same
  name in it.
- The list of a picker is read with `pickerList` (`src/app/shared/profile-picker/picker-list.ts`), never
  as an empty list in place of a failed one: it tells «still loading», «did not load» and «nothing
  found» apart, and opening the picker is the way to repeat a failed read. `ProfilePicker` draws all
  of it; another `p-select` takes `appFocusOnChosen` and what `appointments.tab.ts` binds, and with
  `[filter]` the note as its `[emptyFilterMessage]` too.
- Clients return the payload, not the envelope: the interceptor has already unwrapped it.
- A stored name may be of spaces only. Show the name of a profile or a послуга through `shownName`
  (`src/app/shared/shown-name.ts`; in a template the pipe of the same name), never as `name || '—'`:
  a name of spaces then reads as a missing one, «—» or the fallback given. A Видалений Клієнт has no
  name left: `clientName` (`src/app/shared/client-name.ts`) words one in the panel's language, by the
  `status` or the `clientDeleted` of the answer and not by the Ukrainian words that came for a name; a
  picker takes the same words as `[deletedName]`. A Запис keeps the name it was made with:
  `appointmentClientName` of the same file words only a missing one.
- Only a refusal ends a session: Cognito's to renew the token, or `admin-api`'s of a renewed one. When
  Cognito could not be asked (`SessionNotRenewed`), the page stays with what was typed on it, and the
  request fails with a toast like any other. If the refused request is not a GET, the sign-in form
  says that the last action was not done. That is true as long as one press sends one such request:
  a step of a longer action would need its own words.
- A new page route gets a `title`, a dictionary key (a card takes its section's), for the title of the
  browser tab. No name of a Салон, a Майстер or a Клієнт goes there: titles stay in its history.
- A switch group (`p-selectbutton`), a table outside a named region and a second `<nav>` each need an
  accessible name: a heading above them or a `<label>` around the group gives none. It is the text on
  screen, by its `id` (`ariaLabelledBy` of the group, `aria-labelledby`) or by its key in `aria-label`,
  which a `p-table` takes for its `table` through `[pt]`; where there is no such text, a key of its own.
- A field that repeats in a form is named with what tells it apart, in `aria-label`: «понеділок,
  Відкриття». What the screen says of that row, as the Години роботи of the Салон, goes into
  `aria-describedby`, after the text of the error.
- Until the first page or the sign-in form opens, the window shows the loading sign of
  `src/index.html`: markup and CSS only, so it does not wait for a script. `App` takes it away then,
  or when the first page fails to load.
- A navigation that fails is told and reported in one place, `tellPageNotLoaded`: whoever navigates
  adds nothing. Where the old page must not stay (after a sign-in, at the end of a session), navigate
  with `PageOpener`, which then loads the panel anew at that address (both in `src/app/core/navigation/`).
- A place filled by a read — a card, a tab, a list of Записи — shows `<app-load-failed>`
  (`src/app/shared/load-failed.ts`) when the read fails: it says so and has a button that reads again.
  No such text tells anybody to reload the page. A read sent once goes through `retriedOn` of the same
  file, a feed through its `reload()`. The lists of profiles, the journals and «Відгуки» have «Оновити»
  instead. A profile or a Запис that is gone (`NOT_FOUND`) is said without the button. «Перенести
  Запис» has the same button beside its own words for the hours of a day; the focus stays in the dialog.
- A session that leaves the browser, by «Вийти» or a refusal in any tab, takes the other tabs along:
  while the shell is open, `SessionWatch` (`src/app/core/auth/session-watch.ts`) hides a page whose
  administrator is no longer the one signed in and loads its address anew. It signs nobody out:
  somebody else may be signed in by then.
- «Показати давніші» of every list carries `appFocusAddedRow` (`src/app/shared/focus-added-row.ts`):
  the focus goes on to the first row that came, also when the last page takes the button away.
- A button may be disabled while its request runs: `KeptFocus` (`src/app/shared/kept-focus.ts`) gives
  it the focus back afterwards. A screen moves the focus itself only when the button goes away or
  another control is to have it, at the latest in the render that enables the button again.
- The browser takes the focus from an element that is moved in the page, as a row put in another place
  of its list. `followedMove` (`src/app/shared/appointments/followed-move.ts`) gives it back.
- The dialog of an action, `ReasonDialog` too, gives the focus back to the button it was opened from, by
  `returnedFocus` (`src/app/shared/returned-focus.ts`). Where a success takes that button away, mark the
  element round it that stays with `data-focus-region` and `tabindex="-1"`: it gets the focus instead of
  the page, and Tab goes on from there, as in the details of a Запис.
- An edit form that takes the place of the button that opens it carries `appEditFocus` with the `id` of
  that button (`src/app/shared/edit-focus.ts`): it opens on its first field, and the focus is back on
  the button once it closes. On a row that `id` holds the id of the record, since test ids repeat. The
  «Перезавантажити» of a form under `concurrentEdit` has the `id` `edit-reload`, which gets the focus
  when a save is refused with `EDIT_CONFLICT`. New code that moves the focus after a press does it with
  `moveFocus` of the same file: an Enter still held down then presses nothing where the focus lands.
- A screen that loads tells a screen reader how each load has ended: `announceLoads`
  (`src/app/shared/announcer.ts`), or `Announcer.say` for a text of its own, as the total of a list.
  Both speak through one hidden `role="status"` in `App`, which is always there: a region that comes
  with its text is often not read. A failure shown as a `role="alert"` is announced by itself.
- Every `p-dialog` takes `[pt]="keptKeyboard"` (`KEPT_KEYBOARD`, `src/app/shared/kept-keyboard.ts`):
  without it a click on the dialog's text hands the keyboard to the page behind. The `pt` of
  `providePrimeNG` is no place for it: PrimeNG finds a dialog there by its class name, which a
  minified build shortens. In e2e `expectKeyboardKept` (`e2e/fixtures/dialog-keyboard.ts`) checks it.
- A toast takes no focus. `App` draws it with `ToastMessage` (`src/app/shared/toast-message.ts`), since
  PrimeNG gives its own «×» the attribute `autofocus`, by which Safari's engine moves the focus there,
  out of an open dialog too. No template of the panel uses that attribute: a screen that opens on a
  field focuses it itself.
- The button that leaves a reason dialog without acting says «Закрити» (`reasonDialog.cancel`), so no
  title, message or action of such a dialog uses that verb (`translations.spec.ts` checks the keys with
  `.title`, `.message`, `.notice` or `.confirm`). A dialog over a Запис says which one it is, and
  promises its Клієнт only what `clientNoticeKey` answers
  (`src/app/shared/appointments/appointment-wording.ts`).
- A reason dialog that stays in the page once it closes fades out over the answer, and the text put
  into it still follows the screen (`ReasonDialog` says why). Keep in it what it was confirmed with,
  as `upcomingInDialog` does. In e2e `holdFade` (`e2e/fixtures/dialog-fade.ts`) makes the fade last.
- `KeptScroll` (`src/app/shared/kept-scroll.ts`) keeps the scroll of every page of the shell for Back,
  Forward and the «До списку …» of a card. Any other navigation leaves the scroll alone; one whose page
  is read from its first row, as another page of a list, passes `info: SCROLL_TO.top`.
- What an edit form answers a press of its button with (a question, a refusal, the banner of a
  conflict) stands above its buttons, where it may open below the edge of the window. It carries
  `appAnswerInView` (`src/app/shared/answer-in-view.ts`), which brings it on the screen, unless the
  focus has gone on to something outside the form; `<app-appointments-conflict>` and
  `<app-edit-conflict>` have it already.
- A number is typed into `appNumberField` (`src/app/shared/number-field.ts`), `whole` or `decimal`,
  never into the browser's own number input: that one reads a comma and a point by the language of
  the browser and turns «7,5» into 75.
- A date is asked for by `<app-date-field>` (`src/app/shared/date-field.ts`), never by the browser's own
  date input: that one writes the day and the month in the order of the browser's language, and its
  calendar speaks that language too. It takes and gives a calendar day, `YYYY-MM-DD`, in a form by
  `formControlName`, elsewhere by `[day]` and `(dayChange)`, which comes once per finished date. In e2e
  fill it with `fillDay` (`e2e/fixtures/date-field.ts`).
- A field that keeps a form from being saved is marked and says why under it (`<app-field-error>`),
  and all three follow one rule, `isMarked` (`src/app/shared/marked-field.ts`): typed into, and wrong.
  So a stored value nobody touched does not hold «Зберегти» back. The price of a service stored above
  its limit does not either, but is marked as the form opens (`openedWrong`). What is always sent
  whole, a week, a Ротація or a Відсутність, is marked wherever it is wrong. The email and the
  password of a sign-in are marked once left or sent, and do not hold «Увійти» back. The limits stand in
  `src/app/shared/field-limits.ts`, for the validator and the text alike, never in the attributes
  `min`, `max` or `maxlength`: that one cuts a pasted text without a word. The mark is
  `aria-invalid`, and `aria-describedby` names the text, which stands outside the `<label>`.
- `isMarked` also counts a field the backend has refused, a stored one nobody touched too:
  `concurrentEdit` marks those that `details.body` names, until any field of the form changes (the
  reason for the Журнал is none of them). `[refusal]="edit.refusal('…')"` on the field's
  `<app-field-error>` words it. A rule only the backend judges gets its message and its sentence in
  `src/app/shared/refused-fields.ts`; without them the field says «Перевірте значення».
- While a form is being sent its fields take nothing and keep the focus: `[readonly]`, and on a
  checkbox or a radio `[appHeldChoice]` (`src/app/shared/held-choice.ts`). They are not disabled.
  Both hold by what is drawn, so `sentSaves` (`src/app/shared/sent-save.ts`) draws the form before it
  sends: set the busy state before its `run`.
- A week and a Ротація are sent whole, so a save also names what its form was filled with
  (`seenHours`, `seenPattern`, `null` for no Ротація), exactly as `admin-api` answered it: the form
  reads an old row in its own way, and that reading would be refused for good. Once something else is
  stored, the save is refused with `EDIT_CONFLICT`, and the form waits for «Перезавантажити».
- An edit form tells `UnsavedChanges` whether something typed would be lost, by `reportUnsaved`
  (`src/app/core/navigation/unsaved-changes.ts`); one under `concurrentEdit` is told of already. It
  counts what differs from the values the form opened on, not `dirty`, nor the reason for the Журнал
  alone, and nothing while a save is on its way. A dialog reports nothing. The question comes before
  «Вийти» and before a card is left: a page with such a form takes `...EDITED_CARD` in
  `app.routes.ts`. In e2e answer it with `leaveUnsaved` or `stayUnsaved` (`e2e/fixtures/unsaved.ts`).
- No component unit tests (see the spec): logic gets a Karma spec, screens get a Playwright spec.
- The e2e suite runs in Chromium only, and Safari treats the focus in its own way. What touches it is
  tried in Playwright's WebKit too, by hand. Get that browser once with `npx playwright install webkit`,
  put this beside `playwright.config.ts` as `webkit.config.ts`, and do not commit it:

  ```ts
  import { devices } from '@playwright/test';
  import base from './playwright.config';

  export default { ...base, projects: [{ name: 'webkit', use: devices['Desktop Safari'] }] };
  ```

  Then `npx playwright test -c webkit.config.ts toast-focus`, or another spec. The whole suite is not
  written for it: there, as in Safari, a click does not focus a button or a checkbox, so a test that
  expects the focus back on one has to press it with the keyboard. WebKit is Safari's engine and not
  Safari: what must be certain is looked at in Safari itself. For a toast over a dialog: reload a page,
  open a dialog on it, have its action refused (offline will do), and press Escape while the toast is
  on the screen. The dialog has to close. Only the first toast after a load tells.
- The admin account and its TOTP are set up by hand — this panel can only answer a TOTP challenge,
  not enrol a device. From `bookme-backend`: `bash tools/create-admin.sh` (what it does and why:
  `bookme-backend/project-constitution/playbooks/admin.md`).
