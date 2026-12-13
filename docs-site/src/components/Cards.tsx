import React, {ReactNode} from 'react';

export function Cards({children}: {children: ReactNode}) {
  return <div className="cards">{children}</div>;
}

export function Card({icon, title, children, yellow}: {icon: string; title: string; children: ReactNode; yellow?: boolean}) {
  return (
    <div className={`card-rd ${yellow ? 'yellow' : ''}`}>
      <div className="card-icon">{icon}</div>
      <b>{title}</b>
      <span>{children}</span>
    </div>
  );
}
