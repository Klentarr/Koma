import { useState, useEffect } from 'react';
import { BookOpen } from 'lucide-react';

interface CoverImageProps {
  src?: string;
  title: string;
  className?: string;
  aspectClass?: string;
  priority?: boolean;
}

export function CoverImage({
  src,
  title,
  className = '',
  aspectClass = 'aspect-[3/4]',
  priority = false,
}: CoverImageProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [src]);

  const showFallback = !src || failed;

  return (
    <div
      className={`relative overflow-hidden bg-[#E5E8EF] dark:bg-[#1D212C] ${aspectClass} ${className}`}
    >
      {showFallback ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-[#DCE2EE] to-[#C8D1E2] dark:from-[#1D222E] dark:to-[#131720]">
          <BookOpen className="w-7 h-7 text-[#5C6370] dark:text-[#7E8799] mb-2.5 stroke-[1.5]" />
          <span className="text-xs font-medium text-[#2A303B] dark:text-[#CBD1DC] line-clamp-3 leading-snug">
            {title}
          </span>
        </div>
      ) : (
        <>
          {!loaded && (
            <div className="absolute inset-0 bg-[#E5E8EF] dark:bg-[#1D212C] animate-pulse" />
          )}
          <img
            src={src}
            alt={title}
            loading={priority ? 'eager' : 'lazy'}
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={`w-full h-full object-cover transition-opacity duration-200 ${
              loaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </>
      )}
    </div>
  );
}
