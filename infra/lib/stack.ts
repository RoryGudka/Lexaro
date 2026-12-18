import * as budgets from "aws-cdk-lib/aws-budgets";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as nodejs from "aws-cdk-lib/aws-lambda-nodejs";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";

import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";

import type { Construct } from "constructs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export interface StageConfig {
  /** Browser origins allowed by CORS, and as sign-in redirect targets. */
  allowedOrigins: string[];
  /**
   * Google OAuth client id. Enables "Continue with Google" once GOOGLE_CLIENT_SECRET is set in the
   * app secret. Leave unset for email + password only.
   */
  googleClientId?: string;
  /** Prefix for the Cognito hosted domain used by Google sign-in (must be globally unique). */
  authDomainPrefix?: string;
  /** Email for AWS Budgets alerts; leave empty to skip creating a budget. */
  budgetAlertEmail?: string;
  monthlyBudgetUsd?: number;
  /** Caps concurrent executions to bound abuse. 0 leaves it unreserved (new accounts often can't reserve). */
  reservedConcurrency?: number;
  /** App Store bundle id for in-app purchases. Defaults to "com.lexaro.app". */
  appleBundleId?: string;
  /** Numeric App Apple ID from App Store Connect (App Information). Required for Production. */
  appleAppAppleId?: string;
  /**
   * "Production" or "Sandbox". Defaults to Production on the prod stage, Sandbox otherwise.
   * A Production server also accepts Sandbox purchases (TestFlight, App Review).
   * The In-App Purchase private key goes in the app secret (APPLE_APP_STORE_PRIVATE_KEY).
   */
  appleEnvironment?: "Production" | "Sandbox";
  /** App Store Connect > Users and Access > Integrations > In-App Purchase: Issuer ID and Key ID. */
  appleIssuerId?: string;
  appleKeyId?: string;
  /** Extra Lambda environment variables, e.g. CLAUDE_MODEL or LIMIT_WEEKLY_GLOBAL_USD. */
  lambdaEnv?: Record<string, string>;
}

interface Props extends StackProps {
  stage: string;
  config: StageConfig;
}

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../backend");

const SECRET_TEMPLATE = {
  ANTHROPIC_API_KEY: "",
  GOOGLE_CLIENT_SECRET: "",
  // APPLE_APP_STORE_PRIVATE_KEY is added with put-secret-value (see README). It is deliberately not
  // in this template: changing the template can make CloudFormation regenerate the whole secret.
};

