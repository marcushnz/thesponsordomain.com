# The Sponsor Domain — setup guide

A simple website: sponsees fill in a form, pay US$10 through Stripe, and you approve their listing.
No database or server code. Netlify Forms stores the form entries and Stripe takes the payments.

## 1. Put the site on GitHub and Netlify (same as Good News Web)

1. In GitHub (account **marcushnz**), create a new repository, e.g. `thesponsordomain`.
2. Upload every file in this folder to it (**Add file → Upload files**, drag them all in, **Commit**).
3. In Netlify: **Add new site → Import an existing project → GitHub →** pick `thesponsordomain`. Leave the build settings blank and click **Deploy**.
4. In Netlify, open the site, go to **Forms**, and click **Enable form detection**. Then redeploy once (**Deploys → Trigger deploy → Deploy site**) so Netlify finds the listing form.
5. **Forms → Form notifications → Add notification → Email notification**: send new `listing` submissions to your email.

## 2. Connect thesponsordomain.com

Netlify: **Domain management → Add a domain → thesponsordomain.com**. Netlify shows you the DNS records.
Add them where you bought the domain (or switch to Netlify's nameservers). HTTPS turns on by itself.

## 3. Set up Stripe

1. Stripe dashboard → **Product catalogue → Add product**: "Sponsee listing (12 months)", **US$10.00, one-off**.
2. **Payment Links → New**: choose that product.
3. Under **After payment**, choose **Don't show confirmation page → redirect to your website** and enter
   `https://thesponsordomain.com/thanks.html`
4. Create the link, copy it (it starts with `https://buy.stripe.com/`).
5. Open `app.js` on GitHub (pencil icon to edit), paste the link in place of
   `https://buy.stripe.com/REPLACE_WITH_YOUR_LINK` on line 7, and **Commit**. Netlify updates the site within a minute.

The site adds each listing's ID to the Stripe payment as the **client reference ID**,
so you can match a payment in Stripe with the form entry in Netlify (both show the same `listing_id`).

## 4. Approving a listing (the easy way)

Open your private admin link (bookmark it; keep it private). It shows each new sign-up with
its details and whether Stripe has a payment for it. Click **Approve** and it's on the site
straight away, with a map pin. **Reject** deletes the sign-up (refund them in Stripe if they paid).
**Remove from site** takes a live listing down.

The admin page needs two settings in Netlify (**Site configuration → Environment variables**):
`NETLIFY_TOKEN` (Netlify → User settings → Applications → Personal access tokens) and
`GITHUB_TOKEN` (GitHub → Settings → Developer settings → Fine-grained tokens, access to this
repository only, Contents: Read and write). Optional: `STRIPE_KEY`, a Stripe restricted key with
Checkout Sessions: Read, to show "Paid ✓".

## 4b. Approving a listing by hand

When a new entry arrives:

1. Check that Stripe shows a payment with the same listing ID (Stripe → Payments → open it → *Client reference ID*).
2. Read the entry in Netlify (**Forms → listing**). If there's a photo, click to open it, save it, and upload it to the
   `photos/` folder on GitHub (name it after the listing ID, e.g. `eastside-u17-rugby-k3f9.jpg`).
3. In GitHub, edit `listings.json` and add the listing (copy the example below). Commit, and it shows on the site within about 5 minutes.
   This uses **no Netlify credits**: the site reads `listings.json` and `photos/` straight from GitHub, and Netlify skips publishing when only those files (or this README) change.
4. Email the sponsee to say they're live, with their link: `https://thesponsordomain.com/profile.html?id=THE-LISTING-ID`

If you decline a listing, refund the payment in Stripe (Payments → the payment → Refund).

### Example `listings.json` with one listing

```json
[
  {
    "id": "eastside-u17-rugby-k3f9",
    "name": "Eastside Under-17 Rugby",
    "region": "Auckland",
    "category": "Athletes & teams",
    "about": "Copy their 'About you' text here.",
    "seeking": "Travel, uniforms",
    "offering": "Logo on kit, social posts",
    "public_contact": "sponsorship@eastsiderugby.nz",
    "website": "https://example.com",
    "photo": "/photos/eastside-u17-rugby-k3f9.jpg",
    "lat": -36.8485,
    "lng": 174.7633,
    "expires": "2027-12-22"
  }
]
```

- `category` must be exactly one of: `Athletes & teams`, `Events & community`, `Creators`, `Students & researchers`.
- `lat` and `lng` put the pin on the world map. To get them: search the sponsee's town in Google Maps,
  right-click the spot and click the numbers at the top of the menu (e.g. `-36.8485, 174.7633`) to copy them.
  The first number is `lat`, the second is `lng`. Leave them out and the listing still shows in the list, just not on the map.
- `website` and `photo` can be left out.
- `expires` is 12 months after you approve it. Expired listings hide themselves automatically.
- Separate listings with a comma. If the site shows no listings after an edit, a comma or quote mark is probably missing;
  paste the file into jsonlint.com to find it.

## Before launch

- In `terms.html`, replace **[YOUR NAME OR BUSINESS NAME]**, and have the terms checked if you want legal certainty.
- The site uses **hello@thesponsordomain.com** as the contact address. Set up that address (or email forwarding) with your domain provider, or change it in the footers and `terms.html`.
- Form submissions don't use Netlify credits. Publishing changes to the pages or design does (15 credits each), so bundle design changes into one commit.
- The map uses free OpenStreetMap tiles, which is fine for a site of this size. If it grows to heavy traffic,
  switch to a paid tile provider (one line in `app.js`).
