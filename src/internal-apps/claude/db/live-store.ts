import "server-only";

import db from "@/db";
import { paymentGateway } from "../lib/gocardless-gateway";
import { createClaudeStore } from "./store";

export const claudeStore = () => createClaudeStore(db, paymentGateway());
