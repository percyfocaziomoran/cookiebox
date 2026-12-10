# Cookie Box Planner

Plan who's getting a holiday cookie box, what goes in each one, and what it takes to bake.
Hosted free on Cloudflare Pages, with your plan saved to your account so it's the same on every device.

## What's in here

```
public/                      the website (index.html, styles.css, app.js)
functions/api/[[route]].js   accounts and saving (runs on Cloudflare)
wrangler.toml                Cloudflare Pages settings: project name, output folder, storage
```

## Where the data lives

Everything (accounts, login sessions and plans) is stored in the Cloudflare KV namespace
`cookie-box-plans`, connected as `PLANS` in `wrangler.toml`.
Passwords are stored as salted PBKDF2 hashes, never as plain text.

## One-time setup on Cloudflare

1. **Create a Pages project** (not a Worker): **Workers & Pages** → **Create** → choose the **Pages** option → **Import an existing Git repository** → pick this repo.
   - Project name: `cookiebox` (must match `name` in `wrangler.toml`)
   - Framework preset: **None**, build command: *(empty)*, build output directory: `public`
2. **Set an access code.** In the Pages project → **Settings → Variables and Secrets** → **Add**, type **Secret**, name `SIGNUP_CODE`, value: a code only you know. Never put it in the repo.
3. **Redeploy** (Deployments → latest → **Retry deployment**) so the secret takes effect.
4. Open the site → **First time here, or forgot your password?** → enter your email, a password and the access code.

**Forgot your password?** Use the same "First time here" form with your email, a new password and the access code. Your plan stays as it is.

## Using your own domain, with DNS staying at Namecheap

1. In the Pages project → **Custom domains** → **Set up a custom domain** → enter `cookiebox.yourdomain.com`. Do this first.
2. In Namecheap → **Domain List** → **Manage** → **Advanced DNS** → **Add New Record**:
   - Type: **CNAME Record**
   - Host: `cookiebox`
   - Value: your project's address, e.g. `cookiebox.pages.dev` (shown at the top of the Pages project)
3. Wait for Cloudflare to show the domain as **Active**. HTTPS is set up for you.
