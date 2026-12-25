export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details?: Record<string, unknown>
  ) {
    super(message);
  }
}

export const toErrorBody = (e: unknown) => {
  if (e instanceof AppError) {
    return { error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } };
  }
  return { error: { code: "INTERNAL", message: "Something went wrong" } };
};
