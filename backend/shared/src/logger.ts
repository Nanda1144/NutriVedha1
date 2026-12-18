export interface LogFields {
  [key: string]: unknown;
}

function emit(level: string, message: string, fields?: LogFields): void {
  const record = {
    level,
    time: new Date().toISOString(),
    service: process.env.SERVICE_NAME ?? 'nutrivedha-service',
    msg: message,
    ...(fields ?? {}),
  };
  const line = JSON.stringify(record);
  if (level === 'error') {
    // eslint-disable-next-line no-console
    console.error(line);
  } else {
    // eslint-disable-next-line no-console
    console.log(line);
  }
}

export const logger = {
  info: (message: string, fields?: LogFields) => emit('info', message, fields),
  warn: (message: string, fields?: LogFields) => emit('warn', message, fields),
  error: (message: string, fields?: LogFields) => emit('error', message, fields),
  debug: (message: string, fields?: LogFields) => {
    if (process.env.NODE_ENV !== 'production') emit('debug', message, fields);
  },
};
