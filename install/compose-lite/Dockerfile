# One image with the dashboard and every backend service except file uploads
# and the mail server. Build it from the repository root.
FROM docker.io/library/caddy:2-alpine AS caddy

FROM --platform=$BUILDPLATFORM docker.io/oven/bun:1.4.5 AS builder
WORKDIR /src
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN NODE_ENV=development bun install --frozen-lockfile
RUN mkdir -p /out/services && \
	bun build $(for name in auth domain api-key inbox mail webhook contacts logs workflow template email campaigns; do \
			echo apps/backend/$name/src/index.ts; \
		done) --target=bun --splitting \
		--minify-syntax --minify-whitespace \
		--external playwright \
		--define 'process.env.NODE_ENV="production"' \
		--outdir /out/services && \
	bun build install/compose-lite/app-updates.ts --target=bun --outfile /out/services/app-updates.js && \
	cp install/compose-lite/migrate.ts packages/db/src/migrate-lite.ts && \
	(cd packages/db && bun build src/migrate-lite.ts --target=bun --outfile /out/services/migrate.js) && \
	(cd packages/db && bunx drizzle-kit export --sql > /out/schema.sql) && \
	cp -r packages/db/migrations /out/migrations && \
	mkdir /out/node_modules && \
	cp -rL node_modules/playwright node_modules/playwright-core /out/node_modules/ && \
	cp install/compose-lite/Caddyfile install/compose-lite/start.ts install/compose-lite/services.ts /out/
RUN bun run --filter=fe-dashboard build && \
	cd apps/frontend/dashboard && \
	cp -r .next/standalone /out/web && \
	cp -r .next/static /out/web/apps/frontend/dashboard/.next/static && \
	cp -r public /out/web/apps/frontend/dashboard/public && \
	rm -rf /out/web/node_modules/@img
RUN bun run --filter=fe-links build && \
	cd apps/frontend/links && \
	cp -r .next/standalone /out/links && \
	cp -r .next/static /out/links/apps/frontend/links/.next/static && \
	if [ -d public ]; then cp -r public /out/links/apps/frontend/links/public; fi && \
	rm -rf /out/links/node_modules/@img

FROM docker.io/oven/bun:1.4.5-alpine
RUN apk add --no-cache nodejs
COPY --from=caddy /usr/bin/caddy /usr/local/bin/caddy
WORKDIR /app
COPY --from=builder /out .
ENV NODE_ENV=production
EXPOSE 8080
CMD ["bun", "run", "start.ts"]
