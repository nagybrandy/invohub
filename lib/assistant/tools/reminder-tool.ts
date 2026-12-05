// lib/assistant/tools/reminder-tool.ts
// update_reminders (confirm): the account-wide payment reminder schedule, through
// the existing lib/reminders/service. Turning reminders OFF is a high-risk
// change (the card says so). There is no separate notification-preference store
// in the app yet, so this is the only "notifications" switch the assistant has.
import { preparePending } from "@/lib/assistant/tools/confirm-shared";
import { parseStrictObject } from "@/lib/assistant/tools/validate";
import type { AssistantTool, CommitResult } from "@/lib/assistant/tools/types";
import { getDefaultSchedule, upsertReminderSchedule, type ReminderSchedule } from "@/lib/reminders/service";
import type { FieldChange, RiskCode } from "@/lib/assistant/cards";

type Input = { remindersEnabled?: boolean; reminderIntervalDays?: number; maxReminders?: number };

const DEFAULTS = { enabled: false, intervalDays: 7, maxReminders: 3 };

function view(s: ReminderSchedule | null) {
  return {
    remindersEnabled: s?.enabled ?? DEFAULTS.enabled,
    reminderIntervalDays: s?.intervalDays ?? DEFAULTS.intervalDays,
    maxReminders: s?.maxReminders ?? DEFAULTS.maxReminders,
  };
}

export const getRemindersTool: AssistantTool<Record<string, never>> = {
  name: "get_reminders",
  description: "Read the payment reminder settings (on/off, interval in days, maximum number of reminders).",
  level: "read",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  parse: (raw) => parseStrictObject<Record<string, never>>(raw ?? {}, {}),
  async execute(_input, ctx) {
    return view(await getDefaultSchedule(ctx.userId));
  },
};

export const updateRemindersTool: AssistantTool<Input> = {
  name: "update_reminders",
  description:
    "Ask to change the payment reminder settings: switch reminders on or off, the interval in days (1-90) and the maximum number of reminders (1-10). Switching them off is high-risk and shown with a warning. This does NOT save anything: it shows a confirmation card.",
  level: "confirm",
  parameters: {
    type: "object",
    properties: {
      remindersEnabled: { type: "boolean" },
      reminderIntervalDays: { type: "integer", minimum: 1, maximum: 90 },
      maxReminders: { type: "integer", minimum: 1, maximum: 10 },
    },
    additionalProperties: false,
  },
  parse: (raw) =>
    parseStrictObject<Input>(raw ?? {}, {
      remindersEnabled: { type: "boolean" },
      reminderIntervalDays: { type: "integer", min: 1, max: 90 },
      maxReminders: { type: "integer", min: 1, max: 10 },
    }),

  async execute(input, ctx) {
    const current = view(await getDefaultSchedule(ctx.userId));
    const changes: FieldChange[] = [];
    const patch: Record<string, unknown> = {};
    for (const key of ["remindersEnabled", "reminderIntervalDays", "maxReminders"] as const) {
      const next = input[key];
      if (next === undefined || next === current[key]) continue;
      patch[key] = next;
      changes.push({ field: key, from: current[key], to: next });
    }
    if (changes.length === 0) return { status: "no_change" };
    const risks: RiskCode[] = patch.remindersEnabled === false ? ["notificationsOff"] : [];
    return preparePending({ ctx, tool: "update_reminders", input: patch, state: current, action: "settings", summary: { changes, risks } });
  },

  async snapshot(_input, ctx) {
    return view(await getDefaultSchedule(ctx.userId));
  },

  async commit(input, ctx): Promise<CommitResult> {
    const existing = await getDefaultSchedule(ctx.userId);
    const next = { ...view(existing), ...input };
    await upsertReminderSchedule(ctx.userId, {
      ...(existing ? { id: existing.id } : {}),
      enabled: next.remindersEnabled,
      intervalDays: next.reminderIntervalDays,
      maxReminders: next.maxReminders,
    });
    return { ok: true, summary: { changed: Object.keys(input).length } };
  },
};
