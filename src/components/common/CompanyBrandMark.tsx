/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

export const DEFAULT_COMPANY_NAME = 'ELEVA TEXTILE PVT LTD';
export const DEFAULT_COMPANY_SLOGAN = 'Style. Quality. Elegance.';

interface CompanyBrandMarkProps {
  logoUrl?: string;
  companyName?: string;
  slogan?: string;
  showSlogan?: boolean;
  variant?: 'light' | 'dark' | 'print';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Displays the uploaded official company logo consistently, or a clean
 * temporary text-based wordmark until the owner uploads the official logo.
 */
export const CompanyBrandMark: React.FC<CompanyBrandMarkProps> = ({
  logoUrl,
  companyName,
  slogan,
  showSlogan = true,
  variant = 'light',
  size = 'md',
  className = '',
}) => {
  const displayName = (companyName || '').trim() || DEFAULT_COMPANY_NAME;
  const displaySlogan = (slogan || '').trim() || DEFAULT_COMPANY_SLOGAN;

  const imgSize =
    size === 'sm' ? 'h-8 w-auto max-w-[120px]' : size === 'lg' ? 'h-14 w-auto max-w-[220px]' : 'h-10 w-auto max-w-[160px]';
  const titleSize =
    size === 'sm' ? 'text-xs' : size === 'lg' ? 'text-lg sm:text-xl' : 'text-sm sm:text-base';
  const sloganSize = size === 'sm' ? 'text-[10px]' : 'text-[11px]';

  const titleColor =
    variant === 'dark' ? 'text-[#efebe0]' : variant === 'print' ? 'text-[#143f2c]' : 'text-[#143f2c]';
  const sloganColor =
    variant === 'dark' ? 'text-[#c6a87b]' : variant === 'print' ? 'text-[#143f2c]/80' : 'text-[#c6a87b]';

  return (
    <div className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
      {logoUrl ? (
        <img
          src={logoUrl}
          alt={displayName}
          className={`${imgSize} object-contain rounded-md bg-white/95 p-0.5 border border-[#c6a87b]/40 shrink-0`}
        />
      ) : null}
      <div className="min-w-0 leading-tight">
        <div className={`${titleSize} font-bold tracking-wide ${titleColor} truncate`}>
          {displayName}
        </div>
        {showSlogan && (
          <div className={`${sloganSize} font-medium tracking-wider ${sloganColor} truncate`}>
            {displaySlogan}
          </div>
        )}
      </div>
    </div>
  );
};
