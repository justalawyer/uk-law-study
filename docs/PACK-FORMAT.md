# Pack format

A pack is one file of study content. The app reads packs and nothing else, so anyone who can edit a text file can add to it or correct it. This page is the full description of the format. A small working example sits beside it in `docs/example-pack.json`.

## The file

- A pack is one JSON file, saved as UTF-8 with no byte-order mark.
- A public pack lives at `packs/<id>.json`, where `<id>` is the pack's own `id`.
- Public packs are listed in `packs/index.json`, which the validator writes. Do not edit the index by hand.
- A private pack is never put in this repository. It is added on the device with "Add pack files" in the app's Settings.

## Pack fields

| Field | Required | What it holds |
| --- | --- | --- |
| `format` | yes | Always the number `1`. |
| `id` | yes | Lower case letters, digits and hyphens only. Equals the file name without `.json`. |
| `title` | yes | The name shown in the app. |
| `subtitle` | yes | One line saying what the pack covers. |
| `audience` | yes | `public` or `private`. |
| `version` | yes | A date written with dots, such as `2026.12.13`. Raise it on every change. A second change on the same day may add a counter: `2026.12.13.2`. |
| `asAt` | yes | The date the law in the pack is stated as at, written `YYYY-MM-DD`. |
| `topics` | yes | A list of `{id, title, summary?}`. Each topic `id` is unique in the pack. |
| `items` | yes | The list of items. See below. |
| `sets` | no | A list of named selections of items. See below. |

The app tells that a pack has changed by comparing `version` with the copy it already holds. If the version is not raised, a change will not reach a device that already has the pack.

## Item fields

Every item has these fields.

| Field | Required | What it holds |
| --- | --- | --- |
| `id` | yes | Unique in the pack, and never renamed. Progress is stored against the pack id plus the item id. |
| `type` | yes | `card`, `mcq`, `scenario`, `interview` or `note`. |
| `topic` | yes | The `id` of one of the pack's topics. |
| `level` | yes | `1` must know cold, `2` expected of a good candidate, `3` depth. |
| `q` | yes | The prompt. For a note, the heading. |
| `sources` | yes, except for `interview` | A list of `{cite, url, kind}`. See Sources. |
| `check` | yes, except for `interview` | `{status, on, note?}`. See Check. |
| `tags` | no | A list of tags. See Tags. |
| `nz` | no | The New Zealand comparison, in one to three sentences. |
| `tip` | no | A short practical or memory tip. |
| `asAt` | no | A date for this item alone, written `YYYY-MM-DD`. Required when the item is tagged `live`. |

Each type adds its own fields.

| Type | Extra fields | How the app uses it |
| --- | --- | --- |
| `card` | `a`, the answer | Shows `q`, then `a` on a tap. The learner grades the recall. |
| `mcq` | `options` (3 to 5), `answer` (the position of the right option, counting from 0), `explain` | Shows the options in the order given. Right counts as Good and wrong as Again. |
| `scenario` | `points` (3 to 8 issues a good answer spots), optional `a` (a model answer) | Shows the points as a checklist to tick, then the model answer. |
| `interview` | `points` (2 to 8), optional `testing` (what the question is testing), optional `a` (an outline answer) | Shown in the Interview view only, with room for the learner's own notes. |
| `note` | `points` (1 to 8), optional `a` | Reading material in the Library. A note is not quizzed. |

### Ids

Choose an id that describes the item, such as `liability-ucta-s2-death`, and then leave it alone. If the meaning of an item changes so much that old progress would mislead, retire the old id and use a new one. If an item is removed, its stored progress is simply ignored.

### Tags

Tags use lower case letters, digits and hyphens. Any tag may be used, and four have a fixed meaning.

| Tag | Meaning |
| --- | --- |
| `nz-contrast` | English law differs here from what a New Zealand lawyer would assume. The item has an `nz` field. |
| `live` | A fast-moving point. The item carries its own `asAt` date. |
| `cippe` | Useful for the CIPP/E examination. |
| `deal-support` | Useful for specialist support on corporate transactions. |

### Sources

Each source is `{cite, url, kind}`.

- `cite` is the full citation with a pinpoint: the section, article, regulation or paragraph.
- `url` is a full `https` address. The app turns only `https` addresses into links.
- `kind` is `primary` (legislation or a judgment), `official` (a regulator, government department or court service) or `secondary` (a reputable commentary).

### Check

`check` is `{status, on, note?}`. `status` is `verified` or `unverified`. `on` is the date of the check, written `YYYY-MM-DD`.

