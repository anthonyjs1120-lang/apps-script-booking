# Security

Please don't open a public issue for a security problem. Use **Security > Report a vulnerability** in this repository.

Only the latest release gets fixes.

## How it's protected

- Review links are signed with HMAC-SHA-256, using a random secret stored in your script's properties.
- Opening a review link changes nothing. Confirming or declining takes a button press.
- Customer text is escaped in emails, and shown as plain text on the review page.
- The web app address is public by design. Anyone can send it a request, within the hourly limits.

## Known limits

- Anyone who has a review link can see and answer that request.
- The spam checks stop simple bots, not a determined person.
