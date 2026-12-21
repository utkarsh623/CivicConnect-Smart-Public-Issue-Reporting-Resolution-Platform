import { Router } from 'express';
import type { ReadinessCheckers } from './system.service.js';
import { createSystemController } from './system.controller.js';

export function createSystemProbeRouter(options: {
  readinessCheckers: ReadinessCheckers;
  environment: string;
}): Router {
  const router = Router();
  const controller = createSystemController(options);

  router.get('/health', (req, res) => controller.health(req, res));
  router.get('/ready', (req, res) => controller.ready(req, res));

  return router;
}

export function createApiSystemRouter(options: {
  readinessCheckers: ReadinessCheckers;
  environment: string;
}): Router {
  const router = Router();
  const controller = createSystemController(options);

  router.get('/health', (req, res) => controller.health(req, res));
  router.get('/ready', (req, res) => controller.ready(req, res));
  router.get('/meta', (req, res) => controller.meta(req, res));

  return router;
}
