import React from 'react';

export function ThemeScript() {
  const script = `
    document.documentElement.classList.add('has-js');
    try {
      var saved = localStorage.getItem('bidlock-theme');
      var sys = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      document.documentElement.dataset.theme = saved === 'light' || saved === 'dark' ? saved : sys;
    } catch (e) {
      document.documentElement.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  `;

  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
