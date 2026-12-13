# Turning on accounts for loveridden.com

The site now runs a small Cloudflare Worker (`src/worker.js`) in front of the static files. It handles sign-in, the admin panel at `/admin/`, page locks, and the homepage ticker and card text. Accounts live in a Cloudflare D1 database.

Do these steps **once, before** the new code goes live. Until the database exists, Cloudflare will refuse to deploy the new version (your current site keeps running, nothing breaks).

You need Node.js on your computer. Run the commands from the repo folder.

## 1. Sign in to Cloudflare from the terminal

```
npx wrangler login
```

A browser window opens; approve it.

## 2. Create the database

```
npx wrangler d1 create love-ridden
```

It prints a block with a `database_id`. Copy that id into `wrangler.jsonc`, replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`.

## 3. Create the tables

```
npx wrangler d1 migrations apply love-ridden --remote
```

Answer yes when it asks.

## 4. Add a setup key

This is a one-time password that lets you create the first admin account. Pick something long and random.

```
npx wrangler secret put SETUP_KEY
```

Paste the key when asked. (Or in the dashboard: Workers & Pages → love-ridden-site → Settings → Variables and Secrets → Add → type Secret, name `SETUP_KEY`.)

## 5. Deploy

Check how the site deploys: in the dashboard go to Workers & Pages → love-ridden-site → Settings → Build.

- **If a GitHub repository is connected there:** commit and push. Cloudflare builds and deploys on its own.
- **If nothing is connected:** run `npx wrangler deploy`.

Keep building Hugo as usual before you commit (`hugo` updates `public/`).

## 6. Create your admin account

Open https://loveridden.com/account/, enter the setup key, your name, email and a password. You're signed in as admin, and the setup screen disappears for good once any account exists. You can delete the `SETUP_KEY` secret afterwards if you like.

## Using it

- **Admin panel:** https://loveridden.com/admin/ (only admins can open it).
- **Add people:** Admin → Users → Add an account. Give them the temporary password it shows; they choose their own at first sign-in.
- **Lock a page:** Admin → Locked pages. A lock covers the path and everything under it. "Anyone signed in" = members and admins; "Admins only" = admins.
- **Homepage text:** Admin → Homepage. Edit ticker items and card text; changes show within a minute.
- **Forgotten password:** an admin uses Reset password on that person's row.

## Moving a section to a subdomain later (e.g. pines.loveridden.com)

1. Dashboard → Workers & Pages → love-ridden-site → Settings → Domains & Routes → Add → Custom domain → `pines.loveridden.com`.
2. In `wrangler.jsonc` set `"HOST_ROUTES": "{\"pines.loveridden.com\": \"/pines\"}"` and deploy. The subdomain now serves the `/pines` folder.
3. When you're happy, set `"REDIRECT_TO_SUBDOMAINS": "true"` and deploy, so old loveridden.com/pines links forward to the subdomain.

On PINES pages, links to the rest of the site must use full addresses (`https://loveridden.com/...`). Sign-ins already carry across subdomains.

## Notes

- Every request now passes through the Worker. Cloudflare's free plan covers 100,000 requests a day; check the dashboard if traffic grows.
- Passwords are stored as salted PBKDF2 hashes; sign-in cookies are HttpOnly and secure; repeated wrong passwords lock that email out for 15 minutes.
- Testing locally: `npx wrangler dev` runs the Worker with a local database (`npx wrangler d1 migrations apply love-ridden --local` first).

## Ticker, live scores and schedules (database update 2)

The ticker update adds four tables. Apply them once, from the repo folder:

```
npx wrangler d1 migrations apply love-ridden --remote
```

It only adds new tables and one new column; existing accounts and settings stay as they are.

- **Ticker settings:** anyone signed in clicks the gear on the ticker (or Account → Customize your ticker).
- **Pinned messages and the default ticker:** Admin → Ticker.
- **Schedules and final scores:** Admin → Scores. Paste games one per line (`date, time, home, away, week, round`). After kickoff, games needing a score show a badge in the admin panel and a notice on the ticker for admins.
- **Live scores from the scorer:** on the scoring screen, tap **Broadcast** while signed in on loveridden.com in the same browser. Admins can always broadcast; give anyone else permission under Admin → Users → Allow broadcasting.
