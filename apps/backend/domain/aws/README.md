# One-click AWS connection

Do this once:

1. Upload `reloop-ses.yaml` to an S3 bucket and make that object publicly
   readable (it holds no secrets). CloudFormation only opens templates from S3.
2. Add to Reloop's `.env` and restart:

   ```
   AWS_CONNECT_TEMPLATE_URL=https://BUCKET.s3.REGION.amazonaws.com/reloop-ses.yaml
   AWS_CONNECT_REGION=eu-west-1
   ```

Then **Settings → Email sending → Connect with AWS**. AWS opens with everything
filled in; tick the IAM acknowledgement and press **Create stack**.

To disconnect, press Disconnect in Reloop and delete the `reloop-ses` stack.
Sending from SES to unverified recipients still needs AWS production access.

## Cloudflare button (optional)

Adds the DNS records for you. Cloudflare → Manage account → OAuth clients:
create a client with redirect URL
`https://YOUR-RELOOP/api/domain/v1/integrations/cloudflare/callback`, the
authorization code and refresh token grants, and the scopes to read zones and
edit DNS. Then:

```
CLOUDFLARE_OAUTH_CLIENT_ID=...
CLOUDFLARE_OAUTH_CLIENT_SECRET=...
CLOUDFLARE_OAUTH_SCOPES=<the scope ids ticked on the client> offline_access
```
