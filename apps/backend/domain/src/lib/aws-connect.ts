/** The one-click AWS link: a CloudFormation "quick create" URL. */

export function awsQuickCreateUrl(args: {
	templateUrl: string;
	region: string;
	callbackUrl: string;
	token: string;
}): string {
	const query = new URLSearchParams({
		templateURL: args.templateUrl,
		stackName: "reloop-ses",
		param_CallbackUrl: args.callbackUrl,
		param_Token: args.token,
	});
	return `https://${args.region}.console.aws.amazon.com/cloudformation/home?region=${args.region}#/stacks/create/review?${query}`;
}
