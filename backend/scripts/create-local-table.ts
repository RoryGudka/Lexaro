/**
 * Creates the app table in DynamoDB Local, mirroring infra/lib/stack.ts.
 * Usage: DYNAMODB_ENDPOINT=http://localhost:8000 TABLE_NAME=uni-dictionary-local npx tsx scripts/create-local-table.ts
 */
import { CreateTableCommand, DynamoDBClient, ResourceInUseException } from "@aws-sdk/client-dynamodb";

const endpoint = process.env.DYNAMODB_ENDPOINT;
const TableName = process.env.TABLE_NAME;
if (!endpoint || !TableName) throw new Error("Set DYNAMODB_ENDPOINT and TABLE_NAME");

const client = new DynamoDBClient({ endpoint });
try {
  await client.send(
    new CreateTableCommand({
      TableName,
      BillingMode: "PAY_PER_REQUEST",
      AttributeDefinitions: [
        { AttributeName: "pk", AttributeType: "S" },
        { AttributeName: "sk", AttributeType: "S" },
      ],
      KeySchema: [
        { AttributeName: "pk", KeyType: "HASH" },
        { AttributeName: "sk", KeyType: "RANGE" },
      ],
    })
  );
  console.info(`Created ${TableName}`);
} catch (error) {
  if (!(error instanceof ResourceInUseException)) throw error;
  console.info(`${TableName} already exists`);
}
