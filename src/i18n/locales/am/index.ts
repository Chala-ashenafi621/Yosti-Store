import type { Translation } from "../../types";
import { common } from "./common";
import { auth } from "./auth";
import { account } from "./account";
import { errors } from "./errors";
import { categories } from "./categories";
import { shop } from "./shop";
import { dashboard } from "./dashboard";
import { messaging } from "./messaging";

export const am: Translation = {
  common,
  auth,
  account,
  errors,
  categories,
  shop,
  dashboard,
  messaging,
};
