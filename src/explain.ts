/** What to tell the user about a problem. */
export const explain = (error: unknown) => (error instanceof Error ? error.message : String(error))
