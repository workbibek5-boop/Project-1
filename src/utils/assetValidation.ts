/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const ALLOWED_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const ALLOWED_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'] as const;

export const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const ACCEPT_BRAND_IMAGE_ATTR = 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';

export interface ImageValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Strictly validates uploaded branding, banner, company, and product images
 * against MIME type, file extension, and size limits (2 MB logo / 5 MB other images).
 */
export function validateImageUpload(
  file: File,
  kind: 'logo' | 'photo' | 'banner' | 'product' = 'photo'
): ImageValidationResult {
  if (!file) {
    return { valid: false, error: 'No image file selected.' };
  }

  const mime = (file.type || '').toLowerCase().trim();
  const lowerName = (file.name || '').toLowerCase().trim();
  const hasAllowedExt = ALLOWED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const hasAllowedMime = (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(mime);

  if (!hasAllowedMime || !hasAllowedExt) {
    return {
      valid: false,
      error: 'Only PNG, JPG, JPEG, and WebP image files are accepted.',
    };
  }

  const maxBytes = kind === 'logo' ? MAX_LOGO_SIZE_BYTES : MAX_IMAGE_SIZE_BYTES;
  const maxLabel = kind === 'logo' ? '2 MB' : '5 MB';
  if (file.size > maxBytes) {
    return {
      valid: false,
      error: `File size exceeds the ${maxLabel} limit for ${kind === 'logo' ? 'company logos' : 'images'}.`,
    };
  }

  if (file.size === 0) {
    return { valid: false, error: 'Selected image file is empty.' };
  }

  return { valid: true };
}

export function readValidatedImageAsDataUrl(
  file: File,
  kind: 'logo' | 'photo' | 'banner' | 'product' = 'photo'
): Promise<{ success: boolean; dataUrl?: string; error?: string }> {
  const check = validateImageUpload(file, kind);
  if (!check.valid) {
    return Promise.resolve({ success: false, error: check.error });
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const result = typeof ev.target?.result === 'string' ? ev.target.result : '';
      if (!result || !result.startsWith('data:image/')) {
        resolve({ success: false, error: 'Could not read image contents safely.' });
        return;
      }
      resolve({ success: true, dataUrl: result });
    };
    reader.onerror = () => resolve({ success: false, error: 'Failed to read the selected image file.' });
    reader.readAsDataURL(file);
  });
}
