import "dotenv/config";

import { createServer } from "node:http";

import app from "./app.js";
import { connectDB } from "./config/database.js";
import { validateEnvironment } from "./config/environment.js";
import {
  markActiveExecutionsUncertain,
  startScheduler,
  stopScheduler,
  waitForActiveExecutions,
} from "./services/scheduler.service.js";
import { SCHEDULER_SHUTDOWN_GRACE_MS } from "./config/scheduler.config.js";

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  validateEnvironment();
  await connectDB();

  httpServer = createServer(app);

  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(PORT, () => {
      httpServer.removeListener("error", reject);
      console.log(`Server running on port ${PORT}`);
      resolve();
    });
  });

  startScheduler();
}

startServer().catch((error) => {
  console.error(`Failed to start server: ${error.message}`);
  process.exit(1);
});

let shuttingDown = false;
let httpServer = null;
async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`Received ${signal}; stopping scheduler`);
  stopScheduler();
  if (httpServer) {
    await Promise.race([
      new Promise((resolve) => httpServer.close(resolve)),
      new Promise((resolve) =>
        setTimeout(resolve, SCHEDULER_SHUTDOWN_GRACE_MS),
      ),
    ]);
    if (typeof httpServer.closeAllConnections === "function") {
      httpServer.closeAllConnections();
    }
  }
  await waitForActiveExecutions(SCHEDULER_SHUTDOWN_GRACE_MS);
  await markActiveExecutionsUncertain();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
