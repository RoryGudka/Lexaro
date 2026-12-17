import { AppError } from "./errors";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import type { HttpRequest } from "./http";
import { config } from "./config";

export interface AuthUser {
  userId: string;
}

/** Verifies Cognito access tokens issued to the web client. JWKS are fetched once and cached. */
const verifier =
  config.cognito.userPoolId && config.cognito.clientId
    ? CognitoJwtVerifier.create({
        userPoolId: config.cognito.userPoolId,
        clientId: config.cognito.clientId,
        tokenUse: "access",
      })
    : null;

/**
 * Returns the signed-in user, or null when no bearer token was sent.
 * A token that is present but invalid is an error so the client knows to refresh it.
 */
export const authenticate = async (req: HttpRequest): Promise<AuthUser | null> => {
  const header = req.headers.authorization;
  if (!header) return null;

  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) {
    throw new AppError("UNAUTHORIZED", "Malformed authorization header");
  }

  if (!verifier) {
    console.error("Cognito is not configured; rejecting authenticated request");
    throw new AppError("UNAUTHORIZED", "Sign-in is not available right now");
  }

  try {
    const payload = await verifier.verify(token);
    return { userId: payload.sub };
  } catch {
    throw new AppError("UNAUTHORIZED", "Your session has expired. Please sign in again.");
  }
};

export const requireUser = async (req: HttpRequest): Promise<AuthUser> => {
  const user = await authenticate(req);
  if (!user) throw new AppError("UNAUTHORIZED", "Please sign in to continue");
  return user;
};
