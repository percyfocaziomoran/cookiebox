# Cookie Box Planner

Plan who's getting a holiday cookie box, what goes in each one, and what it takes to bake.
Hosted free on Cloudflare Pages, with your plan saved to your account so it's the same on every device.

## What's in here

```
public/          the website (index.html, styles.css, app.js)
src/worker.js    serves the website, and handles accounts and saving
wrangler.jsonc   Cloudflare settings: the Worker's name and its storage
```

## Where the data lives

Everything (accounts, login sessions and plans) is stored in a Cloudflare KV namespace bound as `PLANS`.
Passwords are stored as salted PBKDF2 hashes, never as plain text.

## One-time setup on Cloudflare

1. **Create the storage.** **Storage & Databases → KV** → **Create a namespace** called `cookie-box-plans`, then copy its **ID**.
2. **Fill in `wrangler.jsonc`.** Set `name` to your Worker's name exactly as it appears under **Workers & Pages**, and paste the namespace ID into `id`. Commit and push. Cloudflare redeploys automatically.
3. **Set an access code.** In your Worker → **Settings → Variables and Secrets** → **Add**, type **Secret**, name `SIGNUP_CODE`, value: a code only you know. Anyone with this code can create an account, so keep it private, and never put it in the repo.
4. Open the site → **First time here, or forgot your password?** → enter your email, a password and the access code.

**Forgot your password?** Use the same "First time here" form with your email, a new password and the access code. Your plan stays as it is.

## Using your own domain (e.g. cookiebox.yourdomain.com)

In your Worker → **Settings → Domains & Routes** → **Add** → **Custom domain** → enter `cookiebox.yourdomain.com`.
Custom domains on a Worker need the domain's DNS to be managed by Cloudflare. If yours is with another provider, move the domain's nameservers to Cloudflare first (Cloudflare walks you through it when you add the domain to your account).
