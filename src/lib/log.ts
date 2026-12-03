import pino from "pino";

// One JSON object per line on stdout. Cloud Logging (Cloud Run) reads
// "severity" and "message", so pino's level and msg are renamed to those.
// No transports (worker threads) at runtime. For readable local output:
// npm run dev:pretty.
const SEVERITY: Record<string, string> = {
  trace: "DEBUG",
  debug: "DEBUG",
  info: "INFO",
  warn: "WARNING",
  error: "ERROR",
  fatal: "CRITICAL",
};

function defaultLevel(): string {
  if (process.env.LOG_LEVEL) return process.env.LOG_LEVEL;
  return process.env.VITEST ? "silent" : "info";
}

// Exported for tests, which pass their own destination to read the output.
export function createLogger(destination?: pino.DestinationStream, level = defaultLevel()) {
  const options: pino.LoggerOptions = {
    level,
    messageKey: "message",
    timestamp: pino.stdTimeFunctions.isoTime,
    base: undefined, // no pid or hostname: Cloud Run adds instance labels itself
    formatters: {
      level: (label) => ({ severity: SEVERITY[label] ?? "DEFAULT" }),
    },
    // Belt and braces: keys never go into log calls, but if one ever does, it is masked.
    redact: {
      paths: [
        "apiKey",
        "*.apiKey",
        "key",
        "headers.authorization",
        "headers.cookie",
        'headers["x-goog-api-key"]',
        "*.headers.authorization",
        "*.headers.cookie",
      ],
      censor: "[redacted]",
    },
    serializers: { err: pino.stdSerializers.err },
  };
  return destination ? pino(options, destination) : pino(options);
}

export const logger = createLogger();

// Error to a loggable value. Keeps message and name, drops request objects
// (some SDK errors carry the request, which can hold a key).
export function errInfo(err: unknown): { name: string; message: string } {
  if (err instanceof Error) return { name: err.name, message: err.message };
  return { name: "Error", message: String(err) };
}
