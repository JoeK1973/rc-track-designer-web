# Hall requests

A Cloudflare Worker (`src/index.js`) that keeps the requests clubs send from `/hall-request` to have their hall made.
The pictures are in R2, the rest in D1. It works like the shared replays' one (`tools/replay_server` in the game's repo),
on the same account, but is separate from it.

Anyone can send one, signed in or not. Only administrators (`role: "admin"` in their Firestore profile) can see or delete
them: the Admin page sends their Firebase ID token, and the Worker checks it. No passwords or secret keys are kept here.

The website's side: `lib/hallRequests.ts` (what's asked for, asking, the zip), `components/HallRequestForm.tsx`,
`components/HallRequestsAdmin.tsx`. What's needed and the limits are in both: keep them the same.

## Limits (`wrangler.jsonc`)

15 MB a picture, 100 MB and 24 pictures a request, 5 requests a day from one place, 40 in all, and 900 MB kept altogether: R2 is
free up to 10 GB and the replays stop at 9. Requests that never finished arriving go after 3 hours. Delete ones that are done with.

## Trying it

    npm install
    npm test            # its own checks, with pretend storage, keys and people
    npm run pretend     # leaves it running on port 8798: start the website with NEXT_PUBLIC_HALL_REQUESTS_URL=http://127.0.0.1:8798

## It's live

Since 30 Dec 2026, at https://rc-hall-requests.rc-shared-replays.workers.dev, on Joe's Cloudflare account. To change it: `npm test`, then
(with Joe's OK) `npx wrangler deploy`. A change to the tables is a new file in `migrations/`, never an edit to an old one.

## How it was put live

    npx wrangler login --scopes account:read user:read workers:write workers_scripts:write d1:write
    npx wrangler r2 bucket create rc-hall-requests
    npx wrangler d1 create rc-hall-requests         # its id goes in wrangler.jsonc
    npx wrangler d1 migrations apply rc-hall-requests --remote
    npx wrangler deploy                             # its address is SERVER in lib/hallRequests.ts

Leave the bucket private.
