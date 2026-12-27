# The Sponsor Domain (thesponsordomain.com)

A simple sponsorship noticeboard. Sponsees fill in a free form; Marcus approves each listing
before it goes live. Hosted on Netlify, deployed from this GitHub repository.

## How it works

- **Sign-ups** are stored by Netlify Forms (form name `listing`). Netlify emails a notification for each one.
- **Approving and removing** happens on the private admin page: `https://thesponsordomain.com/admin.html#key=…`
  (the key is private; only its SHA-256 hash is in `netlify/functions/admin.mjs`).
- **Approved listings and photos** are kept privately in Netlify Blobs storage (stores `listings` and
  `photos`) and served by `/api/listings` and `/api/photo/<id>`. Nothing personal is stored in this repository.
- Approving or removing a listing needs no deploy and uses no build credits.

## Settings in Netlify (Site configuration → Environment variables)

- `NETLIFY_TOKEN` – Netlify personal access token, used to read and delete form sign-ups.
- `GITHUB_TOKEN` is no longer used and can be deleted.

## Safety

- Map pins are rounded to about 1 km. Under-18 listings never get a pin.
- Under-18 listings must be made by a parent or guardian (name and email collected privately).
- Security headers (no framing, HSTS, etc.) are set in `netlify.toml`.

## Saving Netlify credits

Each deploy of the site uses credits. Bundle changes into one pull request and merge once
(deploy previews on pull requests are free). Changes to this README alone don't trigger a deploy.
