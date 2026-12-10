import React, { Suspense } from 'react';

/**
 * Carrega a tela só quando ela abre (outro arquivo JS), para o app abrir mais rápido no celular.
 * Cada tela tem o próprio Suspense: enquanto baixa, só ela espera, o resto da página continua na tela.
 */
export function lazyComponent(loader, fallback = null) {
  const C = React.lazy(loader);
  function Lazy(props) { return <Suspense fallback={fallback}><C {...props} /></Suspense>; }
  return Lazy;
}
