import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

// Static HTML shell: paint the dark Pip-Boy canvas before React mounts so
// mobile browsers and Android WebViews (Discord) never flash a white page.
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en" style={{ colorScheme: 'dark', backgroundColor: '#170E02' }}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <meta name="color-scheme" content="dark" />
        <meta name="theme-color" content="#170E02" />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: 'html,body,#root{background-color:#170E02;color-scheme:dark;min-height:100%}' }} />
      </head>
      <body style={{ backgroundColor: '#170E02' }}>{children}</body>
    </html>
  );
}
