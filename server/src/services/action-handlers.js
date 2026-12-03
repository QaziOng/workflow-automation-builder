import { apiRequestActionHandler } from "./action-handlers/api-request.handler.js";
import { delayActionHandler } from "./action-handlers/delay.handler.js";
import { emailActionHandler } from "./action-handlers/email.handler.js";

const workflowActionHandlers = new Map([
  ["apiRequest", apiRequestActionHandler],
  ["delay", delayActionHandler],
  ["email", emailActionHandler],
]);

export default workflowActionHandlers;
