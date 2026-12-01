import "dotenv/config";

import { createServer } from "node:http";

import app from "./app.js";
import { connectDB } from "./config/database.js";
import { validateEnvironment } from "./config/environment.js";

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  validateEnvironment();
  await connectDB();

  const httpServer = createServer(app);

  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(PORT, () => {
      httpServer.removeListener("error", reject);
      console.log(`Server running on port ${PORT}`);
      resolve();
    });
  });
}

startServer().catch((error) => {
  console.error(`Failed to start server: ${error.message}`);
  process.exit(1);
});
