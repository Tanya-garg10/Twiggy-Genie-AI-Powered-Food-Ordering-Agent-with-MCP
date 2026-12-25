import { connectDb, disconnectDb, ensureDemoUser, seedCatalog } from "../db";

async function main() {
  await connectDb();
  console.log(await seedCatalog());
  await ensureDemoUser();
  await disconnectDb();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
