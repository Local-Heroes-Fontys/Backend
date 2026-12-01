import type { Request } from 'express';

/** The token from the header `Authorization: Bearer <token>`, or undefined when there is none. */
export function readBearerToken(req: Request): string | undefined {
  const [scheme, token] = req.headers.authorization?.split(' ') ?? [];
  return scheme === 'Bearer' && token ? token : undefined;
}
