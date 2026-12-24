# Test CivicConnect on Render Free

Use synthetic data for this demo. The [free setup shortcut](https://render.com/deploy?repo=https://github.com/utkarsh623/civic-connect/tree/codex/render-free) opens the `codex/render-free` branch, where the default `render.yaml` requests Free plans. The web service builds the application from `main`. The [production Blueprint on main](https://github.com/utkarsh623/civic-connect/blob/main/render.yaml) selects a paid backend.

## 1. Prepare the five inputs

Use a separate [MongoDB Atlas test database](https://www.mongodb.com/docs/atlas/tutorial/connect-to-your-cluster/) and a mail relay that supports STARTTLS on port 2525. For example, [Brevo SMTP](https://help.brevo.com/hc/en-us/articles/7924908994450-Send-transactional-emails-using-Brevo-SMTP) supports [port 2525](https://help.brevo.com/hc/en-us/articles/10905415650322-Which-SMTP-port-should-I-use-Port-587-465-or-2525). Check provider quotas before signing up.

Enter these values only in the Render form. Keep credentials out of Git, chat, screenshots, and frontend variables.

| Render field | What to enter                                                                                                                                                                                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MONGO_URI`  | Atlas **Connect → Drivers** URI. Include a database name such as `/civicconnect_demo` before the query string. Use a dedicated database user with read/write access to that database and URL-encode special characters in the password. |
| `SMTP_HOST`  | The relay hostname, for example `smtp-relay.brevo.com`.                                                                                                                                                                                 |
| `SMTP_USER`  | The relay's SMTP login.                                                                                                                                                                                                                 |
| `SMTP_PASS`  | A dedicated SMTP key from that provider.                                                                                                                                                                                                |
| `EMAIL_FROM` | A sender address verified with the relay.                                                                                                                                                                                               |

Registration sends a verification link. Use a test inbox you control. The app requires a verified email to submit reports.

## 2. Review and deploy

1. If a payment prompt appears when connecting the repository, cancel it. Open the [free setup shortcut](https://render.com/deploy?repo=https://github.com/utkarsh623/civic-connect/tree/codex/render-free) in the browser signed in to your Render workspace.
2. Name the Blueprint `civic-connect-demo`. Verify the **Blueprint branch** is `codex/render-free` and the **Blueprint Path** is `render.yaml`. If you can edit the path on `main`, [`render.free.yaml`](../render.free.yaml) is an alternative. Choose only one setup. Stop if Render still asks for a card.
3. Verify the proposed changes are limited to **civicconnect-demo** (Free web service) and **civicconnect-demo-cache** (Free Key Value). Both run in Singapore. Stop if a paid resource or an update to an unrelated service appears. Render allows [one free Key Value instance per workspace](https://render.com/docs/free#free-key-value).
4. Enter the five values above. Click **Deploy Blueprint** when the review matches. Render generates the authentication and metrics secrets, connects Redis privately, and supplies the website URL automatically.
5. As soon as the web service appears, open **civicconnect-demo → Connect → Outbound**. Add its [outbound IP ranges](https://render.com/docs/outbound-ip-addresses) to your [Atlas project IP access list](https://www.mongodb.com/docs/atlas/security/ip-access-list/). Avoid opening the database to the whole internet. If the first connection timed out, use **Manual Deploy → Deploy latest commit** after Atlas applies the changes.

## 3. Verify the demo

- Open the HTTPS URL shown on the web service. The SPA, `/api/v1`, and `/api/socket.io` share one origin. Leave `COOKIE_DOMAIN` unset.
- Visit `/ready` and check for HTTP 200 with `ok: true`, `checks.mongo: "up"`, and `checks.redis: "up"`. The `/health` endpoint alone only checks the Node process.
- Reload `/login` and `/status` directly. Register with a test inbox, verify the link, sign in, and check the reports page. A new database starts empty. No demo users are seeded.
- For later code updates, choose **Manual Deploy → Deploy latest commit**. Automatic code deploys are off for this demo. Review Blueprint changes separately because Render can sync changes to the YAML file.

## Limits

[Render Free](https://render.com/docs/free) shares usage quotas across the workspace and sleeps after 15 idle minutes. Background tasks pause during sleep. Free Key Value can lose queued jobs on restart. Without external object storage, photos are held in memory and disappear on restart or sleep. Use only disposable test data. CAPTCHA and persistent uploads need separate setup before any public launch.

## Connect a private R2 bucket for persistent photos

1. Choose a private bucket for CivicConnect and a separate bucket for staging. Keep public access disabled. An approved, bucket-scoped Object Read & Write credential covers upload verification and cleanup. [R2 API token setup](https://developers.cloudflare.com/r2/api/tokens/)
2. Set the bucket CORS origin to the exact CivicConnect web URL, allow `PUT` and allow the `Content-Type` header. Use the staging origin for the staging bucket. [R2 CORS for presigned uploads](https://developers.cloudflare.com/r2/buckets/cors/#use-cors-with-a-presigned-url)
3. Set `S3_ENDPOINT` to the account's R2 S3 endpoint, `S3_REGION=auto`, `S3_BUCKET` to the bucket name and `S3_FORCE_PATH_STYLE=true`. Store `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` in the Render API service environment. Keep `S3_PUBLIC_BASE_URL` unset on this same-origin deployment so the app serves processed images from its own API. [R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
4. In staging, use an existing verified test account and upload a synthetic JPEG, PNG and WebP. Confirm that originals under `pending/issues/` cannot be fetched through the public API. Submit a synthetic report, check its processed WebP and thumbnail, then restart staging and reload the report to confirm both images persist. Previously lost in-memory uploads cannot be recovered by attaching a bucket.
