import { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireRole } from "../middleware/auth.js";
import { AuthService } from "../services/auth.service.js";

const registerSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
  role: z.string().min(4).max(16),
  displayName: z.string().min(2).max(120),
  phoneNumber: z.string().min(10).max(16).optional(),
});

const loginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(1).max(128),
});

export async function registerAuthRoutes(app: FastifyInstance, authService: AuthService) {
  app.post("/v1/auth/register", async (request, reply) => {
    const parsed = registerSchema.parse(request.body);
    if (parsed.role.trim().toUpperCase() === "ADMIN") {
      return reply.code(403).send({
        error: "ADMIN accounts cannot self-register. Use seeded admin credentials.",
      });
    }
    const result = await authService.registerBuyerOrSeller(parsed);
    return reply.code(201).send(result);
  });

  app.post("/v1/auth/login", async (request, reply) => {
    const parsed = loginSchema.parse(request.body);
    const result = await authService.login(parsed);
    return reply.send(result);
  });

  app.get(
    "/v1/auth/me",
    { preHandler: [requireRole(["ADMIN", "BUYER", "SELLER", "SYSTEM"])] },
    async (request, reply) => {
      const actor = request.actor!;
      if (actor.subject === "aminia-ops-admin") {
        return reply.send({
          user: {
            id: actor.subject,
            email: actor.email ?? "ops-admin@aminia.africa",
            role: "ADMIN",
            displayName: "AMINIA Operations Admin",
          },
        });
      }

      const profile = await authService.getProfileById(actor.subject);
      if (!profile) {
        return reply.code(404).send({ error: "User profile not found" });
      }
      return reply.send({ user: profile });
    }
  );
}
