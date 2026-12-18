import { createApp } from "./app.ts";
const port = Number(process.env.PORT || 3333);
createApp("data", process.env.DEMO !== "0").listen(port, "127.0.0.1", () =>
  console.log("Onda • http://127.0.0.1:" + port),
);
