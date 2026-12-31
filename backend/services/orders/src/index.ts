import { startService } from '@nutrivedha/shared';
import { createApp } from './app.js';
import { config } from './config/env.js';

startService(config.serviceName, config.port, createApp());