`verified` has one meaning: on the date given, the writer read the cited passage of the cited source, and the item says what that passage says.

Anything written from memory, from a search result snippet, or from a secondary summary of a primary source is `unverified`. An unverified item must carry a `note` saying why. The app shows the status on every item after the answer is revealed.

## Sets

`sets` is a list of `{id, title, note?, include}`. A set is a named selection that the learner can choose as the focus of a session.

`include` is a list of entries, each `{pack, topics?, tags?, levelMax?}`:

- `pack` is a pack id. It may name a pack that is not loaded, in which case that entry adds nothing.
- `topics`, if present, keeps only items in one of the listed topics.
- `tags`, if present, keeps only items that carry at least one of the listed tags.
- `levelMax`, if present, keeps only items at that level or below.

Within one entry, every condition that is present must be met. The set is the union of its entries. Notes are never part of a session, and interview items appear only in the Interview view, whatever a set includes.

## Text rules

- Text is plain text. The only marks allowed are `**bold**` and `\n` for a paragraph break.
- No HTML, no links and no tables in text. A web address belongs in `sources`.
- No em dashes or en dashes anywhere in the file.
- New Zealand and UK spelling, no contractions, no exclamation marks.
- Each card tests one thing.

| Text | Limit |
| --- | --- |
| Card answer (`a`) | 70 words |
| MCQ explanation (`explain`) | 60 words |
| Scenario point | 30 words |
| Interview point | 30 words |
| Note point | 45 words |

## Rules for statements of law

1. Give a pinpoint: the section, article, regulation or paragraph.
2. A case needs its full name, neutral citation and court. Cite only cases that can be found on an official or free law report site.
3. State amended legislation as at the check date. The revised text on legislation.gov.uk can lag behind recent amendments, so read its "Changes to legislation" notice and cite the amending provision too.
4. Tag a fast-moving point `live` and give the item its own `asAt` date.
5. Market practice has no primary source. Word it as practice and cite a reputable secondary source.
6. A New Zealand comparison needs its own New Zealand source.
7. Write in your own words. Quote only short operative phrases.

## The verification log

Each public pack has a log at `docs/verification/<id>.md`. It is a table with one row for each source of each item: the item id, the citation, the address, what the passage says in under 20 words, and the status. The log is the record of what was read, so that a reviewer can repeat the check.

## The validator

`tools/check-packs.mjs` checks packs against this page. It is plain Node with no dependencies.

```
node tools/check-packs.mjs                 check packs/*.json and docs/example-pack.json
node tools/check-packs.mjs my-pack.json    check one file, wherever it is
node tools/check-packs.mjs --index         check, then rewrite packs/index.json
```

It exits with code 1 if any file has an error.

**Errors.** Any breach of the structure on this page is an error: a missing or misnamed required field, a wrong type or value, a duplicate id, a topic that does not exist, too few or too many options or points, a source without an `https` address, an unverified item with no note, a `live` item with no `asAt`, a pack whose file name differs from its id, a file that is not UTF-8 or that starts with a byte-order mark. An em dash or en dash anywhere is an error. HTML, a link or a table in text is an error. A pack marked `private` inside the `packs` folder is an error, because that folder is published.

**Warnings.** A contraction, text over a word limit, an unmatched `**`, and a field the format does not know are warnings. The pack still loads.

With `--index` the validator rewrites `packs/index.json` as a list of `{id, file, title, subtitle, version, asAt, count}`, one entry for each public pack in the `packs` folder that passed.

The app runs the same checks, from the same file (`js/validate.js`), on every pack before storing it. This matters most for a pack added by hand on a computer or phone that has no Node. There is one difference: for a pack added by hand, a file name that differs from the pack id is a warning and not an error, because a phone may rename a downloaded file.

## A minimal pack

```json
{
  "format": 1,
  "id": "my-pack",
  "title": "My pack",
  "subtitle": "What it covers",
  "audience": "private",
  "version": "2026.12.13",
  "asAt": "2026-12-13",
  "topics": [{ "id": "general", "title": "General" }],
  "items": [
    {
      "id": "general-first-card",
      "type": "card",
      "topic": "general",
      "level": 1,
      "q": "The question",
      "a": "The answer, with its pinpoint.",
      "sources": [
        { "cite": "Name of the source, pinpoint", "url": "https://www.legislation.gov.uk/", "kind": "primary" }
      ],
      "check": { "status": "unverified", "on": "2026-12-13", "note": "Written from memory and not yet checked." }
    }
  ]
}
```
