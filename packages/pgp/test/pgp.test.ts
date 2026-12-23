import { beforeAll, describe, expect, test } from "bun:test";
import * as openpgp from "openpgp";
import {
	decryptContent,
	decryptWithPassword,
	encryptContent,
	encryptWithPassword,
	generateMailboxKey,
	inspectKeyPair,
	inspectPublicKey,
	isPgpMessage,
	previewText,
	unlockPrivateKey,
} from "../src";

const PASS = "correct horse battery";
type Key = Awaited<ReturnType<typeof generateMailboxKey>>;
let alice: Key;
let bob: Key;

beforeAll(async () => {
	alice = await generateMailboxKey({ email: "a@x.test", passphrase: PASS });
	bob = await generateMailboxKey({ email: "b@x.test", passphrase: PASS });
});

describe("pgp", () => {
	test("round trip, signed by the sender", async () => {
		const sender = await unlockPrivateKey(alice.encryptedPrivateKey, PASS);
		const armored = await encryptContent(
			{ text: "secret", html: "<p>secret ñ</p>" },
			[bob.publicKey, alice.publicKey],
			sender,
		);
		expect(isPgpMessage(armored)).toBe(true);
		expect(armored).not.toContain("secret");
		expect(previewText(armored)).toBe("Encrypted message");

		const reader = await unlockPrivateKey(bob.encryptedPrivateKey, PASS);
		const out = await decryptContent(armored, reader, [alice.publicKey]);
		expect(out).toEqual({
			text: "secret ñ",
			html: "<p>secret ñ</p>",
			signature: "verified",
		});
	});

	test("unsigned and unknown-signer messages are not reported as verified", async () => {
		const reader = await unlockPrivateKey(bob.encryptedPrivateKey, PASS);
		const unsigned = await encryptContent({ text: "hi" }, [bob.publicKey]);
		expect((await decryptContent(unsigned, reader)).signature).toBe("unsigned");

		const sender = await unlockPrivateKey(alice.encryptedPrivateKey, PASS);
		const signed = await encryptContent(
			{ text: "hi" },
			[bob.publicKey],
			sender,
		);
		expect((await decryptContent(signed, reader)).signature).toBe("unverified");
	});

	test("wrong passphrase and wrong key fail", async () => {
		expect(
			unlockPrivateKey(bob.encryptedPrivateKey, "nope nope nope"),
		).rejects.toThrow();
		const armored = await encryptContent({ text: "x" }, [bob.publicKey]);
		const other = await unlockPrivateKey(alice.encryptedPrivateKey, PASS);
		expect(decryptContent(armored, other)).rejects.toThrow();
	});

	test("password-protected message", async () => {
		const armored = await encryptWithPassword({ text: "for you" }, PASS);
		expect(await decryptWithPassword(armored, PASS)).toEqual({
			text: "for you",
		});
		expect(decryptWithPassword(armored, "wrong password!")).rejects.toThrow();
	});

	test("password message keeps a sender copy and is still one PGP block", async () => {
		const own = await unlockPrivateKey(alice.encryptedPrivateKey, PASS);
		const armored = await encryptWithPassword({ text: "both" }, PASS, {
			ownPublicKeys: [alice.publicKey],
			signingKey: own,
			comment: "Password-protected message",
		});
		expect(isPgpMessage(armored)).toBe(true);
		expect(armored).toContain("Comment: Password-protected message");
		expect((await decryptContent(armored, own, [alice.publicKey])).text).toBe(
			"both",
		);
		expect((await decryptWithPassword(armored, PASS)).text).toBe("both");
	});

	test("key pair validation", async () => {
		expect(
			await inspectKeyPair(alice.publicKey, alice.encryptedPrivateKey),
		).toEqual({ fingerprint: alice.fingerprint });
		expect(
			inspectKeyPair(alice.publicKey, bob.encryptedPrivateKey),
		).rejects.toThrow("do not match");
		const plain = await openpgp.generateKey({
			userIDs: [{ email: "c@x.test" }],
		});
		expect(inspectKeyPair(plain.publicKey, plain.privateKey)).rejects.toThrow(
			"not passphrase-protected",
		);
	});

	test("reads a PGP/MIME body from another client", async () => {
		const mime = [
			'Content-Type: multipart/mixed; boundary="b"',
			"",
			"--b",
			"Content-Type: text/plain; charset=utf-8",
			"",
			"hello from outside",
			"--b--",
			"",
		].join("\r\n");
		const armored = (await openpgp.encrypt({
			message: await openpgp.createMessage({ text: mime }),
			encryptionKeys: await openpgp.readKey({ armoredKey: bob.publicKey }),
		})) as string;
		const reader = await unlockPrivateKey(bob.encryptedPrivateKey, PASS);
		expect((await decryptContent(armored, reader)).text).toBe(
			"hello from outside",
		);
	});

	test("contact keys must be public and able to encrypt", async () => {
		expect((await inspectPublicKey(bob.publicKey)).fingerprint).toBe(
			bob.fingerprint,
		);
		expect(inspectPublicKey(bob.encryptedPrivateKey)).rejects.toThrow(
			"private key",
		);
		expect(inspectPublicKey("not a key")).rejects.toThrow();
	});

	test("short passphrase is refused", () => {
		expect(
			generateMailboxKey({ email: "a@x.test", passphrase: "short" }),
		).rejects.toThrow();
	});

	test("a message with text around it is not treated as encrypted", async () => {
		const armored = await encryptContent({ text: "x" }, [bob.publicKey]);
		expect(isPgpMessage(`hello\n${armored}`)).toBe(false);
		expect(isPgpMessage(`${armored}\nplain reply`)).toBe(false);
	});
});
