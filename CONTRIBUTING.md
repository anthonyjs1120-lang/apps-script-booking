# Contributing

Thanks for helping. For anything larger than a small fix, open an issue first so we can agree on the approach.

```
npm test        # runs Code.gs against in-memory Google services
npm run demo    # http://localhost:4173
```

- There are no dependencies to install. Please keep it that way.
- `Code.gs` has to stay one file that people can paste into Apps Script.
- Add a test for any change in behavior.
- If you use a Google service or date pattern that isn't in `dev/google-mock.js`, add it there. The mock isn't Google, so also say in your pull request whether you tried the change in a real Apps Script deployment.
- Never put real customer details, `/exec` addresses or review links in issues or tests.
