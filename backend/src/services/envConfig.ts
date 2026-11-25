import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

function findBackendDir(): string {
  const candidates = [
    process.cwd(),
    path.resolve(process.cwd(), 'backend'),
    path.resolve(process.cwd(), 'fintax_project-main/backend'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'package.json')) && fs.existsSync(path.join(c, 'src'))) {
      return c;
    }
  }
  return process.cwd();
}

const BACKEND_DIR = findBackendDir();
const baseEnvPath = path.join(BACKEND_DIR, '.env');
if (fs.existsSync(baseEnvPath)) {
  dotenv.config({ path: baseEnvPath });
}

const nodeEnv = (process.env.NODE_ENV || 'development').toLowerCase();
const localEnvPath = path.join(BACKEND_DIR, '.env.local');
if (nodeEnv === 'development' && fs.existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath, override: true });
}

let bannerPrinted = false;

export function getBackendDir(): string {
  return BACKEND_DIR;
}

export function getStorageDir(): string {
  const raw = process.env.FINTAX_STORAGE_DIR || '../storage';
  return path.resolve(BACKEND_DIR, raw);
}

export function getDatabaseFile(): string {
  if (process.env.DB_JSON_PATH) {
    return path.resolve(BACKEND_DIR, process.env.DB_JSON_PATH);
  }
  return path.join(getStorageDir(), 'database.json');
}

export function getVaultDir(): string {
  if (process.env.STORAGE_VAULT) {
    return path.resolve(BACKEND_DIR, process.env.STORAGE_VAULT);
  }
  return path.join(getStorageDir(), 'vault');
}

export function getExportsDir(): string {
  if (process.env.STORAGE_EXPORTS) {
    return path.resolve(BACKEND_DIR, process.env.STORAGE_EXPORTS);
  }
  return path.join(getStorageDir(), 'exports');
}

export function getTempDir(): string {
  if (process.env.STORAGE_TEMP) {
    return path.resolve(BACKEND_DIR, process.env.STORAGE_TEMP);
  }
  return path.join(getStorageDir(), 'temp');
}

export function getLocalDrivePath(): string {
  const raw = process.env.GOOGLE_DRIVE_PATH || './local_drive_test';
  return path.resolve(BACKEND_DIR, raw);
}

export function isGoogleDriveOff(): boolean {
  const val = String(process.env.GOOGLE_DRIVE_SYNC || '').toLowerCase();
  return val === 'off' || val === 'false' || val === '0' || val === 'disabled';
}

export function isLocalTestMode(): boolean {
  return (
    String(process.env.LOCAL_TEST_MODE || '').toLowerCase() === 'true' ||
    getStorageDir().includes('storage_local')
  );
}

export function printStartupModeBanner(): void {
  if (bannerPrinted) return;
  bannerPrinted = true;
  if (isLocalTestMode()) {
    console.log('MODE: LOCAL TEST - Drive OFF - DB storage_local');
  }
}

printStartupModeBanner();
