import { loanUploadConfig } from './types/loan.js';
import { collateralUploadConfig } from './types/collateral.js';
import { additionalUploadConfig } from './types/additional.js';

export const UPLOAD_CONFIGS = {
  loan: loanUploadConfig,
  collateral: collateralUploadConfig,
  additional: additionalUploadConfig,
};

export function getUploadConfig(type) {
  return UPLOAD_CONFIGS[type] ?? null;
}
