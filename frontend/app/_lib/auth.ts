import { Amplify } from "aws-amplify";
import type { MessageKey } from "@/_i18n/translate";

const userPoolId = process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID ?? "";
const userPoolClientId = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? "";
/** Cognito hosted domain, e.g. uni-dictionary-production.auth.us-east-1.amazoncognito.com. Enables Google. */
const domain = (process.env.NEXT_PUBLIC_COGNITO_DOMAIN ?? "").replace(/^https?:\/\//, "").replace(/\/+$/, "");

export const authEnabled = !!(userPoolId && userPoolClientId);
export const googleEnabled = authEnabled && !!domain;

let configured = false;

/** Configures Amplify Auth once, in the browser. Safe to call repeatedly. */
export function configureAuth() {
  if (configured || !authEnabled || typeof window === "undefined") return;
  configured = true;
  const origin = window.location.origin;
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId,
        userPoolClientId,
        loginWith: {
          email: true,
          ...(googleEnabled
            ? {
                oauth: {
                  domain,
                  scopes: ["openid", "email", "profile", "aws.cognito.signin.user.admin"],
                  redirectSignIn: [`${origin}/sign-in`],
                  redirectSignOut: [`${origin}/`],
                  responseType: "code" as const,
                  providers: ["Google" as const],
                },
              }
            : {}),
        },
      },
    },
  });
}

/** An error whose message is already localized copy for the auth screens. */
export class AuthMessage extends Error {
  name = "AuthMessage";
}

type Translate = (key: MessageKey) => string;

/** Turns Cognito / Amplify errors into short, localized messages for the auth screens. */
export function authErrorMessage(error: unknown, t: Translate): string {
  if (error instanceof AuthMessage) return error.message;
  const name = (error as { name?: string })?.name ?? "";
  const message = (error as { message?: string })?.message ?? "";
  switch (name) {
    case "NotAuthorizedException":
      return /disabled/i.test(message) ? t("auth.error.disabled") : t("auth.error.incorrect");
    case "UserNotFoundException":
      return t("auth.error.incorrect");
    case "UsernameExistsException":
      return t("auth.error.exists");
    case "CodeMismatchException":
      return t("auth.error.codeMismatch");
    case "ExpiredCodeException":
      return t("auth.error.codeExpired");
    case "InvalidPasswordException":
      return t("auth.error.passwordShort");
    case "InvalidParameterException":
      return /email/i.test(message) ? t("auth.error.invalidEmail") : t("auth.error.checkDetails");
    case "LimitExceededException":
    case "TooManyRequestsException":
    case "TooManyFailedAttemptsException":
      return t("auth.error.tooMany");
    case "CodeDeliveryFailureException":
      return t("auth.error.delivery");
    case "UserAlreadyAuthenticatedException":
      return t("auth.error.alreadySignedIn");
    case "NetworkError":
      return t("auth.error.network");
    default:
      if (message) console.warn("Auth error", name, message);
      return t("auth.error.generic");
  }
}
