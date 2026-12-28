---
name: hetzner-deploy
description: Put a built admin panel on Hetzner Webhosting and check it, for admin.bookme.md (prod) and admin-dev.bookme.md (dev). Covers the SFTP access, the folder per target, the upload order, the panel's .htaccess, SSL, the https redirect and DNS. Use for the upload step of an admin deploy, and when someone asks where or how the panel is hosted («залий адмінку», «куди заливати адмінку», «адмінка не по https», «червоний замок на адмінці»).
---

# The admin panel on Hetzner Webhosting

When the ksoft plugin is installed, its `bookme-deploy-web` skill runs the whole deploy: the preflight, the backend gate, the person's go and the deploy log. This skill covers only the hosting: where the files go, how they get there and what to check. Without the plugin, keep the same order by hand: typecheck and tests, the person's go, upload, checks.

## Where

| Target | Build | URL | Folder on the server | Deploy log env |
| --- | --- | --- | --- | --- |
| prod | `npm run build:prod` | https://admin.bookme.md | `public_html/admin` | `production` |
| dev | `npm run build` | https://admin-dev.bookme.md | `public_html/admin-dev` | `dev` |

No host serves a staging build. Do not upload a `build:staging` anywhere until a subdomain exists for it.

The hosting is Hetzner Webhosting S, product «BOOKME HOSTING» in konsoleH (konsoleh.hetzner.com), server `www33.your-server.de`. The two folders are subdomain roots inside the website's `public_html`, next to the website's own files. An upload touches only its target folder: never delete or overwrite anything outside it.

## Access

- SFTP on port 22, with your own SSH key. The public key goes into konsoleH › BOOKME HOSTING › (S)FTP/SSH › Public SFTP Keys. The SSH shell on port 222 does not accept the key; use SFTP only.
- The SFTP login is on the same konsoleH page (FTP Login). This repository is public, so the login is not written here. Keep it in your SSH config:

  ```
  Host bookme-hetzner
    HostName www33.your-server.de
    Port 22
    User <the FTP login from konsoleH>
    IdentityFile ~/.ssh/<your key>
    IdentitiesOnly yes
  ```

  The commands below use `bookme-hetzner`. If that alias is missing, ask the person for the login. Never ask for a password.
- Only the main konsoleH login, which belongs to the customer, can change SSL, document roots and orders.

## Upload

The person's go comes first. Claude uploads only after the person names the target and the method and says go. Without that, Claude hands them the batch file to run.

1. Production only: the approved commit raises the version above the live one (`AGENTS.md`, «Version»). Read the live version with the command under «Check». If the commit's `package.json` holds the same or a lower one, stop: the version commit comes first.
2. Build in the clone at the approved commit: `npm ci`, then the build from the table. Check `dist/beauty-admin/browser/`: it has `index.html` and the hidden `.htaccess`. A `build:prod` leaves no `.map` files there; the development build keeps them, and they go to admin-dev with it.
3. Stage everything except `index.html`. The live page then keeps working until all of its new chunks are on the server:

   ```bash
   DIST="$PWD/dist/beauty-admin/browser"
   STAGE="$(mktemp -d)"
   cp -R "$DIST/." "$STAGE/"
   rm "$STAGE/index.html"
   ```

4. Write a batch file outside the repository, with the folder from the table and the real paths in place of `$STAGE` and `$DIST`:

   ```
   cd public_html/admin
   lcd <STAGE>
   put -R . .
   lcd <DIST>
   put index.html
   ls -la
   ```

   Run it with `sftp -b <batch file> bookme-hetzner`. sftp stops at the first command that fails. Read the listing at the end: `index.html` and `.htaccess` must carry the new time.
5. Keep the `put -R . .` form. `put -R <dir>` fails when `<dir>` does not exist on the server yet; for a single folder, run `-mkdir <dir>` first.
6. `put` never deletes. Old chunks stay, so tabs opened before the deploy keep loading. A file that left the build stays too. Remove one by hand only when nothing references it.

## Check

- With the plugin: `web-check.mjs live <url> --dir <clone> --dist <DIST>`, from `bookme-deploy-web`. It must show the same bundle and the intended backend stage.
- Without it: `curl -s <url>/ | cmp - "$DIST/index.html"` must print nothing.
- Deep link: `curl -s -o /dev/null -w '%{http_code}\n' <url>/login` gives 200.
- http to https: `curl -sI http://<host>/login` gives 301 with `location: https://<host>/login`.
- Headers: `curl -sI -H 'Accept-Encoding: gzip' <url>/<any chunk-XXXXXXXX.js>` shows `content-encoding: gzip` and `cache-control: public, max-age=31536000, immutable`. For `<url>/login` it shows `cache-control: no-cache`.
- Version, production only: the live panel sends the version of the commit just built. In a `build:prod` bundle the version sits right before the header name, so this prints it:

  ```bash
  u=https://admin.bookme.md
  for c in $(curl -s "$u/" | grep -oE '(main|chunk)-[A-Za-z0-9]+\.js' | sort -u); do
    curl -s "$u/$c" | grep -oE '"[0-9]+\.[0-9]+\.[0-9]+";[^"]{0,80}"X-BookMe-Client"'
  done
  ```

- Open the URL in a browser and sign in.

Then record the deploy (`bookme-deploy-web`, step 7).

## Roll back

Build the previously live commit (`bookme-deploy-web` «Roll back» names it) and upload it the same way. Its chunks are usually still on the server, so in practice the `index.html` upload switches it back.

## Server settings

- `public/.htaccess` is copied into every build. It holds the https fallback, the routing (`index.html` for `/login`, `/dashboard` and other client routes), gzip and caching: content-named `chunk-`, `main-`, `styles-` and `media/` files for a year, everything else revalidated. The website's `.htaccess` in `public_html` does not reach the panel's folders. Blocking `bookme.md/admin` and `bookme.md/admin-dev` on the website host is in the website repository.
- SSL: one Let's Encrypt certificate per host, in konsoleH › bookme.md › SSL/HTTPS › SSL Accounts (Certificate: Let's Encrypt, then the refresh icon). The first ones run until 2027-03-04. Check with `echo | openssl s_client -connect admin.bookme.md:443 -servername admin.bookme.md 2>/dev/null | openssl x509 -noout -subject -issuer -enddate`.
- HTTPS redirect: the switch on the same page is On and covers both subdomains.
- DNS: the Hetzner zone `bookme.md` (Hetzner Console › DNS; konsoleH edits the same zone). `admin` and `admin-dev` point to A 213.133.104.33 and AAAA 2a01:4f8:d0a:23b4::2.
- CORS: admin-api allows `https://admin.bookme.md` on prod and `https://admin-dev.bookme.md` on dev. A new host needs a backend change first.
- A red or open padlock in one browser, while `curl` and a fresh browser see a valid certificate, means that browser remembers an old «proceed anyway» from before the move. Turn the warnings back on in the site's page info, or quit and reopen the browser.
