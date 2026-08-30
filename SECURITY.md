# Security

These endpoints must stay public. Apple will not complete Cloudflare Access, a bot challenge, or HTTP basic auth. Authenticity is the JWS, verified against Apple Root CA G2 and G3.

## Do not commit

- In-App Purchase `.p8` keys
- `BARK_DEVICE_KEY`
- A production D1 `database_id` or numeric `APPLE_APP_ID` you want to keep private

`*.p8`, `*.p12`, `*.pem`, `*.key`, and `*.cer` are gitignored. Put `BARK_DEVICE_KEY` in `wrangler secret`, not `vars`.

## Reporting

Open a GitHub issue. Do not attach `.p8` files, Bark keys, or D1 dumps. `signed_payload` is a live App Store JWS and can identify subscribers.
