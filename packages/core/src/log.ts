import pino from "pino";
export type Logger = pino.Logger;
export const loggerOptions = (level: string, service: string) => ({
  level,
  base: { service },
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie", "*.secret", "*.SESSION_SECRET", "*.PINATA_JWT", "*.GRADUATION_CRANK_SECRET", "*.S3_SECRET_ACCESS_KEY"],
    censor: "[redacted]",
  },
});
export function createLogger(service: string, level = "info"): Logger {
  return pino(loggerOptions(level, service));
}
