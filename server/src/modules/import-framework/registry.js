import { loanUploadConfig } from './types/loan.js';

export const UPLOAD_CONFIGS = { loan: loanUploadConfig };

export function getUploadConfig(type) {
  return UPLOAD_CONFIGS[type] ?? null;
}
