# Location Dashboard (Netlify)

A website that **shows** the locations your tracker app uploads. It does not read the location of the
browser that opens it, and it has no tracker page.

```
public/index.html, viewer.js, app.css   -> the live map and device list (the output)
netlify/functions/ingest.mjs            -> receives uploads from the app   POST /api/ingest
netlify/functions/devices.mjs           -> feeds the map                   GET/DELETE /api/devices
netlify/lib/common.mjs                  -> key check, validation, storage
netlify.toml, package.json              -> Netlify config, @netlify/blobs
```

## Deploy
1. Put this folder in a GitHub repo (the `netlify` and `public` folders and `netlify.toml` at the top level) and import it in Netlify.
   No build command; publish directory `public`.
2. Environment variables > add `TRACKER_KEY` = a long random secret. Redeploy.
3. In the Android app, enter your Netlify URL (`https://YOUR-SITE.netlify.app`), a device name, and the same `TRACKER_KEY`.

## Use
Open `https://YOUR-SITE.netlify.app/` and enter the key. Each phone appears with its name, latitude,
longitude, altitude, speed, battery, last-seen time and a trail. Tip: `/#key=YOUR_KEY` saves the key and
removes it from the address bar.

## Notes
- The server keeps the newest 500 points per device.
- "Remove" on a device card deletes it and its history.
- Only track devices you own or people who have agreed to it.
