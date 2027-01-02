// Each member keeps their handlers in their own file and adds ONE line here.
import { sharedHandlers } from './shared.handlers.js';
import { usersHandlers } from './users.handlers.js';

import { accountHandlers } from './account.handlers.js';
import { ridesHandlers } from './rides.handlers.js';
import { analyticsHandlers } from './analytics.handlers.js';
import { systemHealthHandlers } from "./systemHealth.handlers";
<<<<<<< HEAD
import { systemPagesHandlers } from "./systemPages.handlers";
import { adminsHandlers } from "./admins.handlers.js";
=======
import { settingsHandlers} from './settings.handlers.js';
>>>>>>> 6f244680a8c740e8a4973f3865bf56a3b10225de


export const handlers = [
  ...sharedHandlers,
  ...usersHandlers,
  ...accountHandlers,
  ...ridesHandlers,
  ...analyticsHandlers,
  ...systemHealthHandlers,
<<<<<<< HEAD
  ...systemPagesHandlers,
  ...adminsHandlers,
];
=======
  ...settingsHandlers,
]
>>>>>>> 6f244680a8c740e8a4973f3865bf56a3b10225de
