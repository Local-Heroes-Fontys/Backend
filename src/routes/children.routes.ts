import { Router } from 'express';

import * as childrenController from '../controllers/children.controller';
import { requireParent } from '../middleware/requireParent';

// Mounted at /api/me/children: the logged-in parent's own children.
export const childRoutes = Router();

childRoutes.use(requireParent);
childRoutes.get('/', childrenController.listChildren);
childRoutes.get('/:id', childrenController.getChild);
childRoutes.post('/', childrenController.createChild);
childRoutes.put('/:id', childrenController.updateChild);
childRoutes.delete('/:id', childrenController.deleteChild);
