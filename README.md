# Location Tracker (Netlify)

Multi-device live location tracker. Every device has a name; the live map shows them all.

```
public/                 static site
  index.html tracker.js   -> tracker page (run on each device)
  viewer.html viewer.js   -> live map with every device's name, position, altitude, speed, battery
netlify/functions/      serverless API (POST /api/ingest, GET|DELETE /api/devices)
netlify/lib/common.mjs  shared helpers (auth, validation, storage)
netlify.toml            Netlify config
package.json            declares @netlify/blobs (storage)
```

## Deploy

The API needs a build step (it installs `@netlify/blobs` and bundles the functions), so deploy with
Git or the Netlify CLI. Plain drag-and-drop of the folder may skip that step.

### Netlify CLI

```bash
npm i -g netlify-cli
netlify login
netlify sites:create --name my-tracker      # or: netlify link
netlify env:set TRACKER_KEY "a-long-random-secret"
netlify deploy --prod
```

### Git

1. Push this folder to a GitHub/GitLab repo.
2. Netlify > Add new site > Import from Git. No build command; publish directory `public` (already in `netlify.toml`).
3. Site configuration > Environment variables > add `TRACKER_KEY` = a long random secret.
4. Trigger a redeploy.

## Use

1. Open `https://YOUR-SITE.netlify.app/` on each phone or computer. Enter a device name, the `TRACKER_KEY`, press **Start tracking**, and allow location.
2. Open `https://YOUR-SITE.netlify.app/viewer.html` anywhere, enter the key, and see all devices.
   Tip: `viewer.html#key=YOUR_KEY` saves the key and clears it from the address bar.

Once started, opening the tracker page again resumes tracking automatically.

## Limits

- Browsers pause pages in the background or when the screen is locked. The web tracker works while the page is open and visible. For true 24/7 tracking, use the native Android app from the blueprint; it posts to the same API.
- The server keeps the newest 500 points per device. Raise `MAX_HISTORY` in `netlify/lib/common.mjs` if needed.
- Geolocation requires HTTPS (Netlify provides it).
- Track only devices you own or people who have agreed to it.
