/** True when an update has at least one value to set. Drizzle throws on an empty update. */
export const hasValues = (values: object): boolean => Object.values(values).some((value) => value !== undefined);
