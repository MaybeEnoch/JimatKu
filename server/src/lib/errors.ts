export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code: string, msg: string, details?: unknown) =>
  new AppError(400, code, msg, details);
export const notFound = (code: string, msg: string, details?: unknown) =>
  new AppError(404, code, msg, details);
export const conflict = (code: string, msg: string, details?: unknown) =>
  new AppError(409, code, msg, details);
export const unprocessable = (code: string, msg: string, details?: unknown) =>
  new AppError(422, code, msg, details);
export const upstream = (code: string, msg: string, details?: unknown) =>
  new AppError(502, code, msg, details);
