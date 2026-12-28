# beauty_admin

## Compatibility

Every feature lands among old data and old code: the panel reads rows written by every earlier backend version, so their older shapes stay readable to it. The full rule (old data, old code, backfills): `beauty_salon_backend/AGENTS.md`, «Compatibility».

## Version

`version` in `package.json` is the panel's version. Every admin-api call names it in `X-BookMe-Client: admin/<version> (web)`, and the «Журнал активності» shows it in an entry's details, so it tells which panel build made a request.

Every update of admin.bookme.md raises it:

- Raise it once per production upload, in a commit of its own on `main`, before `npm run build:prod`: `npm version patch|minor|major --no-git-tag-version`. It changes `package.json` and `package-lock.json` and makes no tag.
- `patch` when everything since the last production upload is a fix, `minor` when something is new or an admin sees a change, `major` only when the team decides so.
- A build whose version is not higher than the live one does not go to admin.bookme.md. How to read the live version: `.claude/skills/hetzner-deploy/SKILL.md`, «Check».
- An admin-dev.bookme.md upload raises nothing: it carries the version of the commit it was built from.

## Agent skills

### Issue tracker

Issues and specs live as local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical triage roles with their default names (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), recorded as a `Status:` line in each issue file. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` and `docs/adr/` at the repo root, created lazily. See `docs/agents/domain.md`.

### Hosting and deploy

The panel runs on Hetzner Webhosting: admin.bookme.md from `public_html/admin`, admin-dev.bookme.md from `public_html/admin-dev`. Where a build goes, how it is uploaded over SFTP and what to check afterwards: `.claude/skills/hetzner-deploy/SKILL.md`. Upload only after the person's go that names the target.
