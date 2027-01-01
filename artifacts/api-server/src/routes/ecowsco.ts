// @ts-nocheck -- the original endpoint handlers use the lightweight Express-compatible shim.
import { Router, type IRouter } from "express";
import catalogRouter from "../moviebox/catalog";
import { createReq, createRes } from "../moviebox/shim";

const router: IRouter = Router();

router.all("/{*splat}", async (req, res): Promise<void> => {
  if (req.method !== "GET") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const handler = catalogRouter.routes.get(req.path);
  if (!handler) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(name, value);
    else if (Array.isArray(value)) headers.set(name, value.join(", "));
  }
  const request = new Request(`${req.protocol}://${req.get("host")}${req.originalUrl}`, {
    method: req.method,
    headers,
  });
  const apiRequest = createReq(request);
  const apiResponse = createRes();
  await handler(apiRequest, apiResponse);

  const response = apiResponse.toResponse();
  res.status(response.status);
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.send(Buffer.from(await response.arrayBuffer()));
});

export default router;
