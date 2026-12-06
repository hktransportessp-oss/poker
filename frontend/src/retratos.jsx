import React from 'react';
import { createRoot } from 'react-dom/client';
import Avatar, { AVATAR_IDS, AVATAR_LABELS } from './components/Avatar.jsx';
import './styles/globals.css';
const moods = ['idle', 'win', 'fold'];
createRoot(document.getElementById('root')).render(
  <div className="theme-submundo">
    <div className="row" id="grande">{AVATAR_IDS.map((k) => <div className="c" key={k}><Avatar kind={k} size={140} /><div>{AVATAR_LABELS[k]}</div></div>)}</div>
    <div className="row" id="humores">{moods.map((m) => AVATAR_IDS.map((k) => <div className="c" key={m + k}><Avatar kind={k} mood={m} size={64} /><div>{m}</div></div>))}</div>
    <div className="row" id="tamanho">{AVATAR_IDS.map((k) => <Avatar key={k} kind={k} size={58} />)}</div>
    <div className="row" id="silhueta">{AVATAR_IDS.map((k) => <div className="sil" key={k}><Avatar kind={k} size={58} /></div>)}</div>
  </div>
);
