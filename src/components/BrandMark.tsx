import { useState } from 'react';
import { isSafeLogoDataUrl } from '../lib/format.ts';

export const DEFAULT_METRIO_LOGO_URL =
  '/assets/aistudio/92bb4d05-430d-42b7-8767-6bf4f173414e_removalai_preview_55971c76.png';

interface BrandMarkProps {
  logoDataUrl?: string;
  companyName?: string;
  size?: 'sm' | 'md' | 'lg' | 'hero';
  variant?: 'light' | 'dark' | 'stacked';
}

export function BrandMark({
  logoDataUrl,
  companyName = 'METRIO GROUP',
  size = 'md',
  variant = 'dark',
}: BrandMarkProps) {
  const [imgError, setImgError] = useState(false);

  const customLogo = logoDataUrl && isSafeLogoDataUrl(logoDataUrl) ? logoDataUrl : null;
  const resolvedSrc = customLogo || (!imgError ? DEFAULT_METRIO_LOGO_URL : null);

  if (variant === 'stacked') {
    if (resolvedSrc) {
      return (
        <div className="gold-crest-halo p-1 inline-flex items-center justify-center shrink-0">
          <div className="gold-crest-frame h-24 w-24 sm:h-28 sm:w-28 p-[3px] flex items-center justify-center">
            <div className="gold-crest-inner h-full w-full p-3.5 flex items-center justify-center overflow-hidden">
              <img
                src={resolvedSrc}
                alt={`${companyName} logo`}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="max-h-full max-w-full object-contain"
              />
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="inline-flex flex-col items-start" aria-label={companyName}>
        <span className="font-display text-2xl font-bold tracking-wider text-[#082F12]">
          {companyName}
        </span>
      </div>
    );
  }

  const sizeConfig =
    size === 'hero'
      ? {
          halo: 'p-1.5',
          frame: 'h-28 w-28 sm:h-32 sm:w-32 p-[3.5px]',
          inner: 'p-3.5 sm:p-4',
          text: 'text-2xl tracking-wider',
        }
      : size === 'lg'
      ? {
          halo: 'p-1',
          frame: 'h-22 w-22 p-[3px]',
          inner: 'p-3',
          text: 'text-lg tracking-wider',
        }
      : size === 'sm'
      ? {
          halo: 'p-0.5',
          frame: 'h-10 w-10 p-[2px]',
          inner: 'p-1.5',
          text: 'text-xs',
        }
      : {
          halo: 'p-[3px]',
          frame: 'h-14 w-14 p-[2.5px]',
          inner: 'p-2',
          text: 'text-sm tracking-wide',
        };

  const haloClass =
    variant === 'light' || size === 'hero'
      ? `gold-crest-halo ${sizeConfig.halo}`
      : 'rounded-full shadow-md';

  if (resolvedSrc) {
    return (
      <div className={`${haloClass} inline-flex items-center justify-center shrink-0`}>
        <div className={`gold-crest-frame ${sizeConfig.frame} flex items-center justify-center`}>
          <div
            className={`gold-crest-inner ${sizeConfig.inner} h-full w-full flex items-center justify-center overflow-hidden`}
          >
            <img
              src={resolvedSrc}
              alt={`${companyName} logo`}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="max-h-full max-w-full object-contain"
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${haloClass} inline-flex items-center justify-center shrink-0`}
      aria-label={`${companyName} emblem`}
    >
      <div className={`gold-crest-frame ${sizeConfig.frame} flex items-center justify-center`}>
        <div
          className={`gold-crest-dark-disc h-full w-full flex items-center justify-center text-[#F5E1A4] font-display font-bold ${sizeConfig.text}`}
        >
          {companyName.slice(0, 2).toUpperCase()}
        </div>
      </div>
    </div>
  );
}
