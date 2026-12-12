# UK Tech Law Study

A phone study app for English technology law: commercial technology contracts, the technology, IP and data side of corporate deals, and UK data protection. It is a study aid and not legal advice.

The app is a folder of plain files. There is no account, no server, no build step and no tracking. It works offline once it has been opened online, and everything the learner does stays on the device.

## What it does

- **Today** shows what is due and what is new, and starts a session. A session serves due items first, then new items up to a daily limit.
- **Review** shows one item at a time: cards, multiple choice questions and scenarios. After each answer it shows the sources and whether the item has been checked against them.
- **Library** holds every pack for reading: each topic opens with its note, then its items. Search covers all text.
- **Interview** lists the interview questions, weakest first, with a practice view, an optional two-minute timer and room for answer notes.
- **Progress** shows what is new, learning and known, the items that keep being missed, and the flagged items.
- **Settings** manages packs, the daily limit, back up and restore.

The study content lives in packs, described in [docs/PACK-FORMAT.md](docs/PACK-FORMAT.md). Each public pack has a verification log in `docs/verification/`.

## Run it on your own computer

The app needs to be served over `http://localhost` or `https`. Opening `index.html` straight from the disk does not give offline use, because browsers only allow a service worker on those addresses.

From this folder, with Python installed:

```
python3 -m http.server 8000
```

Then open `http://localhost:8000/`. Any other static file server does the same job.

## Publish it

Copy the whole folder to any static host. Every address in the app is relative, so it works from any folder on the host.

On GitHub Pages, as one example: open the repository's Settings, choose Pages, and set it to deploy from the `main` branch and the `/ (root)` folder. The app is then served at `https://<user>.github.io/<repo>/`. The empty `.nojekyll` file tells GitHub Pages to serve the files exactly as they are.

## Put it on a phone

Open the published address once while online. The app stores itself and the packs on the phone.

- iPhone: in Safari, tap Share, then "Add to Home Screen".
- Android: in Chrome, open the menu, then "Install app" or "Add to Home screen".

Installing matters for more than convenience. A browser may clear the stored data of a site that is not opened for some weeks, and an installed app is far less likely to be cleared.

## Add or update a pack

A pack is one `.json` file. The format, the writing rules and the meaning of "verified" are in [docs/PACK-FORMAT.md](docs/PACK-FORMAT.md), and `docs/example-pack.json` is a small working example.

To change a public pack:

1. Edit `packs/<id>.json`. Never rename an item's `id`: progress is stored against the pack id plus the item id.
2. Raise the pack's `version`. The app only fetches a pack again when its version has changed.
3. Check it and rewrite the list of packs:

   ```
   node tools/check-packs.mjs --index
   ```

4. Commit the pack and `packs/index.json`, and publish. Each phone picks the new version up the next time the app starts online. Progress on every item whose id still exists is kept.

To add a private pack, do not put it in this repository. The folder named `private` is ignored by git for that purpose. Move the file to the phone, open Settings in the app and choose "Add pack files". To update it later, raise its version and add the new file in the same way.

The app runs the same checks as the command line tool on every pack before storing it, so a computer with no Node can still check a pack by adding it in Settings. A file with errors is not stored, and the errors are listed.

## Back up and restore

In Settings, "Back up" downloads one file holding progress, answer notes, flags, settings and the daily log. It does not hold packs, so keep private pack files as well.

"Restore" reads a backup file and merges it with what is on the device. Entries are matched by key and the newer copy of each is kept, so restoring an old backup never undoes later work. To move to a new phone: back up on the old one, open the app on the new one, restore, and add any private packs again.

"Reset study data" removes progress, notes, flags, the log and settings from the device after a confirmation. Packs stay.

## What stays on the device

Everything personal: the review state of each item, answer notes, flags, settings and the daily log. They are kept in the browser's own storage (IndexedDB) and are never sent anywhere.

The only network requests the app makes are for its own files and for the packs, from the same host it was opened from. The page carries a Content Security Policy that makes the browser refuse anything else. There are no web fonts, no analytics and no third party code.

## How scheduling works

Each item that has been seen has an interval (days until the next review) and an ease (how fast the interval grows, starting at 2.3).

| | New item | Seen item |
| --- | --- | --- |
| Again | repeats in the session | interval reset, repeats in the session, ease down 0.2 (never below 1.3) |
| Hard | 1 day | interval x 1.2, ease down 0.15 |
| Good | 2 days | interval x ease |
| Easy | 4 days | interval x ease x 1.3, ease up 0.15 |

A right multiple choice answer counts as Good, or Hard if "I guessed" is chosen, and a wrong one as Again. A scenario is graded by the share of points ticked: 80% or more is Good, 50 to 79% is Hard, less is Again. The whole rule is one function, `grade`, in `js/schedule.js`.

An item counts as "known" on the Progress screen once its interval is 21 days or more.

## The files

| File | What it is for |
| --- | --- |
| `index.html` | The one page: the frame around every screen. |
| `css/app.css` | Every style, light and dark. |
| `js/validate.js` | The pack format rules. Used by the app and by the command line tool. |
| `js/store.js` | Storage on the device, back up, restore and reset. |
| `js/schedule.js` | Dates, the scheduling rule and the daily log. |
| `js/ui.js` | Building blocks for the screens, including the safe display of pack text. |
| `js/packs.js` | Fetching, checking, storing and reading packs; sets; search. |
| `js/review.js` | The review session and the Flag control. |
| `js/views-study.js` | Today, Library, search and Interview. |
| `js/views-manage.js` | Progress and Settings. |
| `js/app.js` | Start-up, navigation and the service worker registration. |
| `sw.js` | The service worker, which makes the app work offline. |
| `manifest.webmanifest`, `icons/` | What a phone needs to install the app. |
| `packs/` | The public packs and `index.json`, the list of them. |
| `docs/` | The pack format, the example pack and the verification logs. |
| `tools/check-packs.mjs` | Checks packs and rewrites `packs/index.json`. |
| `tools/test-validator.mjs` | Proves the checker against a good pack and deliberately broken ones. |

## Change the app itself

After changing any file of the app, raise `VERSION` at the top of `sw.js`. That is how phones learn of the change: the app shows "Update available" with a Reload button the next time it is opened online. If a file is added or removed, update the `SHELL` list in `sw.js` as well.

Pack text is treated as untrusted. It is only ever placed on the page as plain text, with `**bold**` and paragraph breaks as the only marks, and a source becomes a link only if its address starts with `https`.

## Notes

This is a study aid and not legal advice. Each item shows the date it was checked against its source, or says plainly that it has not been checked. Law changes: read the source before relying on anything.

Contains public sector information licensed under the Open Government Licence v3.0.
