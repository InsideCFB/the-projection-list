/// <reference path="../.astro/types.d.ts" />

import type { User } from './lib/db/schema';

declare namespace App {
  interface Locals {
    user: User | null;
  }
}
