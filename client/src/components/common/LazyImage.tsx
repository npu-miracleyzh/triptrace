import { useState, useRef, useEffect } from 'react';

interface LazyImageProps {
  src: string;
  fallbackSrc?: string;
  alt?: string;
  style?: React.CSSProperties;
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
  /** 提前多少 px 开始加载，默认 200 */
  rootMargin?: string;
}

/**
 * 懒加载图片 — 只在进入视口（含提前量）时才发送网络请求。
 * 未进入视口时渲染一个占位 div，不产生任何图片请求。
 */
export default function LazyImage({
  src,
  fallbackSrc,
  alt = '',
  style,
  className,
  onClick,
  rootMargin = '200px',
}: LazyImageProps) {
  const [shouldLoad, setShouldLoad] = useState(false);
  const [error, setError] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // 如果已经在视口内，立即加载（IntersectionObserver 是异步的，可能不触发）
    const rect = el.getBoundingClientRect();
    const margin = parseInt(rootMargin) || 200;
    if (rect.top < window.innerHeight + margin && rect.bottom > -margin) {
      setShouldLoad(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [rootMargin]);

  const currentSrc = error && fallbackSrc ? fallbackSrc : src;

  return (
    <div
      ref={containerRef}
      style={{
        ...style,
        background: '#e2e8f0',
        position: 'relative',
        overflow: 'hidden',
      }}
      className={className}
      onClick={onClick}
    >
      {shouldLoad ? (
        <img
          src={currentSrc}
          alt={alt}
          loading="lazy"
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          onError={() => {
            if (!error && fallbackSrc) {
              setError(true);
            }
          }}
        />
      ) : (
        <div style={{ width: '100%', height: '100%' }} />
      )}
    </div>
  );
}
