import { afterAll, describe, expect, test } from "bun:test";
import {
	ensureSesIdentity,
	sesSmtpPassword,
	signAwsRequest,
} from "../src/lib/amazon-ses";

const secretAccessKey = "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY";
const key = { accessKeyId: "AKIDEXAMPLE", secretAccessKey, region: "eu-west-1" };

describe("amazon ses", () => {
	// "get-vanilla" from the AWS Signature Version 4 test suite.
	test("signs like AWS", () => {
		const headers = signAwsRequest({
			method: "GET",
			url: new URL("https://example.amazonaws.com/"),
			body: "",
			key: { ...key, region: "us-east-1" },
			service: "service",
			date: new Date("2015-08-30T12:36:00Z"),
		});
		expect(headers.authorization).toEndWith(
			"Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
		);
	});

	// Expected value from AWS's Python algorithm.
	test("derives the SMTP password", () => {
		expect(sesSmtpPassword(secretAccessKey, "eu-west-1")).toBe(
			"BEW1uMsJNijX9ThCfEJCkeH4gPo9MWFsAUXj6NZO5jyz",
		);
	});

	const server = Bun.serve({
		port: 0,
		fetch(request) {
			if (request.method === "POST") {
				return Response.json(
					{ message: "exists" },
					{
						status: 400,
						headers: { "x-amzn-errortype": "AlreadyExistsException" },
					},
				);
			}
			return Response.json({
				DkimAttributes: { Status: "PENDING", Tokens: ["abc"] },
			});
		},
	});
	afterAll(() => server.stop(true));

	test("reads an identity that already exists", async () => {
		process.env.AWS_SES_API_BASE = `http://localhost:${server.port}`;
		expect(await ensureSesIdentity(key, "example.com")).toEqual({
			status: "PENDING",
			records: [
				{
					name: "abc._domainkey.example.com",
					value: "abc.dkim.amazonses.com",
				},
			],
		});
		delete process.env.AWS_SES_API_BASE;
	});
});
