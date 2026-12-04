import cors from "@fastify/cors";
import Fastify from "fastify";
import { ZodError } from "zod";
import { env } from "./lib/env.js";
import { HttpError } from "./lib/errors.js";
import { transferEscrow } from "./lib/chain.js";
import { agentSigner } from "./agent/signer.js";
import { activityRoutes } from "./routes/activity.js";
import { adminRoutes } from "./routes/admin.js";
import { campaignRoutes } from "./routes/campaigns.js";
import { claimRoutes } from "./routes/claims.js";
import { companyRoutes } from "./routes/companies.js";
import { meRoutes } from "./routes/me.js";
import { invoiceRoutes } from "./routes/invoices.js";
import { paymentRoutes } from "./routes/payments.js";
import { supplierRoutes } from "./routes/suppliers.js";
import { businessRoutes } from "./routes/business.js";
import { dynexaRoutes } from "./routes/dynexa.js";
import { giftRoutes } from "./routes/gifts.js";
import { redeemRoutes } from "./routes/redeem.js";
import { transferRoutes } from "./routes/transfers.js";
import { worldRoutes } from "./routes/world.js";

// Receipt photos travel as base64 data URLs in the claim body — raise the
// default 1MB limit to fit a compressed photo.
const app = Fastify({ logger: true, bodyLimit: 10 * 1024 * 1024 });

// The plugin allows only GET/HEAD/POST unless told otherwise, and browsers drop
// the rest. Identity travels in a header, never in cookies.
await app.register(cors, { origin: true, methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"] });

// Bad input is the caller's mistake (400), not a server fault (500).
app.setErrorHandler((err, _req, reply) => {
  if (err instanceof ZodError) {
    const error = err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
    return reply.code(400).send({ error });
  }
  if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.message });
  return reply.send(err);
});

app.get("/health", async () => ({
  ok: true,
  agent: agentSigner.address,
  agentMode: env.agentSigner,
  factory: env.factoryAddress ?? null,
  escrow: transferEscrow,
  giftToken: env.giftTokenAddress ?? null,
}));

await app.register(meRoutes);
await app.register(companyRoutes);
await app.register(supplierRoutes);
await app.register(invoiceRoutes);
await app.register(paymentRoutes);
await app.register(campaignRoutes);
await app.register(claimRoutes);
await app.register(giftRoutes);
await app.register(redeemRoutes);
await app.register(worldRoutes);
await app.register(businessRoutes);
await app.register(transferRoutes);
await app.register(adminRoutes);
await app.register(activityRoutes);
await app.register(dynexaRoutes);

app
  .listen({ port: env.port, host: "0.0.0.0" })
  .then((addr) => app.log.info(`DYNEXA API on ${addr}`))
  .catch((e) => {
    app.log.error(e);
    process.exit(1);
  });
