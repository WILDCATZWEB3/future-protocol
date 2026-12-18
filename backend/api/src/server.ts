import { buildApp } from "./app.js";
import { env } from "./lib/config.js";

const app = await buildApp();
await app.listen({ host: env.host, port: env.port });
app.log.info(`FUTURE Protocol API listening on http://${env.host}:${env.port}`);
