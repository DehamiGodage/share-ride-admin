// Each member keeps their handlers in their own file and adds ONE line here.
import { sharedHandlers } from './shared.handlers.js';
import { usersHandlers } from './users.handlers.js';

import { accountHandlers } from './account.handlers.js';
import { ridesHandlers } from './rides.handlers.js';
import { analyticsHandlers } from './analytics.handlers.js';
import { systemHealthHandlers } from "./systemHealth.handlers";
import { systemPagesHandlers } from "./systemPages.handlers";
import { adminsHandlers } from "./admins.handlers.js";


export const handlers = [
  ...sharedHandlers,
  ...usersHandlers,
  ...accountHandlers,
  ...ridesHandlers,
  ...analyticsHandlers,
  ...systemHealthHandlers,
  ...systemPagesHandlers,
  ...adminsHandlers,
];