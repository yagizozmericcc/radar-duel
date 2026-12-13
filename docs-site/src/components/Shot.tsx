import React from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';

/** A framed screenshot with a caption. `src` is relative to static/img/screens. */
export default function Shot({src, caption, alt}: {src: string; caption?: string; alt?: string}) {
  return (
    <figure className="shot">
      <img src={useBaseUrl(`/img/screens/${src}`)} alt={alt ?? caption ?? src} loading="lazy" />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
