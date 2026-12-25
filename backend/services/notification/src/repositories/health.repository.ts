import { db } from '@nutrivedha/shared';

export type DatabaseCheck = () => Promise<boolean>;

export const checkDatabase: DatabaseCheck = () => db.healthCheck();
