# Setup

## 1. Add the script to your Google account

1. Open https://script.google.com and create a new project.
2. Replace the contents of `Code.gs` with [apps-script/Code.gs](../apps-script/Code.gs).
3. Add a script file named `Config` and paste in [apps-script/Config.gs](../apps-script/Config.gs).
4. Fill in your business details, time zone, and the address `review.html` will have on your site. Save.

## 2. Check that it works

1. Choose `testSetup` in the toolbar and press **Run**.
2. Approve the permissions. The script needs to send email as you, manage your calendar, and see your email address. Google warns that the app isn't verified, because it's your own private script.
3. You get a sample request by email. Its button works after step 4.

## 3. Deploy it

1. Choose **Deploy > New deployment > Web app**.
2. Set **Execute as** to **Me** and **Who has access** to **Anyone**. "Anyone" lets your website send requests. It doesn't give access to your account.
3. Copy the web app address. It ends in `/exec`.

## 4. Add it to your website

1. Upload the files in [web/](../web) to your site.
2. In `review.html`, paste the `/exec` address into the `booking-endpoint` tag.
3. Copy the form from [examples/form.html](../examples/form.html) into your page, and paste the same address there. Correct the paths to `booking.js` and `booking.css`.
4. Put your own phone number and email in the `data-fallback` line. Customers see it if sending fails.

Then send yourself a real request from your site, and confirm it.

## Form fields

| Name | Required | Notes |
|---|---|---|
| `name` | yes | |
| `phone` | yes | At least 7 digits |
| `email` | yes | The confirmation goes here |
| `date` | yes | `YYYY-MM-DD`, which `<input type="date">` sends |
| `time` | yes | `HH:MM`, 24-hour, which `<input type="time">` sends |
| `service` | no | Match a name in `serviceMinutes` to set its length |
| `notes` | no | Up to 1500 characters |

For a plain contact form, add `data-type="contact"` to the `<form>` and use `name`, `email`, `phone` (optional) and `message`. Those messages are emailed straight to you.

## Content Security Policy

If your site sends one, allow these in `connect-src`:

```
https://script.google.com https://script.googleusercontent.com
```

## Updating

Replace `Code.gs`, keep `Config.gs`, then choose **Deploy > Manage deployments > Edit > New version**. This keeps the same address. A **New deployment** would change it.

## If something goes wrong

- **The form says it couldn't send.** Open the `/exec` address in a private window. You should see `"ok":true`. If you see a sign-in page, set **Who has access** to **Anyone**.
- **You changed the script and nothing happened.** Deploy a new version, as described under Updating.
- **The review page says the link isn't valid.** Check that `review.html` and the form use the same `/exec` address.
- **Anything else.** Look under **Executions** in Apps Script for the error.
