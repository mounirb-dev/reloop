# Encrypted mail over the API

Encrypt and decrypt on your side. Reloop only receives ciphertext, so neither
the password nor anything derived from it can be read on the server.

`reloop-encrypted.mjs` does it for Node. From any other language, a standard
OpenPGP password message works:

```sh
BODY=$(printf 'the secret text' |
  gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 \
      --symmetric --armor 3<<<"$RELOOP_PASSWORD")

jq -n --arg text "$BODY" \
  '{mailboxId: "mbx_...", to: "ana@example.com", subject: "Hello", text: $text}' |
  curl -sS "$RELOOP_BASE_URL/api/inbox/v1/messages/send" \
    -H "x-api-key: $RELOOP_API_KEY" -H "content-type: application/json" -d @-
```

The recipient opens it with the password at `/dashboard/decrypt`, or with
`gpg --decrypt`. Subjects and addresses are not encrypted. A weak password can
be guessed by whoever holds the ciphertext, so use a long random one.