export class LexaroStack extends Stack {
  constructor(scope: Construct, id: string, { stage, config, ...props }: Props) {
    super(scope, id, props);

    const isProd = stage === "production";
    const retain = isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY;

    // Single table: profiles, spend counters and rate limits.
    const table = new dynamodb.TableV2(this, "Table", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billing: dynamodb.Billing.onDemand(),
      timeToLiveAttribute: "expiresAt",
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: isProd },
      deletionProtection: isProd,
      removalPolicy: retain,
    });


    // Created with empty values; fill them in with `aws secretsmanager put-secret-value` (see README).
    const secret = new secretsmanager.Secret(this, "AppSecret", {
      secretName: `lexaro/${stage}/app`,
      description: "Anthropic API key, Google OAuth client secret and App Store In-App Purchase key",
      generateSecretString: {
        secretStringTemplate: JSON.stringify(SECRET_TEMPLATE),
        generateStringKey: "_unused",
        passwordLength: 8,
      },
      removalPolicy: retain,
    });

    // Accounts: email + password with emailed verification codes, plus optional Google sign-in.
    const userPool = new cognito.UserPool(this, "Users", {
      userPoolName: `lexaro-${stage}`,
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      // Length matters far more than character classes; avoid frustrating composition rules.
      passwordPolicy: {
        minLength: 8,
        requireLowercase: false,
        requireUppercase: false,
        requireDigits: false,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      userVerification: {
        emailSubject: "Your Lexaro code",
        emailBody: "Your Lexaro verification code is {####}",
        emailStyle: cognito.VerificationEmailStyle.CODE,
      },
      deletionProtection: isProd,
      removalPolicy: retain,
    });

    const identityProviders = [cognito.UserPoolClientIdentityProvider.COGNITO];
    let google: cognito.UserPoolIdentityProviderGoogle | undefined;
    let authDomain: cognito.UserPoolDomain | undefined;
    if (config.googleClientId) {
      google = new cognito.UserPoolIdentityProviderGoogle(this, "Google", {
        userPool,
        clientId: config.googleClientId,
        clientSecretValue: secret.secretValueFromJson("GOOGLE_CLIENT_SECRET"),
        scopes: ["openid", "email", "profile"],
        attributeMapping: {
          email: cognito.ProviderAttribute.GOOGLE_EMAIL,
          emailVerified: cognito.ProviderAttribute.GOOGLE_EMAIL_VERIFIED,
        },
      });
      identityProviders.push(cognito.UserPoolClientIdentityProvider.GOOGLE);
      authDomain = userPool.addDomain("Domain", {
        cognitoDomain: { domainPrefix: config.authDomainPrefix ?? `lexaro-${stage}` },
      });
    }

    const userPoolClient = userPool.addClient("Web", {
      generateSecret: false,
      // SRP for the web (Amplify); USER_PASSWORD_AUTH for iOS, which calls the Cognito API directly over TLS.
      authFlows: { userSrp: true, userPassword: true },
      preventUserExistenceErrors: true,
      supportedIdentityProviders: identityProviders,
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(60),
      ...(google
        ? {
            oAuth: {
              flows: { authorizationCodeGrant: true },
              scopes: [
                cognito.OAuthScope.OPENID,
                cognito.OAuthScope.EMAIL,
                cognito.OAuthScope.PROFILE,
                cognito.OAuthScope.COGNITO_ADMIN,
              ],
              callbackUrls: config.allowedOrigins.map((origin) => `${origin}/sign-in`),
              logoutUrls: config.allowedOrigins.map((origin) => `${origin}/`),
            },
          }
        : { disableOAuth: true }),
    });
    if (google) userPoolClient.node.addDependency(google);

    const logGroup = new logs.LogGroup(this, "ApiLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const api = new nodejs.NodejsFunction(this, "Api", {
      entry: path.join(backendDir, "src/handler.ts"),
      handler: "handler",
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, "package-lock.json"),
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.minutes(2),
      logGroup,
      reservedConcurrentExecutions: config.reservedConcurrency || undefined,
      bundling: {
        minify: true,
        sourceMap: true,
        target: "node24",
        // Bundle the AWS SDK too so the deployed code matches the lockfile.
        externalModules: [],
      },
      environment: {
        NODE_OPTIONS: "--enable-source-maps",
        STAGE: stage,
        TABLE_NAME: table.tableName,
        SECRET_ARN: secret.secretArn,
        COGNITO_USER_POOL_ID: userPool.userPoolId,
        COGNITO_CLIENT_ID: userPoolClient.userPoolClientId,
        ALLOWED_ORIGINS: config.allowedOrigins.join(","),
        // Stripe Checkout and the billing portal return to the web app (first allowed origin).
        SITE_URL: config.allowedOrigins[0]!,
        APPLE_BUNDLE_ID: config.appleBundleId ?? "com.lexaro.app",
        APPLE_APP_STORE_ENVIRONMENT: config.appleEnvironment ?? (isProd ? "Production" : "Sandbox"),
        ...(config.appleAppAppleId ? { APPLE_APP_APPLE_ID: config.appleAppAppleId } : {}),
        ...(config.appleIssuerId ? { APPLE_APP_STORE_ISSUER_ID: config.appleIssuerId } : {}),
        ...(config.appleKeyId ? { APPLE_APP_STORE_KEY_ID: config.appleKeyId } : {}),
        ...config.lambdaEnv,
      },
    });

    table.grantReadWriteData(api);
    secret.grantRead(api);

    // Auth is handled in the function (Cognito access tokens); the URL itself is public.
    // CORS only affects browsers; the App Store webhook is a server-to-server POST.
    const url = api.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      invokeMode: lambda.InvokeMode.RESPONSE_STREAM,
      cors: {
        allowedOrigins: config.allowedOrigins,
        allowedMethods: [
          lambda.HttpMethod.GET,
          lambda.HttpMethod.POST,
          lambda.HttpMethod.PUT,
          lambda.HttpMethod.DELETE,
        ],
        allowedHeaders: ["authorization", "content-type"],
        maxAge: Duration.minutes(10),
      },
    });

    if (config.budgetAlertEmail) {
      new budgets.CfnBudget(this, "MonthlyBudget", {
        budget: {
          budgetName: `lexaro-${stage}-monthly`,
          budgetType: "COST",
          timeUnit: "MONTHLY",
          budgetLimit: { amount: config.monthlyBudgetUsd ?? 25, unit: "USD" },
        },
        notificationsWithSubscribers: [
          { threshold: 80, notificationType: "ACTUAL" },
          { threshold: 100, notificationType: "FORECASTED" },
        ].map(({ threshold, notificationType }) => ({
          notification: {
            comparisonOperator: "GREATER_THAN",
            notificationType,
            threshold,
            thresholdType: "PERCENTAGE",
          },
          subscribers: [{ subscriptionType: "EMAIL", address: config.budgetAlertEmail! }],
        })),
      });
    }

    new CfnOutput(this, "ApiUrl", {
      value: url.url,
      description: "Set NEXT_PUBLIC_API_URL to this (without the trailing slash)",
    });
    new CfnOutput(this, "AppleNotificationUrl", {
      value: `${url.url}v1/webhooks/apple`,
      description:
        "Paste into App Store Connect > App Information > App Store Server Notifications (Version 2), for both Production and Sandbox",
    });
    new CfnOutput(this, "StripeWebhookUrl", {
      value: `${url.url}v1/webhooks/stripe`,
      description:
        "Stripe Dashboard > Developers > Webhooks: add this endpoint (test mode on staging), then put its signing secret in STRIPE_WEBHOOK_SECRET",
    });
    new CfnOutput(this, "UserPoolId", {
      value: userPool.userPoolId,
      description: "Set NEXT_PUBLIC_COGNITO_USER_POOL_ID (frontend) and COGNITO_USER_POOL_ID (local API) to this",
    });
    new CfnOutput(this, "UserPoolClientId", {
      value: userPoolClient.userPoolClientId,
      description: "Set NEXT_PUBLIC_COGNITO_CLIENT_ID (frontend) and COGNITO_CLIENT_ID (local API) to this",
    });
    if (authDomain) {
      new CfnOutput(this, "AuthDomain", {
        value: `${authDomain.domainName}.auth.${this.region}.amazoncognito.com`,
        description: "Set NEXT_PUBLIC_COGNITO_DOMAIN to this to enable Google sign-in",
      });
    }
    new CfnOutput(this, "TableName", { value: table.tableName });
    new CfnOutput(this, "SecretName", { value: secret.secretName });
  }
}
