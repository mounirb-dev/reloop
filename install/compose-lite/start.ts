// Runs every service of the image and restarts the ones that stop.
import { mkdirSync } from "node:fs";

const state = "/data";
mkdirSync(state, { recursive: true });

const env = {
	...process.env,
	AUTH_INTERNAL_BASE_URL: "http://127.0.0.1:8000",
	ADMIN_SETUP_KEY_FILE: `${state}/admin-setup.key`,
	RELOOP_ENV_FILE: `${state}/instance.env`,
	SELF_HOSTED: "true",
	MAIL_INTERNAL_BASE_URL: "http://127.0.0.1:8015",
	// Links in emails come back to this same address.
	TRACKING_BASE_URL: process.env.TRACKING_BASE_URL || process.env.BASE_URL,
};

let stopping = false;
const running = new Set<Bun.Subprocess>();

const start = (
	cmd: string[],
	extra: Record<string, string> = {},
	cwd = "/app",
) =>
	Bun.spawn(cmd, {
		cwd,
		env: { ...env, ...extra },
		stdout: "inherit",
		stderr: "inherit",
	});

function keep(
	name: string,
	cmd: string[],
	extra?: Record<string, string>,
	cwd?: string,
) {
	if (stopping) return;
	const child = start(cmd, extra, cwd);
	running.add(child);
	void child.exited.then((code) => {
		running.delete(child);
		if (stopping) return;
		console.error(`${name} stopped (${code}), starting it again`);
		setTimeout(() => keep(name, cmd, extra, cwd), 3000);
	});
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
	process.on(signal, async () => {
		stopping = true;
		for (const child of running) child.kill();
		await Promise.all([...running].map((child) => child.exited));
		process.exit(0);
	});
}

// Not every host honours depends_on conditions, so wait for them here.
for (const name of ["PG_URL", "REDIS_URL", "NATS_URL"]) {
	const { hostname, port } = new URL(process.env[name] ?? "");
	for (;;) {
		try {
			const socket = await Bun.connect({
				hostname,
				port: Number(port),
				socket: { data() {} },
			});
			socket.end();
			break;
		} catch {
			console.log(`waiting for ${hostname}`);
			await Bun.sleep(2000);
		}
	}
}
for (let attempt = 1; ; attempt++) {
	if ((await start(["bun", "services/migrate.js"]).exited) === 0) break;
	if (attempt === 10) process.exit(1);
	await Bun.sleep(3000);
}

const services = {
	auth: "8000",
	domain: "8011",
	"api-key": "8012",
	mail: "8015",
	inbox: "8028",
	webhook: "8013",
	contacts: "8014",
	logs: "8016",
	workflow: "8017",
	template: "8019",
	email: "8022",
	campaigns: "8027",
};
// One process for all: they share their libraries, a quarter of the memory.
keep("services", ["bun", "--smol", "services.ts"], {
	SERVICES: JSON.stringify(services),
});
keep("app-updates", ["bun", "--smol", "services/app-updates.js"], {
	PORT: "8030",
});
keep(
	"dashboard",
	["node", "server.js"],
	{ PORT: "3000", HOSTNAME: "127.0.0.1" },
	"/app/web/apps/frontend/dashboard",
);
keep(
	"links",
	["node", "server.js"],
	{
		PORT: "3005",
		HOSTNAME: "127.0.0.1",
		INTERNAL_API_URL: "http://127.0.0.1:8014/api/contacts",
		INTERNAL_MAIL_API_URL: "http://127.0.0.1:8015/api/mail",
	},
	"/app/links/apps/frontend/links",
);
keep("proxy", ["caddy", "run", "--config", "/app/Caddyfile"]);
