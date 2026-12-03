# Cookie Box Planner

Plan who's getting a holiday cookie box, what goes in each one, and what it takes to bake.

## How it's organised

```
public/              the website
  index.html
  styles.css
  app.js
netlify/functions/
  plan.mjs           saves and loads your plan for the logged-in user
netlify.toml         tells Netlify where the site and function live
package.json         the one library the function needs (@netlify/blobs)
```

## Where the data lives

- **Logins:** Netlify Identity.
- **Your plan:** Netlify Blobs (Netlify's built-in storage), one entry per user account.
- A copy is also cached in each browser so the page opens quickly.

## One-time setup in Netlify

1. Push these files to your GitHub repo. Netlify deploys them automatically.
2. In the Netlify dashboard, open your project → **Project configuration → Identity** → **Enable Identity**.
3. Under **Registration**, choose **Invite only** so strangers can't sign up.
4. Go to the **Identity** tab → **Invite users** → enter your email.
5. Open the invite email, click the link, and choose a password. You're in.

To give someone else their own separate plan, invite them the same way.
