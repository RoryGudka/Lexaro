import {
  AppStoreServerAPIClient,
  Environment,
  SignedDataVerifier,
  VerificationException,
  VerificationStatus,
} from "@apple/app-store-server-library";
import type { AppleEnvironment, AppleGateway, SubscriptionStatusItem } from "./entitlement";

import { config } from "./config";
import { getSecrets } from "./secrets";

/**
 * Apple Root CA - G3 (DER, base64), from https://www.apple.com/certificateauthority/
 * SHA-256 fingerprint 63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179. Valid until 2039.
 */
export const APPLE_ROOT_CA_G3 =
  "MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBSb290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtfTjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySrMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gAMGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM6BgD56KyKA==";

const ROOTS = [Buffer.from(APPLE_ROOT_CA_G3, "base64")];

const ENVIRONMENTS: Record<AppleEnvironment, Environment> = {
  Production: Environment.PRODUCTION,
  Sandbox: Environment.SANDBOX,
};

/** Reads the (unverified) environment claim so the matching verifier can check the signature. */
const peekEnvironment = (jws: string): string | undefined => {
  try {
    const payload = JSON.parse(Buffer.from(jws.split(".")[1] ?? "", "base64url").toString("utf8"));
    return payload.environment ?? payload.data?.environment;
  } catch {
    return undefined;
  }
};

/** Marks transient failures (e.g. the OCSP check couldn't reach Apple) so callers can retry. */
const markRetryable = (error: unknown): never => {
  if (error instanceof VerificationException && error.status === VerificationStatus.RETRYABLE_VERIFICATION_FAILURE) {
    Object.assign(error, { retryable: true });
  }
  throw error;
};

const createGateway = (privateKey: string): AppleGateway => {
  const { bundleId, appAppleId, environment: serverEnvironment, issuerId, keyId } = config.apple;
  // A production server also serves TestFlight and App Review, which use the sandbox.
  const allowed: AppleEnvironment[] =
    serverEnvironment === "Production" ? ["Production", "Sandbox"] : ["Sandbox"];

  const verifiers = new Map<AppleEnvironment, SignedDataVerifier>();
  const clients = new Map<AppleEnvironment, AppStoreServerAPIClient>();

  const verifierFor = (environment: AppleEnvironment) => {
    let verifier = verifiers.get(environment);
    if (!verifier) {
      verifier = new SignedDataVerifier(
        ROOTS,
        true,
        ENVIRONMENTS[environment],
        bundleId,
        environment === "Production" ? appAppleId : undefined
      );
      verifiers.set(environment, verifier);
    }
    return verifier;
  };

  const clientFor = (environment: AppleEnvironment) => {
    let client = clients.get(environment);
    if (!client) {
      client = new AppStoreServerAPIClient(privateKey, keyId, issuerId, bundleId, ENVIRONMENTS[environment]);
      clients.set(environment, client);
    }
    return client;
  };

  const environmentOf = (jws: string): AppleEnvironment => {
    const claimed = peekEnvironment(jws);
    const environment = allowed.find((env) => env === claimed);
    if (!environment) throw new Error(`Unsupported App Store environment: ${claimed ?? "unknown"}`);
    return environment;
  };

  return {
    async verifyTransaction(signedTransaction) {
      return verifierFor(environmentOf(signedTransaction))
        .verifyAndDecodeTransaction(signedTransaction)
        .catch(markRetryable);
    },

    async verifyNotification(signedPayload) {
      const verifier = verifierFor(environmentOf(signedPayload));
      const payload = await verifier.verifyAndDecodeNotification(signedPayload).catch(markRetryable);
      const data = payload.data;
      return {
        notificationType: payload.notificationType,
        subtype: payload.subtype,
        environment: data?.environment,
        status: data?.status,
        transaction: data?.signedTransactionInfo
          ? await verifier.verifyAndDecodeTransaction(data.signedTransactionInfo)
          : undefined,
        renewal: data?.signedRenewalInfo
          ? await verifier.verifyAndDecodeRenewalInfo(data.signedRenewalInfo)
          : undefined,
      };
    },

    async getStatuses(originalTransactionId, environment) {
      if (!allowed.includes(environment)) throw new Error(`Unsupported App Store environment: ${environment}`);
      const verifier = verifierFor(environment);
      const response = await clientFor(environment).getAllSubscriptionStatuses(originalTransactionId);
      const items: SubscriptionStatusItem[] = [];
      for (const group of response.data ?? []) {
        for (const last of group.lastTransactions ?? []) {
          if (!last.signedTransactionInfo) continue;
          items.push({
            status: last.status,
            transaction: await verifier.verifyAndDecodeTransaction(last.signedTransactionInfo),
            renewal: last.signedRenewalInfo
              ? await verifier.verifyAndDecodeRenewalInfo(last.signedRenewalInfo)
              : undefined,
          });
        }
      }
      return items;
    },
  };
};

let gateway: { key: string; instance: AppleGateway } | undefined;

/**
 * The App Store gateway, or null when in-app purchases aren't configured
 * (missing issuer/key id, private key, or the App Apple ID on a production server).
 */
export const getAppleGateway = async (): Promise<AppleGateway | null> => {
  const { issuerId, keyId, bundleId, appAppleId, environment } = config.apple;
  const { APPLE_APP_STORE_PRIVATE_KEY: privateKey } = await getSecrets();
  if (!issuerId || !keyId || !bundleId || !privateKey || (environment === "Production" && !appAppleId)) {
    return null;
  }
  if (gateway?.key !== privateKey) gateway = { key: privateKey, instance: createGateway(privateKey) };
  return gateway.instance;
};
