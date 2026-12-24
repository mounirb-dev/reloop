// Hands out the Android app and takes new versions from its GitHub build.
import { mkdirSync, renameSync } from "node:fs";
import { createRemoteJWKSet, type JWTVerifyGetKey, jwtVerify } from "jose";

const ISSUER = "https://token.actions.githubusercontent.com";

export function appUpdates(options: {
	dir: string;
	audience: string;
	repository: string;
	keys?: JWTVerifyGetKey;
}) {
	const { dir, audience, repository } = options;
	const keys =
		options.keys ?? createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks`));
	mkdirSync(dir, { recursive: true });
	const manifest = `${dir}/latest.json`;
	const current = async () => {
		const file = Bun.file(manifest);
		return (await file.exists())
			? ((await file.json()) as { versionCode: number; file: string })
			: null;
	};
	const reply = (status: number, message: string) =>
		Response.json({ message }, { status });

	/** Only the app's own build, from its main branch, may publish. */
	async function mayPublish(request: Request): Promise<boolean> {
		const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/);
		if (!token) return false;
		try {
			const { payload } = await jwtVerify(token[1], keys, {
				issuer: ISSUER,
				audience,
				algorithms: ["RS256"],
			});
			return (
				payload.repository === repository &&
				payload.ref === "refs/heads/main" &&
				payload.event_name !== "pull_request"
			);
		} catch {
			return false;
		}
	}

	async function publish(request: Request): Promise<Response> {
		if (!(await mayPublish(request))) return reply(403, "Not allowed");
		const versionCode = Number(request.headers.get("x-version-code"));
		const versionName = request.headers.get("x-version-name") ?? "";
		if (
			!Number.isSafeInteger(versionCode) ||
			versionCode < 1 ||
			!/^[\w.-]{1,40}$/.test(versionName)
		) {
			return reply(400, "Send x-version-code and x-version-name");
		}
		const apk = Buffer.from(await request.arrayBuffer());
		if (apk.subarray(0, 4).toString("latin1") !== "PK\u0003\u0004") {
			return reply(400, "The body is not an APK");
		}
		const previous = await current();
		if (previous && previous.versionCode >= versionCode) {
			return reply(409, "This version is not newer than the published one");
		}
		const file = `reloop-${versionCode}.apk`;
		await Bun.write(`${dir}/${file}`, apk);
		await Bun.write(
			`${manifest}.new`,
			JSON.stringify({
				versionCode,
				versionName,
				size: apk.length,
				sha256: new Bun.CryptoHasher("sha256").update(apk).digest("hex"),
				file,
			}),
		);
		renameSync(`${manifest}.new`, manifest);
		// Keeps the previous one for phones that are downloading it right now.
		for (const name of new Bun.Glob("reloop-*.apk").scanSync(dir)) {
			if (name !== file && name !== previous?.file) {
				await Bun.file(`${dir}/${name}`).delete();
			}
		}
		return reply(201, `Published ${versionName}`);
	}

	return async (request: Request): Promise<Response> => {
		const { pathname } = new URL(request.url);
		if (request.method === "POST" && pathname === "/app/publish") {
			return publish(request);
		}
		if (request.method !== "GET" && request.method !== "HEAD") {
			return reply(405, "Not supported");
		}
		const latest = await current();
		if (!latest) return reply(404, "No version of the app has been published");
		if (pathname === "/app/latest.json") {
			return Response.json(latest, {
				headers: { "cache-control": "no-store" },
			});
		}
		const name =
			pathname === "/app/reloop.apk" ? latest.file : pathname.slice(5);
		const file = Bun.file(`${dir}/${name}`);
		if (!/^reloop-\d+\.apk$/.test(name) || !(await file.exists())) {
			return reply(404, "Not found");
		}
		return new Response(file, {
			headers: {
				"content-type": "application/vnd.android.package-archive",
				"content-disposition": 'attachment; filename="reloop.apk"',
				"cache-control": "no-store",
			},
		});
	};
}

if (import.meta.main) {
	Bun.serve({
		hostname: "127.0.0.1",
		port: Number(process.env.PORT),
		maxRequestBodySize: 150 * 1024 * 1024,
		idleTimeout: 120,
		fetch: appUpdates({
			dir: "/data/app",
			audience: process.env.BASE_URL ?? "",
			repository: process.env.APP_REPOSITORY || "mounirb-dev/reloop-android",
		}),
	});
}
