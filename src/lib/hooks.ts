import { useEffect, useState } from 'react';
import { getImage } from './store';

export function useSlideImage(
  lessonId: string,
  index: number,
  enabled: boolean
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    setUrl(null);
    if (enabled) {
      getImage(lessonId, index)
        .then(b => {
          if (!alive || !b) return;
          made = URL.createObjectURL(b);
          setUrl(made);
        })
        .catch(() => undefined);
    }
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [lessonId, index, enabled]);
  return url;
}
