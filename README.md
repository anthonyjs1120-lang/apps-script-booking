# apps-script-booking

Free booking requests for any website, approved by you, using only your Google account.

A customer picks a time on your site. You get an email with a **Review request** button. Nothing reaches your calendar, and the customer isn't told they're booked, until you confirm.

```
Customer sends a request ──▶ Email to you ──▶ You confirm ──▶ Your Google Calendar
                                    │                    └──▶ Confirmation email + .ics to the customer
                                    └──▶ You decline ──▶ Email asking them to pick another time
```

It's for small businesses, and the people who build their sites, who want to check each job before accepting it: repair shops, cleaners, detailers, tutors, studios.

## Try it

**[Open the live demo](https://anthonyjs1120-lang.github.io/apps-script-booking/demo/)**

It runs the real script in your browser with a pretend Gmail and Calendar, so you don't need a Google account and nothing is sent anywhere. To run it yourself, use `npm run demo` with Node.js 20 or later. There's nothing to install.

## Why use it

- **No server, database or monthly fee.** It's one Apps Script file in your own Google account.
- **Works on static sites.** Plain HTML and JavaScript with no dependencies or build step.
- **You decide.** The review page also warns you if your calendar is already busy at that time.
- **Customers aren't told "sent" when it wasn't.** If the script can't be reached or your email can't be sent, the form says so and shows your phone number.
- **Safe to retry.** Slow connections and double clicks don't create duplicate bookings.
- **Basic spam protection.** A hidden field, a minimum fill time and hourly limits.

## Set it up

You need a Google account and a website you can add files to. Follow [docs/setup.md](docs/setup.md).

## Is it right for you?

It isn't a full scheduling system. Before you choose it, know that:

- Customers request any time. The form doesn't show which slots are free.
- There are no payments, reminders, or accounts for several staff members.
- Google limits how many emails a script can send each day, and the limit is lower for personal Gmail accounts than for Workspace. See [Google's quotas](https://developers.google.com/apps-script/guides/services/quotas). Each booking uses two emails.
- Requests are stored in the script's own properties, which are small. That suits tens of bookings a day, not thousands.
- Anyone holding a review link can answer that request, so don't forward the owner's email.

If you need live availability, look at a scheduling app such as Cal.com.

## Contributing

Bug reports and small fixes are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
