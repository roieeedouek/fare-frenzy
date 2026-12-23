import '@fontsource/bowlby-one/latin-400.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700-italic.css';
import '@fontsource/barlow-condensed/latin-800-italic.css';
import './ui/style.css';
import * as THREE from 'three';
import { App } from './app.js';

const boot = document.getElementById('boot');
const bar = boot.querySelector('i');
const note = boot.querySelector('p');
const step = async (k, text) => {
  bar.style.width = k * 100 + '%';
  if (text) note.textContent = text;
  await new Promise((r) => setTimeout(r, 16));
};

(async () => {
  try {
    await Promise.allSettled([document.fonts.load('40px "Bowlby One"'), document.fonts.load('italic 800 20px "Barlow Condensed"')]);
    const app = new App(document.getElementById('view'));
    window.__ff = app;
    await app.init(step);
    boot.classList.add('gone');
    setTimeout(() => boot.remove(), 600);
  } catch (e) {
    console.error(e);
    const gl = document.createElement('canvas').getContext('webgl2');
    note.textContent = gl ? 'Something broke while loading: ' + e.message : 'This game needs WebGL 2. Try a current version of Chrome, Edge, Firefox or Safari with hardware acceleration on.';
  }
})();
