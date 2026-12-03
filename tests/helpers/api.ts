import request from 'supertest';

import { app } from '../../src/app';

/**
 * Requests with `Authorization: Bearer <token>`, e.g. `as(token).get('/api/me/children')`.
 * Make the token with createParentToken, createRepresentativeToken or createAdministratorToken
 * from src/services/auth.service.ts.
 */
export function as(token: string) {
  const auth = (req: request.Test) => req.set('Authorization', `Bearer ${token}`);
  return {
    get: (url: string) => auth(request(app).get(url)),
    post: (url: string) => auth(request(app).post(url)),
    put: (url: string) => auth(request(app).put(url)),
    delete: (url: string) => auth(request(app).delete(url)),
  };
}
