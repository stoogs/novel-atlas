# The Novel Atlas · Server edition

Host a small, invitation-only reading group on one machine. Each reader has their own username and password. Sign in on a second device and reload to pick up saved changes. The owner issues invitations. There is no email service, reader directory, or journal viewer for the owner.

This branch keeps the [public reader](https://stoogs.github.io/novel-atlas/) separate. Existing local records stay where they are until the reader chooses to import them.

## First launch

Use a fresh Linux server with Docker Engine, Docker Compose v2 with `--wait`, Git and OpenSSL. A DigitalOcean Docker Droplet is one option. For a small private group start with 2 GB of RAM. Use an SSH key. Point a DNS name such as `books.example.org` to the server's IP. Allow inbound TCP ports 80 and 443 and restrict SSH to trusted addresses. Avoid publishing the application port or the SQLite directory.

Run these in a private SSH session. Replace the example hostname with yours. Caddy requests a TLS certificate when the domain resolves publicly.

```sh
git clone --branch server --single-branch https://github.com/stoogs/novel-atlas.git
cd novel-atlas
sh launch.sh books.example.org
docker compose exec -T reader python manage.py invite --owner
```

Open the printed owner link yourself. Save your username and a unique password in a password manager before completing signup. **Do not share this first link.** Once signed in, choose **Account → Create an invitation → Copy link**. Send one link privately per person. Each is valid for one registration within 72 hours. After joining, readers can bookmark the site address without the invitation. Never ask anyone for their password.

The launch script creates a private `.env` file the first time and reuses it on subsequent launches. To change the hostname, edit `ATLAS_DOMAIN` in that file and run the launcher again. Keep the secret intact. Containers restart after a reboot if Docker starts automatically.

### Optional automatic first boot

On an image with Docker Compose preinstalled, edit `cloud-init.yaml` before using it as Droplet user data. Replace the hostname and ensure the DNS and firewall settings above are ready. When provisioning finishes, SSH in and run the following. The boot script never creates or prints an invitation.

```sh
cd /opt/novel-atlas
docker compose ps
docker compose exec -T reader python manage.py invite --owner
```

## Reading across devices

Choose **Reading** in a personal or club log to put a book above the homepage constellation. **Update page & note** saves your edition, current page, optional target date and journal entry together. Reload on your other device to see the latest saved progress. Forecasts use your pages per day since the start date when available, otherwise a stated 30 minutes per day. Markdown includes the new fields.

**Tracker → Literary memory** computes a review by year, monthly activity and recurring journal words and #tags in your browser. The annual total counts a book once across both logs. Only dated finishes are included. Your home page can display private journal excerpts, so sign out when you finish on a shared device.

## Year paths and book covers

Choose **Tracker → Year path** to arrange timed books in order and set your weekly commitment and speed. From My shelf, drag a cover or the Move grip to the chosen year. Open the path and drag the numbered grip to rearrange titles. Dates use the slower guide estimates and your logged pace across up to 90 days. If progress spans fewer than seven days or recent pace is off, the forecast uses the budget and speed. The homepage shows the current path or next planned year. Dated finishes update the book count and current pages contribute to weighted progress. Ordered paths and their budgets are included in Markdown exports.

Choose **•••** on a jacket to turn it over. The dots move with touch layouts. On desktop hover over small covers to reveal the dots. Edit your shelf, reading status, WC status, rating and notes, or add to a list or year. Use **Save changes**. Changes are sealed with your existing account records. Reload the other device before continuing there.

## Privacy and recovery

- Use a separate account for each reader. Anyone using the same credentials can see and edit that reader’s shelf.
- The browser encrypts the personal tracker, WC records, custom lists and favourite filters with Web Crypto before saving. The server stores ciphertext, usernames, password hashes, salts, sessions and operational metadata including failed sign-in information. It can observe network requests and times. The live server receives the login password over HTTPS and controls the JavaScript. Readers must trust its operator. This design does not protect against a malicious or compromised server or device.
- Django uses Argon2 for password verification. The browser derives a separate AES-GCM key using PBKDF2 and a random salt for each account. Sign in again in a new tab or after closing the tab. Sign out on shared devices. View positions and unsaved drafts stay local.
- **There is no password recovery.** An administrator resetting the password would not unlock existing data. Do not use Django password resets. If a reader loses their credentials, they need a new invitation and a backup to recover exported records. Do not delete the original account in the meantime.
- A saved record becomes available on the other device after reload. Simultaneous edits to the same record group trigger a conflict. Copy any draft before reloading. There is no background offline queue.
- On the original device, open **Tracker → Export Markdown**. Keep the dated file somewhere safe. The downloaded copy contains **unencrypted** journal entries, ratings, shelf and shopping data, hand-added titles, personal and WC logs, lists and favourite filters. Keep it out of Git and public folders. Export again after adding new notes.
- On the destination, sign in and open **Tracker → Import Markdown**. Select the file, check the preview and choose **Import backup**. The browser merges the entries and encrypts the saved records. Existing statuses and shelf choices stay in place. Different readings and notes are retained, including edits made on the same day. Repeating the same import preserves the number of matching entries. Use a complete Atlas export with its headings and links intact. Earlier Atlas JSON files can still be imported. Verify the destination before removing the source.
- **Tracker → Reading backup → Settings** offers in-app weekly reminders by default. After a manual export check the file and select **I saved it**. The timestamp and settings are local to this reader in this browser. Earlier downloads and other devices are unknown.
- On supported browsers, choose a dedicated private folder to enable weekly automatic copies. The browser grants folder access and remembers the selection locally. The first copy is immediate. Later copies run when due with the site open and signed in. Atlas checks on return and every 15 minutes while visible. If permission expires, choose the folder again. **Stop automatic backups** keeps existing copies. The files are unencrypted. Use a separate OS and browser profile per reader on shared computers.
- This is a private pilot. Test with disposable accounts before using sensitive journals. Arrange updates, backups and a privacy notice before inviting a wider audience.

## Maintenance

Keep a protected copy of `.env` and regular off-server backups of SQLite. The named volume `novel-atlas_readers` holds the database. The following makes a consistent SQLite snapshot under `private/` in your checkout. The snapshot also contains sign-in data. Encrypt it before transferring it off the host.

```sh
umask 077
mkdir -p private
docker compose exec -T reader python -c 'import sqlite3; a=sqlite3.connect("/data/readers.sqlite3"); b=sqlite3.connect("/tmp/snapshot.sqlite3"); a.backup(b); b.close(); a.close()'
docker compose cp reader:/tmp/snapshot.sqlite3 "private/readers-$(date +%Y%m%d-%H%M%S).sqlite3"
docker compose exec -T reader rm /tmp/snapshot.sqlite3
```

Test restoring to a new empty volume on a separate host before relying on backups. Retain the source database until the new copy is verified. For migration, keep all records together including salts and users. Rotate the Django secret on a new host to invalidate prior sessions. The browser encryption salts live in the database.

Update from this branch after backing up with `git pull --ff-only` and `sh launch.sh`. Also refresh base images and security patches regularly. Run `docker compose exec -T reader python manage.py clearsessions` periodically. Never run `docker compose down -v` on a live installation because it deletes the volumes. A plain `docker compose down` retains them.

## How the build works

The public site assets at the repository root are the same catalogue used on Pages. `accounts/assemble.py` creates the authenticated reader inside the container. Only Caddy publishes ports. The Django app accepts proxy headers solely behind that proxy. Do not expose port 8000, enable debug mode or serve the project folder directly. The `server` workflow uses temporary data for an HTTPS and restart smoke test. To run the browser checks separately, assemble into a clean folder and run `accounts/test_reader.py` with that folder and a Python executable from an environment containing the pinned packages. The test runner needs Playwright and Chromium.

### Personal books

Use **My shelf → Add book** or Future reading. Type details offline or select **Find book** to send just the ISBN or title and author to [Open Library](https://openlibrary.org/dev/docs/api/search). An empty result offers an explicit secondary search using Apple Books UK. Selecting a match can request its cover from Open Library and the Internet Archive. Check the page count of your edition and choose difficulty before saving. Local image uploads and the selected cover are saved as compact JPEGs within the reader's encrypted tracker. Markdown exports contain the images and private journal in clear text. Keep them private. Stored books do not need an external lookup on reload. The application requires no new server keys or database migration.

### Optional direct guide generation

The default is off. Matching guides, Markdown briefs and draft review work without a key. To let signed-in readers request paid research, add ATLAS_GUIDE_KEY to the private server .env using a dedicated OpenAI project key, then run docker compose up -d --build --wait. Set usage alerts and restrict invitations. Remove the variable and recreate the reader service to turn it off. Never commit a key. ATLAS_GUIDE_MODEL defaults to gpt-5-mini and must support web search through the Responses API.

The reader explicitly requests each draft. The operator and external provider can see the title, author and ISBN on that request. The service sends no journal, shelf, account name, or rating. It asks for web search and disables response storage. That setting does not guarantee zero provider retention. [Provider data controls](https://developers.openai.com/api/docs/guides/your-data) and [web search](https://developers.openai.com/api/docs/guides/tools-web-search) describe the service. The 60-second per-reader cooldown is per worker and resets on restart. It is not a spending cap. The client reviews the draft before storing it in the encrypted tracker.

## Reading shelf

Tracker opens one shelf for the signed-in reader. Progress, finished books, the reading queue and unread holdings use the existing records. Use the counts to jump between sections and the footer of any tracker view to export or import a private Markdown backup. Drag covers or use Move to choose a section or queue position. Tap the page on an open book to save progress. The custom reading order and page edits travel with the same account. Reload on another device before editing.
