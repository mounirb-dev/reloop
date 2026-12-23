export const inboxConfig = {
	port: Number(process.env.PORT || "8028"),
	PG_URL:
		process.env.PG_URL || "postgresql://reloop:reloop123@localhost:5432/reloop",
	REDIS_URL: process.env.REDIS_URL || "redis://:reloop123@localhost:6379",
	BASE_URL: process.env.BASE_URL || "https://local.reloop.sh",
	NODE_ENV: process.env.NODE_ENV || "development",
	NODE_TLS_REJECT_UNAUTHORIZED: process.env.NODE_TLS_REJECT_UNAUTHORIZED || "0",
	NATS_URL: process.env.NATS_URL || "nats://localhost:4222",
	RELOOP_INTERNAL_SECRET:
		process.env.RELOOP_INTERNAL_SECRET || "reloop_internal_secret_default_123",
	/** Enables inbound mail from a Cloudflare Email Worker. Empty = disabled. */
	CLOUDFLARE_INBOUND_SECRET: process.env.CLOUDFLARE_INBOUND_SECRET || "",
	/** Scans mail from the Cloudflare Worker; the inbound MTA has its own. */
	RSPAMD_URL:
		process.env.RSPAMD_URL ||
		(process.env.NODE_ENV === "production"
			? "http://reloop-spam:11333/checkv2"
			: "http://localhost:11333/checkv2"),
	OTEL_EXPORTER_OTLP_ENDPOINT: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "",
	OTEL_EXPORTER_OTLP_HEADERS: process.env.OTEL_EXPORTER_OTLP_HEADERS || "",
	OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || "",
	OPENROUTER_MODEL: process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini",
};
