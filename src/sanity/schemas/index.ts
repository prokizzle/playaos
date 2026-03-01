import { applyStatus } from "./applyStatus";
import { emailBase } from "./emailBase";
import { emailTemplate } from "./emailTemplate";
import { landing } from "./landing";
import { login } from "./login";
import { siteSettings } from "./siteSettings";
import { verify } from "./verify";

export const schemaTypes = [siteSettings, landing, login, verify, applyStatus, emailBase, emailTemplate];
