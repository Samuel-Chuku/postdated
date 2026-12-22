// The try page's steps, in order.
export const STOPS = ["accounts", "write", "cancel", "cash", "clock", "saver", "guardian", "bank"] as const;
export type Stop = (typeof STOPS)[number];
