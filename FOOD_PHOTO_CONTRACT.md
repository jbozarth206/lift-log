# Food photo contract (app 8.5)

The phone uploads meal photos to the private repo `jbozarth206/lift-log-data`. Coach reads them and writes estimates to `data/food-import.json` in that same repo. The public repo `jbozarth206/lift-log` never holds photos, notes, or logged foods. `food-import.example.json` in this repo is fake sample data for the shape only.

Coach's steps are also in COACH_GUIDE.md section 2e. This file is the field list.

## Inbox (phone writes)

One snap is one or more JPEGs plus one sidecar. Paths:

```
food-inbox/YYYY-MM-DD/<id>.jpg
food-inbox/YYYY-MM-DD/<id>-2.jpg    (second photo, then -3, -4, up to 6)
food-inbox/YYYY-MM-DD/<id>.json
```

`YYYY-MM-DD` is the phone's local date for the food-log day he had open. `<id>` is the app's id (`[A-Za-z0-9][A-Za-z0-9._-]{0,79}`). The sidecar is written last, after every JPEG, so a sidecar never points at a missing file.

Sidecar:

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Same as `<id>` in the path. This is `photo_id` in the import file. |
| `date` | `YYYY-MM-DD` | Local date the food belongs to. |
| `time` | `HH:MM` | Local 24-hour time the photo was taken. |
| `meal` | `breakfast` \| `lunch` \| `dinner` \| `snack` | Chosen in the sheet. Default comes from the time of day: before 11:00 breakfast, before 15:00 lunch, before 21:00 dinner, otherwise snack. |
| `note` | string | Optional, up to 300 characters. Example: `2 slices, ate half the fries`. Trust this over the picture. |
| `photos` | string[] | File names only, not paths. `["<id>.jpg"]` or `["<id>.jpg", "<id>-2.jpg"]`. |

JPEGs are resized on the phone so the long edge is at most 1280 px, encoded as JPEG (quality about 0.82). Drawing them through a canvas drops EXIF, including GPS. There is no thumbnail file in the repo. The phone keeps a small preview in its own local storage.

Uploads use the Coach Sync token (GitHub contents API). If the phone is offline, the compressed JPEGs wait in IndexedDB and the day shows a **Waiting for Coach** card with "On this phone · sends when online". They upload on the next launch, resume, or reconnect. If Coach Sync is off, the snap sheet tells him to turn it on and nothing is uploaded.

## Import file (Coach writes)

Path: `data/food-import.json` in `jbozarth206/lift-log-data`.

```json
{
  "updated": "2026-12-03T15:04:00.000Z",
  "entries": [
    {
      "photo_id": "example-photo-1",
      "date": "2026-12-03",
      "meal": "lunch",
      "coach_note": "Looked like two slices, and about half a small fry carton.",
      "photos": ["example-photo-1.jpg", "example-photo-1-2.jpg"],
      "items": [
        {"name": "Cheese pizza", "serving": "2 slices", "p": 20, "c": 56, "f": 18, "kcal": 460, "confidence": 0.72}
      ]
    },
    {
      "photo_id": "example-photo-2",
      "date": "2026-12-03",
      "meal": "dinner",
      "needs_info": true,
      "question": "Was this the grilled chicken or the fried sandwich?",
      "items": []
    }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `updated` | yes | ISO-8601 UTC timestamp. The phone applies the file only when this is **newer** than the last `updated` it applied. Bump it on every commit that changes the file. |
| `entries` | yes | Array. Append only. Keep earlier objects. Do not rewrite them. |
| `entries[].photo_id` | yes | Sidecar `id`. Charset `[A-Za-z0-9][A-Za-z0-9._-]{0,79}`. |
| `entries[].date` | yes | `YYYY-MM-DD`. The log day. Invalid dates are skipped. |
| `entries[].meal` | yes | `breakfast`, `lunch`, `dinner`, or `snack`. Anything else becomes `snack` (or the pending snap's meal if the phone still has it). |
| `entries[].items` | when logging | Up to 25 foods. Ignored when `needs_info` is true. |
| `items[].name` | yes | Up to 80 characters. Blank names are dropped. |
| `items[].serving` | yes | Up to 40 characters. Stored as the entry `qty`. |
| `items[].p`, `c`, `f` | yes | Grams, 0–1000 / 0–2000 / 0–1000. Missing or invalid becomes 0. |
| `items[].kcal` | yes | 0–10000. If missing, the phone uses `4p + 4c + 9f`. |
| `items[].confidence` | yes | Number from 0 to 1. Values outside that range are clamped. Stored on the entry; not shown as a separate number. |
| `entries[].coach_note` | no | Up to 300 characters. Shown on the first logged item. |
| `entries[].needs_info` | no | Boolean `true` means do not log. The phone shows `question` on the Waiting for Coach card and keeps the photos. |
| `entries[].question` | when `needs_info` | Up to 300 characters. If it is missing, the card says "Coach needs a clearer photo or a note." |
| `entries[].photos` | no | File names the phone should delete after a successful import. The phone also deletes names it stored on the snap. |

`needs_info: true` does not count as logged. To answer it later, **append** a new object with the same `photo_id`, no `needs_info` (or `false`), and the `items`. Leave the earlier object in the file. The phone walks the entries in order. The first object with items wins. A later `needs_info` for a photo that already has items is ignored. A second object with items for a photo that was already logged is ignored.

The phone records every logged `photo_id` in `food.coachApplied`. Deleting or editing the rows does not clear that id, so a re-import or an edited file cannot log the same photo twice. He edits and deletes Coach rows the same way as foods he typed. They show a **Coach 📷** badge. Each item becomes a normal food-log entry (`name`, `qty`, `kcal`, `p`, `c`, `f`) plus `coach: {photoId, confidence, note?}`.

The phone fetches this file on launch, when the app returns to the foreground, and from **Check for Coach updates**. A foreground check is skipped if the last check was under two minutes ago. The manual button always checks.

## Cleanup

Processed photos must not pile up.

1. The phone, after it logs a `photo_id`, deletes `food-inbox/<date>/<photo_id>.json` and every JPEG named on the snap or on `entries[].photos`. A failed delete is retried later. HTTP 404 counts as done.
2. Coach may delete those same inbox files once that `photo_id` is in `data/food-import.json` **with items**. That covers a phone that never opens again. Do this in the import commit or a follow-up. Never delete a file whose id is not in the import file. Never delete photos for a `needs_info` entry that does not yet have a later items entry. Never delete `data/liftlog.json`, `data/labs-import.json`, or `photos/`.

Either delete is safe if the other already removed the file.

## What Coach must not do

- Do not write `data/liftlog.json` or `data/labs-import.json`.
- Do not force-push.
- Do not put food names, notes, photo bytes, or links to the inbox in the public repo or in `plan.json`.
- Do not commit the example file's ids as if they were real snaps.

## Phone limits (iOS / PWA)

The snap sheet uses the system photo picker (`<input type="file">`), not an in-page camera. On iPhone, **Take photo** asks for one camera shot (`capture="environment"`). **Choose photos** picks several from the library. Combining `capture` and `multiple` is unreliable in iOS Safari and in a Home Screen PWA, so they are separate buttons. A live camera preview inside the installed PWA is not used. HEIC from the camera is decoded by Safari and re-encoded as JPEG before upload. If a photo cannot be decoded, the phone asks him to try another one and does not upload that snap.
