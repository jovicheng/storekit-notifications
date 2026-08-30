import { readFile } from "node:fs/promises";
import { AppStoreServerAPIClient, Environment } from "@apple/app-store-server-library";

const mode = process.argv[2];
const environment = mode === "production" ? Environment.PRODUCTION : Environment.SANDBOX;
const keyPath = required("APPLE_IAP_KEY_PATH");
const keyID = required("APPLE_IAP_KEY_ID");
const issuerID = required("APPLE_IAP_ISSUER_ID");
const bundleID = required("APPLE_BUNDLE_ID");
const privateKey = await readFile(keyPath, "utf8");

const client = new AppStoreServerAPIClient(
  privateKey,
  keyID,
  issuerID,
  bundleID,
  environment
);

const response = await client.requestTestNotification();
console.log(JSON.stringify({ environment, bundleID, ...response }, null, 2));

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}
