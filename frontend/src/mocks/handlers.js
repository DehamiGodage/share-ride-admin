// Each member keeps their handlers in their own file and adds ONE line here.
import { sharedHandlers } from './shared.handlers.js';
import { usersHandlers } from './users.handlers.js';

import { accountHandlers } from './account.handlers.js';
import { systemHealthHandlers } from "./systemHealth.handlers";



export const handlers = [
  ...sharedHandlers,
  ...usersHandlers,
  ...accountHandlers,
  ...systemHealthHandlers,
];