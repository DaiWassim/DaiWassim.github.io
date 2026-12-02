# Bayline Studio website

A bilingual (English and French) business site for a freelance web and Google-setup service. It has an instant quote builder, packages, FAQ, a contact form, a cookie consent banner and privacy pages. It is built to be hosted on Google Firebase Hosting and to save enquiries to Google Sheets.

## What is in this folder

| File | What it does |
| --- | --- |
| `public/index.html` | The English website (one page). |
| `public/fr/index.html` | The French website. Same design and settings, translated. |
| `public/privacy.html` and `public/fr/confidentialite.html` | Privacy pages (templates, see Step 1). |
| `public/404.html` | Page shown when an address does not exist. |
| `public/sitemap.xml` and `public/robots.txt` | Tell Google which pages exist. |
| `firebase.json` | Settings for Google Firebase Hosting. |
| `Code.gs` | Google Apps Script that saves enquiries to a Google Sheet and emails you. |

Everything inside `public/` is what goes online.

## Step 1: Make it yours (15 minutes)

The settings are at the bottom of `public/index.html` and again at the bottom of `public/fr/index.html`. Change the same values in both files.

1. Find `const CONFIG = {`. Change `email`, `whatsapp`, prices and `currency` ($ in English, € in French).
2. Replace `hello@example.com` everywhere, including in both privacy pages.
3. The web address in the files is already set to `https://daiwassim.github.io/`. If you use a different address or your own domain, replace it in: both index files (canonical and hreflang lines near the top), `sitemap.xml`, `robots.txt` and both privacy pages.
4. Replace the name `Bayline Studio` if you want a different brand name.
5. Privacy pages are templates. Add your postal address and have the text checked for your country before you launch. They contain a comment at the top reminding you.

Double-click `public/index.html` to preview it in your browser at any time.

## Step 2: Connect enquiries to Google Sheets (free)

1. Go to sheets.google.com and create a blank sheet. Copy the long ID from its address, between `/d/` and `/edit`.
2. In that sheet choose Extensions, then Apps Script.
3. Delete the example code and paste the contents of `Code.gs`.
4. Put your Sheet ID in `SHEET_ID` and your email in `NOTIFY_EMAIL`. Save.
5. Choose Deploy, New deployment, type Web app. Set "Execute as" to Me and "Who has access" to Anyone. Deploy and allow the permissions.
6. Copy the Web app URL. Paste it as `sheetUrl` inside `CONFIG` in both index files.

Until you do this, the form opens the visitor's email app with the message ready to send, so no lead is lost.

## Step 3: Add Google Analytics (free)

1. Go to analytics.google.com and create a property for your site.
2. Copy the Measurement ID (starts with `G-`).
3. Paste it as `gaId` in `CONFIG` in both index files.

Analytics starts only after the visitor presses Accept in the cookie banner, which is what visitors in France and the rest of the EU expect. If a visitor declines, nothing is measured. A "Cookie settings" link in the footer lets them change their mind. Without an ID, no banner appears.

Events recorded: quote_changed, quote_requested, package_chosen and generate_lead. In Analytics, mark `generate_lead` as a key event to count customers.

## Step 4: Publish on Google Firebase Hosting (free tier)

You need Node.js installed once on your computer.

```
npm install -g firebase-tools
firebase login
firebase init hosting
```

When asked:
- Choose "Use an existing project" or create a new one.
- Public directory: `public`
- Single-page app: No
- Automatic builds with GitHub: No
- **"File public/index.html already exists. Overwrite?" Answer No** (and No for 404.html).

Then publish:

```
firebase deploy
```

Firebase prints your live address (`your-project.web.app`). To use your own domain, open the Firebase console, go to Hosting, choose Add custom domain and follow the steps. The security certificate is created for you.

## Step 4 (alternative): Publish with GitHub Pages (free)

The project already contains a GitHub Pages workflow (`.github/workflows/pages.yml`). The web addresses in the files are set for a repository named `DaiWassim.github.io`, which gives the site the address `https://daiwassim.github.io/`.

1. On github.com create a new public repository named `DaiWassim.github.io`.
2. Upload this whole folder to it (or run `git remote add origin https://github.com/DaiWassim/DaiWassim.github.io.git` then `git push -u origin main`).
3. In the repository open Settings, then Pages, and set Source to **GitHub Actions**.
4. Open the Actions tab. The "Publish site to GitHub Pages" run publishes the `public` folder. When it is green, the site is live.

If you use a different repository name, the site address becomes `https://daiwassim.github.io/<name>/`. In that case, replace `https://daiwassim.github.io` in the files under `public/` with the real address, and change the two links in `public/404.html` to relative ones.

To use your own domain later, add it in Settings, Pages, Custom domain, then update the addresses in the files again.

## Step 5: Get found on Google

1. Open search.google.com/search-console and add your site. Verify it, then submit `sitemap.xml`.
2. Create your Google Business Profile at business.google.com with the same name, address and phone as the site.
3. Ask each happy customer for a Google review.

## Updating later

Edit the files in `public/`, then run `firebase deploy` again.

## Good to know

- Google Fonts are loaded from Google's servers. The privacy pages mention this.
- The French and English pages are separate files. If you change the text in one, change the other.
- Prices in the French version are in euros but use the same numbers as the English version. Set the ones you want in `CONFIG`.
