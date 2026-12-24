// Runs the backend services in one process. Each reads its port while loading.
export {};

for (const event of ["uncaughtException", "unhandledRejection"] as const) {
	// One failed task must not take the other services down with it.
	process.on(event, (error) => console.error(event, error));
}

const services = JSON.parse(process.env.SERVICES ?? "{}") as Record<
	string,
	string
>;
for (const [name, port] of Object.entries(services)) {
	process.env.PORT = port;
	try {
		await import(`./services/apps/backend/${name}/src/index.js`);
	} catch (error) {
		console.error(`${name} did not start`, error);
		process.exit(1); // start.ts tries again
	}
}
