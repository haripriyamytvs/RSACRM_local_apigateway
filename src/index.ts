//Requirement;
require("dotenv").config();

// Register crash handlers as early as possible (before other imports)
process.on("uncaughtException", (err: any) => {
  console.error("uncaughtException:", err?.message ?? String(err), err?.stack ?? "");
  setTimeout(() => process.exit(1), 1000);
});
process.on("unhandledRejection", (e: any) => {
  console.error("unhandledRejection:", e?.message ?? String(e), e?.stack ?? "");
});

import AppService from "./server";
const service = new AppService();

//Server and port connectivity;
if (
  require.main &&
  (process.env.NODE_ENV === "prod" ||
    process.env.NODE_ENV === "development" ||
    process.env.NODE_ENV === "qc")
) {
  service.start();
} else {
  console.error("Server not started.");
}

//Port and service define;
export const port = process.env.NODE_DOCKER_PORT;
export const app = service.app;
// export const io = service.io;
