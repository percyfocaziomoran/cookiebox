# Cookie Box Planner

Plan who's getting a holiday cookie box, what goes in each one, and what it takes to bake.
Hosted free on Cloudflare Pages, with your plan saved to your account so it's the same on every device.

## What's in here

```
public/                  the website
  index.html
  styles.css
  app.js
functions/api/[[route]].js   accounts and saving (runs on Cloudflare)
```

## Where the data lives

Everything (accounts, login sessions and plans) is stored in a Cloudflare KV namespace bound as `PLANS`.
Passwords are stored as salted PBKDF2 hashes, never as plain text.

## One-time setup on Cloudflare

1. **Create the project.** Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**, then pick this GitHub repo.
   - Framework preset: **None**
   - Build command: *(leave empty)*
   - Build output directory: `public`
2. **Create the storage.** **Storage & Databases → KV** → **Create** a namespace called `cookie-box-plans`.
3. **Connect the storage.** In your Pages project → **Settings → Bindings** → **Add** → **KV namespace**. Variable name: `PLANS`. Namespace: `cookie-box-plans`.
4. **Set an access code.** **Settings → Variables and Secrets** → **Add**, type **Secret**, name `SIGNUP_CODE`, value: a code only you know. Anyone with this code can create an account, so keep it private.
5. **Redeploy** (Deployments → latest → **Retry deployment**) so the settings above take effect.
6. Open the site → **First time here, or forgot your password?** → enter your email, a password and the access code.

**Forgot your password?** Use the same "First time here" form with your email, a new password and the access code. Your plan stays as it is.

## Using your own domain (e.g. cookiebox.yourdomain.com)

1. In your Pages project → **Custom domains** → **Set up a custom domain** → enter `cookiebox.yourdomain.com`.
2. If your domain's DNS is managed by Cloudflare, it's added automatically.
   Otherwise, at your DNS provider add a **CNAME** record with name `cookiebox` pointing to `<your-project>.pages.dev`.
3. Wait for Cloudflare to show the domain as **Active**. HTTPS is set up for you.
