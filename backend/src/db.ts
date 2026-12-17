import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { config } from "./config";

/**
 * The tiny key-value surface the app needs: counters (spend, rate limits) and
 * documents (profiles, entitlements). DynamoDB in AWS; an in-memory map for local development
 * when TABLE_NAME is unset.
 */
export interface Store {
  getNumber(pk: string, sk: string): Promise<number>;
  /**
   * Adds `amount` to a counter. With `max`, the write only succeeds when the
   * current value is <= max, and returns false otherwise.
   */
  add(pk: string, sk: string, amount: number, opts: { ttlSeconds: number; max?: number }): Promise<boolean>;
  getDoc<T>(pk: string, sk: string): Promise<T | null>;
  putDoc(pk: string, sk: string, doc: unknown): Promise<void>;
  deleteDoc(pk: string, sk: string): Promise<void>;
}

const ttlIn = (seconds: number) => Math.floor(Date.now() / 1000) + Math.ceil(seconds);

const dynamoStore = (): Store => {
  const db = DynamoDBDocumentClient.from(
    // DYNAMODB_ENDPOINT points at DynamoDB Local if you prefer it to the in-memory store.
    new DynamoDBClient({ endpoint: process.env.DYNAMODB_ENDPOINT || undefined }),
    { marshallOptions: { removeUndefinedValues: true } }
  );
  const TableName = config.tableName;

  return {
    async getNumber(pk, sk) {
      const { Item } = await db.send(new GetCommand({ TableName, Key: { pk, sk } }));
      return Number(Item?.value ?? 0);
    },
    async add(pk, sk, amount, { ttlSeconds, max }) {
      try {
        await db.send(
          new UpdateCommand({
            TableName,
            Key: { pk, sk },
            UpdateExpression: "ADD #v :amount SET expiresAt = if_not_exists(expiresAt, :ttl)",
            ...(max === undefined ? {} : { ConditionExpression: "attribute_not_exists(#v) OR #v <= :max" }),
            ExpressionAttributeNames: { "#v": "value" },
            ExpressionAttributeValues: {
              ":amount": amount,
              ":ttl": ttlIn(ttlSeconds),
              ...(max === undefined ? {} : { ":max": max }),
            },
          })
        );
        return true;
      } catch (error) {
        if (error instanceof Error && error.name === "ConditionalCheckFailedException") return false;
        throw error;
      }
    },
    async getDoc<T>(pk: string, sk: string) {
      const { Item } = await db.send(new GetCommand({ TableName, Key: { pk, sk } }));
      return (Item?.doc as T | undefined) ?? null;
    },
    async putDoc(pk, sk, doc) {
      await db.send(
        new PutCommand({ TableName, Item: { pk, sk, doc, updatedAt: new Date().toISOString() } })
      );
    },
    async deleteDoc(pk, sk) {
      await db.send(new DeleteCommand({ TableName, Key: { pk, sk } }));
    },
  };
};

const memoryStore = (): Store => {
  const items = new Map<string, { value?: number; doc?: unknown; expiresAt: number }>();
  const key = (pk: string, sk: string) => `${pk}\u0000${sk}`;
  const live = (pk: string, sk: string) => {
    const item = items.get(key(pk, sk));
    if (item && item.expiresAt < Date.now()) {
      items.delete(key(pk, sk));
      return undefined;
    }
    return item;
  };

  return {
    async getNumber(pk, sk) {
      return live(pk, sk)?.value ?? 0;
    },
    async add(pk, sk, amount, { ttlSeconds, max }) {
      const item = live(pk, sk) ?? { expiresAt: Date.now() + ttlSeconds * 1000 };
      const current = item.value ?? 0;
      if (max !== undefined && current > max) return false;
      item.value = current + amount;
      items.set(key(pk, sk), item);
      return true;
    },
    async getDoc<T>(pk: string, sk: string) {
      return (live(pk, sk)?.doc as T | undefined) ?? null;
    },
    async putDoc(pk, sk, doc) {
      items.set(key(pk, sk), { doc, expiresAt: Number.POSITIVE_INFINITY });
    },
    async deleteDoc(pk, sk) {
      items.delete(key(pk, sk));
    },
  };
};

export const store: Store = config.tableName ? dynamoStore() : memoryStore();

if (!config.tableName) {
  console.warn("TABLE_NAME is not set: using an in-memory store (limits and profiles reset on restart).");
}
