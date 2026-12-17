import { App } from "aws-cdk-lib";
import { type StageConfig, UniDictionaryStack } from "../lib/stack";
import { stageConfigFromEnv } from "../lib/env-config";

const app = new App();

const stage: string = app.node.tryGetContext("stage") ?? "staging";
const stages: Record<string, StageConfig> = app.node.tryGetContext("stages") ?? {};
if (!stages[stage] && !process.env.ALLOWED_ORIGINS) {
  throw new Error(`No configuration for stage "${stage}" in cdk.json "stages" (or set ALLOWED_ORIGINS)`);
}
// cdk.json values, overridden by deploy-time environment variables (see lib/env-config.ts).
const config = stageConfigFromEnv(stages[stage]);

new UniDictionaryStack(app, `UniDictionary-${stage}`, {
  stage,
  config,
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? "us-east-1",
  },
  tags: { project: "uni-dictionary", stage },
});
